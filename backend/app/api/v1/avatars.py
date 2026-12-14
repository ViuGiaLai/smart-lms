import asyncio
import logging
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, RedirectResponse
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import get_current_active_user
from app.models.academic import UserAvatarObject
from app.models.user import User
from app.services.object_storage import delete_object, presign_download, store_object

router = APIRouter()
logger = logging.getLogger(__name__)
MAX_AVATAR_BYTES = 5 * 1024 * 1024
FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}
avatar_limiter = SlidingWindowRateLimiter(lambda: settings.LOGIN_RATE_LIMIT_PER_MINUTE)


def render_avatar(content: bytes, mime: str | None) -> bytes:
    try:
        with Image.open(BytesIO(content), formats=list(FORMATS.values())) as image:
            if (image.format != FORMATS.get(mime) or image.width * image.height > 20_000_000
                    or getattr(image, "is_animated", False)):
                raise ValueError("Unsupported image")
            image = ImageOps.exif_transpose(image)
            image.thumbnail((512, 512))
            rgba = image.convert("RGBA")
            flattened = Image.new("RGB", rgba.size, "white")
            flattened.paste(rgba, mask=rgba.getchannel("A"))
            output = BytesIO()
            flattened.save(output, "WEBP", quality=85)
            return output.getvalue()
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, SyntaxError) as exc:
        raise HTTPException(422, "Ảnh không hợp lệ. Dùng JPG, PNG hoặc WebP tĩnh.") from exc


async def remove_avatar(key: str, *, remote: bool) -> None:
    try:
        await delete_object(key, is_remote=remote)
    except Exception:
        logger.exception("Unable to clean up an avatar object")


@router.post("/auth/avatar", dependencies=[Depends(avatar_limiter)])
async def upload_avatar(file: UploadFile = File(...), user: User = Depends(get_current_active_user),
                        db: AsyncSession = Depends(get_db)):
    if file.content_type not in FORMATS:
        raise HTTPException(415, "Chỉ hỗ trợ JPG, PNG và WebP.")
    content = await file.read(MAX_AVATAR_BYTES + 1)
    if len(content) > MAX_AVATAR_BYTES:
        raise HTTPException(413, "Ảnh đại diện không được vượt quá 5 MB.")
    rendered = await asyncio.to_thread(render_avatar, content, file.content_type)
    await db.refresh(user, with_for_update=True)
    avatar = await db.get(UserAvatarObject, user.id)
    previous = (avatar.key, avatar.remote) if avatar else None
    version = uuid4().hex
    key = f"avatars/{user.id}/{version}.webp"
    location = await store_object(key, rendered, "image/webp")
    remote = location.startswith("r2://")
    if avatar:
        avatar.key, avatar.remote = key, remote
    else:
        db.add(UserAvatarObject(user_id=user.id, key=key, remote=remote))
    user.avatar_url = f"{settings.API_PUBLIC_URL.rstrip('/')}{settings.API_V1_PREFIX}/avatars/{user.id}?v={version}"
    try:
        await db.commit()
    except Exception:
        await remove_avatar(key, remote=remote)
        raise
    if previous:
        await remove_avatar(previous[0], remote=previous[1])
    return {"avatarUrl": user.avatar_url}


@router.delete("/auth/avatar")
async def delete_avatar(user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    await db.refresh(user, with_for_update=True)
    avatar = await db.get(UserAvatarObject, user.id)
    previous = (avatar.key, avatar.remote) if avatar else None
    if avatar:
        await db.delete(avatar)
    user.avatar_url = None
    await db.commit()
    if previous:
        await remove_avatar(previous[0], remote=previous[1])
    return {"avatarUrl": None}


@router.get("/avatars/{user_id}")
async def show_avatar(user_id: int, v: str = Query(pattern="^[0-9a-f]{32}$"), db: AsyncSession = Depends(get_db)):
    avatar = await db.get(UserAvatarObject, user_id)
    user = await db.get(User, user_id) if avatar and avatar.key == f"avatars/{user_id}/{v}.webp" else None
    if not user or not user.is_active:
        raise HTTPException(404, "Không tìm thấy ảnh đại diện.")
    headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
    if avatar.remote:
        url = await presign_download(avatar.key, 60)
        if not url:
            raise HTTPException(503, "Ảnh đại diện tạm thời không khả dụng.")
        return RedirectResponse(url, headers=headers)
    path = Path(settings.MEDIA_ROOT).resolve() / avatar.key
    if not path.is_file():
        raise HTTPException(404, "Không tìm thấy ảnh đại diện.")
    return FileResponse(path, media_type="image/webp", headers=headers)
