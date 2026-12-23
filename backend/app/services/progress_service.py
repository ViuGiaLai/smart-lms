from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.dialects.postgresql import insert

from app.models.lesson import Lesson
from app.models.progress import Progress
from app.models.user import User, UserRole
from app.schemas.progress import ProgressUpdate, CourseSummary
from app.services.enrollment_service import require_course_access


class ProgressService:
    """Business logic for tracking lesson progress."""

    @staticmethod
    async def upsert(
        db: AsyncSession,
        user_id: int,
        lesson_id: int,
        payload: ProgressUpdate,
    ) -> Progress:
        """Insert or update progress record for user/lesson pair."""
        # Verify lesson exists
        lesson_result = await db.execute(select(Lesson).where(Lesson.id == lesson_id))
        lesson = lesson_result.scalar_one_or_none()
        if not lesson:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lesson not found")

        user = await db.get(User, user_id)
        if not user:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
        if user.role != UserRole.student:
            raise HTTPException(status_code=403, detail="Chỉ học viên có thể lưu tiến độ học tập.")

        # Saving a playback position never completes the lesson. The completion
        # endpoint also checks the lesson against the course in the request.
        await require_course_access(db, user, lesson.course_id)

        return await ProgressService.save(db, user_id, lesson_id, min(payload.percent_complete, 99), payload.last_position)

    @staticmethod
    async def save(db: AsyncSession, user_id: int, lesson_id: int, percent: float, position: int | None) -> Progress:
        completed = percent >= 100
        statement = insert(Progress).values(
            user_id=user_id, lesson_id=lesson_id, percent_complete=percent, last_position=position or 0,
            is_completed=completed, completed_at=datetime.now(timezone.utc) if completed else None,
        )
        changes = {
            "percent_complete": func.greatest(Progress.percent_complete, statement.excluded.percent_complete),
            "is_completed": Progress.is_completed | statement.excluded.is_completed,
            "completed_at": func.coalesce(Progress.completed_at, statement.excluded.completed_at),
            "updated_at": func.now(),
        }
        if position is not None:
            changes["last_position"] = position
        return (await db.scalars(statement.on_conflict_do_update(
            index_elements=[Progress.user_id, Progress.lesson_id], set_=changes
        ).returning(Progress).execution_options(populate_existing=True))).one()

    @staticmethod
    async def course_summary(
        db: AsyncSession,
        user_id: int,
        course_id: int,
    ) -> CourseSummary:
        """Count only mandatory lessons, including those with no progress yet."""
        total, completed = (await db.execute(
            select(func.count(Lesson.id), func.count(Progress.id))
            .outerjoin(Progress, (Progress.lesson_id == Lesson.id) & (Progress.user_id == user_id)
                       & Progress.is_completed)
            .where(Lesson.course_id == course_id, Lesson.is_required)
        )).one()
        return CourseSummary(
            course_id=course_id, total_lessons=total, completed_lessons=completed,
            overall_percent=round(completed * 100 / total, 1) if total else 0.0,
        )
