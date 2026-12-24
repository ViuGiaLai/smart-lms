import asyncio
import base64
import binascii
import logging
from io import BytesIO
from datetime import timedelta

from sqlalchemy import delete, func
from PIL import Image
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from app.core.database import AsyncSessionLocal
from app.models.chat_message import ChatFrame, ChatMessage
from app.services.youtube_service import lesson_video_id


class TutorFrame(BaseModel):
    model_config = ConfigDict(extra="forbid")
    video_id: str = Field(pattern=r"^[A-Za-z0-9_-]{11}$")
    jpeg: str = Field(min_length=20, max_length=990000, repr=False)

    def prepare(self, lesson, second: int | None) -> dict:
        if second is None or self.video_id != lesson_video_id(lesson.video_url):
            raise HTTPException(422, "Khung hình không khớp với video bài học.")
        if lesson.duration and second > lesson.duration + 2:
            raise HTTPException(422, "Mốc ảnh vượt quá thời lượng bài học.")
        return {"frame_second": second, "frame_jpeg": clean_frame(self.jpeg)}


def clean_frame(encoded: str) -> str:
    # Load only bounded JPEG pixels and strip EXIF / comments before forwarding.
    try:
        data = base64.b64decode(encoded, validate=True)
        with Image.open(BytesIO(data), formats=["JPEG"]) as image:
            if not (64 <= image.width <= 1280 and 36 <= image.height <= 960):
                raise ValueError()
            result = BytesIO()
            pixels = image.convert("RGB")
            pixels.info.clear()
            pixels.save(result, format="JPEG", quality=90)
            if result.tell() > 750000:
                raise ValueError()
            return base64.b64encode(result.getvalue()).decode("ascii")
    except (ValueError, binascii.Error, OSError, Image.DecompressionBombError):
        raise HTTPException(422, "Ảnh video không hợp lệ. Hãy chụp lại khung hình.") from None


def temporary_frame(question: ChatMessage, frame: dict) -> ChatFrame:
    return ChatFrame(
        message_id=question.id,
        second=frame["frame_second"],
        jpeg=base64.b64decode(frame["frame_jpeg"], validate=True),
        expires_at=question.created_at + timedelta(hours=24),
    )


def frame_metadata(frame: ChatFrame) -> dict:
    return {"messageId": frame.message_id, "second": frame.second,
            "expiresAt": frame.expires_at.isoformat()}


async def purge_expired_frames(db):
    await db.execute(delete(ChatFrame).where(ChatFrame.expires_at <= func.now()))


async def frame_cleanup_worker():
    while True:
        try:
            async with AsyncSessionLocal.begin() as db:
                await purge_expired_frames(db)
        except Exception:
            logging.getLogger(__name__).exception("Không thể dọn khung hình hết hạn.")
        await asyncio.sleep(60)
