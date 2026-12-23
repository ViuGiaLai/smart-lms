from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import case, select, func, desc

from app.core.database import get_db
from app.services.completion import outcomes
from app.services.quiz_service import grade_quiz
from app.models.outcomes import Certificate, EnrollmentRequest
from app.models.course import Course, CourseStatus
from app.models.lesson import Lesson
from app.services.lesson_order import ordered_lessons
from app.models.progress import Progress
from app.models.user import User, UserRole
from app.models.quiz import Quiz, QuizQuestion, QuizSubmission, QuizSession
from app.models.enrollment import Enrollment
from app.services.search_text import matches_text
from app.core.security import get_current_active_user
from app.services.enrollment_service import assignment_scope, enrolled_course_ids
from datetime import datetime, timezone
from fastapi import HTTPException, status

router = APIRouter(prefix="/student", tags=["Student"])


async def _visible_course_ids(current_user: User, db: AsyncSession) -> list[int]:
    """Course scope: students see enrolled courses, instructors see owned ones, admin sees all."""
    role = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
    if role == "student":
        # Dùng chung logic với /courses/enrolled: chỉ bảng enrollments (nguồn duy nhất).
        from app.models.enrollment import Enrollment
        return list(await db.scalars(select(Enrollment.course_id).join(Course, Enrollment.course_id == Course.id)
                       .where(Enrollment.user_id == current_user.id, Course.status == CourseStatus.published)))
    if role == "instructor":
        res = await db.execute(
            select(Course.id).where(Course.instructor_id == current_user.id)
        )
    else:
        res = await db.execute(select(Course.id))
    return [row[0] for row in res.all()]


