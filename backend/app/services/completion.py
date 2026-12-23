"""One batched decision for the dashboard, enrollment, student and verifier."""
from collections import defaultdict
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.assignment import Assignment, AssignmentSubmission
from app.models.course import Course, CourseStatus
from app.models.enrollment import Enrollment
from app.models.lesson import Lesson
from app.models.outcomes import Certificate
from app.models.progress import Progress
from app.models.quiz import Quiz, QuizSession, QuizSubmission
from app.models.course_section import CourseSection
from app.models.teaching import ClassGradeExemption, ClassGradePolicy, ClassMembership, PublishedClassGrade


def next_activity(rows: list[dict], lessons_done: bool) -> dict | None:
    """Prefer a running attempt, then mandatory reading, then the earliest open deadline."""
    priority = {"resume": 0, "study": 1, "open": 2, "late": 2, "upcoming": 3,
                "pending": 4, "finalizing": 4, "closed": 5, "exhausted": 5,
                "unavailable": 5, "unpublished": 6}
    candidates = (item for item in rows if item.get("availability") in priority
                  and (lessons_done or item["availability"] in ("study", "resume")))
    return min(candidates, key=lambda item: (
        priority[item["availability"]], item.get("actionAt") or datetime.max.replace(tzinfo=timezone.utc)
    ), default=None)


def quiz_availability(now, *, passed, pending, active, deadline, opens, closes, limit, used, has_questions):
    if passed:
        return "done", None
    if pending:
        return "pending", None
    if active:
        end = min((t for t in (deadline, closes) if t), default=None)
        return ("finalizing", None) if end and end <= now else ("resume", end)
    if closes and closes <= now:
        return "closed", None
    if limit and used >= limit:
        return "exhausted", None
    if not has_questions:
        return "unavailable", None
    if opens and opens > now:
        return "upcoming", opens
    return "open", closes


