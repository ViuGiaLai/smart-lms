from contextlib import contextmanager

import httpx

from app.services import subtitle_service as service


def test_author_track_is_matched_by_id_and_validated(monkeypatch):
    requests = []
    data = b"1\n00:00:01,000 --> 00:00:04,000\nFirst example.\n"

    @contextmanager
    def stream(method, url, **kwargs):
        requests.append(url)
        yield httpx.Response(200, request=httpx.Request(method, url), content=data)

    monkeypatch.setattr(service.httpx, "stream", stream)
    monkeypatch.setattr(service, "_configured_languages", lambda: ["vi", "en"])
    assert service._publisher_track("00000000000") is None
    assert not requests
    track = service._download("aircAruvnKk")
    assert requests[0].endswith("/2017/neural-networks/english/captions.srt")
    assert track["language"] == "en" and track["content"] == data.decode()
    data = b"<html>unavailable</html>"
    assert service._publisher_track("aircAruvnKk") is None
    monkeypatch.setattr(service, "MAX_SRT_BYTES", 4)
    assert service._publisher_track("aircAruvnKk") is None
