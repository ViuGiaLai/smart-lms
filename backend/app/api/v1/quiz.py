from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status, Response, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from pydantic import BaseModel, Field
from app.api.v1.notifications import notify
from app.services.audit_service import record_change
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.api.v1.question_bank import quiz_snapshots
from app.core.security import get_current_active_user, require_instructor
from app.models.course import Course, CourseStatus
from app.models.lesson import Lesson
from app.models.enrollment import Enrollment
from app.models.quiz import Quiz, QuizQuestion, QuizSession, QuizSubmission
from app.models.user import User, UserRole
from app.schemas.quiz import (
    AttemptStatus,
    QuizCreate,
    QuizDraftRequest,
    QuizUpdate,
    QuizResponse,
    QuizStudentResponse,
    QuizStudentQuestionResponse,
    SubmitQuizRequest,
    QuizSubmissionResponse,
)
from app.services.enrollment_service import require_course_access
from app.services.completion import quiz_availability
from app.services.quiz_service import grade_quiz

router = APIRouter(prefix="/courses/{course_id}/quizzes")
standalone_router = APIRouter(prefix="/quizzes")


async def _check_course_ownership(course_id: int, current_user: User, db: AsyncSession) -> Course:
    res = await db.execute(select(Course).where(Course.id == course_id).with_for_update())
    course = res.scalar_one_or_none()
    if not course:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")
    role_str = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
    if role_str != "admin" and course.instructor_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ giảng viên phụ trách khóa học hoặc Admin mới có quyền thao tác trên bài kiểm tra.",
        )
    if course.status == CourseStatus.in_review:
        raise HTTPException(status_code=409, detail="Khóa học đang được duyệt. Hãy rút yêu cầu trước khi sửa bài kiểm tra.")
    return course


async def _validate_lesson_belongs_to_course(
    lesson_id: int | None,
    course_id: int,
    db: AsyncSession,
) -> None:
    if lesson_id is None:
        return
    res = await db.execute(
        select(Lesson.id).where(Lesson.id == lesson_id, Lesson.course_id == course_id)
    )
    if res.scalar_one_or_none() is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bài học không thuộc khóa học này",
        )


async def _get_quiz_or_404(quiz_id: int, course_id: int, db: AsyncSession) -> Quiz:
    result = await db.execute(
        select(Quiz)
        .options(selectinload(Quiz.questions))
        .where(Quiz.id == quiz_id, Quiz.course_id == course_id)
    )
    quiz = result.scalar_one_or_none()
    if not quiz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found")
    return quiz


def _student_quiz_response(quiz: Quiz, user: User) -> QuizStudentResponse:
    """Return quiz content without the answer key before submission."""
    response = QuizStudentResponse.model_validate(quiz)
    response.question_count = len(response.questions)
    # Students receive question text only from the locked attempt endpoint.
    if user.role == UserRole.student:
        response.questions = []
    return response


def _submission_payload(
    submission: QuizSubmission,
    quiz: Quiz,
    answers: dict[str, str],
) -> dict:
    if submission.pending_review:
        return {"id": submission.id, "quiz_id": submission.quiz_id, "user_id": submission.user_id,
                "answers": answers, "submitted_at": submission.submitted_at, "total_questions": len(quiz.questions),
                "pending_review": True, "passed": False, "score": None, "results": []}
    report = grade_quiz(quiz.questions, answers, quiz.pass_score, strict_question_ids=True)
    review = submission.review or {}
    for item in report["results"]:
        key = str(item["question_id"])
        if key in review.get("marks", {}):
            mark = review["marks"][key]
            item.update(is_correct=mark == 10, explanation=f"Giảng viên chấm {mark}/10.")
    return {**report, "id": submission.id, "quiz_id": submission.quiz_id,
            "user_id": submission.user_id, "score": submission.score, "passed": submission.passed,
            "answers": submission.answers, "submitted_at": submission.submitted_at,
            "pending_review": submission.pending_review, "feedback": review.get("feedback")}


