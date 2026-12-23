from datetime import date, datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_active_user
from app.models.assignment import Assignment
from app.models.course import Course, CourseStatus
from app.models.enrollment import Enrollment
from app.models.quiz import Quiz
from app.models.teaching import ClassMeeting, ClassMembership, CourseClass
from app.services.enrollment_service import assignment_scope
from app.models.user import User, UserRole

router = APIRouter(prefix="/calendar", tags=["Learning calendar"])
VIETNAM = timezone(timedelta(hours=7))


@router.get("")
async def calendar(start: date, end: date, user: User = Depends(get_current_active_user),
                   db: AsyncSession = Depends(get_db)):
    if not 1 <= (end - start).days <= 62:
        raise HTTPException(422, "Chọn khoảng thời gian từ 1 đến 62 ngày.")
    lower = datetime.combine(start, time.min, tzinfo=VIETNAM)
    upper = datetime.combine(end, time.min, tzinfo=VIETNAM)
    student = user.role == UserRole.student
    own_enrollments = select(Enrollment.id).where(Enrollment.user_id == user.id)
    scope = True
    if student:
        scope = Course.id.in_(select(Enrollment.course_id).where(Enrollment.user_id == user.id))
    elif user.role == UserRole.instructor:
        scope = Course.instructor_id == user.id
    meeting_scope = or_(scope, CourseClass.facilitator_id == user.id) if user.role == UserRole.instructor else scope
    class_query = select(CourseClass, Course.title).join(Course, Course.id == CourseClass.course_id).where(
        meeting_scope, or_(CourseClass.starts_on.between(start, end - timedelta(days=1)),
                   CourseClass.ends_on.between(start, end - timedelta(days=1))))
    if student:
        class_query = class_query.where(CourseClass.id.in_(select(ClassMembership.class_id)
                                       .where(ClassMembership.enrollment_id.in_(own_enrollments))))
    access = Course.status == CourseStatus.published if student else True
    assignments = (await db.execute(select(Assignment, Course.title).join(Course, Course.id == Assignment.course_id)
                   .where(scope, access, assignment_scope(user.id) if student else True, or_(
                       (Assignment.due_at >= lower) & (Assignment.due_at < upper),
                       (Assignment.late_until >= lower) & (Assignment.late_until < upper))))).all()
    quizzes = (await db.execute(select(Quiz, Course.title).join(Course, Course.id == Quiz.course_id).where(
        scope, access, or_((Quiz.opens_at >= lower) & (Quiz.opens_at < upper),
                           (Quiz.closes_at >= lower) & (Quiz.closes_at < upper))))).all()
    classes = (await db.execute(class_query)).all()
    events = []
    if student:
        goals = await db.execute(text("""SELECT id, title, goal_date FROM study_sources
            WHERE user_id=:uid AND goal_date>=:start AND goal_date<:end"""),
            {"uid": user.id, "start": start, "end": end})
        for source in goals:
            events.append({"id": f"goal-{source.id}", "kind": "study_goal", "title": source.title,
                           "course": "Tài liệu cá nhân", "at": source.goal_date.isoformat(),
                           "href": f"/tutor?id={source.id}"})
        reviews = await db.execute(text("""
            SELECT s.id, s.title, (p.due_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
                   min(p.due_at) AS first_due, count(*) AS total
            FROM study_sources s JOIN study_prompts p ON p.source_id=s.id
            WHERE s.user_id=:uid AND p.attempts>0 AND p.due_at>=:lower AND p.due_at<:upper
            GROUP BY s.id, day"""), {"uid": user.id, "lower": lower, "upper": upper})
        for entry in reviews:
            events.append({"id": f"recall-{entry.id}-{entry.day}", "kind": "study_review",
                           "title": entry.title, "course": f"{entry.total} câu ôn trong ngày",
                           "at": entry.first_due.astimezone(VIETNAM).isoformat(),
                           "href": f"/tutor?id={entry.id}&tab=practice"})
    meeting_query = (select(ClassMeeting, Course.title).join(CourseClass, CourseClass.id == ClassMeeting.class_id)
                     .join(Course, Course.id == CourseClass.course_id)
                     .where(meeting_scope, ClassMeeting.starts_at >= lower, ClassMeeting.starts_at < upper))
    if student:
        meeting_query = meeting_query.where(ClassMeeting.class_id.in_(select(ClassMembership.class_id)
            .where(ClassMembership.enrollment_id.in_(own_enrollments))))
    for meeting, course in (await db.execute(meeting_query)).all():
        events.append({"id": f"meeting-{meeting.id}", "kind": "class_meeting", "title": meeting.title,
                       "course": course, "at": meeting.starts_at.astimezone(VIETNAM).isoformat(),
                       "endsAt": meeting.ends_at.astimezone(VIETNAM).isoformat(),
                       "href": f"/classes/{meeting.class_id}#meeting-{meeting.id}"})
    for item, course in assignments:
        path = f"/courses/{item.course_id}" + ("" if student else "/manage")
        for kind, at in (("assignment_due", item.due_at), ("assignment_late", item.late_until)):
            if at is not None and lower <= at < upper:
                event_id = f"assignment-{item.id}" if kind == "assignment_due" else f"{kind}-{item.id}"
                events.append({"id": event_id, "kind": kind, "title": item.title,
                               "course": course, "at": at.astimezone(VIETNAM).isoformat(),
                               "href": f"{path}?assignment={item.id}#assignments"})
    for item, course in quizzes:
        for kind, at in (("quiz_open", item.opens_at), ("quiz_close", item.closes_at)):
            if at is not None and lower <= at < upper:
                href = f"/quiz/{item.id}?courseId={item.course_id}" if student else f"/quiz/bank?preview={item.id}"
                events.append({"id": f"{kind}-{item.id}", "kind": kind, "title": item.title,
                               "course": course, "at": at.astimezone(VIETNAM).isoformat(), "href": href})
    for item, course in classes:
        for kind, day in (("class_start", item.starts_on), ("class_end", item.ends_on)):
            if start <= day < end:
                events.append({"id": f"{kind}-{item.id}", "kind": kind, "title": item.name, "course": course,
                               "at": day.isoformat(), "href": f"/classes/{item.id}"})
    return {"data": sorted(events, key=lambda event: (event["at"], event["id"]))}
