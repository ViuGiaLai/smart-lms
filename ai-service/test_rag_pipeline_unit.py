import asyncio
import json

import pytest

from unittest.mock import AsyncMock
from pipelines.rag_pipeline import RAGPipeline


@pytest.fixture(autouse=True)
def isolate_provider(monkeypatch):
    monkeypatch.setattr("pipelines.rag_pipeline.has_valid_google_key", lambda: True)
    monkeypatch.setattr("pipelines.rag_pipeline.has_valid_groq_key", lambda: False)
    monkeypatch.setattr("pipelines.rag_pipeline.record_usage", AsyncMock())


class StubResponse:
    def __init__(self, text: str):
        self.text = text


class StubModel:
    def __init__(self, text: str = "Câu trả lời từ học liệu.", error: Exception | None = None):
        self.text = text
        self.error = error

    def generate_content(self, prompt: str, stream: bool = False):
        if self.error:
            raise self.error
        if stream:
            return iter([StubResponse(self.text)])
        return StubResponse(self.text)


def run(coro):
    return asyncio.run(coro)


@pytest.mark.asyncio
@pytest.mark.parametrize("unavailable", [True, False])
async def test_authorized_reading_excerpt_when_index_has_no_evidence(unavailable):
    pipeline = RAGPipeline()
    pipeline.model = StubModel("Câu trả lời")
    pipeline._retrieve_chunks = AsyncMock(return_value=[])
    if unavailable:
        pipeline._retrieve_chunks.side_effect = RuntimeError("index unavailable")
    excerpt = "Dùng groupby để nhóm dữ liệu."
    request = dict(question="groupby là gì?", lesson_id=12, course_id=9,
                   lesson_title="Nhóm dữ liệu", lesson_excerpt=excerpt)
    result = await pipeline.ask(**request)
    assert result["chunks_used"] == 1
    source = result["sources"][0]
    assert source["content"] == excerpt and source["similarity"] is None
    assert source["lesson_id"] == 12 and source["course_id"] == 9
    events = [json.loads(line[6:]) async for line in pipeline.ask_stream(**request)]
    assert next(ev["data"] for ev in events if ev.get("type") == "sources") == [source]


@pytest.mark.asyncio
async def test_vector_evidence_has_priority_over_reading_excerpt():
    pipeline = RAGPipeline()
    pipeline.model = StubModel("Câu trả lời")
    pipeline._retrieve_chunks = AsyncMock(return_value=[{"content": "Tài liệu", "chunk_index": 1}])
    result = await pipeline.ask("Câu hỏi?", lesson_id=12, lesson_excerpt="Đoạn trích")
    assert [s["content"] for s in result["sources"]] == ["Tài liệu"]


def test_no_retrieved_evidence_does_not_call_model(monkeypatch):
    pipeline = RAGPipeline()
    pipeline.model = StubModel()
    monkeypatch.setattr(
        pipeline,
        "_retrieve_chunks",
        lambda *args, **kwargs: asyncio.sleep(0, result=[]),
    )

    result = run(pipeline.ask("Câu hỏi?", lesson_id=123))

    assert result["chunks_used"] == 0
    assert result["sources"] == []
    # Phải nói rõ bài giảng chưa có nội dung này và nêu đúng bài, không suy đoán.
    assert "chưa có nội dung trả lời câu hỏi này" in result["answer"]
    assert "bài học #123" in result["answer"]
    assert "không suy đoán" in result["answer"]


def test_provider_failure_is_not_returned_as_success(monkeypatch):
    pipeline = RAGPipeline()
    pipeline.model = StubModel(error=RuntimeError("provider unavailable"))
    monkeypatch.setattr(
        pipeline,
        "_retrieve_chunks",
        lambda *args, **kwargs: asyncio.sleep(
            0,
            result=[
                {
                    "content": "Bằng chứng",
                    "similarity": 0.8,
                    "chunk_index": 0,
                    "document_id": "lecture.pdf",
                    "metadata": {"filename": "lecture.pdf", "page": 3},
                }
            ],
        ),
    )
    monkeypatch.setattr("pipelines.rag_pipeline.has_valid_groq_key", lambda: False)

    with pytest.raises(RuntimeError):
        run(pipeline.ask("Câu hỏi?", lesson_id=123))


