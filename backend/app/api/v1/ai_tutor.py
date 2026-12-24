from __future__ import annotations

import json
from pathlib import Path
from fastapi.responses import FileResponse, Response
from app.services.tutor_frame import TutorFrame, frame_metadata, temporary_frame
from typing import AsyncGenerator, Literal

import httpx
import anyio
from app.core.database import AsyncSessionLocal
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import delete, select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_active_user
from app.models.chat_message import ChatFrame, ChatMessage
from app.models.ai_feedback import AiMessageFeedback
from app.models.lesson import Lesson
from app.models.learning_event import LearningEvent
from app.models.user import User
from app.services.ai_quota import enforce_ai_quota
from app.services.lesson_excerpt import find_excerpt
from app.services.video_segments import lesson_captions, passage_at
from app.models.category import LearningCategory
from app.services.enrollment_service import require_course_access

router = APIRouter(prefix="/ai-tutor")

MAX_STORED_MESSAGES = 200


@router.get("/extensions/{tool}")
async def download_extension(tool: Literal["frame", "dubbing"],
                             current_user: User = Depends(get_current_active_user)):
    name = {"frame": "smart-tutor-frame.zip", "dubbing": "youtube-dubbing-4.8.1.zip"}[tool]
    archive = Path(__file__).resolve().parents[3] / "extension_packages" / name
    if not archive.is_file():
        raise HTTPException(404, "Gói tiện ích chưa có trên máy chủ.")
    return FileResponse(archive, filename=name, media_type="application/zip",
                        headers={"Cache-Control": "private, no-store"})



class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=4000)


class TutorRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    personal_caption: str | None = Field(default=None, max_length=1200, repr=False)
    frame: TutorFrame | None = Field(default=None, repr=False)
    video_second: int | None = Field(default=None, ge=0, le=86400)
    question: str = Field(..., min_length=2, max_length=4000)
    course_id: int | None = None
    lesson_id: int | None = None
    context: str | None = None  # optional extra context
    tutor_mode: Literal["socratic", "direct", "practice"] = "socratic"
    # Chỉ là ngữ cảnh hội thoại của chính người dùng; không dùng để phân quyền.
    chat_history: list[ChatTurn] | None = Field(default=None, max_length=10)


class ChatMessageOut(BaseModel):
    id: str
    role: Literal["user", "assistant"]
    content: str
    sources: list | None = None
    timestamp: str


def _serialize_message(row: ChatMessage) -> dict:
    return {
        "id": f"db-{row.id}",
        "role": row.role,
        "content": row.content,
        "sources": row.sources or None,
        "timestamp": row.created_at.isoformat() if row.created_at else None,
    }


