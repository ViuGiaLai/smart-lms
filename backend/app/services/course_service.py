from __future__ import annotations

import re
from datetime import datetime
import unicodedata

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from app.core.config import settings

from app.models.course import Course, CourseStatus
from app.models.category import LearningCategory
from app.models.education_level import EducationLevel
from app.models.lesson import Lesson
from app.models.user import User, UserRole
from app.schemas.course import CourseCreate, CourseUpdate
from app.services.audit_service import record_change
from app.api.v1.notifications import notify


def slugify(value: str | None) -> str:
    """Chuẩn hoá tiêu đề tiếng Việt thành slug ASCII ổn định cho URL."""
    if not value:
        return ""
    normalized = unicodedata.normalize("NFD", value)
    ascii_text = "".join(ch for ch in normalized if unicodedata.category(ch) != "Mn")
    ascii_text = ascii_text.replace("đ", "d").replace("Đ", "D")
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", ascii_text).strip("-").lower()
    return re.sub(r"-{2,}", "-", slug)[:200].strip("-")


def has_lesson_content(lesson: Lesson, *, remove_video: bool = False) -> bool:
    return any((value or "").strip() for value in (
        lesson.description, lesson.resources_url, lesson.transcript,
        None if remove_video else lesson.video_url,
    ))


class CourseService:
    """Business logic layer for Course operations."""

    @staticmethod
    async def _get_or_404(db: AsyncSession, course_id: int, *, lock: bool = False) -> Course:
        query = select(Course).where(Course.id == course_id)
        if lock:
            query = query.with_for_update()
        result = await db.execute(
            query
            .options(
                selectinload(Course.lessons).selectinload(Lesson.materials),
                selectinload(Course.learning_category),
                selectinload(Course.education_level_rel),
            )
        )
        course = result.scalar_one_or_none()
        if not course:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")
        return course

    @staticmethod
    async def _unique_slug(db: AsyncSession, base: str | None, exclude_id: int | None = None) -> str:
        base_slug = slugify(base) or "khoa-hoc"
        candidate = base_slug
        suffix = 2
        while True:
            stmt = select(Course.id).where(Course.slug == candidate)
            if exclude_id is not None:
                stmt = stmt.where(Course.id != exclude_id)
            existing = await db.execute(stmt.limit(1))
            if existing.scalar_one_or_none() is None:
                return candidate
            candidate = f"{base_slug}-{suffix}"
            suffix += 1

    @staticmethod
    def _check_ownership(course: Course, user: User) -> None:
        from app.models.user import UserRole
        is_admin = user.role == UserRole.admin or getattr(user.role, "value", str(user.role)) == "admin"
        if not is_admin and course.instructor_id != user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Không có quyền thao tác trên khóa học này")

    @staticmethod
    async def _validate_catalog(
        db: AsyncSession,
        category_id: int | None,
        education_level_id: int | None,
    ) -> None:
        """Danh mục lĩnh vực và cấp học do Admin quản lý, không do giảng viên tự tạo.

        Ch deck: nếu không kiểm tra, giảng viên có thể gán khóa học vào danh mục Admin
        đã ngừng sử dụng, hoặc trỏ tới id không tồn tại, làm hỏng cây danh mục chung.
        """
        if category_id is not None:
            row = (
                await db.execute(
                    select(LearningCategory.id, LearningCategory.is_active).where(
                        LearningCategory.id == category_id
                    )
                )
            ).first()
            if row is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Danh mục không tồn tại trong kho danh mục của hệ thống.",
                )
            if not row.is_active:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Danh mục này đã bị Admin ngừng sử dụng. Hãy chọn danh mục đang hoạt động.",
                )

        if education_level_id is not None:
            level = (
                await db.execute(
                    select(EducationLevel.id, EducationLevel.is_active).where(
                        EducationLevel.id == education_level_id
                    )
                )
            ).first()
            if level is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Cấp học không tồn tại trong danh mục cấp học của hệ thống.",
                )
            if not level.is_active:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Cấp học này đã bị Admin ngừng sử dụng. Hãy chọn cấp học đang hoạt động.",
                )

    @staticmethod
    async def create(db: AsyncSession, payload: CourseCreate, instructor_id: int) -> Course:
        data = payload.model_dump()
        data["price"] = 0
        requested_slug = data.pop("slug", None)
        # Một khóa học mới chưa thể thỏa điều kiện xuất bản vì bài học/học liệu
        # được tạo sau khi bản ghi course đã có id. Ép luồng tạo qua bản nháp để
        # không làm lộ khóa học dang dở cho học viên.
        requested_status = data.get("status", CourseStatus.draft)
        if requested_status == CourseStatus.published or requested_status == CourseStatus.published.value:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={
                    "message": "Khóa học mới phải được tạo ở dạng bản nháp trước khi xuất bản.",
                    "errors": ["Hãy lưu khóa học, hoàn thiện bài học và học liệu, sau đó xuất bản."],
                },
            )
        data["status"] = CourseStatus.draft
        await CourseService._validate_catalog(
            db, data.get("category_id"), data.get("education_level_id")
        )
        course = Course(instructor_id=instructor_id, **data)
        course.slug = await CourseService._unique_slug(db, requested_slug or payload.title)
        db.add(course)
        await db.flush()
        return await CourseService._get_or_404(db, course.id)

    @staticmethod
    def publication_issues(course: Course) -> list[dict[str, str]]:
        """Các điều kiện nghiệp vụ còn thiếu trước khi công khai khóa học."""
        issues: list[dict[str, str]] = []

        def flag(target: str, message: str, lesson: Lesson | None = None) -> None:
            issue = {"target": target, "message": message}
            if lesson is not None and lesson.id is not None:
                issue["lessonId"] = str(lesson.id)
            issues.append(issue)

        if not (course.title or "").strip():
            flag("title", "Khóa học cần có tên.")
        if not (course.description or "").strip():
            flag("description", "Khóa học cần có mô tả.")
        if course.category_id is None:
            flag("categoryId", "Hãy chọn danh mục cho khóa học.")
        elif course.learning_category is not None and not course.learning_category.is_active:
            flag("categoryId", "Lĩnh vực đã ngừng sử dụng. Hãy chọn lĩnh vực khác.")
        if course.education_level_id is None:
            flag("levelId", "Hãy chọn cấp học/trình độ cho khóa học.")
        elif course.education_level_rel is not None and not course.education_level_rel.is_active:
            flag("levelId", "Cấp học đã ngừng sử dụng. Hãy chọn cấp học khác.")

        lessons = list(course.lessons or [])
        if not lessons:
            flag("newLesson", "Khóa học cần ít nhất một bài học.")
        elif all(lesson.is_required is False for lesson in lessons):
            flag("rules", "Chọn ít nhất một bài bắt buộc để học viên có thể hoàn thành khóa học.")

        for position, lesson in enumerate(lessons, start=1):
            label = (lesson.title or "").strip() or f"Bài học {position}"
            materials = list(getattr(lesson, "materials", None) or [])
            if not has_lesson_content(lesson) and not materials:
                flag("lesson", f'"{label}" chưa có nội dung, video hoặc tài liệu.', lesson)
                continue
            unfinished = [m for m in materials if getattr(m, "status", "ready") != "ready"]
            if unfinished:
                failed = any(m.status == "failed" for m in unfinished)
                message = "có học liệu bị lỗi." if failed else "có học liệu đang xử lý."
                flag("materials", f'"{label}" {message}', lesson)
        return issues

    @staticmethod
    def _publication_errors(course: Course) -> list[str]:
        return [issue["message"] for issue in CourseService.publication_issues(course)]

    @staticmethod
    def _ensure_publishable(course: Course) -> None:
        errors = CourseService._publication_errors(course)
        if errors:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={
                    "message": "Khóa học chưa đủ điều kiện để xuất bản.",
                    "errors": errors,
                },
            )

    @staticmethod
    async def update(
        db: AsyncSession, course_id: int, payload: CourseUpdate, user: User
    ) -> Course:
        course = await CourseService._get_or_404(db, course_id, lock=True)
        CourseService._check_ownership(course, user)
        data = payload.model_dump(exclude_unset=True)
        data.pop("price", None)
        if "is_internal" in data and data["is_internal"] is None:
            raise HTTPException(422, "Phạm vi khóa học không hợp lệ.")
        if course.status == CourseStatus.in_review:
            if data != {"status": "draft"}:
                raise HTTPException(status_code=409, detail="Hãy rút yêu cầu duyệt trước khi chỉnh sửa khóa học.")
        if course.status == CourseStatus.published and data.get("status", course.status) == CourseStatus.published:
            if any(key in data and not (data[key] or "").strip() for key in ("title", "description")):
                raise HTTPException(422, "Khóa học đã xuất bản cần giữ tên và mô tả.")
            if any(key in data and data[key] is None for key in ("category_id", "education_level_id")):
                raise HTTPException(422, "Khóa học đã xuất bản cần giữ lĩnh vực và cấp học.")
        if data.get("status") == "in_review" or (settings.REQUIRE_COURSE_REVIEW and data.get("status") == "published"):
            raise HTTPException(status_code=409, detail="Hãy chuyển trạng thái qua thao tác gửi duyệt hoặc xuất bản.")
        if "status" in data and data["status"] is None:
            raise HTTPException(422, "Trạng thái khóa học không hợp lệ.")
        requested_status = data.pop("status", None)
        requested_slug = data.pop("slug", None)
        if "category_id" in data or "education_level_id" in data:
            await CourseService._validate_catalog(
                db,
                data.get("category_id", course.category_id),
                data.get("education_level_id", course.education_level_id),
            )
        if any(k in data and data[k] != getattr(course, k) for k in ("title", "category_id", "category")):
            from app.services.lesson_review import refresh_review_context
            await refresh_review_context(db, course.id)
        for field, value in data.items():
            setattr(course, field, value)
        if requested_slug is not None:
            course.slug = await CourseService._unique_slug(
                db, requested_slug or payload.title or course.title, exclude_id=course.id
            )
        if requested_status is not None:
            return await CourseService.change_status(db, course.id, CourseStatus(requested_status), user)
        await db.flush()
        return await CourseService._get_or_404(db, course_id)

    @staticmethod
    async def delete(db: AsyncSession, course_id: int, user: User) -> None:
        """Soft-delete by setting status to archived."""
        await CourseService.change_status(db, course_id, CourseStatus.archived, user)

    @staticmethod
    async def change_status(
        db: AsyncSession, course_id: int, new_status: CourseStatus, user: User, review_note: str | None = None,
        *, expected_revision: datetime | None = None, expected_status: CourseStatus | None = None,
    ) -> Course:
        course = await CourseService._get_or_404(db, course_id, lock=True)
        CourseService._check_ownership(course, user)
        if ((expected_status is not None and course.status != expected_status)
                or (expected_revision is not None and course.updated_at != expected_revision)):
            raise HTTPException(409, "Khóa học đã thay đổi. Hãy tải lại để kiểm tra trước khi tiếp tục.")
        if settings.REQUIRE_COURSE_REVIEW and new_status == CourseStatus.published:
            if user.role != UserRole.admin:
                if course.status != CourseStatus.draft:
                    raise HTTPException(status_code=409, detail="Chỉ có thể gửi duyệt khóa học ở trạng thái bản nháp.")
                new_status = CourseStatus.in_review
            elif course.status not in (CourseStatus.in_review, CourseStatus.published):
                raise HTTPException(status_code=409, detail="Khóa học cần được gửi duyệt trước khi xuất bản.")
        if new_status == CourseStatus.in_review and course.status != CourseStatus.draft:
            raise HTTPException(status_code=409, detail="Chỉ có thể gửi duyệt bản nháp.")
        if new_status in (CourseStatus.in_review, CourseStatus.published):
            CourseService._ensure_publishable(course)
            await CourseService._validate_catalog(db, course.category_id, course.education_level_id)
            course.review_note = None
        if course.status == CourseStatus.in_review and new_status == CourseStatus.draft and user.role == UserRole.admin:
            if not (review_note or "").strip():
                raise HTTPException(status_code=422, detail="Cần nhập lý do trả khóa học về bản nháp.")
            course.review_note = review_note.strip()
        if course.status != new_status:
            record_change(db, user.id, "course.status", "course", course.id,
                          previous=course.status.value, current=new_status.value, reason=course.review_note)
            if new_status == CourseStatus.in_review:
                reviewers = await db.scalars(select(User.id).where(
                    User.role == UserRole.admin, User.is_active.is_(True), User.id != user.id
                ))
                for reviewer_id in reviewers:
                    notify(db, reviewer_id, f"Khóa học chờ duyệt · {course.title}", f"/courses/{course.id}/manage")
            if user.role == UserRole.admin and course.instructor_id != user.id:
                if new_status == CourseStatus.published:
                    notify(db, course.instructor_id, f"Khóa học đã xuất bản: {course.title}", f"/courses/{course.id}/manage")
                elif course.status == CourseStatus.in_review and new_status == CourseStatus.draft:
                    notify(db, course.instructor_id, f"Khóa học cần chỉnh sửa: {course.title}", f"/courses/{course.id}/manage")
        course.status = new_status
        await db.flush()
        return await CourseService._get_or_404(db, course_id)

