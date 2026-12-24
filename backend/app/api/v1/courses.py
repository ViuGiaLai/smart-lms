from __future__ import annotations

import hashlib
import json
import math
from datetime import datetime, timezone
from typing import Annotated, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status, Response, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import inspect as sa_inspect, select, func, or_, true
from sqlalchemy.orm import joinedload, selectinload

from app.core.cache import cache_get_json, cache_set_json, invalidate_course_caches
from app.services.search_text import matches_text
from app.core.database import get_db
from app.services.completion import outcomes, check_admission
from app.models.outcomes import EnrollmentRequest
from app.core.security import get_current_active_user, get_optional_user, require_instructor
from app.models.academic import AcademicProfile
from app.models.course import Course, CourseStatus
from app.models.enrollment import Enrollment
from app.models.category import LearningCategory
from app.models.education_level import EducationLevel
from app.models.lesson import Lesson
from app.services.lesson_order import ordered_lessons
from app.models.quiz import Quiz
from app.models.review import CourseReview
from app.models.user import User, UserRole
from app.schemas.course import CourseCreate, CourseUpdate, CourseResponse
from app.services.course_service import CourseService, slugify
from app.api.v1.curriculum import curriculum_sections
from app.services.enrollment_service import (
    ensure_enrollment,
    enrolled_course_ids,
    student_counts_by_course,
)
from app.services.quiz_service import serialize_question
from app.services.review_service import rating_stats_by_course

router = APIRouter(prefix="/courses")


def _role_value(user: User | None) -> str:
    if user is None:
        return ""
    return user.role.value if hasattr(user.role, "value") else str(user.role)


def _is_admin(user: User | None) -> bool:
    return _role_value(user) == UserRole.admin.value


def _can_manage_course(course: Course, user: User | None) -> bool:
    if user is None or not user.is_active:
        return False
    return _is_admin(user) or (_role_value(user) == UserRole.instructor.value and course.instructor_id == user.id)


def _status_value(course: Course) -> str:
    return course.status.value if hasattr(course.status, "value") else str(course.status)


