from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime, BaseModel, Field, HttpUrl, StringConstraints, model_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.curriculum import require_editor
from app.api.v1.grading import GradeEssayRequest, evaluate_essay
from app.core.database import get_db
from app.core.security import get_current_active_user, require_instructor
from app.models.assignment import Assignment, AssignmentSubmission, latest_submission_id
from app.api.v1.notifications import notify
from app.models.enrollment import Enrollment
from app.models.teaching import ClassMembership, CourseClass
from app.models.course import CourseStatus
from app.models.user import User, UserRole
from app.services.audit_service import record_change
from app.services.enrollment_service import assignment_scope, require_course_access

router = APIRouter(prefix="/courses/{course_id}/assignments", tags=["Assignments"])


class Criterion(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    max_score: int = Field(gt=0, le=1000)


class AssignmentInput(BaseModel):
    class_id: int | None = Field(None, gt=0)
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
    instructions: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=12000)]
    due_at: AwareDatetime | None = None
    late_until: AwareDatetime | None = None
    max_attempts: int = Field(1, ge=1, le=10)
    max_score: int = Field(100, ge=1, le=1000)
    rubric: list[Criterion] | None = Field(None, min_length=1, max_length=10)

    @model_validator(mode="after")
    def valid_rubric(self):
        if self.late_until and (not self.due_at or self.late_until <= self.due_at):
            raise ValueError("Hạn nộp muộn phải sau hạn nộp chính thức.")
        if self.rubric:
            if len({item.name.casefold() for item in self.rubric}) != len(self.rubric):
                raise ValueError("Tên tiêu chí phải khác nhau.")
            if sum(item.max_score for item in self.rubric) != self.max_score:
                raise ValueError("Tổng điểm các tiêu chí phải bằng điểm tối đa.")
        return self


class SubmissionInput(BaseModel):
    expected_attempt: int | None = Field(None, ge=1, le=10)
    content: str | None = Field(None, max_length=12000)
    repository_url: HttpUrl | None = None


class GradeInput(BaseModel):
    score: int | None = Field(None, ge=0, le=1000)
    rubric_scores: list[int] | None = Field(None, max_length=10)
    publish: bool = True
    feedback: str = Field(max_length=12000)


def assignment_data(item: Assignment) -> dict:
    return {key: getattr(item, key) for key in ("id", "class_id", "title", "instructions", "due_at", "late_until", "max_attempts", "max_score", "rubric")}


def submission_data(item: AssignmentSubmission) -> dict:
    return {key: getattr(item, key) for key in (
        "id", "attempt", "content", "repository_url", "submitted_at", "score", "feedback", "graded_at", "rubric_scores",
    )}


async def load_assignment(db: AsyncSession, course_id: int, assignment_id: int, user: User, *, lock=False) -> Assignment:
    query = select(Assignment).where(Assignment.id == assignment_id, Assignment.course_id == course_id)
    if user.role == UserRole.student:
        query = query.where(assignment_scope(user.id))
    item = await db.scalar(query.with_for_update() if lock else query)
    if not item:
        raise HTTPException(404, "Không tìm thấy bài tập trong khóa học.")
    return item


