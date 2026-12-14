from datetime import date
from unittest.mock import AsyncMock, Mock
import asyncio
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from app.models.course import Course, CourseStatus
from app.models.quiz import Quiz, QuizSubmission
from app.models.assignment import Assignment, AssignmentSubmission
from app.models.teaching import ClassGradeAppeal, ClassGradeExemption, CourseClass, ClassMembership, ClassGradePolicy, PublishedClassGrade
from app.models.enrollment import Enrollment
from app.models.user import User, UserRole
from app.models.audit_log import AuditLog
from app.models.notification import Notification
from app.api.v1.assignments import GradeInput, grade_submission, list_submissions
from app.api.v1.gradebook import PolicyInput, save_policy, get_gradebook, publish_gradebook


def test_gradebook_draft_publication_and_privacy():
    engine = create_engine("sqlite://")
    for model in (User, Course, Quiz, QuizSubmission, CourseClass, ClassMembership, Enrollment,
                  Assignment, AssignmentSubmission, ClassGradeAppeal, ClassGradeExemption, ClassGradePolicy, PublishedClassGrade, AuditLog, Notification):
        model.__table__.create(engine)
    with Session(engine) as session:
        db = AsyncMock()
        for method in ("get", "scalar", "scalars", "execute"):
            getattr(db, method).side_effect = getattr(session, method)
        db.add = Mock(side_effect=session.add)
        teacher = User(id=1, name="Teacher", email="t@example.org", role=UserRole.instructor, hashed_password="unused")
        student = User(id=2, name="Student", email="s@example.org", role=UserRole.student, hashed_password="unused")
        session.add_all([teacher, student, Course(id=1, title="Course", slug="course", instructor_id=1, status=CourseStatus.published),
                         CourseClass(id=1, name="Class", code="one", invite_hash="unused", course_id=1, semester_id=1,
                                     starts_on=date.today(), ends_on=date.today()), Enrollment(id=1, course_id=1, user_id=2),
                         ClassMembership(class_id=1, enrollment_id=1),
                         Assignment(id=1, course_id=1, class_id=1, title="Exercise", instructions="Answer",
                                    max_attempts=1, max_score=10, rubric=[{"name":"Analysis","max_score":10}]),
                         AssignmentSubmission(id=1, assignment_id=1, student_id=2, attempt=1, content="Answer")])
        session.flush()
        run = asyncio.run
        run(save_policy(1, PolicyInput(assignments=100, quizzes=0, final=0), teacher, db))
        run(grade_submission(1, 1, 1, GradeInput(feedback="Draft", rubric_scores=[0], publish=False), teacher, db))
        own = run(list_submissions(1, 1, None, student, db))["data"][0]
        assert own["score"] is None and own["feedback"] is None and "draft_grade" not in own
        assert run(get_gradebook(1, teacher, db))["rows"][0]["total"] is None
        run(grade_submission(1, 1, 1, GradeInput(feedback="Published", rubric_scores=[0]), teacher, db))
        assert run(get_gradebook(1, student, db))["result"] is None
        assert run(publish_gradebook(1, teacher, db))["published"] == 1
        assert run(get_gradebook(1, student, db))["result"]["total"] == 0
        assert run(publish_gradebook(1, teacher, db))["published"] == 0
        run(grade_submission(1, 1, 1, GradeInput(feedback="Reviewed", rubric_scores=[8]), teacher, db))
        assert run(get_gradebook(1, student, db))["result"]["total"] == 0
        assert run(get_gradebook(1, teacher, db))["rows"][0]["total"] == 8
        from app.api.v1.gradebook import (ReviewDecision, ExemptionDecision, request_review, review_appeal,
                                          appeals, set_exemption)
        import pytest
        from fastapi import HTTPException

        stamp = run(get_gradebook(1, student, db))["publishedAt"]
        decision = ReviewDecision(published_at=stamp, reason="Please check the score")
        run(request_review(1, decision, student, db))
        with pytest.raises(HTTPException) as duplicate:
            run(request_review(1, decision, student, db))
        assert duplicate.value.status_code == 409
        run(review_appeal(1, student.id, ReviewDecision(published_at=stamp, reason="Score reviewed"), teacher, db))
        assert run(appeals(1, student, db))[0]["response"] == "Score reviewed"
        run(set_exemption(1, student.id, 1, ExemptionDecision(reason="Approved exemption", exempt=True), teacher, db))
        row = run(get_gradebook(1, teacher, db))["rows"][0]
        assert row["total"] is None and row["components"]["assignments"]["items"][0]["state"] == "exempt"
        assert run(get_gradebook(1, student, db))["result"]["total"] == 0
