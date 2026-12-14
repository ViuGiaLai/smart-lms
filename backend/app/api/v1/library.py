import hashlib
import hmac
import time
from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.documents import DOCUMENT_CONTENT_TYPES, MAX_DOCUMENT_BYTES, _get_owned_lesson, _require_storage
from app.core.config import settings
from app.core.database import get_db
from app.core.security import require_instructor
from app.models.learning_bank import LibraryAsset, LibraryVersion
from app.models.lesson_material import LessonMaterial
from app.models.user import User, UserRole
from app.services.object_storage import delete_object, resolve_media_url, storage_path, store_stream

router = APIRouter(prefix="/library", tags=["Learning resource library"])


def signature(key: str, expires: int) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), f"library:{key}:{expires}".encode(), hashlib.sha256).hexdigest()


async def library_url(location: str) -> str | None:
    if not location.startswith("private://"):
        return await resolve_media_url(location)
    key = location.removeprefix("private://")
    expires = int(time.time()) + 300
    return (f"{settings.API_PUBLIC_URL.rstrip('/')}{settings.API_V1_PREFIX}/library/media/"
            f"{key.removeprefix('library/')}?expires={expires}&signature={signature(key, expires)}")


@router.get("/media/{filename}")
async def local_download(filename: str, expires: int, signature_value: str = Query(alias="signature")):
    key = f"library/{filename}"
    if (expires < int(time.time()) or "/" in filename or "\\" in filename or filename in {".", ".."}
            or not hmac.compare_digest(signature(key, expires), signature_value)):
        raise HTTPException(404, "Không tìm thấy học liệu.")
    path = storage_path(key)
    mime = DOCUMENT_CONTENT_TYPES.get(path.suffix)
    if not mime or not path.is_file():
        raise HTTPException(404, "Không tìm thấy học liệu.")
    return FileResponse(path, media_type=mime, headers={"Cache-Control": "private, no-store"})


def asset_scope(user: User):
    return True if user.role == UserRole.admin else or_(
        LibraryAsset.owner_id == user.id, and_(LibraryAsset.shared, ~LibraryAsset.archived))


def version_data(row: LibraryVersion):
    return {"version": row.version, "filename": row.filename, "mime_type": row.mime_type, "size_bytes": row.size_bytes,
            "created_at": row.created_at}


@router.get("")
async def list_assets(q: str = Query("", max_length=120), kind: Literal["pdf", "docx", "pptx"] | None = None,
                      before: int | None = Query(None, gt=0), user: User = Depends(require_instructor),
                      db: AsyncSession = Depends(get_db)):
    stmt = select(LibraryAsset, LibraryVersion).join(LibraryVersion, and_(
        LibraryVersion.asset_id == LibraryAsset.id, LibraryVersion.version == LibraryAsset.version)).where(asset_scope(user))
    if q.strip():
        stmt = stmt.where(LibraryAsset.title.icontains(q.strip(), autoescape=True))
    if kind:
        stmt = stmt.where(LibraryVersion.mime_type == DOCUMENT_CONTENT_TYPES[f".{kind}"])
    if before:
        stmt = stmt.where(LibraryAsset.id < before)
    rows = (await db.execute(stmt.order_by(LibraryAsset.id.desc()).limit(21))).all()
    return {"data": [{"id": asset.id, "title": asset.title, "shared": asset.shared, "archived": asset.archived,
                      "can_edit": user.role == UserRole.admin or asset.owner_id == user.id, **version_data(row)}
                     for asset, row in rows[:20]], "nextBefore": rows[19][0].id if len(rows) > 20 else None}


async def get_asset(asset_id: int, user: User, db: AsyncSession, edit: bool = False, lock: bool = False):
    stmt = select(LibraryAsset).where(LibraryAsset.id == asset_id, asset_scope(user))
    asset = await db.scalar(stmt.with_for_update() if lock else stmt)
    if asset is None or (edit and user.role != UserRole.admin and asset.owner_id != user.id):
        raise HTTPException(404, "Không tìm thấy học liệu.")
    return asset


