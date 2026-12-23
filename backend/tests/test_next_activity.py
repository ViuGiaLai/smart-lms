from datetime import datetime, timedelta, timezone

import pytest

from app.services.completion import next_activity, quiz_availability


NOW = datetime(2026, 1, 1, tzinfo=timezone.utc)
LATER = NOW + timedelta(hours=1)


def test_priority_and_deadlines():
    active = {"availability": "resume"}
    lesson = {"availability": "study"}
    late = {"availability": "late", "actionAt": LATER}
    no_date = {"availability": "open"}
    future = {"availability": "upcoming", "actionAt": NOW}
    waiting = {"availability": "pending"}
    rows = [{"availability": "done"}, {"availability": "closed"}, waiting]
    assert next_activity(rows, True) == waiting
    assert next_activity(rows + [future], True) == future
    rows.extend([no_date, future, late])
    assert next_activity(rows, True) == late
    assert next_activity(rows, False) is None
    assert next_activity(rows + [lesson], False) == lesson
    assert next_activity(rows + [lesson, active], False) == active


@pytest.mark.parametrize("changes, expected", [
    ({"passed": True}, ("done", None)),
    ({"pending": True, "closes": NOW}, ("pending", None)),
    ({"active": True, "deadline": LATER}, ("resume", LATER)),
    ({"active": True, "deadline": NOW}, ("finalizing", None)),
    ({"active": True, "deadline": LATER, "closes": NOW}, ("finalizing", None)),
    ({"closes": NOW}, ("closed", None)),
    ({"limit": 1, "used": 1}, ("exhausted", None)),
    ({"has_questions": False}, ("unavailable", None)),
    ({"opens": LATER}, ("upcoming", LATER)),
    ({"opens": NOW, "closes": LATER}, ("open", LATER)),
])
def test_quiz_availability(changes, expected):
    defaults = dict(passed=False, pending=False, active=False, deadline=None, opens=None,
                    closes=None, limit=None, used=0, has_questions=True)
    assert quiz_availability(NOW, **{**defaults, **changes}) == expected