def _duration_label(seconds: int | None) -> str:
    total = int(seconds or 0)
    if total <= 0:
        return "Chưa đặt thời lượng"
    if total < 60:
        return f"{total} giây"
    hours, minutes = divmod((total + 59) // 60, 60)
    if hours and minutes:
        return f"{hours} giờ {minutes} phút"
    if hours:
        return f"{hours} giờ"
    return f"{minutes} phút"


def _eager_attr(obj: Any, attr: str) -> Any | None:
    """Trả về quan hệ ĐÃ eager-load, hoặc None nếu query chưa load quan hệ đó.

    Truy cập một quan hệ chưa load trong endpoint async sẽ kích hoạt lazy-load
    đồng bộ và ném `MissingGreenlet` (HTTP 500). Đọc qua helper này để endpoint
    chỉ dùng dữ liệu đã có trong identity map thay vì làm hỏng cả phản hồi.
    """
    try:
        if attr in sa_inspect(obj).unloaded:
            return None
    except Exception:
        return None
    return getattr(obj, attr, None)


def _format_course_dict(
    course: Course,
    student_progress: float | None = None,
    total_students: int = 0,
    is_enrolled: bool = False,
    rating_average: float | None = None,
    rating_count: int = 0,
    lesson_totals: tuple[int, int] | None = None,
) -> dict[str, Any]:
    """Helper to convert Course model to frontend-friendly dict with live calculated fields."""
    if lesson_totals is None:
        lesson_totals = (len(course.lessons), sum(l.duration or 0 for l in course.lessons))
    actual_lessons_count, actual_duration = lesson_totals
    status_value = _status_value(course)
    cat_rel = _eager_attr(course, "learning_category")
    lvl_rel = _eager_attr(course, "education_level_rel")
    cat_name = cat_rel.name if cat_rel is not None else (course.category or "Chưa phân loại")
    lvl_name = lvl_rel.name if lvl_rel is not None else None
    return {
        "id": str(course.id),
        "title": course.title,
        "slug": course.slug,
        "description": course.description or "",
        "shortDescription": (course.description[:120] + "...") if course.description and len(course.description) > 120 else (course.description or ""),
        "thumbnail": course.thumbnail or "",
        "requiresApproval": course.needs_approval,
        "fixedAdmission": bool(course.price),
        "currency": "VND",
        "level": course.level or "intermediate",
        "categoryId": course.category_id,
        "categoryName": cat_name,
        "educationLevelId": course.education_level_id,
        "educationLevelName": lvl_name,
        "educationLevel": {"id": lvl_rel.id, "code": lvl_rel.code, "name": lvl_rel.name} if lvl_rel else None,
        "gradeLabel": course.grade_label,
        "proficiencyLevel": course.proficiency_level,
        "targetAudience": course.target_audience,
        "language": course.language or "vi",
        "status": status_value,
        "isPublished": status_value == CourseStatus.published.value,
        "isInternal": course.is_internal,
        "duration": actual_duration,
        "durationText": _duration_label(actual_duration),
        "totalLessons": actual_lessons_count,
        "totalStudents": total_students,
        "studentsCount": total_students,
        # Điểm sao lấy từ bảng course_reviews; None khi chưa có lượt đánh giá nào.
        "rating": round(float(rating_average), 1) if rating_count and rating_average else None,
        "totalReviews": int(rating_count or 0),
        "instructor": {
            "id": str(course.instructor_id),
            "fullName": course.instructor.name if course.instructor else "Chưa cập nhật",
            "avatarUrl": course.instructor.avatar_url if course.instructor and course.instructor.is_active else None,
        },
        "category": {
            "id": cat_rel.id if cat_rel else course.category_id,
            "name": cat_name,
            "slug": cat_rel.slug if cat_rel else slugify(cat_name) or "chua-phan-loai",
        },
        # Mục tiêu/chuẩn đầu ra và yêu cầu tiên quyết (dữ liệu giảng viên nhập).
        "outcomes": list(course.outcomes or []),
        "prerequisites": list(course.prerequisites or []),
        "isEnrolled": is_enrolled or student_progress is not None,
        "progress": student_progress if student_progress is not None else 0,
    }


def _matches_category(category_id: int):
    """Include courses assigned to a child of the selected subject area."""
    children = select(LearningCategory.id).where(LearningCategory.parent_id == category_id)
    return or_(Course.category_id == category_id, Course.category_id.in_(children))


def _matches_keyword(keyword: str):
    return or_(
        matches_text(Course.title, keyword),
        matches_text(Course.description, keyword),
        Course.instructor.has(matches_text(User.name, keyword)),
        Course.learning_category.has(matches_text(LearningCategory.name, keyword)),
        matches_text(Course.category, keyword) & Course.category_id.is_(None),
    )


@router.get("")
async def list_courses(
    skip: int = Query(0, ge=0),
    page: int = Query(1, ge=1),
    limit: int = Query(12, ge=1, le=100),
    status: str | None = None,
    category: str | None = None,
    category_id: int | None = None,
    instructor_id: Annotated[int | None, Query(gt=0, le=2147483647)] = None,
    education_level_id: int | None = None,
    target_audience: str | None = None,
    level: str | None = None,
    sortBy: str | None = None,
    ready: bool = False,
    search: str | None = None,
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """List published courses with pagination and multi-domain / multi-level filters."""
    if status and status != CourseStatus.published.value and not _is_admin(current_user):
        raise HTTPException(
            status_code=403,
            detail="Chỉ quản trị viên được xem khóa học chưa xuất bản.",
        )

    search = (search or "").strip()
    # Preserve literal dashes and separators in user input, including the search term.
    filters = json.dumps([
        status or "published", category, category_id, education_level_id, instructor_id,
        target_audience, level, sortBy, search, page, skip, limit, ready,
    ])
    cache_key = "courses:list:v4:" + hashlib.sha256(filters.encode()).hexdigest()
    cached = await cache_get_json(cache_key)
    if cached is not None:
        return cached

    conditions = [Course.is_internal.is_(False)]
    if instructor_id is not None:
        conditions.append(Course.instructor_id == instructor_id)
    if ready:
        conditions.append(select(Lesson.id).where(Lesson.course_id == Course.id).exists())
    if status:
        conditions.append(Course.status == status)
    else:
        conditions.append(Course.status == CourseStatus.published)

    if category_id:
        conditions.append(_matches_category(category_id))
    elif category and category != "All":
        conditions.append(or_(
            Course.learning_category.has(LearningCategory.name.icontains(category, autoescape=True)),
            Course.category_id.is_(None) & Course.category.icontains(category, autoescape=True),
        ))

    if education_level_id:
        conditions.append(Course.education_level_id == education_level_id)

    if target_audience and target_audience != "All":
        # Legacy and imported labels use both "1 - 2" and "1–2".
        normalized = func.replace(func.replace(Course.target_audience, "–", "-"), " ", "")
        term = target_audience.replace("–", "-").replace(" ", "")
        conditions.append(normalized.icontains(term, autoescape=True))

    if level and level != "All":
        conditions.append(Course.level == level)

    if search:
        conditions.append(_matches_keyword(search))

    stmt = (
        select(Course)
        .options(
            selectinload(Course.instructor),
            selectinload(Course.lessons).load_only(Lesson.id, Lesson.duration),
            selectinload(Course.learning_category),
            selectinload(Course.education_level_rel),
        )
        .where(*conditions)
    )

    # Count total with the SAME filters applied above
    count_stmt = select(func.count(Course.id)).where(*conditions)
    total_result = await db.execute(count_stmt)
    total = total_result.scalar() or 0

    # Pagination calculation
    offset = skip if page == 1 else (page - 1) * limit

    # Order by sortBy parameter
    if sortBy == "newest":
        stmt = stmt.order_by(Course.created_at.desc(), Course.id.desc())
    elif sortBy == "rating":
        # Khóa chưa có đánh giá xếp sau, không bị loại khỏi danh sách.
        rating_subquery = (
            select(
                CourseReview.course_id.label("course_id"),
                func.avg(CourseReview.rating).label("avg_rating"),
            )
            .group_by(CourseReview.course_id)
            .subquery()
        )
        stmt = (
            stmt.outerjoin(rating_subquery, rating_subquery.c.course_id == Course.id)
            .order_by(func.coalesce(rating_subquery.c.avg_rating, 0).desc(), Course.id.asc())
        )
    elif sortBy == "popularity":
        popularity = (
            select(Enrollment.course_id, func.count(func.distinct(Enrollment.user_id)).label("students"))
            .group_by(Enrollment.course_id)
            .subquery()
        )
        stmt = stmt.outerjoin(popularity, popularity.c.course_id == Course.id).order_by(
            func.coalesce(popularity.c.students, 0).desc(), Course.id.asc()
        )
    else:
        stmt = stmt.order_by(Course.id.asc())

    stmt = stmt.offset(offset).limit(limit)

    result = await db.execute(stmt)
    courses = result.scalars().all()

    counts = await student_counts_by_course(db, [c.id for c in courses])
    rating_stats = await rating_stats_by_course(db, [c.id for c in courses])
    formatted = [
        _format_course_dict(
            c,
            total_students=counts.get(c.id, 0),
            rating_average=rating_stats.get(c.id, (None, 0))[0],
            rating_count=rating_stats.get(c.id, (None, 0))[1],
        )
        for c in courses
    ]

    payload = {
        "success": True,
        "data": formatted,
        "total": total if total > 0 else len(formatted),
        "page": page,
        "limit": limit,
        "totalPages": max(1, math.ceil(total / limit)) if total > 0 else 1,
    }
    await cache_set_json(cache_key, payload, ttl=60)
    return payload


@router.get("/membership")
async def catalog_membership(ids: list[int] = Query(min_length=1, max_length=50),
                             user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    """Private badges for the current catalog page, separate from its shared cache."""
    if user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên có trạng thái ghi danh.")
    query = (select(Course.id, Enrollment.id, EnrollmentRequest.state)
             .outerjoin(Enrollment, (Enrollment.course_id == Course.id) & (Enrollment.user_id == user.id))
             .outerjoin(EnrollmentRequest, (EnrollmentRequest.course_id == Course.id)
                        & (EnrollmentRequest.user_id == user.id) & (Course.approval_required | (Course.price > 0)))
             .where(Course.id.in_(ids), Course.status == CourseStatus.published, Course.is_internal.is_(False)))
    return {"data": {str(cid): "enrolled" if enrollment_id else "pending"
                     for cid, enrollment_id, state in await db.execute(query)
                     if enrollment_id or state == "pending"}}


@router.get("/enrolled")
async def get_enrolled_courses(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Return enrolled courses with actual progress for the current authenticated user only."""
    from sqlalchemy import case
    from app.models.course_section import CourseSection
    from app.models.progress import Progress
    from app.models.enrollment import Enrollment

    user_id = current_user.id
    rows = (await db.execute(
        select(Course, Enrollment.enrolled_at)
        .join(Enrollment, (Enrollment.course_id == Course.id) & (Enrollment.user_id == user_id))
        .options(joinedload(Course.instructor).load_only(User.name, User.avatar_url, User.is_active),
                 joinedload(Course.learning_category), joinedload(Course.education_level_rel))
        .where(Course.status == CourseStatus.published).order_by(Course.id)
    )).all()
    if not rows:
        return {"success": True, "data": []}
    course_ids = [course.id for course, _ in rows]
    # Avoid transferring every transcript, lesson body and historic progress record.
    touched = Progress.is_completed | (Progress.last_position > 0) | (Progress.percent_complete > 0)
    # Use the curriculum order and the same required-first rule as /progress.
    # Rank in SQL so only one resume row per enrollment crosses the DB boundary.
    order = (CourseSection.order_index.asc().nulls_last(), CourseSection.id.asc().nulls_last(),
             Lesson.order_index, Lesson.id)
    priority = case((Progress.is_completed.is_(True), 2), (Lesson.is_required.is_(True), 0), else_=1)
    accessed = case((touched, Progress.updated_at))
    window = {"partition_by": Lesson.course_id}
    ranked = (
        select(Lesson.course_id, Lesson.id, Lesson.title, Lesson.duration, Lesson.is_required,
               CourseSection.title.label("section"), Progress.last_position, Progress.is_completed,
               accessed.label("accessed"), func.max(accessed).over(**window).label("last_access"),
               func.count().over(**window).label("lesson_count"),
               func.sum(Lesson.duration).over(**window).label("seconds"),
               func.row_number().over(**window, order_by=order).label("number"),
               func.row_number().over(**window, order_by=(
                   priority, accessed.desc().nulls_last(), case((touched, Progress.id)).desc().nulls_last(), *order,
               )).label("rank"))
        .outerjoin(CourseSection, CourseSection.id == Lesson.section_id)
        .outerjoin(Progress, (Progress.lesson_id == Lesson.id) & (Progress.user_id == user_id))
        .where(Lesson.course_id.in_(course_ids)).subquery()
    )
    by_course = {row.course_id: row for row in await db.execute(select(ranked).where(ranked.c.rank == 1))}
    student_counts = await student_counts_by_course(db, course_ids)
    rating_stats = await rating_stats_by_course(db, course_ids)
    decisions = await outcomes(db, user_id, course_ids)
    enrollments = []
    for c, enrolled_at in rows:
        point = by_course.get(c.id)
        n, duration = (point.lesson_count, point.seconds or 0) if point else (0, 0)
        last_accessed = point.last_access if point else None
        resume = {
            "id": str(point.id), "title": point.title, "number": point.number,
            "section": point.section, "duration": point.duration, "required": point.is_required,
            "position": point.last_position or 0, "completed": bool(point.is_completed),
            "accessedAt": point.accessed.isoformat() if point.accessed else None,
        } if point else None
        decision = decisions.get(c.id, {})
        total_l = decision.get("totalLessons", 0)
        completed_count = decision.get("completedLessons", 0)
        pct = round((completed_count / total_l * 100), 1) if total_l > 0 else 0

        enrollments.append({
            "id": f"enroll-{c.id}-{user_id}",
            "userId": str(user_id),
            "courseId": str(c.id),
            "course": _format_course_dict(
                c,
                student_progress=pct,
                lesson_totals=(n, duration),
                total_students=student_counts.get(c.id, 0),
                is_enrolled=True,
                rating_average=rating_stats.get(c.id, (None, 0))[0],
                rating_count=rating_stats.get(c.id, (None, 0))[1],
            ),
            "progress": pct,
            "completedLessons": completed_count,
            "totalLessons": total_l,
            "resumeLesson": resume,
            "lastAccessedAt": last_accessed.isoformat() if last_accessed else None,
            "outcome": decision,
            "learningStatus": "completed" if decision.get("isComplete") else "in_progress" if last_accessed else "not_started",
            "enrolledAt": enrolled_at.isoformat() if enrolled_at else (c.created_at.isoformat() if c.created_at else None),
        })

    return {
        "success": True,
        "data": enrollments,
    }


@router.get("/search")
async def search_courses(
    q: str = Query("", min_length=1),
    db: AsyncSession = Depends(get_db),
):
    """Search courses by query keyword."""
    keyword = q.strip()
    if not keyword:
        return {"success": True, "data": []}
    stmt = (
        select(Course)
        .options(
            selectinload(Course.instructor),
            selectinload(Course.lessons).load_only(Lesson.id, Lesson.duration),
            selectinload(Course.learning_category),
            selectinload(Course.education_level_rel),
        )
        .where(Course.status == CourseStatus.published, Course.is_internal.is_(False))
        .where(_matches_keyword(keyword))
        .order_by(Course.id.asc())
        .limit(10)
    )
    result = await db.execute(stmt)
    courses = result.scalars().all()
    counts = await student_counts_by_course(db, [c.id for c in courses])
    rating_stats = await rating_stats_by_course(db, [c.id for c in courses])
    return {
        "success": True,
        "data": [
            _format_course_dict(
                c,
                total_students=counts.get(c.id, 0),
                rating_average=rating_stats.get(c.id, (None, 0))[0],
                rating_count=rating_stats.get(c.id, (None, 0))[1],
            )
            for c in courses
        ],
    }


async def _can_view_answer_key(db: AsyncSession, course: Course, user: User | None) -> bool:
    """Chỉ người quản lý khóa học (giảng viên chủ khóa/admin) mới được thấy đáp
    án đúng ngay trong API chi tiết khóa học. Học viên phải nộp bài qua endpoint
    chấm điểm (/api/v1/quizzes/{id}/submit) để tránh lộ đáp án qua DevTools."""
    return _can_manage_course(course, user)


@router.get("/categories")
async def list_course_categories(
    status: str = Query("published"),
    db: AsyncSession = Depends(get_db),
):
    """Danh mục thực tế đang được dùng trong DB (kèm số lượng khóa học).

    Dùng cho datalist gợi ý ở trang tạo khóa học thay vì hardcode danh sách
    ở frontend. Giảng viên vẫn có thể nhập danh mục mới.

    Dữ liệu công khai, ít thay đổi -> cache ngắn (60s) và xoá khi có thao tác ghi.
    """
    cache_key = f"courses:categories:{status}"
    cached = await cache_get_json(cache_key)
    if cached is not None:
        return cached

    total = func.count(Course.id)
    conditions = [Course.category.isnot(None), Course.category != "", Course.is_internal.is_(False)]
    if status != "all":
        conditions.append(Course.status == status)
    result = await db.execute(
        select(Course.category, total)
        .where(*conditions)
        .group_by(Course.category)
        .order_by(total.desc(), Course.category.asc())
    )
    payload = {
        "success": True,
        "data": [
            {"name": name, "slug": slugify(name) or f"danh-muc-{index}", "count": count}
            for index, (name, count) in enumerate(result.all(), start=1)
        ],
    }
    await cache_set_json(cache_key, payload, ttl=60)
    return payload


@router.get("/slug/{slug}")
async def get_course_by_slug_route(
    slug: str,
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a course by its SEO slug."""
    result = await db.execute(select(Course.id).where(Course.slug == slug))
    course_id = result.scalar_one_or_none()
    if course_id is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Khóa học không tồn tại")
    return await get_course(course_id, current_user=current_user, db=db)


@router.get("/id/{course_id}")
async def get_course_by_id_route(
    course_id: int,
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single course by ID route."""
    return await get_course(course_id, current_user=current_user, db=db)


@router.get("/{course_id}")
async def get_course(
    course_id: int,
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single course with its lessons and instructor."""
    # Keep one row per course. Scalar aggregates avoid extra round trips and
    # joining two collections would duplicate large transcripts per question.
    student_count = select(func.count(func.distinct(Enrollment.user_id))).where(
        Enrollment.course_id == Course.id
    ).scalar_subquery()
    enrolled = select(Enrollment.id).where(
        Enrollment.course_id == Course.id,
        Enrollment.user_id == (current_user.id if current_user else None),
    ).exists()
    ratings = select(
        func.avg(CourseReview.rating).label("average"),
        func.count(CourseReview.id).label("total"),
    ).where(CourseReview.course_id == course_id).subquery()
    stmt = (
        select(Course, student_count, enrolled, ratings.c.average, ratings.c.total, AcademicProfile.is_public)
        .select_from(Course)
        .outerjoin(AcademicProfile, AcademicProfile.user_id == Course.instructor_id)
        .join(ratings, true())
        .options(
            selectinload(Course.lessons),
            joinedload(Course.instructor),
            selectinload(Course.quizzes).joinedload(Quiz.questions),
            joinedload(Course.learning_category),
            joinedload(Course.education_level_rel),
        )
        .where(Course.id == course_id)
    )
    row = (await db.execute(stmt)).one_or_none()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Khóa học không tồn tại")
    course, total_students, is_member, average, total_reviews, public_profile = row
    has_access = _can_manage_course(course, current_user) or (
        _role_value(current_user) == UserRole.student.value and is_member
    )
    if course.is_internal and not has_access:
        raise HTTPException(status_code=404, detail="Khóa học không tồn tại")
    # Bản nháp/lưu trữ không được lộ cho học viên hoặc khách: coi như không tồn tại.
    if course.status != CourseStatus.published and not _can_manage_course(course, current_user):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Khóa học không tồn tại")

    include_answers = await _can_view_answer_key(db, course, current_user)

    data = _format_course_dict(
        course,
        total_students=total_students,
        rating_average=float(average) if average is not None else None,
        rating_count=total_reviews,
    )
    from app.core.config import settings
    request = await db.get(EnrollmentRequest, (course.id, current_user.id)) if current_user and course.needs_approval else None
    prerequisite = await db.get(Course, course.prerequisite_id) if course.prerequisite_id else None
    data["admission"] = {
        "approval": course.needs_approval,
        "state": request.state if request else None, "requestedAt": request.requested_at if request else None,
        "deadline": course.enrollment_deadline,
        "limit": course.enrollment_limit,
        "prerequisite": {"id": prerequisite.id, "title": prerequisite.title} if prerequisite and not prerequisite.is_internal and prerequisite.status == CourseStatus.published else None,
    }
    data["courseReviewRequired"] = settings.REQUIRE_COURSE_REVIEW
    if _can_manage_course(course, current_user):
        data["reviewNote"] = course.review_note
    data["isEnrolled"] = bool(has_access and _role_value(current_user) == UserRole.student.value)
    data["canAccessLessons"] = has_access
    from app.services.object_storage import resolve_media_url
    from app.api.v1.lessons import _youtube_video_id
    from app.services.video_segments import lesson_captions
    from urllib.parse import urlparse

    sections = await curriculum_sections(db, course.id)
    section_positions = {section.id: index for index, section in enumerate(sections)}
    curriculum_lessons = sorted(course.lessons, key=lambda lesson: (
        section_positions.get(lesson.section_id, len(sections)), lesson.order_index, lesson.id,
    ))
    data["sections"] = [{"id": section.id, "title": section.title} for section in sections]
    lessons_payload = []
    for lesson in curriculum_lessons:
        # Chỉ video YouTube ở bài đầu được dùng làm bản xem trước.
        preview_id = None
        if not course.is_internal and lesson.order_index == 1 and lesson.source_type == "youtube":
            try:
                parsed = urlparse(lesson.video_url or "")
                if parsed.scheme == "https" and parsed.hostname in {"www.youtube.com", "youtube.com", "youtu.be", "m.youtube.com"}:
                    preview_id = _youtube_video_id(lesson.video_url)
            except ValueError:
                pass
        is_preview = preview_id is not None
        unlocked = has_access or is_preview
        resolved_video_url = (await resolve_media_url(lesson.video_url) or "") if unlocked else ""
        transcript, origin = lesson_captions(lesson) if has_access else ("", "none")
        lessons_payload.append(
            {
                "id": str(lesson.id),
                "title": lesson.title,
                "description": (lesson.description or "") if has_access else "",
                # `duration` luôn là số giây để mọi client tính toán thống nhất;
                # nhãn hiển thị nằm ở `durationText`.
                "duration": lesson.duration or 0,
                "duration_seconds": lesson.duration or 0,
                "durationText": _duration_label(lesson.duration),
                "videoUrl": resolved_video_url,
                "video_url": resolved_video_url,
                "transcript": transcript,
                "captionSource": origin,
                **({"editorTranscript": lesson.transcript} if has_access and _can_manage_course(course, current_user) else {}),
                "resources_url": (lesson.resources_url or "") if has_access else "",
                "order": lesson.order_index,
                "section_id": lesson.section_id,
                "isFree": is_preview,
                "required": lesson.is_required,
                "youtubeVideoId": (preview_id or lesson.youtube_video_id) if unlocked else None,
                "subtitleStatus": lesson.subtitle_status or "none",
                "subtitleLanguage": lesson.subtitle_language,
            }
        )
    data["lessons"] = lessons_payload
    data["quizCount"] = len(course.quizzes)
    if course.instructor and course.instructor.is_active and course.instructor.role == UserRole.instructor:
        data["instructor"]["publicProfile"] = bool(public_profile)
    data["quizzes"] = [
        {
            "id": str(quiz.id),
            "lesson_id": str(quiz.lesson_id) if quiz.lesson_id is not None else None,
            "title": quiz.title,
            "description": quiz.description,
            "question_count": len(quiz.questions), "is_required": quiz.is_required,
            "max_attempts": quiz.max_attempts, "shuffle": quiz.shuffle, "pass_score": quiz.pass_score,
            "opens_at": quiz.opens_at,
            "closes_at": quiz.closes_at,
            "questions": [
                {
                    "id": str(q.id),
                    "question_text": q.question_text,
                    "options": q.options, "kind": q.kind,
                    "correct_answer": q.correct_answer if include_answers else None,
                    "correct": q.correct_answer if include_answers else None,
                    "explanation": q.explanation if include_answers else None,
                    "order_index": q.order_index,
                }
                for q in quiz.questions if include_answers
            ],
        }
        for quiz in (course.quizzes or []) if has_access
    ]
    return {
        "success": True,
        "data": data,
    }


@router.post("/{course_id}/enroll")
async def enroll_course(
    course_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Enroll into a course, create Enrollment record and initialize progress for first lesson."""
    if _role_value(current_user) != UserRole.student.value:
        raise HTTPException(status_code=403, detail="Chỉ học viên có thể ghi danh khóa học.")
    from app.models.enrollment import Enrollment
    from app.models.progress import Progress
    from sqlalchemy.dialects.postgresql import insert
    from app.services.enrollment_service import ensure_enrollment

    user_id = current_user.id
    course = await db.get(Course, course_id, with_for_update=True)
    if not course or course.is_internal or course.status != CourseStatus.published:
        raise HTTPException(404, "Khóa học không mở ghi danh công khai.")
    existing = await db.scalar(select(Enrollment.id).where(
        Enrollment.user_id == user_id, Enrollment.course_id == course_id))
    if existing:
        return {"success": True, "data": {"courseId": str(course_id), "status": "enrolled"}}
    if course.needs_approval:
        from app.api.v1.notifications import notify
        await check_admission(db, user_id, course)
        request = await db.get(EnrollmentRequest, (course.id, user_id))
        if not request or request.state != "pending":
            request = request or EnrollmentRequest(course_id=course.id, user_id=user_id)
            request.state = "pending"
            request.requested_at = datetime.now(timezone.utc)
            request.reviewed_at = request.reviewer_id = None
            db.add(request)
            notify(db, course.instructor_id, f"Yêu cầu ghi danh mới · {course.title}", f"/courses/{course.id}/manage#rules")
        return {"success": True, "data": {"status": "pending", "courseId": str(course_id), "requestedAt": request.requested_at}}
    # Tạo enrollment record (idempotent)
    await ensure_enrollment(db, user_id, course_id)

    first_lesson_res = await db.execute(
        ordered_lessons(course_id, Lesson).limit(1)
    )
    first_lesson = first_lesson_res.scalar_one_or_none()
    if first_lesson:
        await db.execute(
            insert(Progress)
            .values(user_id=user_id, lesson_id=first_lesson.id, percent_complete=0.0,
                    is_completed=False, last_position=0)
            .on_conflict_do_nothing(index_elements=[Progress.user_id, Progress.lesson_id])
        )

    return {
        "success": True,
        "message": "Đăng ký khóa học thành công",
        "data": {"courseId": str(course_id), "status": "enrolled"},
    }


@router.get("/{course_id}/progress")
async def get_course_progress(
    course_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Get actual user progress for a course from database for current user."""
    from app.models.progress import Progress
    from app.services.enrollment_service import require_course_access

    await require_course_access(db, current_user, course_id)

    # Keep lessons with no progress, and never join another learner's records.
    stmt = ordered_lessons(course_id, Lesson.id, Lesson.is_required, Progress).outerjoin(
        Progress, (Progress.lesson_id == Lesson.id) & (Progress.user_id == current_user.id)
    )
    lessons = (await db.execute(stmt)).all()
    progress_records = [row[2] for row in lessons if row[2] is not None]

    completed_ids = [str(p.lesson_id) for p in progress_records if p.is_completed]
    required = {str(l.id) for l in lessons if l.is_required}
    total = len(required)
    pct = round((len(required.intersection(completed_ids)) / total * 100), 1) if total > 0 else 0
    active = [p for p in progress_records if p.is_completed or p.percent_complete or p.last_position]
    active.sort(key=lambda p: (p.updated_at, p.id), reverse=True)
    done = set(completed_ids)
    remaining = [str(l.id) for l in lessons if str(l.id) not in done]
    last_lesson = str(active[0].lesson_id) if active else None
    # A mandatory lesson takes priority over an optional video opened more recently.
    mandatory = [lid for lid in remaining if lid in required]
    candidates = set(mandatory or remaining)
    resume = next((str(p.lesson_id) for p in active if str(p.lesson_id) in candidates), None)
    if not resume:
        resume = (mandatory or remaining or [last_lesson])[0]

    return {
        "success": True,
        "data": {
            "courseId": str(course_id),
            "completedLessons": completed_ids,
            "totalLessons": total,
            "percentage": pct,
            "lastLessonId": last_lesson or resume,
            "resumeLessonId": resume,
            "percentages": {str(p.lesson_id): p.percent_complete for p in active},
            "positions": {str(record.lesson_id): record.last_position for record in progress_records if not record.is_completed},
        },
    }


@router.post("/{course_id}/lessons/{lesson_id}/complete")
async def mark_lesson_complete(
    course_id: int,
    lesson_id: int,
    current_user: User = Depends(get_current_active_user),
    payload: dict[str, Any] | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Record the student's explicit acknowledgement for an enrolled lesson."""
    from app.services.enrollment_service import require_course_access

    payload = payload or {}
    user_id = current_user.id
    if _role_value(current_user) != UserRole.student.value:
        raise HTTPException(status_code=403, detail="Chỉ học viên có thể lưu tiến độ học tập.")
    watched_seconds = payload.get("watchedSeconds", 0)
    if type(watched_seconds) is not int or not 0 <= watched_seconds <= 2_147_483_647:
        raise HTTPException(status_code=422, detail="Thời lượng đã xem không hợp lệ.")

    # Bắt buộc người dùng phải đã ghi danh khóa học (hoặc là giảng viên chủ khóa/admin)
    # để không cho phép gọi trực tiếp API complete nhằm vượt tường thu phí (paywall bypass).
    await require_course_access(db, current_user, course_id)

    # Bài học phải thực sự thuộc khóa học trong URL.
    lesson_check = await db.execute(
        select(Lesson.id).where(Lesson.id == lesson_id, Lesson.course_id == course_id)
    )
    if lesson_check.scalar_one_or_none() is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bài học không tồn tại trong khóa học này",
        )

    from app.services.progress_service import ProgressService
    record = await ProgressService.save(db, user_id, lesson_id, 100, watched_seconds or None)

    return {
        "success": True,
        "message": "Đã lưu tiến độ bài học vào cơ sở dữ liệu",
        "data": {
            "lessonId": str(lesson_id),
            "isCompleted": True,
            "percentComplete": record.percent_complete,
        },
    }


@router.post("", response_model=CourseResponse, status_code=status.HTTP_201_CREATED)
async def create_course(
    payload: CourseCreate,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
) -> Course:
    """Instructors author their courses. Platform accounts only moderate."""
    if current_user.role != UserRole.instructor:
        raise HTTPException(403, "Chỉ giảng viên được tự tạo khóa học. Quản trị viên có thể giao đề cương đã duyệt cho giảng viên.")
    course = await CourseService.create(db, payload, instructor_id=current_user.id)
    await db.commit()
    await invalidate_course_caches()
    return course


@router.put("/{course_id}", response_model=CourseResponse)
async def update_course(
    course_id: int,
    payload: CourseUpdate,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
) -> Course:
    """Update a course. Instructors can only update their own courses."""
    course = await CourseService.update(db, course_id, payload, current_user)
    await db.commit()
    await invalidate_course_caches()
    return course


@router.delete("/{course_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def delete_course(
    course_id: int,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Soft-delete (archive) a course."""
    await CourseService.delete(db, course_id, current_user)
    await db.commit()
    await invalidate_course_caches()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{course_id}/publication")
async def publication_check(
    course_id: int, response: Response,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
):
    from app.api.v1.documents import material_status
    from app.core.config import settings

    course = await CourseService._get_or_404(db, course_id)
    CourseService._check_ownership(course, current_user)
    response.headers["Cache-Control"] = "private, no-store"
    return {
        "status": course.status.value,
        "reviewRequired": settings.REQUIRE_COURSE_REVIEW,
        "reviewNote": course.review_note,
        "revision": course.updated_at.isoformat(),
        "issues": CourseService.publication_issues(course),
        "materials": {
            str(lesson.id): [material_status(m) for m in lesson.materials]
            for lesson in course.lessons
        },
    }


@router.patch("/{course_id}/restore-draft")
async def restore_draft(
    course_id: int,
    expected_revision: datetime,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
):
    await CourseService.change_status(
        db, course_id, CourseStatus.draft, current_user,
        expected_status=CourseStatus.archived, expected_revision=expected_revision,
    )
    await db.commit()
    await invalidate_course_caches()
    return {"status": "draft"}


@router.patch("/{course_id}/withdraw-review")
async def withdraw_review(
    course_id: int,
    expected_revision: datetime,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
):
    if current_user.role != UserRole.instructor:
        raise HTTPException(403, "Chỉ giảng viên phụ trách mới được rút yêu cầu duyệt.")
    await CourseService.change_status(
        db, course_id, CourseStatus.draft, current_user,
        expected_status=CourseStatus.in_review, expected_revision=expected_revision,
    )
    await db.commit()
    await invalidate_course_caches()
    return {"status": "draft"}


@router.patch("/{course_id}/publish", response_model=CourseResponse)
async def publish_course(
    course_id: int,
    expected_revision: datetime | None = None,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
) -> Course:
    """Publish a draft course."""
    course = await CourseService.change_status(
        db, course_id, CourseStatus.published, current_user, expected_revision=expected_revision,
    )
    await db.commit()
    await invalidate_course_caches()
    return course
