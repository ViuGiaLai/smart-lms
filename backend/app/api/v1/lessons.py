from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException, status, Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, text

from app.core.cache import invalidate_course_caches
from app.core.database import get_db
from app.core.security import get_current_active_user, require_instructor
from app.models.course import Course, CourseStatus
from app.models.lesson import Lesson
from app.services.lesson_order import ordered_lessons
from app.models.lesson_material import LessonMaterial
from app.models.progress import Progress
from app.models.quiz import Quiz
from pydantic import BaseModel, ConfigDict, Field
from app.services.answer_feedback import explain_answer
from app.models.user import User, UserRole
from app.schemas.course import LessonCreate, LessonUpdate, LessonResponse
from app.services.lesson_review import refresh_review_context, review_status
from app.services.course_service import has_lesson_content
from app.services.enrollment_service import require_course_access
from app.services.object_storage import resolve_media_url

router = APIRouter(prefix="/courses/{course_id}/lessons")

_YOUTUBE_ID_RE = re.compile(
    r"(?:youtu\.be/|youtube\.com/(?:watch\?(?:.*&)?v=|embed/|v/))([A-Za-z0-9_-]{11})"
)


def _youtube_video_id(url: str | None) -> str | None:
    match = _YOUTUBE_ID_RE.search((url or "").strip())
    return match.group(1) if match else None


async def _get_course_or_404(course_id: int, db: AsyncSession) -> Course:
    result = await db.execute(select(Course).where(Course.id == course_id).with_for_update())
    course = result.scalar_one_or_none()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")
    if course.status == CourseStatus.in_review:
        raise HTTPException(status_code=409, detail="Khóa học đang được duyệt. Hãy rút yêu cầu trước khi sửa bài học.")
    return course


async def _get_lesson_or_404(lesson_id: int, course_id: int, db: AsyncSession) -> Lesson:
    result = await db.execute(
        select(Lesson).where(Lesson.id == lesson_id, Lesson.course_id == course_id)
    )
    lesson = result.scalar_one_or_none()
    if not lesson:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lesson not found")
    return lesson


async def _lesson_response(lesson: Lesson) -> LessonResponse:
    return LessonResponse.model_validate(lesson).model_copy(
        update={"video_url": await resolve_media_url(lesson.video_url)}
    )


