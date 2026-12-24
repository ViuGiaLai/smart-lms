import asyncio
import json
from unittest.mock import AsyncMock

from pipelines.summarizer import LectureSummarizer
from pipelines.rag_pipeline import RAGPipeline


def test_checkpoint_validation_does_not_drop_review():
    question = {"segment": 0, "question": "Số nào là số chẵn?", "options": ["1", "2", "3"],
                "correct": 1, "hint": "Chia hết cho 2", "explanation": "2 chia hết cho 2."}
    response = json.dumps({"summary": "Tóm tắt", "checkpoints": [
        dict(question, correct=3), dict(question, options=["1", "1", "2"]), question
    ]})
    result = LectureSummarizer.__new__(LectureSummarizer)._parse_response(response, 23)
    assert result.summary == "Tóm tắt"
    assert len(result.checkpoints) == 1
    assert result.checkpoints[0].correct == 1


def test_timestamp_prioritizes_authorized_excerpt():
    model = RAGPipeline.__new__(RAGPipeline)
    model._retrieve_chunks = AsyncMock()
    rows = asyncio.run(model._lesson_evidence("Explain", 9, 3, [], "Title", 12, "Exact passage",
                                              video_start=0, video_end=15))
    model._retrieve_chunks.assert_not_awaited()
    assert rows[0]["content"] == "Exact passage"
    assert rows[0]["metadata"]["start_seconds"] == 0
    assert rows[0]["metadata"]["lesson_id"] == 9
    assert rows[0]["metadata"]["start_timestamp"] == "00:00"
    assert rows[0]["metadata"]["end_timestamp"] == "00:15"


def test_domain_selection_uses_subject_not_substrings_or_caption_language():
    from prompts.tutor_prompt import _detect_domain, DOMAIN_GUIDANCE
    for title in ["Cập nhật chỉ mục RAG", "Thuật toán tìm kiếm", "Hàm trong Python",
                  "Hệ thống hỏi đáp với pgvector", "Trí tuệ nhân tạo"]:
        assert _detect_domain(None, title) == DOMAIN_GUIDANCE["công nghệ"]
    assert _detect_domain("Thống kê", "Trung bình và trung vị") == DOMAIN_GUIDANCE["toán"]
    assert _detect_domain(None, "Trung bình và trung vị") == ""
    assert _detect_domain(None, "Ai là người chịu trách nhiệm?") == ""
    assert _detect_domain(None, "Tại sao cần trung thực?") == ""
    assert _detect_domain("Ngoại ngữ", "Tiếng Nhật") == DOMAIN_GUIDANCE["ngoại ngữ"]
    assert _detect_domain("Lập trình", "Xử lý văn bản tiếng Anh") == DOMAIN_GUIDANCE["công nghệ"]


def test_video_summary_keeps_subject_and_rejects_cloze():
    model = LectureSummarizer.__new__(LectureSummarizer)
    cloze = {"segment": 0, "question": "Điền từ khóa vào chỗ trống: This is a ____",
             "options": ["model", "data", "token"], "correct": 0, "hint": "Từ khóa", "explanation": "Theo phụ đề."}
    model._call_gemini = AsyncMock(return_value=json.dumps({
        "summary": "RAG", "checkpoints": [cloze], "key_points": ["Tìm đoạn liên quan"],
        "flashcards": [{"question": cloze["question"], "answer": "model"},
                       {"question": "Truy xuất có mục tiêu gì?", "answer": "Tìm thông tin liên quan"}]
    }))
    data = asyncio.run(model.summarize("A technical presentation", lesson_title="Hỏi đáp RAG",
                                       course_title="Lập trình nâng cao", course_category="Python",
                                       segments=["We first find documents."]))
    prompt = model._call_gemini.call_args.args[0]
    assert "Hỏi đáp RAG" in prompt and "LẬP TRÌNH & CÔNG NGHỆ" in prompt
    assert not data.checkpoints and data.key_points
    assert len(data.flashcards) == 1 and data.flashcards[0].question.startswith("Truy xuất")


