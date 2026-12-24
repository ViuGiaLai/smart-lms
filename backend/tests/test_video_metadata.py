"""Video URLs, verified timings and caption processing without network calls."""
import asyncio
from pathlib import Path

from app.services import subtitle_service, youtube_service
from app.services.srt_service import parse_srt, transcript_text


def test_course_youtube_id_is_host_scoped():
    for path in ("https://youtu.be/YzpwHrA_iQQ?t=22", "https://youtube.com/shorts/YzpwHrA_iQQ",
                 "https://www.youtube-nocookie.com/embed/YzpwHrA_iQQ",
                 "https://m.youtube.com/watch?list=PLexample123&v=YzpwHrA_iQQ"):
        assert youtube_service.lesson_video_id(path) == "YzpwHrA_iQQ"
    assert not youtube_service.lesson_video_id("https://example.org/youtu.be/YzpwHrA_iQQ")
    assert not youtube_service.lesson_video_id("https://youtube.com/playlist?list=PLexample123")


def test_duration_cached_per_video(monkeypatch):
    cache, calls = {}, []

    async def lookup(key):
        return cache.get(key)

    async def save(key, value, ttl):
        assert ttl > 0
        cache[key] = value

    async def metadata(video_id):
        calls.append(video_id)
        return {"durationSeconds": 476 if video_id == "YzpwHrA_iQQ" else 1293}

    monkeypatch.setattr(youtube_service, "cache_get_json", lookup)
    monkeypatch.setattr(youtube_service, "cache_set_json", save)
    monkeypatch.setattr(youtube_service, "fetch_single_video", metadata)
    for _ in range(2):
        assert asyncio.run(youtube_service.lesson_duration("YzpwHrA_iQQ")) == 476
    assert asyncio.run(youtube_service.lesson_duration("2TJxpyO3ei4")) == 1293
    assert calls == ["YzpwHrA_iQQ", "2TJxpyO3ei4"]


def test_vtt_without_conversion_keeps_repeated_citations(monkeypatch):
    sample = """WEBVTT

00:00:02.000 --> 00:00:05.000 align:start position:0%
Khái niệm

00:00:15.000 --> 00:00:20.000
Khái niệm
"""

    def download(command, **kwargs):
        assert "--skip-download" in command and "--convert-subs" not in command
        Path(kwargs["cwd"], "subs.vi.vtt").write_text(sample, encoding="utf8")
        return subtitle_service.subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(subtitle_service.subprocess, "run", download)
    downloaded = subtitle_service._download("YzpwHrA_iQQ")
    assert downloaded["language"] == "vi"
    text = transcript_text(parse_srt(downloaded["content"]))
    assert "00:02" in text and "00:15" in text