def test_stream_contains_real_source_metadata(monkeypatch):
    pipeline = RAGPipeline()
    pipeline.model = StubModel()
    monkeypatch.setattr(
        pipeline,
        "_retrieve_chunks",
        lambda *args, **kwargs: asyncio.sleep(
            0,
            result=[
                {
                    "content": "Bằng chứng",
                    "similarity": 0.8,
                    "chunk_index": 0,
                    "document_id": "lecture.pdf",
                    "metadata": {"filename": "lecture.pdf", "page": 3},
                }
            ],
        ),
    )

    async def collect():
        return [event async for event in pipeline.ask_stream("Câu hỏi?", lesson_id=123)]

    events = run(collect())
    source_events = [
        json.loads(event[len("data: "):])
        for event in events
        if event.startswith("data: ") and json.loads(event[len("data: "):]).get("type") == "sources"
    ]
    assert source_events[0]["data"][0]["filename"] == "lecture.pdf"
    assert source_events[0]["data"][0]["page"] == 3
    assert any('"type": "done"' in event for event in events)


@pytest.mark.parametrize("failure", ["partial", "empty", "retrieval"])
async def test_interrupted_stream_never_looks_complete(monkeypatch, failure):
    pipeline = RAGPipeline()
    evidence = [{"content":"Bài giảng", "similarity":0.8, "document_id":"lecture.pdf", "chunk_index":0}]
    pipeline._retrieve_chunks = AsyncMock(return_value=evidence)
    if failure == "retrieval":
        pipeline._retrieve_chunks.side_effect = ValueError("unexpected storage failure")

    def generate(*args, **kwargs):
        if failure == "partial":
            yield StubResponse("Nội dung đang viết")
            raise RuntimeError("provider disconnected")
        yield StubResponse("  ")

    async def fallback(**kwargs):
        assert failure == "empty", "Do not append another provider's reply to a partial response"
        yield "   "

    pipeline.model = StubModel()
    pipeline.model.generate_content = generate
    monkeypatch.setattr("pipelines.rag_pipeline.has_valid_groq_key", lambda: True)
    monkeypatch.setattr("pipelines.rag_pipeline.groq_stream", fallback)
    events = [json.loads(line[6:]) async for line in pipeline.ask_stream("Hỏi", lesson_id=123)]
    assert [e["type"] for e in events[-2:]] == ["error","done"]
    assert sum(e["type"] == "chunk" for e in events) == int(failure == "partial")
    assert "provider disconnected" not in str(events)


async def test_fallback_keeps_prompt_and_rejects_blank_answer(monkeypatch):
    pipeline = RAGPipeline()
    pipeline.model = StubModel(text="")
    pipeline._retrieve_chunks = AsyncMock(return_value=[
        {"content":"Bài giảng", "similarity":0.8, "document_id":"lecture.pdf", "chunk_index":0}])
    monkeypatch.setattr("pipelines.rag_pipeline.has_valid_groq_key", lambda: True)
    fallback = AsyncMock(return_value="   ")
    monkeypatch.setattr("pipelines.rag_pipeline.groq_generate", fallback)
    with pytest.raises(RuntimeError):
        await pipeline.ask("Hỏi", lesson_id=123)
    fallback.return_value = "Đã trả lời"
    result = await pipeline.ask("Hỏi", lesson_id=123, lesson_title="Giới hạn hàm số")
    assert result["answer"] == "Đã trả lời"
    assert "Giới hạn hàm số" in fallback.await_args.kwargs["prompt"]
    assert result["sources"][0]["content"] == "Bài giảng"


async def test_neighbors_one_query_with_lesson_and_document_boundaries(monkeypatch):
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import Session
    from unittest.mock import MagicMock
    from uuid import uuid4
    from core.config import settings

    monkeypatch.setattr(settings, "RAG_CONTEXT_NEIGHBORS", 1)
    monkeypatch.setattr(settings, "RAG_MAX_CONTEXT_CHUNKS", 5)
    engine = create_engine("sqlite://")
    with Session(engine) as session:
        session.execute(text("CREATE TABLE document_chunks (id TEXT, lesson_id INTEGER, document_id TEXT,"
                             "content TEXT, chunk_index INTEGER, chunk_metadata JSON)"))
        for lesson, doc, idx in [(4,"a",0),(4,"a",2),(4,"b",8),(4,"b",2),(5,"b",10)]:
            session.execute(text("INSERT INTO document_chunks VALUES (:id,:lesson,:doc,'text',:idx,'{}')"),
                            {"id":uuid4().hex, "lesson":lesson, "doc":doc, "idx":idx})
        factory = MagicMock()
        execute = AsyncMock(side_effect=session.execute)
        factory.return_value.__aenter__.return_value.execute = execute
        monkeypatch.setattr("pipelines.rag_pipeline.AsyncSessionLocal", factory)
        sources = [{"document_id": "a", "chunk_index": 1}, {"document_id": "b", "chunk_index": 9}]
        result = await RAGPipeline()._expand_neighbors(sources, 4)
        execute.assert_awaited_once()
        assert [(c["document_id"], c["chunk_index"]) for c in result] == [
            ("a",0), ("a",1), ("a",2), ("b",8), ("b",9)]
        assert sum(bool(c.get("neighbor")) for c in result) == 3