def test_instructor_quiz_scope_uses_course_and_lesson():
    from prompts.quiz_prompt import build_quiz_prompt
    prompt = build_quiz_prompt("We retrieve related passages.", course_title="AI ứng dụng",
                               lesson_title="Truy xuất RAG", bloom_level="apply")
    assert "AI ứng dụng" in prompt and "Truy xuất RAG" in prompt
    assert "We retrieve related passages." in prompt and "Vận dụng" in prompt


def test_formative_feedback_is_structured_and_failures_do_not_grade(monkeypatch):
    import pytest
    from types import SimpleNamespace
    from fastapi import HTTPException
    from routers.summarizer import explain_card, ExplainCard

    monkeypatch.setattr("core.usage.record_usage", AsyncMock())
    model = SimpleNamespace()
    monkeypatch.setattr("google.generativeai.GenerativeModel", lambda *_: model)
    data = ExplainCard(question="Kho vector làm gì?", answer="Tìm đoạn liên quan", response="Lưu vector")
    expected = {"verdict": "partial", "explanation": "Cần nêu thêm bước truy xuất."}
    model.generate_content = lambda *a, **kw: SimpleNamespace(text=json.dumps(expected))
    assert asyncio.run(explain_card(data, "42")) == expected
    model.generate_content = lambda *a, **kw: SimpleNamespace(text='{"verdict":"other","explanation":"?"}')
    with pytest.raises(HTTPException) as error:
        asyncio.run(explain_card(data, "42"))
    assert error.value.status_code == 503


def test_streamed_frame_is_evidence_even_without_captions(monkeypatch):
    from types import SimpleNamespace
    import base64
    from unittest.mock import Mock
    from pipelines import rag_pipeline as rag
    monkeypatch.setattr(rag, "has_valid_google_key", lambda: True)
    monkeypatch.setattr(rag, "record_usage", AsyncMock())
    pipeline = object.__new__(RAGPipeline)
    pipeline._lesson_evidence = AsyncMock(return_value=[])
    generate = Mock(return_value=iter([SimpleNamespace(text="Logo Python")]))
    pipeline.model = SimpleNamespace(generate_content=generate)

    async def collect():
        return [json.loads(line[6:]) async for line in pipeline.ask_stream(
            "Đây là gì?", 2, course_id=1, frame_second=0,
            frame_jpeg=base64.b64encode(b"jpeg-bytes").decode(), use_index=False)]

    events = asyncio.run(collect())
    source = events[0]["data"][0]
    assert source["source_type"] == "video_frame" and source["start_seconds"] == 0
    assert generate.call_args.args[0][1] == {"mime_type":"image/jpeg", "data":b"jpeg-bytes"}
    assert events[1]["token"] == "Logo Python"
    assert "jpeg-bytes" not in str(events)
    generate.side_effect = RuntimeError("vision unavailable")
    monkeypatch.setattr(rag, "has_valid_groq_key", lambda: True)
    monkeypatch.setattr(rag, "groq_stream", Mock(side_effect=AssertionError("no text fallback")))
    failure = asyncio.run(collect())
    assert any(event.get("error") for event in failure)
    assert not any("token" in event for event in failure)