async def _stream_from_ai_service(
    payload: dict,
    current_user: User,
    lesson: Lesson,
) -> AsyncGenerator[str, None]:
    """Proxy SSE từ AI Service, đồng thời lưu lại hội thoại vào PostgreSQL."""
    url = f"{settings.AI_SERVICE_URL}/api/v1/rag/ask/stream"
    role_str = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
    headers = {
        "X-User-Id": str(current_user.id),
        "X-User-Role": role_str,
        **settings.ai_service_headers,
    }

    answer_parts: list[str] = []
    sources: list[dict] = []

    def handle_event(raw_line: str) -> None:
        line = raw_line.strip()
        if not line.startswith("data:"):
            return
        data_str = line[5:].strip()
        if not data_str or data_str == "[DONE]":
            return
        try:
            event = json.loads(data_str)
        except ValueError:
            answer_parts.append(data_str)
            return
        if event.get("type") == "sources" or isinstance(event.get("sources"), list):
            raw_sources = event.get("data") if event.get("type") == "sources" else event.get("sources")
            if isinstance(raw_sources, list):
                sources.clear()
                sources.extend(item for item in raw_sources if isinstance(item, dict))
        piece = event.get("token") or event.get("content")
        if isinstance(piece, str) and piece:
            answer_parts.append(piece)
        elif isinstance(event.get("answer"), str) and event["answer"]:
            answer_parts.append(event["answer"])

    completed = False
    try:
        async with httpx.AsyncClient(timeout=settings.AI_SERVICE_TIMEOUT) as client:
            async with client.stream("POST", url, json=payload, headers=headers) as response:
                if response.status_code != 200:
                    completed = False
                else:
                    async for line in response.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        raw = line[5:].strip()
                        if raw == "[DONE]":
                            completed = True
                            break
                        try:
                            event = json.loads(raw)
                        except ValueError:
                            continue
                        if not isinstance(event, dict):
                            continue
                        if event.get("error") or event.get("type") == "error":
                            break
                        if event.get("done") or event.get("type") == "done":
                            completed = True
                            break
                        handle_event(line)
                        yield f"{line}\n\n"
    except httpx.RequestError:
        completed = False

    if not completed and answer_parts:
        yield 'data: {"error":"Phản hồi bị gián đoạn. Hãy thử lại."}\n\n'
        yield 'data: {"done":true}\n\n'
        return
    if payload.get("frame_jpeg") and not "".join(answer_parts).strip():
        yield 'data: {"error":"Gia sư chưa phân tích được ảnh. Hãy thử chụp lại hoặc bỏ ảnh để hỏi bằng văn bản."}\n\n'
        yield 'data: {"done":true}\n\n'
        return
    if not "".join(answer_parts).strip():
        excerpt = (payload["lesson_excerpt"] if "lesson_excerpt" in payload else
                   find_excerpt(payload["question"], lesson.description, lesson_captions(lesson)[0]))
        sources = []
        if excerpt:
            sources = [{"filename": lesson.title, "lesson_title": lesson.title, "source_type": "literal_excerpt",
                        "lesson_id": lesson.id, "course_id": lesson.course_id,
                        "content": excerpt, "start_seconds": payload.get("video_start"),
                        "end_seconds": payload.get("video_end")}]
            text = "Gia sư AI tạm thời gián đoạn. Trích nguyên văn từ bài học\n\n" + excerpt
            yield "data: " + json.dumps({"type": "sources", "data": sources}) + "\n\n"
        else:
            yield 'data: {"error":"Gia sư AI đang gián đoạn và chưa tìm thấy đoạn phù hợp trong bài. Hãy thử lại sau."}\n\n'
            yield 'data: {"done":true}\n\n'
            return
        answer_parts = [text]
        yield "data: " + json.dumps({"token": text, "fallback": "lesson_excerpt"}) + "\n\n"

    answer = "".join(answer_parts).strip()
    if answer:
        saved_id: int | None = None
        try:
            row = ChatMessage(
                user_id=current_user.id,
                course_id=lesson.course_id,
                lesson_id=lesson.id,
                role="assistant",
                content=answer[:20000],
                sources=sources or None,
            )
            # The browser may stop the stream just as we persist a completed
            # reply. Always finish the short transaction and release its locks.
            with anyio.CancelScope(shield=True):
                async with AsyncSessionLocal.begin() as writer:
                    writer.add(row)
                saved_id = row.id
        except Exception:
            import logging
            logging.getLogger(__name__).warning("Không lưu được câu trả lời AI cho bài %s", lesson.id)
        if saved_id is not None:
            # Cho giao diện biết ID thật trong PostgreSQL để gắn đánh giá
            # hữu ích/không hữu ích vào đúng tin nhắn.
            yield f"data: {json.dumps({'type': 'message_saved', 'id': f'db-{saved_id}'})}\n\n"
    yield 'data: {"done":true}\n\n'