@router.get("")
async def list_assignments(course_id: int, class_id: int | None = Query(None, gt=0), user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    await require_course_access(db, user, course_id)
    query = select(Assignment).where(Assignment.course_id == course_id)
    if user.role == UserRole.student:
        query = query.where(assignment_scope(user.id))
    if class_id is not None:
        query = query.where(Assignment.class_id == class_id)
    rows = await db.scalars(query.order_by(Assignment.id))
    return {"data": [assignment_data(item) for item in rows]}


@router.post("", status_code=201)
async def create_assignment(course_id: int, payload: AssignmentInput, user: User = Depends(require_instructor),
                            db: AsyncSession = Depends(get_db)):
    course = await require_editor(db, user, course_id)
    if payload.class_id is not None:
        target = await db.get(CourseClass, payload.class_id)
        if target is None or target.course_id != course_id:
            raise HTTPException(422, "Lớp nhận bài phải thuộc khóa học này.")
    item = Assignment(course_id=course_id, **payload.model_dump())
    db.add(item)
    await db.flush()
    if course.status == CourseStatus.published:
        query = select(Enrollment.user_id).where(Enrollment.course_id == course_id)
        if item.class_id is not None:
            query = query.join(ClassMembership, ClassMembership.enrollment_id == Enrollment.id).where(
                ClassMembership.class_id == item.class_id)
        recipients = await db.scalars(query)
        for recipient in recipients:
            notify(db, recipient, f"Bài tập mới: {item.title}", f"/courses/{course_id}?assignment={item.id}#assignments")
    return assignment_data(item)


@router.get("/{assignment_id}/submissions")
async def list_submissions(course_id: int, assignment_id: int, before: int | None = Query(None, gt=0),
                           user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db),
                           focus: Annotated[int | None, Query(gt=0)] = None):
    await require_course_access(db, user, course_id)
    await load_assignment(db, course_id, assignment_id, user)
    query = (select(AssignmentSubmission, User.name, latest_submission_id())
             .join(User, User.id == AssignmentSubmission.student_id)
             .where(AssignmentSubmission.assignment_id == assignment_id))
    if before is not None:
        query = query.where(AssignmentSubmission.id < before)
        if focus is not None:
            query = query.where(AssignmentSubmission.id != focus)
    elif focus is not None:
        query = query.order_by((AssignmentSubmission.id == focus).desc())
    query = query.order_by(AssignmentSubmission.id.desc()).limit(31)
    if user.role == UserRole.student:
        query = query.where(AssignmentSubmission.student_id == user.id)
    rows = (await db.execute(query)).all()
    return {"data": [
        {**submission_data(item), "student_name": name, "latest_id": latest_id,
         **({"draft_grade": item.draft_grade} if user.role != UserRole.student else {})} for item, name, latest_id in rows[:30]
    ], "nextBefore": rows[29][0].id if len(rows) > 30 else None}


