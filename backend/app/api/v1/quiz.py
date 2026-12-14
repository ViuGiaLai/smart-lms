from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status, Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.api.v1.question_bank import quiz_snapshots
from app.core.security import get_current_active_user, require_instructor
from app.models.course import Course, CourseStatus
from app.models.lesson import Lesson
from app.models.quiz import Quiz, QuizQuestion, QuizSession, QuizSubmission
from app.models.user import User, UserRole
from app.schemas.quiz import (
    QuizCreate,
    QuizDraftRequest,
    QuizUpdate,
    QuizResponse,
    QuizStudentResponse,
    SubmitQuizRequest,
    QuizSubmissionResponse,
)
from app.services.enrollment_service import require_course_access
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


def quiz_is_open(quiz: Quiz, now: datetime) -> bool:
    return (quiz.opens_at is None or quiz.opens_at <= now) and (quiz.closes_at is None or quiz.closes_at > now)


def _student_quiz_response(quiz: Quiz, user: User) -> QuizStudentResponse:
    """Return quiz content without the answer key before submission."""
    response = QuizStudentResponse.model_validate(quiz)
    if user.role == UserRole.student and not quiz_is_open(quiz, datetime.now(timezone.utc)):
        response.questions = []
    return response


def _submission_payload(
    submission: QuizSubmission,
    quiz: Quiz,
    answers: dict[str, str],
) -> dict:
    results = []
    for question in quiz.questions:
        selected = answers.get(str(question.id))
        results.append(
            {
                "question_id": question.id,
                "selected": selected,
                "correct_answer": question.correct_answer,
                "is_correct": bool(
                    selected
                    and selected.strip().upper() == question.correct_answer.strip().upper()
                ),
                "explanation": question.explanation or "",
                "question_text": question.question_text,
            }
        )
    return {
        "id": submission.id,
        "quiz_id": submission.quiz_id,
        "user_id": submission.user_id,
        "score": submission.score,
        "passed": submission.passed,
        "answers": submission.answers,
        "submitted_at": submission.submitted_at,
        "correct_count": sum(item["is_correct"] for item in results),
        "total_questions": len(results),
        "results": results,
    }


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
           ("lesson_id", "opens_at", "closes_at", "time_limit", "pass_score")):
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
    return _student_quiz_response(quiz, current_user)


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
    await db.execute(
        insert(QuizSession)
        .values(quiz_id=quiz.id, user_id=current_user.id, token=uuid4().hex, started_at=now, deadline=deadline)
        .on_conflict_do_nothing(index_elements=[QuizSession.quiz_id, QuizSession.user_id])
    )
    attempt = await db.get(QuizSession, (quiz.id, current_user.id), with_for_update=True)
    if attempt.submission_id is not None or (attempt.deadline is not None and attempt.deadline <= now):
        attempt.token = uuid4().hex
        attempt.started_at = now
        attempt.deadline = deadline
        attempt.submission_id = None
        attempt.draft_answers = {}
        attempt.draft_version = 0
    return {"attempt_token": attempt.token, "deadline": attempt.deadline, "started_at": attempt.started_at,
            "answers": attempt.draft_answers or {}, "version": attempt.draft_version}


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
    if attempt.draft_version != payload.version:
        raise HTTPException(409, "Bản nháp đã thay đổi. Tải lại lượt làm để tiếp tục.")
    options = {str(q.id): {str(opt["key"]) for opt in q.options} for q in quiz.questions}
    if any(answer not in options.get(key, set()) for key, answer in payload.answers.items()):
        raise HTTPException(422, "Đáp án không thuộc đề kiểm tra.")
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

    valid_answers = {str(question.id) for question in quiz.questions}
    if not payload.answers.keys() <= valid_answers:
        raise HTTPException(status_code=422, detail="Bài nộp chứa câu hỏi không thuộc đề kiểm tra.")
    score_data = grade_quiz(quiz.questions, payload.answers, quiz.pass_score, strict_question_ids=True)

    submission = QuizSubmission(
        quiz_id=quiz.id,
        user_id=user.id,
        answers=payload.answers,
        score=score_data["score"],
        passed=score_data["passed"],
        time_spent=max(0, int((now - attempt.started_at).total_seconds())),
    )
    db.add(submission)
    await db.flush()
    attempt.submission_id = submission.id
    await db.refresh(submission)
    return _submission_payload(submission, quiz, payload.answers)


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
