from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.classes import class_for_editor
from app.api.v1.notifications import notify
from app.core.database import get_db
from app.core.security import get_current_active_user, require_instructor
from app.models.assignment import Assignment, AssignmentSubmission
from app.models.enrollment import Enrollment
from app.models.quiz import Quiz, QuizSubmission
from app.models.teaching import ClassGradeAppeal, ClassGradeExemption, ClassGradePolicy, ClassMembership, PublishedClassGrade
from app.models.user import User, UserRole
from app.services.audit_service import record_change

router = APIRouter(prefix="/classes/{class_id}/gradebook", tags=["Gradebook"])
COMPONENTS = ("assignments", "quizzes", "midterm", "final")


class PolicyInput(BaseModel):
    assignments: int = Field(ge=0, le=100)
    quizzes: int = Field(ge=0, le=100)
    midterm: int = Field(0, ge=0, le=100)
    midterm_quiz_id: int | None = Field(None, gt=0)
    final: int = Field(ge=0, le=100)
    final_quiz_id: int | None = Field(None, gt=0)

    @model_validator(mode="after")
    def validate_weights(self):
        if self.assignments + self.quizzes + self.midterm + self.final != 100:
            raise ValueError("Tổng trọng số phải bằng 100%.")
        if self.midterm and not self.midterm_quiz_id:
            raise ValueError("Chọn đề giữa kỳ.")
        if self.midterm_quiz_id and self.midterm_quiz_id == self.final_quiz_id:
            raise ValueError("Đề giữa kỳ và cuối khóa phải khác nhau.")
        if self.final and self.final_quiz_id is None:
            raise ValueError("Chọn đề cuối khóa trước khi đặt trọng số.")
        return self


def component(items: list[dict]) -> dict:
    required = [item for item in items if item["state"] != "exempt"]
    scores = [item["score"] for item in items if item["score"] is not None]
    average = sum(scores) / len(required) if required and len(scores) == len(required) else None
    return {"score": average, "items": items}