async def upload_version(db: AsyncSession, asset: LibraryAsset, file: UploadFile):
    _require_storage()
    filename = Path(file.filename or "").name[:255]
    extension = Path(filename).suffix.lower()
    mime = DOCUMENT_CONTENT_TYPES.get(extension)
    size = file.size or 0
    if not mime or not (await file.read(5)).startswith(b"%PDF-" if extension == ".pdf" else b"PK\x03\x04"):
        raise HTTPException(415, "Chọn tệp PDF, DOCX hoặc PPTX hợp lệ.")
    if size > MAX_DOCUMENT_BYTES:
        raise HTTPException(413, "Tài liệu vượt quá 50 MB.")
    asset.version += 1
    await db.flush()
    await file.seek(0)
    key = f"library/{uuid4().hex}{extension}"
    location = await store_stream(key, file.file, mime)
    row = LibraryVersion(asset_id=asset.id, version=asset.version, filename=filename,
                         file_url=location, storage_key=key, mime_type=mime, size_bytes=size)
    db.add(row)
    try:
        await db.commit()
    except Exception:
        await delete_object(key, is_remote=location.startswith("r2://"))
        raise
    return {"id": asset.id, **version_data(row)}


@router.post("", status_code=201)
async def create_asset(file: UploadFile = File(...), title: str = Form(min_length=2, max_length=180),
                       user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    if len(title.strip()) < 2:
        raise HTTPException(422, "Nhập tên học liệu.")
    asset = LibraryAsset(owner_id=user.id, title=title.strip(), version=0)
    db.add(asset)
    return await upload_version(db, asset, file)


@router.post("/{asset_id}/versions", status_code=201)
async def new_version(asset_id: int, file: UploadFile = File(...), user: User = Depends(require_instructor),
                      db: AsyncSession = Depends(get_db)):
    return await upload_version(db, await get_asset(asset_id, user, db, edit=True, lock=True), file)


@router.get("/{asset_id}/versions")
async def versions(asset_id: int, before: int | None = Query(None, gt=0), user: User = Depends(require_instructor),
                   db: AsyncSession = Depends(get_db)):
    asset = await get_asset(asset_id, user, db)
    stmt = select(LibraryVersion).where(LibraryVersion.asset_id == asset.id)
    if user.role != UserRole.admin and asset.owner_id != user.id:
        stmt = stmt.where(LibraryVersion.version == asset.version)
    if before:
        stmt = stmt.where(LibraryVersion.version < before)
    rows = (await db.scalars(stmt.order_by(LibraryVersion.version.desc()).limit(21))).all()
    return {"data": [version_data(row) for row in rows[:20]], "nextBefore": rows[19].version if len(rows) > 20 else None}


async def get_version(db, asset, number, user):
    if user.role != UserRole.admin and asset.owner_id != user.id and number != asset.version:
        raise HTTPException(404, "Không tìm thấy phiên bản.")
    row = await db.scalar(select(LibraryVersion).where(LibraryVersion.asset_id == asset.id, LibraryVersion.version == number))
    if row is None:
        raise HTTPException(404, "Không tìm thấy phiên bản.")
    return row


@router.get("/{asset_id}/versions/{number}/download")
async def download(asset_id: int, number: int, user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    asset = await get_asset(asset_id, user, db)
    row = await get_version(db, asset, number, user)
    url = await library_url(row.file_url)
    if not url:
        raise HTTPException(503, "Chưa thể mở tệp học liệu.")
    return {"url": url}


class AssetSettings(BaseModel):
    shared: bool
    archived: bool


@router.patch("/{asset_id}")
async def update_asset(asset_id: int, payload: AssetSettings, user: User = Depends(require_instructor),
                       db: AsyncSession = Depends(get_db)):
    asset = await get_asset(asset_id, user, db, edit=True, lock=True)
    asset.shared, asset.archived = payload.shared, payload.archived
    return {"id": asset.id}


class Attachment(BaseModel):
    course_id: int = Field(gt=0)
    lesson_id: int = Field(gt=0)
    version: int = Field(gt=0)


@router.post("/{asset_id}/attachments", status_code=202)
async def attach(asset_id: int, payload: Attachment, user: User = Depends(require_instructor),
                 db: AsyncSession = Depends(get_db)):
    lesson = await _get_owned_lesson(payload.course_id, payload.lesson_id, user, db)
    asset = await get_asset(asset_id, user, db, lock=True)
    if asset.archived:
        raise HTTPException(409, "Học liệu đã lưu trữ.")
    version = await get_version(db, asset, payload.version, user)
    existing = await db.scalar(select(LessonMaterial.id).join(LibraryVersion).where(
        LessonMaterial.lesson_id == lesson.id, LibraryVersion.asset_id == asset.id))
    if existing:
        raise HTTPException(409, "Bài học đã gắn học liệu này. Gỡ phiên bản cũ trước khi gắn phiên bản mới.")
    material = LessonMaterial(lesson_id=lesson.id, library_version_id=version.id, kind="document",
                              title=version.filename, file_url=version.file_url, status="queued",
                              mime_type=version.mime_type, size_bytes=version.size_bytes)
    db.add(material)
    await db.flush()
    return {"id": material.id, "status": material.status}
