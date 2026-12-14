import pytest
from fastapi import HTTPException

from app.api.v1.ai_discovery import _validated_blueprint


def test_discovery_preserves_lessons_and_removes_duplicate_video():
    url = "https://youtu.be/abcdefghijk"
    proposed = {"lessons": [
        {"title": "First", "video_url": url},
        {"title": "Second", "video_url": url, "resources_url": "unuploaded.pdf"},
    ]}
    lessons = _validated_blueprint(proposed)["lessons"]
    assert lessons == [{"title": "First", "video_url": url}, {"title": "Second"}]
    assert proposed["lessons"][1]["video_url"] == url


def test_invalid_provider_metadata_returns_controlled_error():
    with pytest.raises(HTTPException) as failure:
        _validated_blueprint({"lessons": [{"title": "Lesson"}], "grade_label": "x" * 101})
    assert failure.value.status_code == 502
