import base64
from io import BytesIO
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from PIL import Image

from app.services.tutor_frame import TutorFrame

VIDEO_ID = "2TJxpyO3ei4"


def frame(width=320):
    buffer = BytesIO()
    Image.new("RGB", (width, 180), "blue").save(buffer, format="JPEG", comment=b"remove-me")
    return TutorFrame(video_id=VIDEO_ID, jpeg=base64.b64encode(buffer.getvalue()).decode())


def lesson(ident=VIDEO_ID):
    return SimpleNamespace(video_url="https://youtu.be/" + ident, duration=100)


def test_frame_allows_first_second_and_removes_metadata():
    result = frame().prepare(lesson(), 0)
    assert result["frame_second"] == 0
    raw = base64.b64decode(result["frame_jpeg"])
    assert b"remove-me" not in raw
    assert Image.open(BytesIO(raw)).size == (320, 180)


@pytest.mark.parametrize("source, second", [(lesson(), None), (lesson(), 500), (lesson("YzpwHrA_iQQ"), 7)])
def test_mismatched_frame_rejected(source, second):
    with pytest.raises(HTTPException) as error:
        frame().prepare(source, second)
    assert error.value.status_code == 422


def test_rejects_invalid_data_and_oversize_pixels():
    for item in (frame(1281), TutorFrame(video_id=VIDEO_ID, jpeg="!"*32)):
        with pytest.raises(HTTPException) as error:
            item.prepare(lesson(), 8)
        assert error.value.status_code == 422


def test_expiry_keeps_question_and_analysis(monkeypatch):
    import asyncio
    from datetime import datetime, timedelta, timezone
    from unittest.mock import AsyncMock
    from sqlalchemy import create_engine, select, text
    from sqlalchemy.orm import Session
    from app.api.v1 import ai_tutor
    from app.models.chat_message import ChatFrame, ChatMessage
    from app.services.tutor_frame import temporary_frame, purge_expired_frames

    engine = create_engine("sqlite://")
    with Session(engine) as session:
        conn = session.connection()
        conn.connection.driver_connection.create_function(
            "clock_timestamp", 0, lambda: datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f"))
        for name in ("users", "courses", "lessons"):
            session.execute(text(f"CREATE TABLE {name} (id INTEGER PRIMARY KEY, course_id INTEGER)"))
            session.execute(text(f"INSERT INTO {name} VALUES (1,1)"))
        session.execute(text("PRAGMA foreign_keys=ON"))
        ChatMessage.__table__.create(conn)
        ChatFrame.__table__.create(conn)
        db = SimpleNamespace(execute=AsyncMock(side_effect=session.execute),
                             scalar=AsyncMock(side_effect=session.scalar))
        monkeypatch.setattr(ai_tutor, "require_course_access", AsyncMock())
        sent = datetime.now(timezone.utc)
        question = ChatMessage(user_id=1, lesson_id=1, role="user", content="Hỏi", created_at=sent)
        answer = ChatMessage(user_id=1, lesson_id=1, role="assistant", content="Phân tích")
        session.add_all([question, answer])
        session.flush()
        saved = temporary_frame(question, frame().prepare(lesson(), 0))
        assert saved.expires_at == sent + timedelta(hours=24)
        session.add(saved)
        session.flush()
        def view(owner):
            return asyncio.run(ai_tutor.get_chat_frame(question.id, SimpleNamespace(id=owner), db))
        assert view(1).body == saved.jpeg
        assert "no-store" in view(1).headers["cache-control"]
        with pytest.raises(HTTPException) as forbidden:
            view(2)
        assert forbidden.value.status_code == 404
        asyncio.run(purge_expired_frames(db))
        assert view(1).body
        saved.expires_at = sent - timedelta(seconds=1)
        session.flush()
        with pytest.raises(HTTPException) as expired:
            view(1)
        assert expired.value.status_code == 404
        asyncio.run(purge_expired_frames(db))
        assert session.scalar(select(ChatFrame)) is None
        assert session.scalars(select(ChatMessage.content).order_by(ChatMessage.id)).all() == ["Hỏi", "Phân tích"]