@router.post("/{assignment_id}/submissions", status_code=201)
async def submit_assignment(course_id: int, assignment_id: int, payload: SubmissionInput,
                            user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    course = await require_course_access(db, user, course_id)
    if user.role != UserRole.student or course.status != CourseStatus.published:
        raise HTTPException(403, "Chỉ sinh viên có quyền học mới được nộp bài.")
    item = await load_assignment(db, course_id, assignment_id, user, lock=True)
    content = (payload.content or "").strip()
    url = str(payload.repository_url) if payload.repository_url else None
    if url and (payload.repository_url.scheme != "https" or payload.repository_url.username or payload.repository_url.password or len(url) > 1024):
        raise HTTPException(422, "Liên kết mã nguồn phải dùng HTTPS và không chứa thông tin đăng nhập.")
    if not content and not url:
        raise HTTPException(422, "Hãy nhập nội dung hoặc liên kết mã nguồn.")
    deadline = item.late_until or item.due_at
    if deadline is not None and datetime.now(timezone.utc) >= deadline:
        raise HTTPException(409, "Bài tập đã hết hạn nộp.")
    attempts = await db.scalar(select(func.count(AssignmentSubmission.id)).where(
        AssignmentSubmission.assignment_id == item.id, AssignmentSubmission.student_id == user.id,
    ))
    if attempts >= item.max_attempts:
        raise HTTPException(409, "Bạn đã dùng hết số lần nộp bài.")
    if payload.expected_attempt is not None and payload.expected_attempt != attempts + 1:
        raise HTTPException(409, "Lượt nộp đã thay đổi. Kiểm tra bài đã nộp trước khi gửi lại.")
    submission = AssignmentSubmission(assignment_id=item.id, student_id=user.id,
                                      attempt=attempts + 1, content=content or None, repository_url=url)
    db.add(submission)
    await db.flush()
    notify(db, course.instructor_id, f"Bài nộp mới: {item.title}", f"/courses/{course_id}/manage?assignment={item.id}&submission={submission.id}#assignments")
    return submission_data(submission)


@router.post("/{assignment_id}/submissions/{submission_id}/ai-feedback")
async def suggest_feedback(course_id: int, assignment_id: int, submission_id: int,
                           user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    await require_editor(db, user, course_id)
    item = await load_assignment(db, course_id, assignment_id, user)
    submission = await db.get(AssignmentSubmission, submission_id)
    if not submission or submission.assignment_id != item.id:
        raise HTTPException(404, "Không tìm thấy bài nộp.")
    if not submission.content or len(submission.content) < 20:
        raise HTTPException(422, "AI cần bài nộp có ít nhất 20 ký tự nội dung văn bản.")
    if not item.rubric or item.max_score > 100:
        raise HTTPException(422, "AI cần tiêu chí chấm với tổng điểm tối đa 100.")
    request = GradeEssayRequest(
        student_name="Học viên", course_id=course_id, question=item.instructions[:4000],
        student_answer=submission.content, rubric=item.rubric, max_total_score=item.max_score,
    )
    result = await evaluate_essay(request, user, db)
    return {"feedback": result["data"]["overallFeedback"], "criteria": result["data"]["criteriaScores"]}


@router.put("/{assignment_id}/submissions/{submission_id}/grade")
async def grade_submission(course_id: int, assignment_id: int, submission_id: int, payload: GradeInput,
                           user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    await require_editor(db, user, course_id)
    # Serialize with resubmission before deciding which attempt counts.
    item = await load_assignment(db, course_id, assignment_id, user, lock=True)
    submission = await db.scalar(select(AssignmentSubmission).where(
        AssignmentSubmission.id == submission_id, AssignmentSubmission.assignment_id == item.id,
    ).with_for_update())
    if not submission:
        raise HTTPException(404, "Không tìm thấy bài nộp.")
    current_id = await db.scalar(select(latest_submission_id()).select_from(AssignmentSubmission)
                                 .where(AssignmentSubmission.id == submission.id))
    if current_id != submission.id:
        raise HTTPException(409, "Học viên đã nộp lại. Hãy mở lần nộp mới nhất để chấm.")
    score = payload.score
    if item.rubric:
        scores = payload.rubric_scores
        if scores is None or len(scores) != len(item.rubric) or any(
            not 0 <= value <= criterion["max_score"] for value, criterion in zip(scores, item.rubric)
        ):
            raise HTTPException(422, "Kiểm tra điểm từng tiêu chí.")
        score = sum(scores)
    elif payload.rubric_scores is not None:
        raise HTTPException(422, "Bài tập chưa có tiêu chí chấm.")
    if score is None or score > item.max_score:
        raise HTTPException(422, "Điểm phải nằm trong thang điểm bài tập.")
    feedback = payload.feedback.strip() or None
    if not payload.publish:
        submission.draft_grade = {"score": score, "feedback": feedback, "rubric_scores": payload.rubric_scores}
        return {**submission_data(submission), "draft_grade": submission.draft_grade}
    changed = (submission.score, submission.feedback, submission.rubric_scores) != (score, feedback, payload.rubric_scores)
    submission.draft_grade = None
    if changed:
        record_change(db, user.id, "assignment.grade", "submission", submission.id,
                      previous=submission.score, current=score,
                      previousRubric=submission.rubric_scores, rubric=payload.rubric_scores)
        submission.score = score
        submission.feedback = feedback
        submission.rubric_scores = payload.rubric_scores
        submission.graded_by = user.id
        submission.graded_at = datetime.now(timezone.utc)
        notify(db, submission.student_id, f"Đã có điểm bài tập: {item.title}", f"/courses/{course_id}?assignment={item.id}#assignments")
    return {**submission_data(submission), "draft_grade": None}