def test_streamed_frame_keeps_captions_primary_and_skips_image_for_verbal_or_summary(monkeypatch):
    from types import SimpleNamespace
    import base64
    from unittest.mock import Mock
    from pipelines import rag_pipeline as rag
    monkeypatch.setattr(rag, "has_valid_google_key", lambda: True)
    monkeypatch.setattr(rag, "record_usage", AsyncMock())
    pipeline = object.__new__(RAGPipeline)
    caption_chunk = {
        "content": "Startup ideas often come from noticing real problems in boring industries.",
        "metadata": {
            "source_type": "youtube_subtitle",
            "lesson_id": 2,
            "course_id": 1,
            "filename": "Bài giảng",
            "start_seconds": 400,
            "end_seconds": 429,
            "start_timestamp": "06:40",
            "end_timestamp": "07:09",
        },
    }
    pipeline._lesson_evidence = AsyncMock(return_value=[caption_chunk])
    generate = Mock(return_value=iter([SimpleNamespace(text="Tóm tắt nội dung đoạn video.")]))
    pipeline.model = SimpleNamespace(generate_content=generate)

    async def collect(question: str, has_transcript: bool = True):
        return [json.loads(line[6:]) async for line in pipeline.ask_stream(
            question, 2, course_id=1, frame_second=429,
            frame_jpeg=base64.b64encode(b"jpeg-bytes").decode(),
            video_second=429, has_transcript=has_transcript, use_index=False)]

    events = asyncio.run(collect("tóm tắt đoạn video đang xem", has_transcript=True))
    sources = events[0]["data"]
    assert len(sources) == 1 and sources[0]["source_type"] == "youtube_subtitle"
    # Text-only prompt string (image bytes must NOT be sent to Gemini for summary questions)
    prompt_arg = generate.call_args.args[0]
    assert isinstance(prompt_arg, str)
    assert "YÊU CẦU ĐỊNH DẠNG TÓM TẮT" in prompt_arg
    assert "Khung hình video" not in prompt_arg

    # Also test when lesson only has a short lesson_excerpt (no transcript yet at 07:09)
    excerpt_chunk = {
        "content": "Một ý tưởng dễ kiểm chứng khi chỉ ra ai gặp vấn đề.",
        "metadata": {"source_type": "lesson_excerpt", "lesson_id": 2, "course_id": 1, "filename": "Đánh giá vấn đề"},
    }
    pipeline._lesson_evidence = AsyncMock(return_value=[excerpt_chunk])
    events_missing = asyncio.run(collect("tóm tắt đoạn video đang xem", has_transcript=False))
    assert events_missing[0]["data"][0]["source_type"] == "lesson_excerpt"
    prompt_missing = generate.call_args.args[0]
    assert isinstance(prompt_missing, str)
    assert "LƯU Ý THIẾU PHỤ ĐỀ VIDEO" in prompt_missing
    assert "07:09" in prompt_missing


def test_streamed_frame_is_attached_for_visual_screen_questions(monkeypatch):
    from types import SimpleNamespace
    import base64
    from unittest.mock import Mock
    from pipelines import rag_pipeline as rag
    monkeypatch.setattr(rag, "has_valid_google_key", lambda: True)
    monkeypatch.setattr(rag, "record_usage", AsyncMock())
    pipeline = object.__new__(RAGPipeline)
    caption_chunk = {
        "content": "Consider this example.",
        "metadata": {
            "source_type": "youtube_subtitle",
            "lesson_id": 2,
            "course_id": 1,
            "filename": "Bài giảng",
            "start_seconds": 400,
            "end_seconds": 429,
            "start_timestamp": "06:40",
            "end_timestamp": "07:09",
        },
    }
    pipeline._lesson_evidence = AsyncMock(return_value=[caption_chunk])
    generate = Mock(return_value=iter([SimpleNamespace(text="Trên slide ghi Plangrid (W12).")]))
    pipeline.model = SimpleNamespace(generate_content=generate)

    async def collect():
        return [json.loads(line[6:]) async for line in pipeline.ask_stream(
            "Chữ trên slide ở góc phải là gì?", 2, course_id=1, frame_second=429,
            frame_jpeg=base64.b64encode(b"jpeg-bytes").decode(), use_index=False)]

    events = asyncio.run(collect())
    sources = events[0]["data"]
    assert [s["source_type"] for s in sources] == ["youtube_subtitle", "video_frame"]
    assert isinstance(generate.call_args.args[0], list)
    assert generate.call_args.args[0][1] == {"mime_type": "image/jpeg", "data": b"jpeg-bytes"}
