from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_active_user
from app.models.course import Course, CourseStatus
from app.models.enrollment import Enrollment
from app.models.lesson import Lesson
from app.models.study_card import StudyCard
from app.models.user import User, UserRole

router = APIRouter(prefix="/student/cards", tags=["Study cards"])
Database = Annotated[AsyncSession, Depends(get_db)]
INTERVALS = (1, 3, 7, 14, 30, 60)


def require_student(user: User = Depends(get_current_active_user)):
    if user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên có thể sử dụng thẻ ôn tập.")
    return user


Student = Annotated[User, Depends(require_student)]


class CardInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    lessonId: int = Field(gt=0)
    question: str = Field(min_length=1, max_length=400)
    answer: str = Field(min_length=1, max_length=2000)


class Review(BaseModel):
    rating: Literal["again", "remember"]
    revision: int = Field(gt=0)


def lessons(user_id: int):
    return (select(Lesson.id).join(Course, Course.id == Lesson.course_id)
            .join(Enrollment, Enrollment.course_id == Course.id)
            .where(Course.status == CourseStatus.published, Enrollment.user_id == user_id))


def scope(user_id: int):
    return (StudyCard.user_id == user_id, StudyCard.lesson_id.in_(lessons(user_id)))


@router.post("", status_code=201)
async def create_card(data: CardInput, user: Student, db: Database):
    if not await db.scalar(lessons(user.id).where(Lesson.id == data.lessonId)):
        raise HTTPException(404, "Không tìm thấy bài học có quyền truy cập.")
    card_id = await db.scalar(insert(StudyCard).values(
        user_id=user.id, lesson_id=data.lessonId, question=data.question, answer=data.answer
    ).on_conflict_do_nothing(constraint="uq_card_question").returning(StudyCard.id))
    if card_id is None:
        raise HTTPException(409, "Câu hỏi này đã có trong bài học.")
    return {"id": card_id}


@router.get("")
async def list_cards(user: Student, db: Database, due: bool = True,
                     offset: int = Query(0, ge=0), limit: int = Query(10, ge=1, le=30)):
    now = datetime.now(timezone.utc)
    ready = StudyCard.due_at <= now
    total, count, first = (await db.execute(select(
        func.count(), func.count().filter(ready), func.min(StudyCard.due_at)
    ).select_from(StudyCard).where(*scope(user.id)))).one()
    query = (select(StudyCard, Lesson.title, Course.id, Course.title)
             .join(Lesson, Lesson.id == StudyCard.lesson_id).join(Course, Course.id == Lesson.course_id)
             .where(*scope(user.id)))
    if due:
        query = query.where(ready)
    rows = await db.execute(query.order_by(StudyCard.due_at, StudyCard.id).offset(offset).limit(limit))
    return {"total": total, "due": count, "next": first, "items": [
        {"id": card.id, "revision": card.revision, "lessonId": card.lesson_id,
         "courseId": course_id, "course": course, "lesson": lesson,
         "question": card.question, "answer": card.answer, "dueAt": card.due_at,
         "interval": INTERVALS[card.step]}
        for card, lesson, course_id, course in rows
    ]}


async def locked_card(db: AsyncSession, user_id: int, card_id: int):
    card = await db.scalar(select(StudyCard).where(
        StudyCard.id == card_id, *scope(user_id)).with_for_update().execution_options(populate_existing=True))
    if not card:
        raise HTTPException(404, "Không tìm thấy thẻ ôn tập.")
    return card


@router.post("/{card_id}/review")
async def review_card(card_id: int, data: Review, user: Student, db: Database):
    card = await locked_card(db, user.id, card_id)
    now = datetime.now(timezone.utc)
    if card.revision != data.revision or card.due_at > now:
        raise HTTPException(409, "Lịch ôn đã thay đổi. Hãy tải lại thẻ.")
    if data.rating == "again":
        card.step = 0
        card.due_at = now + timedelta(minutes=10)
    else:
        card.due_at = now + timedelta(days=INTERVALS[card.step])
        card.step = min(card.step + 1, len(INTERVALS) - 1)
    card.revision += 1
    return {"dueAt": card.due_at}


@router.delete("/{card_id}", status_code=204)
async def delete_card(card_id: int, user: Student, db: Database):
    await db.delete(await locked_card(db, user.id, card_id))
