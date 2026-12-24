"""An interrupted stream must not be stored as a successful model response."""
import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import httpx
import pytest

from app.api.v1 import ai_tutor


@pytest.mark.parametrize("case", ["interrupt", "empty", "excerpt", "complete"])
def test_tutor_stream_status(monkeypatch, case):
    def serve(request):
        if case in ("empty", "excerpt"):
            return httpx.Response(503)
        body = 'data: {"token":"Đáp án"}\n\n'
        if case == "complete":
            body += 'data: {"type":"done"}\n\n'
        return httpx.Response(200, text=body)

    client = httpx.AsyncClient(transport=httpx.MockTransport(serve))
    monkeypatch.setattr(ai_tutor.httpx, "AsyncClient", lambda **kwargs: client)
    db = SimpleNamespace(add=Mock(), commit=AsyncMock(), refresh=AsyncMock(), rollback=AsyncMock())
    from contextlib import asynccontextmanager

    @asynccontextmanager
    async def begin():
        yield db
        await db.commit()

    monkeypatch.setattr(ai_tutor, "AsyncSessionLocal", SimpleNamespace(begin=begin))
    lesson = SimpleNamespace(title="Python", id=3, course_id=4, description=None, subtitle_srt=None,
                             transcript="Cú pháp Python rất dễ đọc." if case == "excerpt" else None)
    user = SimpleNamespace(id=2, role="student")

    async def collect():
        return [json.loads(line[5:]) async for line in ai_tutor._stream_from_ai_service(
            {"question": "Tóm tắt bài học"}, user, lesson)]

    messages = asyncio.run(collect())
    assert messages[-1] == {"done": True}
    if case in ("interrupt", "empty"):
        assert messages[-2].get("error")
        db.add.assert_not_called()
        db.commit.assert_not_awaited()
    else:
        db.commit.assert_awaited_once()
        row = db.add.call_args.args[0]
        if case == "excerpt":
            assert row.sources[0]["lesson_id"] == lesson.id
            assert lesson.transcript in row.content
            assert any(m.get("fallback") == "lesson_excerpt" for m in messages)
        else:
            assert row.content == "Đáp án"