@router.get("/dashboard")
async def get_student_dashboard(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Aggregate enrolled-course progress and time from consecutive study events."""
    from app.services.enrollment_service import (
        compute_streak,
        compute_longest_streak,
    )
    from datetime import date, datetime, timedelta

    course_ids = set(await _visible_course_ids(current_user, db)) if current_user.role == UserRole.student else set()

    # 2) Một truy vấn duy nhất lấy tiến độ từng bài + khóa chứa bài đó
    #    (join lessons để quy bài học về khóa, phục vụ thống kê theo khóa).
    rows = await db.execute(
        select(
            Lesson.course_id,
            Progress.is_completed,
            Progress.last_position,
            Progress.percent_complete,
            Progress.updated_at,
            Progress.started_at,
            Progress.completed_at,
        )
        .join(Lesson, Lesson.id == Progress.lesson_id)
        .where(Progress.user_id == current_user.id, Lesson.course_id.in_(course_ids))
    )

    total_completed_lessons = 0
    total_in_progress_lessons = 0
    from app.models.learning_event import LearningEvent
    timeline = (LearningEvent.created_at, LearningEvent.id)
    pulses = select(
        LearningEvent.event_type.label("kind"), LearningEvent.lesson_id.label("lesson"),
        func.lag(LearningEvent.lesson_id).over(order_by=timeline).label("previous_lesson"),
        func.extract("epoch", LearningEvent.created_at - func.lag(LearningEvent.created_at).over(
            order_by=timeline)).label("seconds"),
    ).where(LearningEvent.user_id == current_user.id, LearningEvent.course_id.in_(course_ids),
            LearningEvent.event_type.in_(("study_start", "study_pulse"))).subquery()
    # A seek or a resume position says nothing about elapsed time. Count only
    # consecutive active intervals, with video lessons as a subset of study time.
    study_seconds, video_seconds = (await db.execute(
        select(func.sum(pulses.c.seconds),
               func.sum(pulses.c.seconds).filter(func.nullif(Lesson.video_url, "").is_not(None)))
        .select_from(pulses).join(Lesson, Lesson.id == pulses.c.lesson)
        .where(pulses.c.kind == "study_pulse", pulses.c.lesson == pulses.c.previous_lesson,
               pulses.c.seconds.between(0, 45), Lesson.course_id.in_(course_ids))
    )).one()
    activity_dates: set[date] = set()
    started_courses = set()
    learning_timezone = timezone(timedelta(hours=7))
    for course_id, is_completed, last_position, percent, updated_at, started_at, completed_at in rows.all():
        if not (is_completed or last_position or percent):
            continue
        started_courses.add(course_id)
        if is_completed:
            total_completed_lessons += 1
        else:
            total_in_progress_lessons += 1
        for stamp in (updated_at, started_at, completed_at):
            if stamp is None:
                continue
            if stamp.tzinfo is not None:
                stamp = stamp.astimezone(learning_timezone)
            activity_dates.add(stamp.date())

    # Capture intervening study days even when progress rows were updated later.
    event_day = func.date(func.timezone("Asia/Ho_Chi_Minh", LearningEvent.created_at))
    activity_dates.update(await db.scalars(select(event_day).where(
        LearningEvent.user_id == current_user.id, LearningEvent.course_id.in_(course_ids),
        LearningEvent.event_type == "study_pulse").distinct()))
    today = datetime.now(learning_timezone).date()
    monday = today - timedelta(days=today.weekday())
    decisions = await outcomes(db, current_user.id, course_ids)
    total_completed_courses = sum(value["isComplete"] for value in decisions.values())
    total_in_progress_courses = sum(not decisions.get(cid, {}).get("isComplete") for cid in started_courses)

    return {
        "success": True,
        "message": "Student stats retrieved successfully",
        "data": {
            # `totalCompleted` / `totalInProgress` là số KHÓA HỌC (đúng như tên gọi
            # và như UI đang hiển thị). Thống kê theo bài học nằm ở 2 trường riêng.
            "totalEnrolled": len(course_ids),
            "totalCompleted": total_completed_courses,
            "totalInProgress": total_in_progress_courses,
            "totalNotStarted": len(course_ids) - total_completed_courses - total_in_progress_courses,
            "totalCompletedLessons": total_completed_lessons,
            "totalInProgressLessons": total_in_progress_lessons,
            "totalWatchTime": int(video_seconds or 0),
            "studySeconds": int(study_seconds or 0),
            "weekActivity": [(monday + timedelta(days=i)) in activity_dates for i in range(7)],
            "todayIndex": today.weekday(),
            "currentStreak": compute_streak(activity_dates, today),
            "longestStreak": compute_longest_streak(activity_dates),
        },
    }


@router.get("/admissions")
async def my_requests(offset: int = Query(0, ge=0), current_user: User = Depends(get_current_active_user),
                      db: AsyncSession = Depends(get_db)):
    if current_user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên được xem yêu cầu ghi danh cá nhân.")
    rows = (await db.execute(select(EnrollmentRequest, Course)
            .join(Course, Course.id == EnrollmentRequest.course_id)
            .where(EnrollmentRequest.user_id == current_user.id, EnrollmentRequest.state == "pending",
                   ~select(Enrollment.id).where(Enrollment.user_id == current_user.id,
                                                Enrollment.course_id == Course.id).exists())
            .order_by(EnrollmentRequest.requested_at.desc(), Course.id).offset(offset).limit(11))).all()
    data = []
    for request, course in rows[:10]:
        visible = course.status == CourseStatus.published and not course.is_internal
        data.append({"courseId": str(course.id), "title": course.title if visible else None,
                     "requestedAt": request.requested_at,
                     "requiresApproval": bool(visible and course.needs_approval)})
    return {"data": data, "nextOffset": offset + 10 if len(rows) > 10 else None}


@router.delete("/admissions/{course_id}")
async def withdraw_request(course_id: int, requested_at: datetime, current_user: User = Depends(get_current_active_user),
                           db: AsyncSession = Depends(get_db)):
    if current_user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên được rút yêu cầu của mình.")
    await db.get(Course, course_id, with_for_update=True)
    request = await db.get(EnrollmentRequest, (course_id, current_user.id), with_for_update=True)
    if not request or request.state != "pending" or requested_at != request.requested_at:
        raise HTTPException(409, "Yêu cầu đã thay đổi. Hãy tải lại để xem trạng thái mới.")
    request.state = "withdrawn"
    from app.services.audit_service import record_change
    record_change(db, current_user.id, "course.withdraw", "course", course_id)
    return {"state": request.state}


@router.get("/assignments")
async def student_assignments(
    offset: int = Query(0, ge=0),
    state: Literal["all", "open", "late", "overdue", "submitted", "graded"] = "all",
    q: str = Query("", max_length=90),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    from app.models.assignment import Assignment, AssignmentSubmission
    from app.models.enrollment import Enrollment

    if current_user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên có danh sách bài tập cá nhân.")
    latest_attempt = select(func.max(AssignmentSubmission.attempt)).where(
        AssignmentSubmission.assignment_id == Assignment.id, AssignmentSubmission.student_id == current_user.id,
    ).correlate(Assignment).scalar_subquery()
    now = datetime.now(timezone.utc)
    deadline = func.coalesce(Assignment.late_until, Assignment.due_at)
    phase = case(
        (AssignmentSubmission.graded_at.is_not(None), "graded"),
        (AssignmentSubmission.id.is_not(None), "submitted"),
        (deadline <= now, "overdue"),
        (Assignment.due_at <= now, "late"),
        else_="open",
    )
    query = (
        select(Assignment, Course.title, AssignmentSubmission, phase)
        .join(Course, Course.id == Assignment.course_id)
        .join(Enrollment, Enrollment.course_id == Course.id)
        .outerjoin(AssignmentSubmission, (AssignmentSubmission.assignment_id == Assignment.id)
                   & (AssignmentSubmission.student_id == current_user.id)
                   & (AssignmentSubmission.attempt == latest_attempt))
        .where(Enrollment.user_id == current_user.id, Course.status == CourseStatus.published,
               assignment_scope(current_user.id))
    )
    if q.strip():
        query = query.where(matches_text(Assignment.title, q.strip()) | matches_text(Course.title, q.strip()))
    if state != "all":
        query = query.where(phase == state)
    priority = case((phase.in_(("open", "late")), 0), (phase == "submitted", 1),
                    (phase == "graded", 2), else_=3)
    action_by = case((phase == "late", Assignment.late_until), (phase == "open", Assignment.due_at))
    rows = (await db.execute(query.order_by(priority, action_by.asc().nulls_last(),
                             AssignmentSubmission.submitted_at.desc().nulls_last(), Assignment.id.desc())
                             .offset(offset).limit(21))).all()
    data = []
    for item, course, submission, phase_name in rows[:20]:
        data.append({"id": item.id, "title": item.title, "courseTitle": course, "dueAt": item.due_at,
                     "lateUntil": item.late_until, "status": phase_name,
                     "attempts": submission.attempt if submission else 0, "maxAttempts": item.max_attempts,
                     "canSubmit": (not item.due_at or (item.late_until or item.due_at) > now)
                     and (not submission or submission.attempt < item.max_attempts), "score": submission.score if submission else None, "maxScore": item.max_score,
                     "href": f"/courses/{item.course_id}?assignment={item.id}#assignments"})
    return {"data": data, "nextOffset": offset + 20 if len(rows) > 20 else None}


@router.get("/lesson-options/{course_id}")
async def lesson_options(course_id: int, current_user: User = Depends(get_current_active_user),
                         db: AsyncSession = Depends(get_db)):
    from app.services.enrollment_service import require_course_access
    if current_user.role != UserRole.student:
        raise HTTPException(403, "Chỉ dành cho học viên.")
    await require_course_access(db, current_user, course_id)
    rows = await db.execute(ordered_lessons(course_id, Lesson.id, Lesson.title, Progress.is_completed, Lesson.is_required)
        .outerjoin(Progress, (Progress.lesson_id == Lesson.id) & (Progress.user_id == current_user.id)))
    return [{"id": lesson_id, "title": title, "completed": bool(done), "required": required}
            for lesson_id, title, done, required in rows]


@router.get("/upcoming-assignments")
async def upcoming_assignments(include_quizzes: bool = False, include_meetings: bool = False,
                               current_user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    from app.models.assignment import Assignment, AssignmentSubmission
    from app.models.enrollment import Enrollment

    if current_user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên có lịch nộp bài cá nhân.")
    submitted = select(AssignmentSubmission.id).where(
        AssignmentSubmission.assignment_id == Assignment.id,
        AssignmentSubmission.student_id == current_user.id,
    ).exists()
    now = datetime.now(timezone.utc)
    deadline = case((Assignment.due_at < now, Assignment.late_until), else_=Assignment.due_at)
    rows = (await db.execute(
        select(Assignment, Course.title)
        .join(Course, Course.id == Assignment.course_id)
        .join(Enrollment, Enrollment.course_id == Course.id)
        .where(Enrollment.user_id == current_user.id, Course.status == CourseStatus.published,
               assignment_scope(current_user.id), deadline >= now, ~submitted)
        .order_by(deadline, Assignment.id).limit(8)
    )).all()
    items = [
        {"id": item.id, "title": item.title, "courseTitle": course_title,
         "kind": "late" if item.due_at < now else "assignment",
         "dueAt": item.late_until if item.due_at < now else item.due_at,
         "href": f"/courses/{item.course_id}?assignment={item.id}#assignments"}
        for item, course_title in rows
    ]
    if include_meetings:
        from app.models.teaching import ClassMeeting, ClassMembership, CourseClass
        meetings = await db.execute(
            select(ClassMeeting, CourseClass.name)
            .join(CourseClass, CourseClass.id == ClassMeeting.class_id)
            .join(ClassMembership, ClassMembership.class_id == CourseClass.id)
            .join(Enrollment, Enrollment.id == ClassMembership.enrollment_id)
            .where(Enrollment.user_id == current_user.id, Enrollment.course_id == CourseClass.course_id,
                   ClassMeeting.ends_at > now)
            .order_by(ClassMeeting.starts_at, ClassMeeting.id).limit(8))
        for meeting, name in meetings:
            items.append({"id": f"meeting-{meeting.id}", "title": meeting.title, "courseTitle": name,
                          "kind": "live" if meeting.starts_at <= now else "meeting",
                          "dueAt": meeting.starts_at, "href": f"/classes/{meeting.class_id}#meeting-{meeting.id}"})
    if include_quizzes:
        from app.api.v1.calendar import VIETNAM
        due = case((Quiz.opens_at > now, Quiz.opens_at), else_=func.coalesce(QuizSession.deadline, Quiz.closes_at))
        tests = (await db.execute(
            select(Quiz, Course.title, due, QuizSession.quiz_id)
            .join(Course, Course.id == Quiz.course_id)
            .outerjoin(QuizSession, (QuizSession.quiz_id == Quiz.id) & (QuizSession.user_id == current_user.id)
                       & QuizSession.submission_id.is_(None))
            .join(Enrollment, Enrollment.course_id == Course.id)
            .outerjoin(QuizSubmission, (QuizSubmission.quiz_id == Quiz.id) &
                       (QuizSubmission.user_id == current_user.id))
            .where(Enrollment.user_id == current_user.id, Course.status == CourseStatus.published,
                   due > now, Quiz.is_required, Quiz.questions.any())
            .group_by(Quiz.id, Course.title, QuizSession.quiz_id, QuizSession.deadline)
            .having(func.count(QuizSubmission.id).filter(
                QuizSubmission.passed | QuizSubmission.pending_review) == 0,
                Quiz.max_attempts.is_(None) | (func.count(QuizSubmission.id) < Quiz.max_attempts))
            .order_by(due, Quiz.id).limit(8)
        )).all()
        for quiz, title, effective, running in tests:
            future = quiz.opens_at and quiz.opens_at > now
            items.append({"id": f"quiz-{quiz.id}", "title": quiz.title, "courseTitle": title,
                          "kind": "opens" if future else "resume" if running else "quiz",
                          "dueAt": effective,
                          "href": f"/calendar?date={effective.astimezone(VIETNAM).date()}" if future
                          else f"/quiz/{quiz.id}?courseId={quiz.course_id}"})
    return {"data": sorted(items, key=lambda item: item["dueAt"])[:8]}


async def _course_choices(db: AsyncSession, user_id: int, results: bool):
    query = (select(Course.id, Course.title)
             .join(Enrollment, Enrollment.course_id == Course.id)
             .join(Quiz, Quiz.course_id == Course.id)
             .where(Enrollment.user_id == user_id))
    if results:
        query = query.join(QuizSubmission, QuizSubmission.quiz_id == Quiz.id).where(QuizSubmission.user_id == user_id)
    else:
        query = query.where(Course.status == CourseStatus.published)
    return [{"id": str(cid), "title": title} for cid, title in
            await db.execute(query.distinct().order_by(Course.title, Course.id))]


@router.get("/quizzes")
async def get_my_quizzes(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
    offset: int = Query(0, ge=0), course_id: int | None = Query(None, gt=0),
    q: str = Query("", max_length=90),
    state: Literal["all", "active", "available", "upcoming", "pending", "passed", "closed"] = "all",
):
    if current_user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên có danh sách bài kiểm tra cá nhân.")
    uid = current_user.id
    attempts = (select(QuizSubmission.quiz_id.label("qid"), func.count().label("used"),
                       func.max(QuizSubmission.score).filter(~QuizSubmission.pending_review).label("best"),
                       func.bool_or(QuizSubmission.passed & ~QuizSubmission.pending_review).label("passed"),
                       func.bool_or(QuizSubmission.pending_review).label("pending"))
                .where(QuizSubmission.user_id == uid).group_by(QuizSubmission.quiz_id).subquery())
    base = (select(Quiz.id).join(Course, Course.id == Quiz.course_id)
            .join(Enrollment, Enrollment.course_id == Course.id)
            .outerjoin(attempts, attempts.c.qid == Quiz.id)
            .where(Enrollment.user_id == uid, Course.status == CourseStatus.published))
    total, passed = (await db.execute(base.with_only_columns(
        func.count(Quiz.id), func.count(Quiz.id).filter(attempts.c.passed)))).one()
    if course_id:
        base = base.where(Quiz.course_id == course_id)
    if q.strip():
        base = base.where(matches_text(Quiz.title, q.strip()) | matches_text(Course.title, q.strip()))
    question_count = select(func.count(QuizQuestion.id)).where(QuizQuestion.quiz_id == Quiz.id).scalar_subquery()
    active = QuizSession.quiz_id.is_not(None)
    now = datetime.now(timezone.utc)
    priority = case((active, 0), (Quiz.closes_at <= now, 4), (attempts.c.passed | attempts.c.pending, 3),
                    (Quiz.opens_at > now, 2), else_=1)
    base = base.outerjoin(QuizSession, (QuizSession.quiz_id == Quiz.id)
                          & (QuizSession.user_id == uid) & QuizSession.submission_id.is_(None))
    if state != "all":
        in_window = ((Quiz.opens_at.is_(None) | (Quiz.opens_at <= now))
                     & (Quiz.closes_at.is_(None) | (Quiz.closes_at > now)))
        remaining = Quiz.max_attempts.is_(None) | (func.coalesce(attempts.c.used, 0) < Quiz.max_attempts)
        base = base.where({
            "active": active & in_window & (QuizSession.deadline.is_(None) | (QuizSession.deadline > now)),
            "available": ~active & in_window & remaining & attempts.c.pending.is_not(True) & Quiz.questions.any(),
            "upcoming": Quiz.opens_at > now,
            "pending": attempts.c.pending,
            "passed": attempts.c.passed,
            "closed": (Quiz.closes_at <= now) | (~remaining & ~active),
        }[state])
    rows = (await db.execute(base.with_only_columns(Quiz, Course.title, question_count, attempts.c.used, attempts.c.best,
                               attempts.c.passed, attempts.c.pending, active, QuizSession.deadline)
            .order_by(priority, func.coalesce(QuizSession.deadline, Quiz.closes_at).asc().nulls_last(),
                      Quiz.id.desc()).offset(offset).limit(21))).all()
    data = [{
        "id": str(quiz.id), "courseId": str(quiz.course_id), "courseTitle": title,
        "title": quiz.title, "description": quiz.description, "timeLimit": quiz.time_limit,
        "opensAt": quiz.opens_at, "closesAt": quiz.closes_at, "maxAttempts": quiz.max_attempts,
        "isRequired": quiz.is_required, "passScore": quiz.pass_score, "isAiGenerated": quiz.is_ai_generated, "questionCount": count,
        "active": running, "deadline": deadline,
        "attempt": {"count": used, "best": best, "passed": won, "pending": pending} if used else None,
    } for quiz, title, count, used, best, won, pending, running, deadline in rows[:20]]
    return {"success": True, "data": data, "nextOffset": offset + 20 if len(rows) > 20 else None,
            "total": total, "passed": passed, "courses": await _course_choices(db, uid, False) if not offset else []}


@router.get("/results")
async def get_my_results(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
    offset: int = Query(0, ge=0), course_id: int | None = Query(None, gt=0),
    state: Literal["all", "pending", "passed", "failed"] = "all",
    quiz_id: int | None = Query(None, gt=0),
):
    """Retain personal grade history when a course is archived."""
    if current_user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên có kết quả học tập cá nhân.")
    uid = current_user.id
    base = (select(QuizSubmission.id).join(Quiz, Quiz.id == QuizSubmission.quiz_id)
            .join(Course, Course.id == Quiz.course_id).join(Enrollment, Enrollment.course_id == Course.id)
            .where(QuizSubmission.user_id == uid, Enrollment.user_id == uid))
    graded = ~QuizSubmission.pending_review
    if quiz_id:
        base = base.where(Quiz.id == quiz_id)
    if course_id:
        base = base.where(Course.id == course_id)
    total, marked, passed, avg, best = (await db.execute(base.with_only_columns(
        func.count(QuizSubmission.id), func.count().filter(graded),
        func.count().filter(graded & QuizSubmission.passed), func.avg(QuizSubmission.score).filter(graded),
        func.max(QuizSubmission.score).filter(graded)))).one()
    if state != "all":
        base = base.where({"pending": QuizSubmission.pending_review, "passed": graded & QuizSubmission.passed,
                           "failed": graded & ~QuizSubmission.passed}[state])
    questions = select(func.count(QuizQuestion.id)).where(QuizQuestion.quiz_id == Quiz.id).scalar_subquery()
    rows = (await db.execute(base.with_only_columns(QuizSubmission, Quiz, Course.title, Course.status, questions)
            .order_by(QuizSubmission.submitted_at.desc(), QuizSubmission.id.desc()).offset(offset).limit(21))).all()
    data = [{
        "id": sub.id, "quizId": str(quiz.id) if course_status == CourseStatus.published else None,
        "quizTitle": quiz.title, "isRequired": quiz.is_required, "lessonId": quiz.lesson_id if course_status == CourseStatus.published else None,
        "courseId": str(quiz.course_id), "courseTitle": title, "score": None if sub.pending_review else sub.score,
        "passed": bool(sub.passed and not sub.pending_review), "pendingReview": sub.pending_review,
        "feedback": (sub.review or {}).get("feedback") if not sub.pending_review else None,
        "submittedAt": sub.submitted_at, "totalQuestions": count,
    } for sub, quiz, title, course_status, count in rows[:20]]
    return {"success": True, "data": data, "nextOffset": offset + 20 if len(rows) > 20 else None,
            "courses": await _course_choices(db, uid, True) if not offset else [],
            "summary": {"total": total, "graded": marked, "average": avg, "best": best,
                        "passRate": passed / marked if marked else None}}


@router.get("/results/{submission_id}")
async def review_my_attempt(submission_id: int, current_user: User = Depends(get_current_active_user),
                            db: AsyncSession = Depends(get_db)):
    """Review one submitted attempt. Keep marks and corrections private until grading finishes."""
    if current_user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên được xem bài làm cá nhân.")
    row = (await db.execute(
        select(QuizSubmission, Quiz)
        .join(Quiz, Quiz.id == QuizSubmission.quiz_id)
        .join(Course, Course.id == Quiz.course_id)
        .join(Enrollment, Enrollment.course_id == Course.id)
        .where(QuizSubmission.id == submission_id, QuizSubmission.user_id == current_user.id,
               Enrollment.user_id == current_user.id, Course.status == CourseStatus.published)
    )).one_or_none()
    if row is None:
        raise HTTPException(404, "Không tìm thấy lượt nộp.")
    submission, quiz = row
    questions = (await db.scalars(select(QuizQuestion).where(QuizQuestion.quiz_id == quiz.id)
                                 .order_by(QuizQuestion.order_index, QuizQuestion.id))).all()
    answers = submission.answers or {}
    results = grade_quiz(questions, answers, quiz.pass_score, strict_question_ids=True)["results"]
    pending = submission.pending_review
    review = {} if pending else submission.review or {}
    items = []
    for question, result in zip(questions, results):
        key = str(question.id)
        item = {"id": question.id, "kind": question.kind, "text": question.question_text,
                "answer": answers.get(key), "options": [
                    {"key": option["key"], "text": option["text"]} for option in question.options or []
                ]}
        if not pending:
            if question.kind == "essay":
                item["mark"] = review.get("marks", {}).get(key)
            else:
                item.update(correct=result["is_correct"], expected=question.correct_answer,
                            explanation=question.explanation)
        items.append(item)
    return {"courseId": quiz.course_id, "lessonId": quiz.lesson_id,
            "pending": pending, "score": None if pending else submission.score,
            "seconds": submission.time_spent, "feedback": review.get("feedback"), "questions": items}


class RecallAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    answer: str = Field(min_length=1, max_length=2000)


@router.post("/results/{submission_id}/practice/{question_id}")
async def practice_result(submission_id: int, question_id: int, payload: RecallAnswer,
                          current_user: User = Depends(get_current_active_user),
                          db: AsyncSession = Depends(get_db)):
    """Private recall after grading. No attempt, official mark or progress mutation."""
    if current_user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên được luyện lại bài làm.")
    question = await db.scalar(select(QuizQuestion)
        .join(Quiz, Quiz.id == QuizQuestion.quiz_id)
        .join(QuizSubmission, QuizSubmission.quiz_id == Quiz.id)
        .join(Course, Course.id == Quiz.course_id)
        .join(Enrollment, Enrollment.course_id == Course.id)
        .where(QuizSubmission.id == submission_id, QuizQuestion.id == question_id,
               QuizSubmission.user_id == current_user.id, Enrollment.user_id == current_user.id,
               QuizSubmission.pending_review.is_(False), Course.status == CourseStatus.published))
    if not question:
        raise HTTPException(404, "Không tìm thấy câu hỏi đã chấm.")
    if question.kind == "essay":
        raise HTTPException(422, "Câu tự luận cần nhận xét của giảng viên.")
    result = grade_quiz([question], {str(question.id): payload.answer}, strict_question_ids=True)
    return {"correct": result["results"][0]["is_correct"]}


def generate_certificate_code(course_id: int, user_id: int) -> str:
    """Sinh mã chứng chỉ định danh duy nhất có chữ ký HMAC-SHA256 chống giả mạo."""
    import hashlib
    import hmac
    from app.core.config import settings

    secret = (settings.SECRET_KEY or "smart-lms-secret").encode("utf-8")
    msg = f"cert:v1:{int(course_id)}:{int(user_id)}".encode("utf-8")
    sig = hmac.new(secret, msg, hashlib.sha256).hexdigest()[:8].upper()
    return f"SLMS-{int(course_id):04d}-{int(user_id):05d}-{sig}"


@router.get("/certificates/{course_id}")
async def get_certificate(
    course_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    if current_user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên có thể xem chứng nhận của mình.")
    decision = (await outcomes(db, current_user.id, [course_id], details=True)).get(course_id)
    if not decision:
        raise HTTPException(404, "Bạn chưa ghi danh hoặc khóa học không còn mở.")
    course = await db.get(Course, course_id)
    entry = await db.scalar(select(Certificate).where(
        Certificate.course_id == course_id, Certificate.user_id == current_user.id))
    code = entry.code if entry and decision["isEligible"] else None
    return {"success": True, "data": {
        **decision, "courseId": str(course_id), "courseTitle": course.title,
        "studentName": current_user.name, "studentEmail": current_user.email,
        "certificateCode": code, "issuedAt": entry.issued_at if code else None,
        "verificationUrl": f"/api/v1/public/certificates/verify/{code}" if code else None,
    }}


@router.post("/certificates/{course_id}")
async def issue_certificate(course_id: int, current_user: User = Depends(get_current_active_user),
                            db: AsyncSession = Depends(get_db)):
    from sqlalchemy.dialects.postgresql import insert
    from app.services.audit_service import record_change
    from secrets import token_hex

    data = (await get_certificate(course_id, current_user, db))["data"]
    if not data["isEligible"]:
        raise HTTPException(409, data["reasons"][0])
    code = "SLMS-" + token_hex(16).upper()
    created = await db.scalar(insert(Certificate).values(course_id=course_id, user_id=current_user.id, code=code)
                              .on_conflict_do_nothing().returning(Certificate.id))
    if created:
        record_change(db, current_user.id, "certificate.issue", "certificate", created, courseId=course_id)
    return await get_certificate(course_id, current_user, db)


@router.get("/mastery")
async def get_student_mastery_overview(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Phân tích năng lực thực tế của học viên:
    - Không chỉ đo % hoàn thành bài giảng (80%) mà phân tích thực chất độ hiểu kiến thức,
      điểm mạnh, phần còn yếu, lỗi thường gặp và đề xuất ôn tập cá nhân hóa.
    """
    from app.models.mastery import StudentTopicMastery

    course_ids = await enrolled_course_ids(db, current_user.id)
    if not course_ids:
        return {"success": True, "data": {"courses": [], "overallMastery": None}}

    # Lấy thông tin các khóa học
    c_res = await db.execute(select(Course).where(Course.id.in_(course_ids)))
    courses = c_res.scalars().all()
    active = {course.id for course in courses if course.status == CourseStatus.published}

    # Lấy các bản ghi mastery đã lưu
    m_res = await db.execute(
        select(StudentTopicMastery).where(
            StudentTopicMastery.user_id == current_user.id,
            StudentTopicMastery.course_id.in_(course_ids),
        )
    )
    existing_mastery = m_res.scalars().all()
    mastery_by_course: dict[int, list[StudentTopicMastery]] = {}
    for m in existing_mastery:
        mastery_by_course.setdefault(m.course_id, []).append(m)

    assessments = (await db.execute(
        select(Quiz.course_id, Quiz.title, Quiz.lesson_id, func.avg(QuizSubmission.score),
               func.count(QuizSubmission.id), func.max(QuizSubmission.submitted_at))
        .join(QuizSubmission, QuizSubmission.quiz_id == Quiz.id)
        .where(QuizSubmission.user_id == current_user.id, QuizSubmission.pending_review.is_(False), Quiz.course_id.in_(course_ids))
        .group_by(Quiz.course_id, Quiz.id, Quiz.title).order_by(Quiz.id)
    )).all()
    quiz_topics = {}
    for course_id, title, lesson_id, score, attempts, latest in assessments:
        quiz_topics.setdefault(course_id, []).append({
            "topicName": title, "lessonId": lesson_id if course_id in active else None, "masteryScore": round(float(score) * 100, 1),
            "attemptsCount": attempts, "lastAssessedAt": latest,
            "strongPoints": [], "weakPoints": [], "recommendedNextStep": None,
        })

    course_results = []
    total_scores = []
    for course in courses:
        topics_data = [
            {"topicName": m.topic_name, "masteryScore": m.mastery_score,
             "attemptsCount": m.attempts_count, "lastAssessedAt": m.updated_at,
             "strongPoints": m.strong_points or [], "weakPoints": m.weak_points or [],
             "recommendedNextStep": m.recommended_next_step}
            for m in mastery_by_course.get(course.id, []) if m.attempts_count > 0
        ] or quiz_topics.get(course.id, [])
        if not topics_data:
            continue

        avg_score = (
            round(sum(t["masteryScore"] for t in topics_data) / len(topics_data), 1)
            if topics_data
            else 0.0
        )
        total_scores.append(avg_score)

        course_results.append({
            "courseId": course.id,
            "courseTitle": course.title,
            "category": course.category or "Đa lĩnh vực",
            "gradeLabel": course.grade_label or course.level,
            "overallMastery": avg_score,
            "topics": topics_data,
            "strongAreas": [t["topicName"] for t in topics_data if t["masteryScore"] >= 75.0],
            "needsReviewAreas": [t["topicName"] for t in topics_data if t["masteryScore"] < 75.0],
        })

    overall_avg = round(sum(total_scores) / len(total_scores), 1) if total_scores else None

    return {
        "success": True,
        "data": {
            "overallMastery": overall_avg,
            "courses": course_results,
        },
    }