@pytest.mark.asyncio
async def test_scope_filter_applies_to_index_and_neighbors():
    pipeline = RAGPipeline()
    pipeline.model = StubModel()
    pipeline._retrieve_chunks = AsyncMock(return_value=[
        {"content": "Ngoài lớp", "metadata": {"course_id": 2}},
        {"content": "Sai bài", "lesson_id": 20},
        {"content": "Đúng bài", "lesson_id": 12, "metadata": {"course_id": "9"}},
    ])
    result = await pipeline.ask("Nhóm thế nào?", lesson_id=12, course_id=9)
    assert [x["content"] for x in result["sources"]] == ["Đúng bài"]


@pytest.mark.asyncio
async def test_groq_can_answer_from_excerpt_without_google(monkeypatch):
    monkeypatch.setattr("pipelines.rag_pipeline.has_valid_google_key", lambda: False)
    monkeypatch.setattr("pipelines.rag_pipeline.has_valid_groq_key", lambda: True)
    monkeypatch.setattr("pipelines.rag_pipeline.groq_generate", AsyncMock(return_value="Theo bài học"))
    async def stream(**kwargs):
        yield "Theo bài học"
    monkeypatch.setattr("pipelines.rag_pipeline.groq_stream", stream)
    pipeline = RAGPipeline()
    pipeline._retrieve_chunks = AsyncMock(side_effect=AssertionError())
    req = dict(question="Hỏi?", lesson_id=1, course_id=2, lesson_excerpt="Trích đoạn đã xác thực.")
    assert (await pipeline.ask(**req))["answer"] == "Theo bài học"
    output = [json.loads(line[6:]) async for line in pipeline.ask_stream(**req)]
    assert any(e.get("token") == "Theo bài học" for e in output)
    pipeline._retrieve_chunks.assert_not_awaited()


def test_degraded_rag_requires_scoped_evidence(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from routers import rag
    api = FastAPI()
    api.state.vector_ready = False
    api.include_router(rag.router)
    lookup = AsyncMock(side_effect=AssertionError("vector offline"))
    monkeypatch.setattr(rag.rag_pipeline, "_retrieve_chunks", lookup)
    monkeypatch.setattr(rag.rag_pipeline, "model", StubModel())
    with TestClient(api) as client:
        payload = {"question": "Cách lập nhóm?", "lesson_id": 2, "course_id": 3}
        headers = {"X-User-Id": "4"}
        for path in ("/ask", "/ask/stream"):
            assert client.post(path, json=payload, headers=headers).status_code == 503
            valid = dict(payload, lesson_excerpt="Dùng groupby để nhóm dữ liệu.")
            assert client.post(path, json=valid).status_code == 503
            res = client.post(path, json=valid, headers=headers)
            assert res.status_code == 200 and "groupby" in res.text and "Câu trả lời từ học liệu" in res.text
            assert client.post(path, json=dict(valid, course_id=None), headers=headers).status_code == 503
    lookup.assert_not_awaited()


def test_file_wins_over_legacy_video_offsets_and_retrieval_order_is_preserved():
    chunks = [
        {"document_id": "slide.pdf", "content": "Nội dung tài liệu", "chunk_index": 9,
         "metadata": {"source_type": "youtube_subtitle", "start_seconds": 15,
                      "start_timestamp": "00:15", "page": 2, "video_title": "Wrong"}},
        {"document_id": "youtube-1", "content": "Bài giảng", "chunk_index": 1,
         "metadata": {"start_seconds": 42, "start_timestamp": "00:42"}},
    ]
    doc = RAGPipeline._source_ref(chunks[0])
    assert doc["source_type"] == "document"
    assert doc["start_seconds"] is doc["start_timestamp"] is doc["video_title"] is None
    context = RAGPipeline._build_context(RAGPipeline.__new__(RAGPipeline), chunks)
    assert "[Nguồn 1 | slide.pdf, trang 2]" in context
    assert "[Nguồn 2 | Video" in context and "00:15" not in context