def validate_answers(questions, answers):
    by_id = {str(q.id): q for q in questions}
    for key, value in answers.items():
        q = by_id.get(key)
        if not q:
            raise HTTPException(422, "Câu hỏi không thuộc đề kiểm tra.")
        kind = getattr(q, "kind", "single")
        if kind in ("essay", "short", "fill"):
            if len(value) > (12000 if kind == "essay" else 500):
                raise HTTPException(422, "Nội dung trả lời quá dài.")
        else:
            options = {opt["key"] for opt in q.options}
            parts = value.split(",") if kind == "multiple" else [value]
            if len(set(parts)) != len(parts) or not set(parts) <= options:
                raise HTTPException(422, "Đáp án không thuộc đề kiểm tra.")


@router.get("", response_model=list[QuizStudentResponse])
async def list_quizzes(
    course_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> list[QuizStudentResponse]:
    await require_course_access(db, current_user, course_id)
    result = await db.execute(
        select(Quiz)
        .options(selectinload(Quiz.questions))
        .where(Quiz.course_id == course_id)
    )
    return [_student_quiz_response(quiz, current_user) for quiz in result.scalars().all()]


@router.get("/{quiz_id}", response_model=QuizStudentResponse)
async def get_quiz(
    course_id: int,
    quiz_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> QuizStudentResponse:
    await require_course_access(db, current_user, course_id)
    return _student_quiz_response(await _get_quiz_or_404(quiz_id, course_id, db), current_user)


@router.post("", response_model=QuizResponse, status_code=status.HTTP_201_CREATED)
async def create_quiz(
    course_id: int,
    payload: QuizCreate,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
) -> Quiz:
    await _check_course_ownership(course_id, current_user, db)
    await _validate_lesson_belongs_to_course(payload.lesson_id, course_id, db)
    _validate_window(payload.opens_at, payload.closes_at)
    versions = await quiz_snapshots(payload.bank_question_ids, current_user, db) if payload.bank_question_ids else []
    if not versions and not payload.questions:
        raise HTTPException(422, "Hãy thêm câu hỏi trước khi tạo đề.")
    quiz_data = payload.model_dump(exclude={"questions", "bank_question_ids"})
    quiz = Quiz(course_id=course_id, **quiz_data)
    db.add(quiz)
    await db.flush()

    for q in payload.questions:
        question = QuizQuestion(
            quiz_id=quiz.id,
            **q.model_dump(),
        )
        db.add(question)
    start = max((question.order_index for question in payload.questions), default=-1) + 1
    for index, version in enumerate(versions, start=start):
        db.add(QuizQuestion(quiz_id=quiz.id, bank_version_id=version.id,
                            **{**version.content, "order_index": index}))

    await db.flush()
    await db.refresh(quiz)
    if not quiz.closes_at or quiz.closes_at > datetime.now(timezone.utc):
        students = await db.scalars(select(Enrollment.user_id).join(Course, Course.id == Enrollment.course_id)
                                    .where(Course.id == course_id, Course.status == CourseStatus.published))
        for student_id in students:
            notify(db, student_id, f"Bài kiểm tra mới · {quiz.title}", f"/quiz/{quiz.id}?courseId={quiz.course_id}")
    # reload with questions
    return await _get_quiz_or_404(quiz.id, course_id, db)


@router.put("/{quiz_id}", response_model=QuizResponse)
async def update_quiz(
    course_id: int,
    quiz_id: int,
    payload: QuizUpdate,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
) -> Quiz:
    await _check_course_ownership(course_id, current_user, db)
    quiz = await _get_quiz_or_404(quiz_id, course_id, db)
    updates = payload.model_dump(exclude_unset=True)
    _validate_window(updates.get("opens_at", quiz.opens_at), updates.get("closes_at", quiz.closes_at))
    await db.refresh(quiz, attribute_names=["id"], with_for_update=True)
    if any(key in updates and updates[key] != getattr(quiz, key) for key in
           ("lesson_id", "opens_at", "closes_at", "time_limit", "pass_score", "max_attempts", "shuffle")):
        attempted = await db.scalar(select(QuizSession.quiz_id).where(QuizSession.quiz_id == quiz.id).limit(1))
        submitted = await db.scalar(select(QuizSubmission.id).where(QuizSubmission.quiz_id == quiz.id).limit(1))
        if attempted or submitted:
            raise HTTPException(409, "Đề đã có lượt làm. Tạo đề mới để đổi lịch hoặc quy tắc chấm.")
    if "lesson_id" in updates:
        await _validate_lesson_belongs_to_course(updates["lesson_id"], course_id, db)
    for field, value in updates.items():
        setattr(quiz, field, value)
    await db.flush()
    await db.refresh(quiz)
    return quiz


@router.delete("/{quiz_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
async def delete_quiz(
    course_id: int,
    quiz_id: int,
    current_user: User = Depends(require_instructor),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await _check_course_ownership(course_id, current_user, db)
    quiz = await _get_quiz_or_404(quiz_id, course_id, db)
    await db.refresh(quiz, attribute_names=["id"], with_for_update=True)
    if (await db.scalar(select(QuizSubmission.id).where(QuizSubmission.quiz_id == quiz.id).limit(1))
            or await db.scalar(select(QuizSession.quiz_id).where(QuizSession.quiz_id == quiz.id).limit(1))):
        raise HTTPException(409, "Đề đã có lượt làm bài. Hãy giữ đề để tra cứu kết quả.")
    await db.delete(quiz)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{quiz_id}/submit", response_model=QuizSubmissionResponse)
async def submit_quiz(
    course_id: int,
    quiz_id: int,
    payload: SubmitQuizRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Submit answers for a quiz and calculate the score."""
    await require_course_access(db, current_user, course_id)
    quiz = await _get_quiz_or_404(quiz_id, course_id, db)

    return await _submit_attempt(db, current_user, quiz, payload)


@router.get("/{quiz_id}/submissions", response_model=list[QuizSubmissionResponse])
async def list_my_submissions(
    course_id: int,
    quiz_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    await require_course_access(db, current_user, course_id)
    quiz = await _get_quiz_or_404(quiz_id, course_id, db)
    result = await db.execute(
        select(QuizSubmission).where(
            QuizSubmission.quiz_id == quiz_id,
            QuizSubmission.user_id == current_user.id,
        )
    )
    return [
        _submission_payload(submission, quiz, submission.answers or {})
        for submission in result.scalars().all()
    ]


@standalone_router.get("/{quiz_id}", response_model=QuizStudentResponse)
async def get_quiz_standalone(
    quiz_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> QuizStudentResponse:
    result = await db.execute(
        select(Quiz)
        .options(selectinload(Quiz.questions))
        .where(Quiz.id == quiz_id)
    )
    quiz = result.scalar_one_or_none()
    if not quiz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found")
    await require_course_access(db, current_user, quiz.course_id)
    response = _student_quiz_response(quiz, current_user)
    if current_user.role == UserRole.student:
        used, pending = (await db.execute(select(
            func.count(QuizSubmission.id), func.bool_or(QuizSubmission.pending_review)
        ).where(QuizSubmission.quiz_id == quiz_id, QuizSubmission.user_id == current_user.id))).one()
        active = (await db.execute(select(QuizSession.deadline).where(
            QuizSession.quiz_id == quiz_id, QuizSession.user_id == current_user.id,
            QuizSession.submission_id.is_(None)))).first()
        now = datetime.now(timezone.utc)
        # Passing satisfies the course requirement but does not forbid an optional retry.
        state, action_at = quiz_availability(
            now, passed=False, pending=pending, active=active is not None,
            deadline=active.deadline if active else None, opens=quiz.opens_at, closes=quiz.closes_at,
            limit=quiz.max_attempts, used=used, has_questions=bool(response.question_count),
        )
        response.attempt_status = AttemptStatus(availability=state, action_at=action_at, used=used, server_time=now)
    return response


@standalone_router.post("/{quiz_id}/submit", response_model=QuizSubmissionResponse)
async def submit_quiz_standalone(
    quiz_id: int,
    payload: SubmitQuizRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    result = await db.execute(
        select(Quiz)
        .options(selectinload(Quiz.questions))
        .where(Quiz.id == quiz_id)
    )
    quiz = result.scalar_one_or_none()
    if not quiz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found")
    await require_course_access(db, current_user, quiz.course_id)
    return await _submit_attempt(db, current_user, quiz, payload)


@standalone_router.post("/{quiz_id}/attempt")
async def start_quiz_attempt(
    quiz_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
    resume_only: bool = False,
):
    _require_student(current_user)
    quiz = await db.get(Quiz, quiz_id, with_for_update={"read": True})
    if quiz is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài kiểm tra.")
    await require_course_access(db, current_user, quiz.course_id)

    now = datetime.now(timezone.utc)
    _require_open_quiz(quiz, now)
    deadline = now + timedelta(seconds=quiz.time_limit) if quiz.time_limit and quiz.time_limit > 0 else None
    if quiz.closes_at and (deadline is None or quiz.closes_at < deadline):
        deadline = quiz.closes_at
    if not resume_only:
        await db.execute(
            insert(QuizSession)
            .values(quiz_id=quiz.id, user_id=current_user.id, token=uuid4().hex, started_at=now, deadline=deadline)
            .on_conflict_do_nothing(index_elements=[QuizSession.quiz_id, QuizSession.user_id])
        )
    attempt = await db.get(QuizSession, (quiz.id, current_user.id), with_for_update=True)
    if attempt is None or (resume_only and attempt.submission_id is not None):
        raise HTTPException(409, "Lượt làm đã kết thúc. Hãy kiểm tra kết quả trước khi mở lượt khác.")
    now = datetime.now(timezone.utc)
    if attempt.submission_id is None and attempt.deadline is not None and attempt.deadline <= now:
        full = await _get_quiz_or_404(quiz.id, quiz.course_id, db)
        await finalize(db, full, attempt, attempt.draft_answers or {}, attempt.deadline)
        await db.commit()
        raise HTTPException(409, "Đã tự nộp bản nháp hết giờ. Xem kết quả trước khi làm lại.")
    used = await db.scalar(select(func.count()).select_from(QuizSubmission).where(
        QuizSubmission.quiz_id == quiz.id, QuizSubmission.user_id == current_user.id))
    if attempt.submission_id is not None:
        awaiting = await db.scalar(select(QuizSubmission.pending_review).where(
            QuizSubmission.id == attempt.submission_id))
        if awaiting:
            raise HTTPException(409, "Vui lòng chờ giảng viên chấm bài tự luận trước khi làm lại.")
    if quiz.max_attempts and used >= quiz.max_attempts:
        raise HTTPException(409, "Bạn đã dùng hết số lượt làm bài.")
    if attempt.submission_id is not None:
        attempt.token = uuid4().hex
        attempt.started_at = now
        attempt.deadline = deadline
        attempt.submission_id = None
        attempt.draft_answers = {}
        attempt.draft_version = 0
    full = await _get_quiz_or_404(quiz.id, quiz.course_id, db)
    if not full.questions:
        raise HTTPException(409, "Đề chưa có câu hỏi.")
    _require_open_quiz(quiz, datetime.now(timezone.utc))
    return {"questions": [QuizStudentQuestionResponse.model_validate(q) for q in full.questions],
            "attempt": used + 1, "max_attempts": quiz.max_attempts, "attempt_token": attempt.token, "deadline": attempt.deadline, "started_at": attempt.started_at,
            "answers": attempt.draft_answers or {}, "version": attempt.draft_version,
            "server_time": datetime.now(timezone.utc)}


@standalone_router.put("/{quiz_id}/attempt/draft")
async def save_quiz_draft(quiz_id: int, payload: QuizDraftRequest, current_user: User = Depends(get_current_active_user),
                          db: AsyncSession = Depends(get_db)):
    _require_student(current_user)
    quiz = await db.scalar(select(Quiz).options(selectinload(Quiz.questions)).where(Quiz.id == quiz_id))
    if not quiz:
        raise HTTPException(404, "Không tìm thấy bài kiểm tra.")
    await require_course_access(db, current_user, quiz.course_id)
    attempt = await db.get(QuizSession, (quiz_id, current_user.id), with_for_update=True)
    now = datetime.now(timezone.utc)
    _require_open_quiz(quiz, now)
    if not attempt or attempt.token != payload.attempt_token or attempt.submission_id is not None:
        raise HTTPException(409, "Lượt làm bài đã thay đổi.")
    if attempt.deadline and now >= attempt.deadline:
        raise HTTPException(409, "Đã hết thời gian làm bài.")
    # A response can be lost after commit. A replay of the same draft must
    # return the acknowledged revision without overwriting a newer answer.
    if attempt.draft_version == payload.version + 1 and attempt.draft_answers == payload.answers:
        return {"version": attempt.draft_version}
    if attempt.draft_version != payload.version:
        raise HTTPException(409, "Bản nháp đã thay đổi. Tải lại lượt làm để tiếp tục.")
    validate_answers(quiz.questions, payload.answers)
    attempt.draft_answers = payload.answers
    attempt.draft_version += 1
    return {"version": attempt.draft_version}


def _require_student(user: User) -> None:
    if user.role != UserRole.student:
        raise HTTPException(status_code=403, detail="Chỉ học viên có thể làm bài kiểm tra.")


def _validate_window(opens_at: datetime | None, closes_at: datetime | None) -> None:
    if opens_at and closes_at and opens_at >= closes_at:
        raise HTTPException(422, "Thời gian đóng đề phải sau thời gian mở đề.")


def _require_open_quiz(quiz: Quiz, now: datetime) -> None:
    if quiz.opens_at and now < quiz.opens_at:
        raise HTTPException(409, "Bài kiểm tra chưa mở.")
    if quiz.closes_at and now >= quiz.closes_at:
        raise HTTPException(409, "Bài kiểm tra đã đóng.")


async def _submit_attempt(db: AsyncSession, user: User, quiz: Quiz, payload: SubmitQuizRequest) -> dict:
    _require_student(user)

    if not quiz.questions:
        raise HTTPException(status_code=400, detail="Bài kiểm tra chưa có câu hỏi.")

    attempt = await db.get(QuizSession, (quiz.id, user.id), with_for_update=True)
    if attempt is None or attempt.token != payload.attempt_token:
        raise HTTPException(status_code=409, detail="Lượt làm bài không còn hiệu lực. Hãy mở lại bài kiểm tra.")
    if attempt.submission_id is not None:
        existing = await db.get(QuizSubmission, attempt.submission_id)
        return _submission_payload(existing, quiz, existing.answers)
    now = datetime.now(timezone.utc)
    _require_open_quiz(quiz, now)
    if attempt.deadline is not None and now >= attempt.deadline:
        raise HTTPException(status_code=409, detail="Đã hết thời gian làm bài.")

    if payload.draft_version is not None and attempt.draft_version != payload.draft_version:
        raise HTTPException(409, "Bản nháp đã thay đổi. Tải lại lượt làm trước khi nộp.")

    validate_answers(quiz.questions, payload.answers)
    return await finalize(db, quiz, attempt, payload.answers, now)


async def finalize(db, quiz, attempt, answers, now):
    report = grade_quiz(quiz.questions, answers, quiz.pass_score, strict_question_ids=True)
    pending = any(q.kind == "essay" for q in quiz.questions)
    submission = QuizSubmission(
        quiz_id=quiz.id, user_id=attempt.user_id, answers=answers, submitted_at=now,
        score=report["score"], passed=not pending and report["passed"], pending_review=pending,
        time_spent=max(0, int((now - attempt.started_at).total_seconds())),
    )
    db.add(submission)
    await db.flush()
    attempt.submission_id = submission.id
    if pending:
        teacher = await db.scalar(select(Course.instructor_id).where(Course.id == quiz.course_id))
        notify(db, teacher, f"Có bài tự luận cần chấm · {quiz.title}", f"/courses/{quiz.course_id}/manage?essay={submission.id}#essays")
    notify(db, attempt.user_id, ("Đang chờ chấm · " if pending else "Đã có kết quả · ") + quiz.title, f"/results?quiz={quiz.id}")
    return _submission_payload(submission, quiz, answers)


async def finish_due_sessions(db):
    now = datetime.now(timezone.utc)
    sessions = list(await db.scalars(
        select(QuizSession).join(Quiz, Quiz.id == QuizSession.quiz_id)
        .join(Enrollment, (Enrollment.course_id == Quiz.course_id) & (Enrollment.user_id == QuizSession.user_id))
        .where(QuizSession.deadline <= now, QuizSession.submission_id.is_(None))
        .order_by(QuizSession.deadline).limit(50).with_for_update(of=QuizSession, skip_locked=True)
    ))
    if not sessions:
        return
    exams = {q.id: q for q in await db.scalars(select(Quiz).options(selectinload(Quiz.questions))
             .where(Quiz.id.in_([s.quiz_id for s in sessions])))}
    for session in sessions:
        quiz = exams.get(session.quiz_id)
        if quiz and quiz.questions:
            await finalize(db, quiz, session, session.draft_answers or {}, session.deadline)


@router.get("/reviews/pending/list")
async def pending_reviews(course_id: int, current_user: User = Depends(require_instructor),
                          db: AsyncSession = Depends(get_db), offset: int = Query(0, ge=0),
                          page_size: int | None = Query(None, ge=0, le=30),
                          focus: int | None = Query(None, gt=0)):
    await _check_course_ownership(course_id, current_user, db)
    base = (select(QuizSubmission, Quiz, User.name)
            .join(Quiz, Quiz.id == QuizSubmission.quiz_id).join(User, User.id == QuizSubmission.user_id)
            .where(Quiz.course_id == course_id, QuizSubmission.pending_review.is_(True)))
    # The course toolbar only needs a count, never the students' submitted text.
    if page_size is not None:
        total = await db.scalar(base.with_only_columns(func.count(QuizSubmission.id)))
        if page_size == 0:
            return {"total": total, "data": [], "nextOffset": None}
    if focus:
        base = base.order_by((QuizSubmission.id == focus).desc())
    rows = (await db.execute(base.options(selectinload(Quiz.questions))
                             .order_by(QuizSubmission.id).offset(offset).limit(page_size or 30))).all()
    items = [{"id": sub.id, "title": quiz.title, "student": name, "quiz": quiz.id,
              "submittedAt": sub.submitted_at,
              "essays": [{"id": q.id, "text": q.question_text, "answer": sub.answers.get(str(q.id), "")}
                         for q in quiz.questions if q.kind == "essay"]} for sub, quiz, name in rows]
    if page_size is None:
        return items  # Original list contract.
    end = offset + len(items)
    return {"total": total, "data": items, "nextOffset": end if items and end < total else None}


class EssayGrade(BaseModel):
    marks: dict[str, float]
    feedback: str = Field(min_length=1, max_length=2000, pattern=r"\S")


@router.post("/{quiz_id}/reviews/{submission_id}")
async def grade_essays(course_id: int, quiz_id: int, submission_id: int, payload: EssayGrade,
                       current_user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    await _check_course_ownership(course_id, current_user, db)
    quiz = await _get_quiz_or_404(quiz_id, course_id, db)
    sub = await db.get(QuizSubmission, submission_id, with_for_update=True)
    if not sub or sub.quiz_id != quiz_id or not sub.pending_review:
        raise HTTPException(409, "Không tìm thấy bài đang chờ chấm.")
    if set(payload.marks) != {str(q.id) for q in quiz.questions if q.kind == "essay"} or any(
            not 0 <= value <= 10 for value in payload.marks.values()):
        raise HTTPException(422, "Chấm đầy đủ từng câu tự luận theo thang điểm 10.")
    auto = grade_quiz(quiz.questions, sub.answers, quiz.pass_score, strict_question_ids=True)
    sub.score = (auto["correct_count"] + sum(payload.marks.values()) / 10) / len(quiz.questions)
    sub.passed = sub.score >= quiz.pass_score
    sub.review = {**payload.model_dump(), "grader": current_user.id, "graded_at": datetime.now(timezone.utc).isoformat()}
    sub.pending_review = False
    record_change(db, current_user.id, "quiz.grade", "quiz_submission", sub.id, score=sub.score)
    notify(db, sub.user_id, f"Đã chấm bài tự luận · {quiz.title}", f"/results?quiz={quiz.id}")
    return {"score": sub.score, "passed": sub.passed}


@standalone_router.get("/{quiz_id}/submissions", response_model=list[QuizSubmissionResponse])
async def list_my_submissions_standalone(
    quiz_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    result_quiz = await db.execute(
        select(Quiz)
        .options(selectinload(Quiz.questions))
        .where(Quiz.id == quiz_id)
    )
    quiz = result_quiz.scalar_one_or_none()
    if not quiz:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz not found")
    await require_course_access(db, current_user, quiz.course_id)
    result = await db.execute(
        select(QuizSubmission).where(
            QuizSubmission.quiz_id == quiz_id,
            QuizSubmission.user_id == current_user.id,
        )
    )
    return [
        _submission_payload(submission, quiz, submission.answers or {})
        for submission in result.scalars().all()
    ]
