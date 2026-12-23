from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from app.api.v1.quiz import _submit_attempt
from app.models.user import UserRole
from app.schemas.quiz import SubmitQuizRequest
from app.services.quiz_service import grade_quiz


def test_answer_does_not_also_apply_to_question_with_matching_position() -> None:
    questions = [
        SimpleNamespace(id=7, order_index=1, correct_answer="A"),
        SimpleNamespace(id=1, order_index=2, correct_answer="A"),
    ]
    result = grade_quiz(questions, {"1": "A"}, strict_question_ids=True)
    assert result["correct_count"] == 1


@pytest.mark.parametrize("token,expected", [
    ("unknown", "Lượt làm bài không còn hiệu lực"),
    ("current", "Đã hết thời gian làm bài"),
])
def test_quiz_submission_rejects_invalid_or_expired_attempts(token: str, expected: str) -> None:
    import asyncio

    student = SimpleNamespace(id=2, role=UserRole.student)
    quiz = SimpleNamespace(id=9, opens_at=None, closes_at=None, questions=[SimpleNamespace(id=100)])
    attempt = SimpleNamespace(
        token="current",
        submission_id=None,
        deadline=datetime.now(timezone.utc) - timedelta(seconds=1),
    )
    db = SimpleNamespace(get=AsyncMock(return_value=attempt))
    with pytest.raises(HTTPException) as error:
        asyncio.run(_submit_attempt(db, student, quiz, SubmitQuizRequest(attempt_token=token)))
    assert error.value.status_code == 409
    assert expected in error.value.detail

def test_quiz_draft_is_versioned_and_closed_after_submission(monkeypatch):
    import asyncio
    from app.api.v1 import quiz as api
    from app.schemas.quiz import QuizDraftRequest

    user = SimpleNamespace(id=2, role=UserRole.student)
    quiz = SimpleNamespace(course_id=4, opens_at=None, closes_at=None,
                           questions=[SimpleNamespace(id=9, options=[{"key": "A"}])])
    session = SimpleNamespace(token="a" * 32, draft_version=0, draft_answers={}, deadline=None, submission_id=None)
    db = SimpleNamespace(scalar=AsyncMock(return_value=quiz), get=AsyncMock(return_value=session))
    monkeypatch.setattr(api, "require_course_access", AsyncMock())
    payload = QuizDraftRequest(attempt_token=session.token, version=0, answers={"9": "A"})
    assert asyncio.run(api.save_quiz_draft(7, payload, user, db)) == {"version": 1}
    assert session.draft_answers == {"9": "A"}
    assert asyncio.run(api.save_quiz_draft(7, payload, user, db)) == {"version": 1}
    with pytest.raises(HTTPException) as stale:
        asyncio.run(api.save_quiz_draft(7, payload.model_copy(update={"answers": {}}), user, db))
    assert stale.value.status_code == 409
    session.submission_id = 10
    with pytest.raises(HTTPException) as closed:
        asyncio.run(api.save_quiz_draft(7, payload.model_copy(update={"version": 1}), user, db))
    assert closed.value.status_code == 409
