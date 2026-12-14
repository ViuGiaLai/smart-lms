from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from typing import Annotated

from app.api.v1.curriculum import require_editor
from app.core.database import get_db
from app.core.security import require_instructor
from app.models.course import Course
from app.models.course_section import CourseSection
from app.models.learning_bank import BankQuestion, BankQuestionVersion
from app.models.user import User, UserRole
from app.schemas.quiz import QuizQuestionCreate

router = APIRouter(prefix="/question-bank", tags=["Question bank"])
Difficulty = Literal["easy", "medium", "hard"]
Bloom = Literal["remember", "understand", "apply", "analyze", "evaluate", "create"]
QuestionStatus = Literal["draft", "approved", "archived"]


class QuestionInput(BaseModel):
    course_id: int = Field(gt=0)
    section_id: int | None = Field(None, gt=0)
    difficulty: Difficulty
    bloom: Bloom
    status: QuestionStatus = "draft"
    shared: bool = False
    tags: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]] = Field(default_factory=list, max_length=10)
    source: Literal["manual", "ai"] = "manual"
    content: QuizQuestionCreate


def can_use(user: User):
    return True if user.role == UserRole.admin else or_(
        Course.instructor_id == user.id, and_(BankQuestion.shared, BankQuestion.status == "approved"))


def question_data(row, version, course):
    return {"id": row.id, "course_id": row.course_id, "course_title": course.title, "section_id": row.section_id,
            "difficulty": row.difficulty, "bloom": row.bloom, "status": row.status, "shared": row.shared,
            "tags": row.tags, "source": version.source, "version": version.version, "content": version.content}


@router.get("")
async def list_questions(
    course_id: int | None = Query(None, gt=0), section_id: int | None = Query(None, gt=0),
    difficulty: Difficulty | None = None, bloom: Bloom | None = None, status: QuestionStatus | None = None,
    before: int | None = Query(None, gt=0), user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db),
):
    stmt = select(BankQuestion, BankQuestionVersion, Course).join(Course, Course.id == BankQuestion.course_id).join(
        BankQuestionVersion, and_(BankQuestionVersion.question_id == BankQuestion.id,
                                  BankQuestionVersion.version == BankQuestion.version)).where(can_use(user))
    for column, value in ((BankQuestion.course_id, course_id), (BankQuestion.section_id, section_id),
                          (BankQuestion.difficulty, difficulty), (BankQuestion.bloom, bloom), (BankQuestion.status, status)):
        if value is not None:
            stmt = stmt.where(column == value)
    if before:
        stmt = stmt.where(BankQuestion.id < before)
    rows = (await db.execute(stmt.order_by(BankQuestion.id.desc()).limit(21))).all()
    return {"data": [{**question_data(row, version, course), "can_edit": user.role == UserRole.admin or course.instructor_id == user.id}
                     for row, version, course in rows[:20]], "nextBefore": rows[19][0].id if len(rows) > 20 else None}


async def save_question(payload: QuestionInput, user: User, db: AsyncSession, question_id: int | None = None):
    course = await require_editor(db, user, payload.course_id)
    if payload.section_id is not None:
        section = await db.get(CourseSection, payload.section_id)
        if section is None or section.course_id != course.id:
            raise HTTPException(422, "Chương học không thuộc khóa học.")
    fields = payload.model_dump(exclude={"source", "content"})
    if question_id is None:
        row = BankQuestion(**fields, version=1)
        db.add(row)
    else:
        row = await db.get(BankQuestion, question_id, with_for_update=True)
        if row is None or row.course_id != course.id:
            raise HTTPException(404, "Không tìm thấy câu hỏi thuộc khóa học.")
        for key, value in fields.items():
            setattr(row, key, value)
        row.version += 1
    await db.flush()
    version = BankQuestionVersion(question_id=row.id, version=row.version, content=payload.content.model_dump(), source=payload.source)
    db.add(version)
    return question_data(row, version, course)


@router.post("", status_code=201)
async def create_question(payload: QuestionInput, user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    return await save_question(payload, user, db)


@router.put("/{question_id}")
async def update_question(question_id: int, payload: QuestionInput, user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    return await save_question(payload, user, db, question_id)


@router.get("/{question_id}/versions")
async def question_versions(question_id: int, before: int | None = Query(None, gt=0),
                            user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    owner = await db.scalar(select(Course.instructor_id).join(BankQuestion).where(BankQuestion.id == question_id))
    if owner is None or (user.role != UserRole.admin and owner != user.id):
        raise HTTPException(404, "Không tìm thấy câu hỏi.")
    stmt = select(BankQuestionVersion).where(BankQuestionVersion.question_id == question_id)
    if before:
        stmt = stmt.where(BankQuestionVersion.version < before)
    rows = (await db.scalars(stmt.order_by(BankQuestionVersion.version.desc()).limit(21))).all()
    return {"data": [{"version": row.version, "content": row.content, "source": row.source} for row in rows[:20]],
            "nextBefore": rows[19].version if len(rows) > 20 else None}


async def quiz_snapshots(ids: list[int], user: User, db: AsyncSession):
    rows = (await db.execute(select(BankQuestion.id, BankQuestionVersion).join(
        Course, Course.id == BankQuestion.course_id).join(BankQuestionVersion, and_(
            BankQuestionVersion.question_id == BankQuestion.id, BankQuestionVersion.version == BankQuestion.version
        )).where(BankQuestion.id.in_(ids), BankQuestion.status == 'approved', can_use(user)))).all()
    versions = dict(rows)
    if len(versions) != len(ids):
        raise HTTPException(422, "Có câu hỏi chưa được duyệt, bị trùng hoặc ngoài phạm vi sử dụng.")
    return [versions[id] for id in ids]
