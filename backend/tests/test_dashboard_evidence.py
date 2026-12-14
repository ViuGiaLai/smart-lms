"""Exercise dashboard queries against an isolated in-memory database."""
import asyncio
from unittest.mock import AsyncMock

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.api.v1.student import get_student_mastery_overview
from app.api.v1.admin import AccountStatusDecision, lock_account_decision
from app.models.course import Course
from app.models.enrollment import Enrollment
from app.models.mastery import StudentTopicMastery
from app.models.quiz import Quiz, QuizSubmission
from app.models.user import User
from fastapi import HTTPException
import pytest
from pydantic import ValidationError


def test_mastery_requires_assessment_and_uses_actual_score():
    engine = create_engine("sqlite://")
    for model in (Course, Enrollment, StudentTopicMastery, Quiz, QuizSubmission):
        model.__table__.create(engine)
    with Session(engine) as session:
        db = AsyncMock()
        db.execute.side_effect = session.execute
        student = User(id=1)
        session.add_all([Course(id=1, title="A", slug="a", instructor_id=2),
                         Enrollment(course_id=1, user_id=1), Quiz(id=1, title="Quiz", course_id=1)])
        session.flush()
        def summary():
            return asyncio.run(get_student_mastery_overview(student, db))["data"]
        assert summary() == {"courses": [], "overallMastery": None}
        session.add_all([QuizSubmission(quiz_id=1, user_id=1, score=0),
                         QuizSubmission(quiz_id=1, user_id=1, score=0.5),
                         QuizSubmission(quiz_id=1, user_id=3, score=1)])
        session.flush()
        result = summary()
        assert result["overallMastery"] == 25
        topic = result["courses"][0]["topics"][0]
        assert topic["attemptsCount"] == 2 and topic["lastAssessedAt"]


def test_account_decision_requires_reason_and_protects_self():
    with pytest.raises(ValidationError):
        AccountStatusDecision(active=False, reason="    ")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(lock_account_decision(AsyncMock(), 1, 1))
    assert exc.value.status_code == 400

def test_class_assignments_follow_membership_even_with_shared_course():
    from app.api.v1.assignments import load_assignment
    from app.models.assignment import Assignment
    from app.models.teaching import ClassMembership
    from app.models.user import UserRole
    from app.services.enrollment_service import assignment_scope
    from sqlalchemy import select

    engine = create_engine("sqlite://")
    for model in (Enrollment, Assignment, ClassMembership):
        model.__table__.create(engine)
    with Session(engine) as session:
        for learner in (1, 2):
            session.add(Enrollment(id=learner, course_id=10, user_id=learner))
            session.add(ClassMembership(class_id=learner, enrollment_id=learner))
        for item_id, class_id in ((1, None), (2, 1), (3, 2)):
            session.add(Assignment(id=item_id, course_id=10, class_id=class_id,
                                   title="Practice", instructions="Read", max_attempts=1, max_score=10))
        session.flush()
        assert list(session.scalars(select(Assignment.id).where(assignment_scope(1)).order_by(Assignment.id))) == [1, 2]
        db = AsyncMock()
        db.scalar.side_effect = session.scalar
        student = User(id=1, role=UserRole.student)
        assert asyncio.run(load_assignment(db, 10, 2, student)).id == 2
        with pytest.raises(HTTPException) as exc:
            asyncio.run(load_assignment(db, 10, 3, student, lock=True))
        assert exc.value.status_code == 404