def calculate_total(components: dict, weights: dict) -> float | None:
    weighted = Decimal(0)
    for name in COMPONENTS:
        if not weights.get(name):
            continue
        score = components[name]["score"]
        if score is None:
            return None
        weighted += Decimal(str(score)) * weights[name] / 100
    return float(weighted.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


async def calculate_rows(db: AsyncSession, classroom, policy: ClassGradePolicy | None) -> list[dict]:
    members = (await db.execute(
        select(User.id, User.name).join(Enrollment, Enrollment.user_id == User.id)
        .join(ClassMembership, ClassMembership.enrollment_id == Enrollment.id)
        .where(ClassMembership.class_id == classroom.id).order_by(User.name, User.id)
    )).all()
    member_ids = [member.id for member in members]
    assignments = (await db.scalars(select(Assignment).where(
        Assignment.course_id == classroom.course_id,
        Assignment.class_id.is_(None) | (Assignment.class_id == classroom.id)
    ).order_by(Assignment.id))).all()
    quizzes = (await db.scalars(select(Quiz).where(Quiz.course_id == classroom.course_id, Quiz.is_required).order_by(Quiz.id))).all()
    latest = {}
    for entry in await db.scalars(select(AssignmentSubmission).where(
        AssignmentSubmission.student_id.in_(member_ids),
        AssignmentSubmission.assignment_id.in_([task.id for task in assignments]),
    ).order_by(AssignmentSubmission.attempt.desc())):
        latest.setdefault((entry.student_id, entry.assignment_id), entry)
    best = dict(((student, quiz), float(score)) for student, quiz, score in (await db.execute(
        select(QuizSubmission.user_id, QuizSubmission.quiz_id, func.max(QuizSubmission.score))
        .where(QuizSubmission.pending_review.is_(False), QuizSubmission.user_id.in_(member_ids), QuizSubmission.quiz_id.in_([quiz.id for quiz in quizzes]))
        .group_by(QuizSubmission.user_id, QuizSubmission.quiz_id)
    )).all())
    exemptions = {(e.student_id, e.assignment_id): e.reason for e in await db.scalars(
        select(ClassGradeExemption).where(ClassGradeExemption.class_id == classroom.id))}
    rows = []
    for student_id, name in members:
        items = {key: [] for key in COMPONENTS}
        for task in assignments:
            exemption = exemptions.get((student_id, task.id))
            if exemption:
                items["assignments"].append({"id": task.id, "title": task.title, "score": None, "state": "exempt", "reason": exemption})
                continue
            submission = latest.get((student_id, task.id))
            score = 10 * submission.score / task.max_score if submission and submission.score is not None else None
            state = "graded" if score is not None else "pending" if submission else "missing"
            items["assignments"].append({"id": task.id, "title": task.title, "score": score, "state": state})
        for quiz in quizzes:
            key = "final" if policy and policy.final_quiz_id == quiz.id else "quizzes"
            if policy and policy.midterm_quiz_id == quiz.id:
                key = "midterm"
            raw = best.get((student_id, quiz.id))
            items[key].append({"id": quiz.id, "title": quiz.title, "score": raw * 10 if raw is not None else None,
                               "state": "missing" if raw is None else "graded"})
        components = {key: component(items[key]) for key in COMPONENTS}
        rows.append({"studentId": student_id, "name": name, "components": components,
                     "total": calculate_total(components, policy.weights) if policy else None})
    return rows


@router.get("")
async def get_gradebook(class_id: int, user: User = Depends(get_current_active_user),
                        db: AsyncSession = Depends(get_db)):
    if user.role == UserRole.student:
        membership = await db.scalar(select(ClassMembership.class_id).join(
            Enrollment, Enrollment.id == ClassMembership.enrollment_id
        ).where(ClassMembership.class_id == class_id, Enrollment.user_id == user.id))
        if membership is None:
            raise HTTPException(404, "Lớp học không có trong danh sách của bạn.")
        published = await db.get(PublishedClassGrade, (class_id, user.id))
        return {"result": published.result if published else None, "publishedAt": published.published_at if published else None}
    classroom = await class_for_editor(db, user, class_id)
    policy = await db.get(ClassGradePolicy, class_id)
    quizzes = (await db.execute(select(Quiz.id, Quiz.title).where(Quiz.course_id == classroom.course_id, Quiz.is_required).order_by(Quiz.id))).all()
    return {"rows": await calculate_rows(db, classroom, policy),
            "policy": {"midterm": 0, **policy.weights, "midterm_quiz_id": policy.midterm_quiz_id, "final_quiz_id": policy.final_quiz_id} if policy else None,
            "quizzes": [{"id": quiz.id, "title": quiz.title} for quiz in quizzes]}


@router.put("/policy")
async def save_policy(class_id: int, payload: PolicyInput, user: User = Depends(require_instructor),
                      db: AsyncSession = Depends(get_db)):
    classroom = await class_for_editor(db, user, class_id)
    for quiz_id in sorted({qid for qid in (payload.midterm_quiz_id, payload.final_quiz_id) if qid}):
        quiz = await db.get(Quiz, quiz_id, with_for_update=True)
        if not quiz or quiz.course_id != classroom.course_id or not quiz.is_required:
            raise HTTPException(422, "Chọn đề bắt buộc thuộc khóa học của lớp cho giữa kỳ và cuối kỳ.")
    previous = await db.get(ClassGradePolicy, class_id)
    old = {**previous.weights, "midterm_quiz_id": previous.midterm_quiz_id, "final_quiz_id": previous.final_quiz_id} if previous else None
    policy = previous or ClassGradePolicy(class_id=class_id)
    policy.weights = payload.model_dump(exclude={"final_quiz_id", "midterm_quiz_id"})
    policy.midterm_quiz_id = payload.midterm_quiz_id
    policy.final_quiz_id = payload.final_quiz_id
    db.add(policy)
    record_change(db, user.id, "gradebook.policy", "class", class_id, previous=old, current=payload.model_dump())
    return {"policy": payload.model_dump()}


@router.post("/publish")
async def publish_gradebook(class_id: int, user: User = Depends(require_instructor),
                            db: AsyncSession = Depends(get_db)):
    classroom = await class_for_editor(db, user, class_id)
    policy = await db.get(ClassGradePolicy, class_id)
    if policy is None:
        raise HTTPException(409, "Hãy lưu trọng số trước khi công bố.")
    rows = [row for row in await calculate_rows(db, classroom, policy) if row["total"] is not None]
    if not rows:
        raise HTTPException(409, "Chưa có học viên nào đủ điểm thành phần.")
    count = 0
    now = datetime.now(timezone.utc)
    existing = {entry.student_id: entry for entry in await db.scalars(select(PublishedClassGrade)
                .where(PublishedClassGrade.class_id == class_id))}
    for row in rows:
        student_id = row["studentId"]
        result = {"components": row["components"], "total": row["total"], "weights": policy.weights, "midterm": policy.midterm_quiz_id, "final": policy.final_quiz_id}
        entry = existing.get(student_id)
        if entry and entry.result == result:
            continue
        previous = entry.result["total"] if entry else None
        entry = entry or PublishedClassGrade(class_id=class_id, student_id=student_id)
        entry.result = result
        entry.published_at = now
        db.add(entry)
        record_change(db, user.id, "gradebook.publish", "class", class_id,
                      studentId=student_id, previous=previous, current=row["total"])
        notify(db, student_id, "Bảng điểm lớp đã được công bố", f"/classes/{class_id}#gradebook")
        count += 1
    return {"published": count}

class ReviewReason(BaseModel):
    reason: str = Field(min_length=3, max_length=2000, pattern=r"\S.{1,}\S")


class ReviewDecision(ReviewReason):
    published_at: datetime


async def require_member(db, class_id, student_id):
    member = await db.scalar(select(ClassMembership.class_id).join(Enrollment, Enrollment.id == ClassMembership.enrollment_id)
                             .where(ClassMembership.class_id == class_id, Enrollment.user_id == student_id))
    if member is None:
        raise HTTPException(404, "Không tìm thấy học viên trong lớp.")


@router.get("/appeals")
async def appeals(class_id: int, user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    query = select(ClassGradeAppeal, User.name).join(User, User.id == ClassGradeAppeal.student_id).where(ClassGradeAppeal.class_id == class_id)
    if user.role == UserRole.student:
        await require_member(db, class_id, user.id)
        query = query.where(ClassGradeAppeal.student_id == user.id)
    else:
        await class_for_editor(db, user, class_id)
    return [{"studentId": item.student_id, "name": name, "publishedAt": item.published_at,
             "reason": item.reason, "response": item.response}
            for item, name in (await db.execute(query.order_by(ClassGradeAppeal.published_at.desc(), User.id))).all()]


@router.post("/appeals")
async def request_review(class_id: int, payload: ReviewDecision, user: User = Depends(get_current_active_user),
                         db: AsyncSession = Depends(get_db)):
    from app.models.course import Course
    from app.models.teaching import CourseClass
    if user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên được gửi phúc khảo điểm của mình.")
    await require_member(db, class_id, user.id)
    grade = await db.get(PublishedClassGrade, (class_id, user.id), with_for_update=True)
    if grade is None or grade.published_at != payload.published_at:
        raise HTTPException(409, "Bảng điểm đã thay đổi. Vui lòng tải lại.")
    if await db.get(ClassGradeAppeal, (class_id, user.id, grade.published_at)):
        raise HTTPException(409, "Bạn đã gửi phúc khảo cho lần công bố này.")
    db.add(ClassGradeAppeal(class_id=class_id, student_id=user.id, published_at=grade.published_at, reason=payload.reason.strip()))
    teacher = await db.scalar(select(Course.instructor_id).join(CourseClass, CourseClass.course_id == Course.id).where(CourseClass.id == class_id))
    notify(db, teacher, "Có yêu cầu phúc khảo mới", f"/classes/{class_id}#appeals")
    return {"success": True}


@router.put("/appeals/{student_id}")
async def review_appeal(class_id: int, student_id: int, payload: ReviewDecision,
                        user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    await class_for_editor(db, user, class_id)
    entry = await db.get(ClassGradeAppeal, (class_id, student_id, payload.published_at), with_for_update=True)
    if not entry or entry.reviewed_at:
        raise HTTPException(409, "Yêu cầu đã xử lý hoặc không tồn tại.")
    entry.response = payload.reason.strip()
    entry.reviewer_id = user.id
    entry.reviewed_at = datetime.now(timezone.utc)
    record_change(db, user.id, "gradebook.review", "class", class_id, studentId=student_id)
    notify(db, student_id, "Đã có phản hồi phúc khảo", f"/classes/{class_id}#appeals")
    return {"success": True}


class ExemptionDecision(ReviewReason):
    exempt: bool


@router.put("/exemptions/{student_id}/{assignment_id}")
async def set_exemption(class_id: int, student_id: int, assignment_id: int, payload: ExemptionDecision,
                        user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    classroom = await class_for_editor(db, user, class_id)
    await require_member(db, class_id, student_id)
    task = await db.get(Assignment, assignment_id)
    if not task or task.course_id != classroom.course_id or task.class_id not in (None, class_id):
        raise HTTPException(404, "Không tìm thấy bài tập trong lớp.")
    entry = await db.get(ClassGradeExemption, (class_id, student_id, assignment_id))
    if payload.exempt:
        entry = entry or ClassGradeExemption(class_id=class_id, student_id=student_id, assignment_id=assignment_id)
        entry.reason = payload.reason.strip()
        db.add(entry)
    elif entry:
        await db.delete(entry)
    record_change(db, user.id, "gradebook.exemption", "class", class_id, studentId=student_id, assignmentId=assignment_id,
                  exempt=payload.exempt, reason=payload.reason.strip())
    return {"success": True}