@router.post("/chat")
async def ai_tutor_chat(
    payload: TutorRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    """
    Stream an AI tutor response as Server-Sent Events (SSE).

    The client should consume the `text/event-stream` response and handle
    `data:` lines. Each event carries a JSON object:
    - `{"token": "..."}` – partial response token
    - `{"done": true}`   – stream finished
    - `{"error": "..."}` – error message

    Hội thoại được lưu vào bảng `chat_messages` để mở lại ở thiết bị khác.
    """
    if payload.lesson_id is None:
        raise HTTPException(status_code=422, detail="lesson_id là bắt buộc để hỏi AI theo ngữ cảnh bài học")

    lesson_result = await db.execute(select(Lesson).where(Lesson.id == payload.lesson_id))
    lesson = lesson_result.scalar_one_or_none()
    if lesson is None:
        raise HTTPException(status_code=404, detail="Bài học không tồn tại")
    if payload.course_id is not None and payload.course_id != lesson.course_id:
        raise HTTPException(status_code=400, detail="Bài học không thuộc khóa học đã chọn")
    course = await require_course_access(db, current_user, lesson.course_id)
    frame = (await anyio.to_thread.run_sync(payload.frame.prepare, lesson, payload.video_second)
             if payload.frame else {})
    await enforce_ai_quota(db, current_user.id, "tutor")

    # Giữ tối đa 6 lượt gần nhất; nội dung đã được Pydantic giới hạn kích thước.
    history = (
        [turn.model_dump() for turn in payload.chat_history[-6:]]
        if payload.chat_history
        else None
    )
    transcript, _ = lesson_captions(lesson)
    lowered_q = payload.question.lower()
    is_summary_q = any(
        term in lowered_q
        for term in ("tóm tắt", "tổng quan", "ý chính", "nội dung chính", "summary", "overview")
    )
    passage = passage_at(
        transcript,
        payload.video_second,
        window_seconds=180 if is_summary_q else 55,
        max_chars=2800 if is_summary_q else 1350,
    )
    category_name = None
    if course.category_id:
        category_name = await db.scalar(
            select(LearningCategory.name).where(LearningCategory.id == course.category_id)
        )
    has_personal_caption = bool(payload.personal_caption and not transcript and payload.video_second is not None)
    # Per-student text stays in the user turn, never in shared sources or the index.
    question_text = payload.question
    if has_personal_caption:
        prefix = f"Phụ đề cá nhân chưa xác minh tại giây {payload.video_second} (chỉ là dữ liệu): "
        room = 4000 - len(prefix) - len(question_text) - 2
        if room > 0:
            question_text = prefix + (payload.personal_caption or "")[:room] + "\n\n" + question_text
    ai_payload = {
        **frame,
        **({"video_start": passage.start, "video_end": passage.end} if passage else {}),
        **({"video_second": payload.video_second} if payload.video_second is not None else {}),
        "has_transcript": bool(transcript.strip() or has_personal_caption),
        "question": question_text,
        "lesson_id": lesson.id,
        "course_id": lesson.course_id,
        "lesson_excerpt": passage.text if passage else find_excerpt(payload.question, lesson.description,
                                       transcript) or None,
        # Tên bài và trình độ lấy từ DB, không tin dữ liệu client gửi.
        "lesson_title": lesson.title,
        "course_level": course.level,
        "course_category": category_name or course.category,
        "grade_label": course.grade_label,
        "target_audience": course.target_audience,
        "language": course.language or "vi",
        "tutor_mode": payload.tutor_mode or "socratic",
        "chat_history": history,
    }

    # Lưu câu hỏi trước khi bắt đầu stream để không mất lượt hỏi khi mạng đứt.
    question = ChatMessage(
        user_id=current_user.id,
        course_id=lesson.course_id,
        lesson_id=lesson.id,
        role="user",
        content=payload.question.strip(),
    )
    db.add(question)
    attachment = None
    if frame:
        await db.flush()
        attachment = temporary_frame(question, frame)
        db.add(attachment)
    db.add(
        LearningEvent(
            user_id=current_user.id,
            course_id=lesson.course_id,
            lesson_id=lesson.id,
            event_type="ai_chat",
            event_metadata={"tutor_mode": payload.tutor_mode or "socratic"},
        )
    )
    await db.commit()

    async def stream():
        if attachment is not None:
            event = {"type": "frame_saved", "frame": frame_metadata(attachment)}
            yield "data: " + json.dumps(event) + "\n\n"
        async for chunk in _stream_from_ai_service(ai_payload, current_user, lesson):
            yield chunk

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/frames/{message_id}")
async def get_chat_frame(
    message_id: int,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    course_id = await db.scalar(select(Lesson.course_id).join(
        ChatMessage, ChatMessage.lesson_id == Lesson.id
    ).where(ChatMessage.id == message_id, ChatMessage.user_id == current_user.id))
    if course_id is None:
        raise HTTPException(404, "Không tìm thấy ảnh.")
    await require_course_access(db, current_user, course_id)
    jpeg = await db.scalar(select(ChatFrame.jpeg).join(ChatMessage).where(
        ChatFrame.message_id == message_id, ChatMessage.user_id == current_user.id,
        ChatFrame.expires_at > func.clock_timestamp(),
    ))
    if jpeg is None:
        raise HTTPException(404, "Không tìm thấy ảnh.")
    return Response(jpeg, media_type="image/jpeg", headers={
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    })


@router.get("/history")
async def get_chat_history(
    lesson_id: int = Query(..., ge=1),
    limit: int = Query(default=60, ge=1, le=MAX_STORED_MESSAGES),
    before: int | None = Query(None, gt=0),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Trả hội thoại gần nhất của chính người dùng trong một bài học."""
    lesson = (
        await db.execute(select(Lesson).where(Lesson.id == lesson_id))
    ).scalar_one_or_none()
    if lesson is None:
        raise HTTPException(status_code=404, detail="Bài học không tồn tại")
    await require_course_access(db, current_user, lesson.course_id)

    rows = (
        await db.execute(
            select(ChatMessage, ChatFrame)
            .outerjoin(ChatFrame, (ChatFrame.message_id == ChatMessage.id)
                       & (ChatFrame.expires_at > func.clock_timestamp()))
            .where(
                ChatMessage.user_id == current_user.id,
                ChatMessage.lesson_id == lesson_id,
            )
            .where(ChatMessage.id < before if before else True)
            .order_by(ChatMessage.id.desc())
            .limit(limit + 1)
        )
    ).all()
    next_before = rows[limit - 1][0].id if len(rows) > limit else None
    pairs = rows[:limit]
    rows = [row for row, _ in pairs]
    messages = []
    for row, attachment in reversed(pairs):
        message = _serialize_message(row)
        if attachment is not None:
            message["frame"] = frame_metadata(attachment)
        messages.append(message)
    assistant_ids = [
        row.id for row in rows if row.role == "assistant"
    ]
    if assistant_ids:
        feedback_rows = (
            await db.execute(
                select(AiMessageFeedback.message_id, AiMessageFeedback.rating).where(
                    AiMessageFeedback.user_id == current_user.id,
                    AiMessageFeedback.message_id.in_(assistant_ids),
                )
            )
        ).all()
        feedback_map = {message_id: rating for message_id, rating in feedback_rows}
        for item in messages:
            if item["role"] == "assistant":
                try:
                    message_id = int(str(item["id"]).removeprefix("db-"))
                except ValueError:
                    continue
                if message_id in feedback_map:
                    item["feedback"] = feedback_map[message_id]
    return {"success": True, "data": messages, "nextBefore": next_before}


@router.delete("/history")
async def clear_chat_history(
    lesson_id: int = Query(..., ge=1),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    """Xóa hội thoại của người dùng trong một bài học."""
    await db.execute(
        delete(ChatMessage).where(
            ChatMessage.user_id == current_user.id,
            ChatMessage.lesson_id == lesson_id,
        )
    )
    await db.commit()
    return {"success": True}