@router.get("", response_model=list[LessonResponse])
async def list_lessons(
    course_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> list[LessonResponse]:
    """List all lessons for a course in curriculum order."""
    await require_course_access(db, current_user, course_id)
    result = await db.execute(
        ordered_lessons(course_id, Lesson)
    )
    return [await _lesson_response(lesson) for lesson in result.scalars()]


@router.get("/{lesson_id}", response_model=LessonResponse)
async def get_lesson(
    course_id: int,
    lesson_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> LessonResponse:
    await require_course_access(db, current_user, course_id)
    return await _lesson_response(await _get_lesson_or_404(lesson_id, course_id, db))


@router.post("", response_model=LessonResponse, status_code=status.HTTP_201_CREATED)
async def create_lesson(
    course_id: int,
    payload: LessonCreate,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
) -> Lesson:
    """Create a lesson inside a course (instructor/admin only)."""
    course = await _get_course_or_404(course_id, db)
    role_str = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
    if role_str != "admin" and course.instructor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not your course")

    if not payload.title.strip():
        raise HTTPException(422, "Hãy nhập tên bài học.")
    lesson = Lesson(course_id=course_id, **payload.model_dump())
    lesson.title = payload.title.strip()
    if course.status == CourseStatus.published and not has_lesson_content(lesson):
        raise HTTPException(422, "Hãy thêm nội dung bài đọc, liên kết hoặc phụ đề trước khi đưa bài vào khóa đã xuất bản.")
    lesson.youtube_video_id = _youtube_video_id(lesson.video_url)
    db.add(lesson)
    await db.flush()
    await db.refresh(lesson)
    await db.commit()
    await invalidate_course_caches()
    return lesson


@router.put("/{lesson_id}", response_model=LessonResponse)
async def update_lesson(
    course_id: int,
    lesson_id: int,
    payload: LessonUpdate,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
) -> LessonResponse:
    course = await _get_course_or_404(course_id, db)
    role_str = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
    if role_str != "admin" and course.instructor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not your course")

    lesson = await _get_lesson_or_404(lesson_id, course_id, db)
    if "title" in payload.model_fields_set:
        if not (payload.title or "").strip():
            raise HTTPException(422, "Hãy nhập tên bài học.")
        payload.title = payload.title.strip()
    if any(key in payload.model_fields_set and getattr(payload, key) is None for key in ("duration", "order_index")):
        raise HTTPException(422, "Thời lượng và thứ tự bài học phải là số.")
    previous_title = lesson.title
    previous_video_url = lesson.video_url
    previous_video_id = lesson.youtube_video_id or _youtube_video_id(lesson.video_url)
    previous_transcript = lesson.transcript
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(lesson, field, value)

    # Một bài học được sửa từ màn quản lý có thể vừa được gắn/đổi URL YouTube.
    # Đồng bộ metadata nguồn ở đây để các thao tác lấy phụ đề sau đó luôn biết
    # chính xác video nào, thay vì chỉ hoạt động với lesson tạo qua importer.
    if "video_url" in payload.model_fields_set:
        video_id = _youtube_video_id(lesson.video_url)
        lesson.youtube_video_id = video_id
        lesson.source_type = "youtube" if video_id else ("external" if lesson.video_url else "manual")
        if video_id != previous_video_id or (not video_id and lesson.video_url != previous_video_url):
            lesson.subtitle_status = "none"
            lesson.subtitle_language = None
            lesson.subtitle_srt = None
            lesson.subtitle_checksum = None
            lesson.subtitle_error = None
            # Preserve a replacement written in the same edit, never reuse old subtitles.
            if "transcript" not in payload.model_fields_set or lesson.transcript == previous_transcript:
                lesson.transcript = None
    if course.status == CourseStatus.published and not has_lesson_content(lesson):
        with db.no_autoflush:
            available = await db.scalar(select(LessonMaterial.id).where(
                LessonMaterial.lesson_id == lesson_id, LessonMaterial.status == "ready",
            ).limit(1))
        if not available:
            raise HTTPException(409, "Bài đang xuất bản cần có nội dung. Hãy thêm bài đọc hoặc học liệu trước khi xóa nội dung cũ.")
    await db.flush()
    if previous_title != lesson.title:
        await refresh_review_context(db, course_id, lesson_id)
    await db.refresh(lesson)
    await db.commit()
    await invalidate_course_caches()
    return await _lesson_response(lesson)


@router.delete("/{lesson_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def delete_lesson(
    course_id: int,
    lesson_id: int,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
) -> Response:
    course = await _get_course_or_404(course_id, db)
    role_str = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
    if role_str != "admin" and course.instructor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not your course")

    lesson = await _get_lesson_or_404(lesson_id, course_id, db)
    if course.status == CourseStatus.published and lesson.is_required:
        another_required = await db.scalar(select(Lesson.id).where(
            Lesson.course_id == course_id, Lesson.id != lesson_id, Lesson.is_required.is_(True),
        ).limit(1))
        if not another_required:
            raise HTTPException(409, "Đây là bài bắt buộc cuối cùng. Hãy chọn bài bắt buộc khác trong Điều kiện khóa học trước khi xóa.")
    for resource in (Progress, Quiz, LessonMaterial):
        if await db.scalar(select(resource.id).where(resource.lesson_id == lesson.id).limit(1)):
            raise HTTPException(409, "Bài học đã có tiến độ, đề kiểm tra hoặc học liệu. Hãy giữ bài học để bảo toàn dữ liệu.")
    await db.delete(lesson)
    await db.commit()
    await invalidate_course_caches()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{lesson_id}/summarize")
async def read_review(
    course_id: int, lesson_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    await require_course_access(db, current_user, course_id)
    await _get_lesson_or_404(lesson_id, course_id, db)
    return await review_status(db, lesson_id)


@router.post("/{lesson_id}/summarize")
async def summarize_lesson(
    course_id: int, lesson_id: int, retry: bool = False,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    await require_course_access(db, current_user, course_id)
    await _get_lesson_or_404(lesson_id, course_id, db)
    if retry:
        await db.execute(text("""
            UPDATE lesson_reviews SET state='queued',due_at=now()
            WHERE lesson_id=:id AND state='failed' AND due_at<=now()
        """), {"id": lesson_id})
    return await review_status(db, lesson_id, prepare=True)


class PracticeResponse(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    question: str = Field(min_length=1, max_length=2000)
    response: str = Field(min_length=1, max_length=2000)


@router.post("/{lesson_id}/practice")
async def practice_lesson(
    course_id: int, lesson_id: int, data: PracticeResponse,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    if current_user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên được luyện tập.")
    await require_course_access(db, current_user, course_id)
    await _get_lesson_or_404(lesson_id, course_id, db)
    review = await review_status(db, lesson_id)
    cards = (review["data"] or {}).get("flashcards", [])
    matches = [c for c in cards if c.get("question", "").strip() == data.question]
    if review["state"] != "ready" or len(matches) != 1 or not matches[0].get("answer"):
        raise HTTPException(409, "Bộ thẻ đã thay đổi. Hãy tải lại bài học.")
    return await explain_answer(db, current_user, matches[0], data.response)