async def outcomes(db: AsyncSession, uid: int, ids, *, details: bool = False) -> dict[int, dict]:
    if not ids:
        return {}
    base = (await db.execute(
        select(Course.id, Course.minimum_grade, Course.certificate_enabled,
               func.count(Lesson.id), func.count(Progress.id), Certificate.revoked_at)
        .join(Enrollment, and_(Enrollment.course_id == Course.id, Enrollment.user_id == uid))
        .outerjoin(Lesson, and_(Lesson.course_id == Course.id, Lesson.is_required.is_(True)))
        .outerjoin(Progress, and_(Progress.lesson_id == Lesson.id, Progress.user_id == uid, Progress.is_completed.is_(True)))
        .outerjoin(Certificate, and_(Certificate.course_id == Course.id, Certificate.user_id == uid))
        .where(Course.id.in_(ids), Course.status == CourseStatus.published)
        .group_by(Course.id, Certificate.revoked_at)
    )).all()
    if not base:
        return {}
    now = datetime.now(timezone.utc)
    activities = defaultdict(list)
    if details:
        remaining = (select(Lesson.course_id, Lesson.id, Lesson.title)
                     .outerjoin(CourseSection, CourseSection.id == Lesson.section_id)
                     .outerjoin(Progress, and_(Progress.lesson_id == Lesson.id, Progress.user_id == uid))
                     .where(Lesson.course_id.in_([row[0] for row in base]), Lesson.is_required,
                            Progress.is_completed.is_not(True))
                     .order_by(Lesson.course_id, CourseSection.order_index.asc().nulls_last(),
                               CourseSection.id.asc().nulls_last(), Lesson.order_index, Lesson.id))
        for cid, lesson_id, title in await db.execute(remaining):
            activities[cid].append({"kind": "lesson", "id": lesson_id, "title": title, "state": "unfinished", "availability": "study"})

    classes = defaultdict(list)
    for cid, group, policy, midterm, final, result in (await db.execute(
        select(Enrollment.course_id, ClassMembership.class_id, ClassGradePolicy.weights, ClassGradePolicy.midterm_quiz_id, ClassGradePolicy.final_quiz_id, PublishedClassGrade.result)
        .join(ClassMembership, ClassMembership.enrollment_id == Enrollment.id)
        .outerjoin(ClassGradePolicy, ClassGradePolicy.class_id == ClassMembership.class_id)
        .outerjoin(PublishedClassGrade, and_(PublishedClassGrade.class_id == ClassMembership.class_id,
                                            PublishedClassGrade.student_id == uid))
        .where(Enrollment.user_id == uid, Enrollment.course_id.in_(ids))
    )).all():
        if result and (result.get("midterm") != midterm or result.get("final", final) != final):
            result = None
        classes[cid].append((group, policy, result))
    latest = select(AssignmentSubmission.assignment_id, AssignmentSubmission.score, AssignmentSubmission.id).where(
        AssignmentSubmission.student_id == uid
    ).distinct(AssignmentSubmission.assignment_id).order_by(
        AssignmentSubmission.assignment_id, AssignmentSubmission.attempt.desc()).subquery()
    groups = [g for items in classes.values() for g, _, _ in items]
    tasks = defaultdict(list)
    class_scores = defaultdict(dict)
    quiz_scores = defaultdict(dict)
    for cid, task_id, group, title, maximum, score, submission_id, exempt, due, late_until in (await db.execute(
        select(Assignment.course_id, Assignment.id, Assignment.class_id, Assignment.title, Assignment.max_score,
               latest.c.score, latest.c.id, func.array_agg(ClassGradeExemption.class_id),
               Assignment.due_at, Assignment.late_until)
        .outerjoin(latest, latest.c.assignment_id == Assignment.id)
        .outerjoin(ClassGradeExemption, and_(ClassGradeExemption.assignment_id == Assignment.id,
                                             ClassGradeExemption.student_id == uid))
        .where(Assignment.course_id.in_(ids), Assignment.class_id.is_(None) | Assignment.class_id.in_(groups))
        .group_by(Assignment.id, latest.c.score, latest.c.id).order_by(Assignment.id)
    )).all():
        relevant = {g for g, _, _ in classes[cid] if group is None or group == g}
        grade = 10 * score / maximum if score is not None else None
        for class_id in relevant:
            class_scores[class_id][task_id] = "exempt" if class_id in exempt else grade
        if relevant and relevant.issubset(set(exempt)):
            continue
        late = due is not None and due <= now
        deadline = late_until if late and late_until else due
        availability = ("done" if grade is not None else "pending" if submission_id else
                        "closed" if deadline and deadline <= now else "late" if late else "open")
        activities[cid].append({"kind": "assignment", "id": task_id, "title": title,
                                "state": "graded" if grade is not None else "pending" if submission_id else "missing",
                                "score": score, "maximum": maximum, "availability": availability,
                                "actionAt": deadline if availability in ("open", "late") else None})
        tasks[cid].append((title, grade, submission_id is not None, availability))

    tests = defaultdict(list)
    for (cid, quiz_id, title, threshold, score, pending, used, limit, opens, closes,
         running, deadline, has_questions) in (await db.execute(
        select(Quiz.course_id, Quiz.id, Quiz.title, Quiz.pass_score,
               func.max(QuizSubmission.score).filter(QuizSubmission.pending_review.is_(False)),
               func.bool_or(QuizSubmission.pending_review), func.count(QuizSubmission.id),
               Quiz.max_attempts, Quiz.opens_at, Quiz.closes_at, QuizSession.quiz_id,
               QuizSession.deadline, Quiz.questions.any())
        .outerjoin(QuizSession, and_(QuizSession.quiz_id == Quiz.id, QuizSession.user_id == uid,
                                     QuizSession.submission_id.is_(None)))
        .outerjoin(QuizSubmission, and_(QuizSubmission.quiz_id == Quiz.id, QuizSubmission.user_id == uid))
        .where(Quiz.course_id.in_(ids), Quiz.is_required).group_by(Quiz.id, QuizSession.quiz_id, QuizSession.deadline).order_by(Quiz.id)
    )).all():
        passed = score is not None and score >= threshold
        availability, action_at = quiz_availability(
            now, passed=passed, pending=pending, active=running is not None, deadline=deadline,
            opens=opens, closes=closes, limit=limit, used=used, has_questions=has_questions,
        )
        activities[cid].append({"kind": "quiz", "id": quiz_id, "title": title,
                                "state": "passed" if passed else "pending" if pending else
                                "failed" if score is not None else "unattempted",
                                "score": round(score * 100, 2) if score is not None else None, "maximum": 100,
                                "threshold": round(threshold * 100, 2), "availability": availability,
                                "actionAt": action_at, "attempts": used, "maxAttempts": limit})
        tests[cid].append((title, score, threshold, pending, availability))
        quiz_scores[cid][quiz_id] = score * 10 if score is not None else None

    results = {}
    for cid, minimum, enabled, total, completed, revoked in base:
        reasons = []
        if not total:
            reasons.append("Khóa học chưa có bài học bắt buộc.")
        elif completed < total:
            reasons.append(f"Còn {total - completed} bài học bắt buộc.")
        scores = []
        for title, grade, submitted, availability in tasks[cid]:
            if grade is None:
                reasons.append(f"Chờ chấm bài tập “{title}”." if submitted else
                               f"Bài tập “{title}” đã hết hạn nộp." if availability == "closed" else
                               f"Chưa nộp bài tập “{title}”.")
            else:
                scores.append(grade)
        passed = 0
        for title, score, threshold, pending, availability in tests[cid]:
            if score is not None:
                scores.append(score * 10)
            if score is not None and score >= threshold:
                passed += 1
            else:
                reason = {
                    "pending": "Đang chờ chấm", "closed": "Đã hết hạn làm bài", "exhausted": "Đã hết lượt làm bài",
                    "upcoming": "Chưa đến giờ mở đề", "finalizing": "Đang ghi nhận bài nộp", "resume": "Đang làm bài",
                    "unavailable": "Đề chưa có câu hỏi",
                }.get(availability, "Chưa đạt bài kiểm tra" if score is not None else "Chưa làm bài kiểm tra")
                reasons.append(f"{reason} “{title}”.")
        # Use official class totals when a policy exists. For self-study each graded activity has equal weight.
        official = []
        for class_id, weights, result in classes[cid]:
            if not weights:
                continue
            # Never certify using a published total from before a regrade or a change in activities.
            components = (result or {}).get("components", {})
            old_tasks = {item["id"]: "exempt" if item.get("state") == "exempt" else item["score"]
                         for item in components.get("assignments", {}).get("items", [])}
            old_tests = {item["id"]: item["score"] for name in ("quizzes", "midterm", "final")
                         for item in components.get(name, {}).get("items", [])}
            current = (result and result.get("weights") == weights and old_tasks == class_scores[class_id]
                       and old_tests == quiz_scores[cid])
            official.append(result.get("total") if current else None)
            state = "published" if official[-1] is not None else "unpublished"
            activities[cid].append({"kind": "class", "id": class_id, "title": "Điểm tổng kết lớp",
                                    "state": state, "availability": state, "score": official[-1], "maximum": 10})
        if official:
            grade = min(official) if None not in official else None
            if grade is None:
                reasons.append("Đang chờ giảng viên công bố điểm tổng kết mới nhất.")
        else:
            grade = round(sum(scores) / len(scores), 2) if scores and len(scores) == len(tasks[cid]) + len(tests[cid]) else None
        if grade is not None and grade < minimum:
            reasons.append(f"Điểm tổng kết {grade:g}/10, cần đạt {minimum}/10.")
        finished = not reasons
        if not enabled:
            reasons.append("Khóa học này không cấp chứng nhận.")
        if revoked:
            reasons.append("Chứng nhận đã bị thu hồi. Liên hệ giảng viên để được xem xét.")
        results[cid] = {
            "nextActivity": None if finished else next_activity(activities[cid], total > 0 and completed == total),
            "isComplete": finished, "isEligible": not reasons, "reasons": reasons, "grade": grade,
            "minimumGrade": minimum, "official": bool(official), "completedLessons": completed, "totalLessons": total,
            "totalAssignments": len(tasks[cid]), "gradedAssignments": sum(s is not None for _, s, _, _ in tasks[cid]),
            "totalQuizzes": len(tests[cid]), "hasQuizzes": bool(tests[cid]), "passedQuizzes": passed,
            "quizPassed": passed == len(tests[cid]), "certificateEnabled": enabled,
        }
        if details:
            results[cid]["activities"] = activities[cid]
    return results


async def check_admission(db: AsyncSession, user_id: int, course: Course):
    # Called under the course row lock when actually granting access.
    if course.enrollment_deadline and datetime.now(timezone.utc) >= course.enrollment_deadline:
        raise HTTPException(409, "Đã hết hạn ghi danh.")
    if course.enrollment_limit:
        taken = await db.scalar(select(func.count(Enrollment.id)).where(Enrollment.course_id == course.id))
        if taken >= course.enrollment_limit:
            raise HTTPException(409, "Khóa học đã đủ số lượng học viên.")
    if course.prerequisite_id:
        prerequisite = (await outcomes(db, user_id, [course.prerequisite_id])).get(course.prerequisite_id)
        if not prerequisite or not prerequisite["isComplete"]:
            raise HTTPException(409, "Bạn cần hoàn thành khóa học tiên quyết trước khi ghi danh.")
