import asyncio
from unittest.mock import AsyncMock

from app.services import lesson_review as reviews


def test_clean_srt_and_timestamps():
    source = "1\n00:00:01,123 --> 00:00:04,000\nHọc máy\n[00:04–00:06] Học máy\n[00:06–00:09] Phân loại"
    assert reviews.clean_transcript(source) == "Học máy\nPhân loại"


def test_30k_preserves_transcript_without_vector_duplicate():
    video = "x" * 29990 + "Kết luận"
    text = reviews.source_text(video, [("youtube-subtitle-2", video),
                                      ("material:8", "Nguyên lý " * 1500)], "")
    assert text.count(video) == 1
    assert "Nguyên lý" in text
    assert len(text) <= 35000


def test_large_input_includes_end_and_beginning():
    text = reviews.source_text("Đầu" + "a" * 150000 + "Cuối", [], "")
    assert "Đầu" in text and text.endswith("Cuối") and len(text) <= 35000
    assert not reviews.source_text("", [], "Bài 2")


def test_failure_is_bounded(monkeypatch):
    save = AsyncMock()
    monkeypatch.setattr(reviews, "finish", save)
    monkeypatch.setattr(reviews, "generate", AsyncMock(side_effect=ValueError()))
    for attempt, state in ((1, "queued"), (3, "failed")):
        asyncio.run(reviews.process({"lesson_id": 1, "attempts": attempt}))
        assert save.await_args.args[1] == state


def test_quota_waits_for_reset(monkeypatch):
    save = AsyncMock()
    exc = reviews.HTTPException(429, headers={"Retry-After": "400"})
    monkeypatch.setattr(reviews, "finish", save)
    monkeypatch.setattr(reviews, "generate", AsyncMock(side_effect=exc))
    job = {"lesson_id": 1}
    asyncio.run(reviews.process(job))
    save.assert_awaited_once_with(job, "quota", delay=400)
