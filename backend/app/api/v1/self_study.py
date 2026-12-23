"""Private, course-independent student workspace. No private material enters the shared library."""
import asyncio
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
from typing import Annotated

import httpx
from fastapi import Path as PathParam, APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.api.v1.study_cards import Database, Student, INTERVALS
from app.core.config import settings
from app.core.rate_limit import SlidingWindowRateLimiter
from app.services.search_text import fold_query, folding_params
from app.services.ai_quota import enforce_ai_quota
from app.services.personal_study import clean, exercises, highlights, references, segment

router = APIRouter(prefix="/student/self-study", tags=["Private study"])
imports = SlidingWindowRateLimiter(lambda: 12)
answers = SlidingWindowRateLimiter(lambda: 20)
VN = timezone(timedelta(hours=7))
MAX_FILE = 6 * 1024 * 1024
MAX_TEXT = 120_000
SourceId = Annotated[int, PathParam(gt=0, le=9223372036854775807)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Settings(Input):
    title: str = Field(min_length=1, max_length=140)
    goal: date | None = None
    notes: str = Field(max_length=10000)
    revision: datetime


class Bookmark(Input):
    position: int | None = Field(ge=0, le=1000)


class Attempt(Input):
    position: int = Field(ge=0, le=1000)
    version: int = Field(ge=0, le=1000000)
    response: str = Field(max_length=100)


class Ask(Input):
    question: str = Field(min_length=2, max_length=500)
    use_ai: bool = False
    position: int | None = Field(default=None, ge=0, le=1000)


async def file_content(file: UploadFile) -> str:
    ext = Path(file.filename or "").suffix.lower()
    types = {".txt": "text/plain", ".pdf": "application/pdf",
             ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
    if ext not in types or file.content_type not in (types[ext], "application/octet-stream"):
        raise HTTPException(415, "Chọn tệp PDF, Word (.docx) hoặc TXT.")
    raw = await file.read(MAX_FILE + 1)
    if not raw or len(raw) > MAX_FILE:
        raise HTTPException(413, "Tệp trống hoặc lớn hơn 6 MB.")
    if ext == ".txt":
        try:
            if b"\0" in raw:
                raise ValueError()
            return raw.decode("utf-8-sig")
        except ValueError:
            raise HTTPException(422, "Hãy lưu tệp TXT ở định dạng UTF-8.")
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            result = await client.post(settings.AI_SERVICE_URL.rstrip("/") + "/api/v1/personal/extract",
                files={"file": ("source" + ext, raw, types[ext])}, headers=settings.ai_service_headers)
            if result.status_code in (413, 415, 422):
                raise HTTPException(result.status_code, result.json().get("detail", "Không đọc được tệp."))
            result.raise_for_status()
            return result.json()["content"]
    except (httpx.HTTPError, ValueError, KeyError):
        raise HTTPException(503, "Chưa đọc được tệp. Có thể dán văn bản hoặc dùng TXT.")


@router.post("", status_code=201, dependencies=[Depends(imports)])
async def create(user: Student, db: Database, title: str = Form(max_length=140),
                 content: str = Form("", max_length=MAX_TEXT), file: UploadFile | None = File(None),
                 goal: date | None = Form(None)):
    title = clean(title)
    if not title or bool(file) == bool(content.strip()):
        raise HTTPException(422, "Nhập tên và chọn một tệp hoặc dán nội dung.")
    if goal and goal < datetime.now(VN).date():
        raise HTTPException(422, "Ngày mục tiêu phải từ hôm nay.")
    if file:
        await db.commit()
    value = clean(await file_content(file) if file else content)
    if len(value) > MAX_TEXT:
        raise HTTPException(413, "Văn bản vượt 120.000 ký tự. Hãy chia theo chương.")
    if sum(c.isalnum() for c in value) < 40:
        raise HTTPException(422, "Quá ít chữ để tự học. Với bản scan, hãy nhận dạng chữ trước khi nhập.")
    parts = segment(value)
    questions = await asyncio.to_thread(lambda: list(exercises(parts)))
    # Serialize concurrent imports per account, including the capacity check.
    await db.execute(text("SELECT id FROM users WHERE id=:uid FOR UPDATE"), {"uid": user.id})
    digest = hashlib.sha256(" ".join(value.split()).encode()).hexdigest()
    params = {"uid": user.id, "digest": digest}
    existing = await db.scalar(text("SELECT id FROM study_sources WHERE user_id=:uid AND digest=:digest"), params)
    if existing:
        return {"id": existing, "existing": True}
    if await db.scalar(text("SELECT count(*) FROM study_sources WHERE user_id=:uid"), params) >= 60:
        raise HTTPException(409, "Đã lưu 60 tài liệu. Hãy xóa tài liệu không cần dùng.")
    sid = await db.scalar(text("""INSERT INTO study_sources(user_id,title,goal_date,digest,passages)
        VALUES(:uid,:title,:goal,:digest,CAST(:parts AS jsonb)) RETURNING id"""),
        {**params, "parts": json.dumps(parts), "title": title, "goal": goal})
    if questions:
        await db.execute(text("""INSERT INTO study_prompts(source_id,position,question,answer)
            VALUES(:id,:position,:question,:answer)"""), [{"id": sid, **q} for q in questions])
    return {"id": sid, "existing": False}


SUMMARY = """
    SELECT s.id, s.title, s.bookmark, s.goal_date AS goal, s.updated_at AS revision,
           jsonb_array_length(s.passages) AS sections,
           count(p.position) AS total, count(*) FILTER (WHERE p.attempts = 0) AS fresh,
           count(*) FILTER (WHERE p.attempts > 0 AND p.due_at <= now()) AS due,
           count(*) FILTER (WHERE (p.first_attempt AT TIME ZONE 'Asia/Ho_Chi_Minh')::date =
               (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS learned_today,
           count(*) FILTER (WHERE p.streak >= 2) AS retained,
           count(*) FILTER (WHERE p.attempts > 0 AND p.streak = 0) AS weak,
           count(*) FILTER (WHERE p.attempts > 0 AND p.due_at <= now() AND p.streak = 0) AS urgent,
           min(p.due_at) FILTER (WHERE p.attempts > 0) AS next_review
    FROM study_sources s LEFT JOIN study_prompts p ON p.source_id=s.id
    WHERE s.user_id=:uid
"""


def schedule(row):
    days = max(1, (row.goal - datetime.now(VN).date()).days + 1) if row.goal else None
    available = row.fresh + row.learned_today
    target = (available + days - 1) // days if days else min(available, 5)
    new_today = max(0, target - row.learned_today)
    return {**row, "new_today": new_today}


@router.get("")
async def library(user: Student, db: Database, offset: int = Query(0, ge=0), q: str = Query("", max_length=100)):
    rows = (await db.execute(text(SUMMARY + """
        AND strpos(lower(translate(s.title, :letters, :plain)), :q) > 0 GROUP BY s.id
        ORDER BY urgent DESC, due DESC, (count(*) FILTER (WHERE p.attempts=0)>0) DESC,
                 s.goal_date NULLS LAST, s.updated_at DESC,s.id DESC
        LIMIT 13 OFFSET :offset"""), {"uid": user.id, "offset": offset, "q": fold_query(q.strip()),
            **folding_params()})).mappings().all()
    return {"items": [schedule(row) for row in rows[:12]], "more": len(rows) > 12}


def missing():
    return HTTPException(404, "Không tìm thấy tài liệu của bạn.")


async def owned(db, user, sid):
    source = (await db.execute(text("SELECT passages,notes FROM study_sources WHERE id=:id AND user_id=:uid"),
                               {"id": sid, "uid": user.id})).mappings().first()
    if not source:
        raise missing()
    return source


@router.get("/{sid}")
async def detail(sid: SourceId, user: Student, db: Database):
    source = await owned(db, user, sid)
    summary = (await db.execute(text(SUMMARY + " AND s.id=:id GROUP BY s.id"),
                                {"id": sid, "uid": user.id})).mappings().first()
    if not summary:
        raise missing()
    prompts = (await db.execute(text("""
        SELECT position,question,attempts AS version,mistakes,streak,due_at
        FROM study_prompts WHERE source_id=:id AND due_at<=now()
        ORDER BY (attempts>0 AND streak=0) DESC, (attempts>0) DESC, due_at, position LIMIT 1
    """), {"id": sid})).mappings().first()
    trouble = (await db.execute(text("""
        SELECT position, mistakes, due_at FROM study_prompts
        WHERE source_id=:id AND attempts>0 AND streak=0
        ORDER BY due_at, position
    """), {"id": sid})).mappings().all()
    return {**schedule(summary), **source, "prompt": prompts, "trouble": trouble,
            "highlights": await asyncio.to_thread(highlights, source.passages)}


@router.put("/{sid}/bookmark")
async def bookmark(sid: SourceId, data: Bookmark, user: Student, db: Database):
    saved = await db.scalar(text("""UPDATE study_sources SET bookmark=:pos
        WHERE id=:id AND user_id=:uid AND (CAST(:pos AS integer) IS NULL OR CAST(:pos AS integer)<jsonb_array_length(passages))
        RETURNING id"""), {"id": sid, "uid": user.id, "pos": data.position})
    if not saved:
        await owned(db, user, sid)
        raise HTTPException(422, "Đoạn cần đánh dấu không có trong tài liệu.")
    return {"bookmark": data.position}


@router.put("/{sid}")
async def update(sid: SourceId, data: Settings, user: Student, db: Database):
    result = await db.scalar(text("""UPDATE study_sources SET title=:title, goal_date=:goal,
        notes=:notes,updated_at=clock_timestamp() WHERE id=:id AND user_id=:uid AND updated_at=:revision
        RETURNING updated_at"""), {"id": sid, "uid": user.id, **data.model_dump()})
    if not result:
        await owned(db, user, sid)
        raise HTTPException(409, "Tài liệu vừa được sửa ở nơi khác. Sao chép ghi chú trước khi tải lại.")
    return {"revision": result}


@router.delete("/{sid}", status_code=204)
async def remove(sid: SourceId, user: Student, db: Database):
    if not await db.scalar(text("DELETE FROM study_sources WHERE user_id=:uid AND id=:id RETURNING id"),
                           {"id": sid, "uid": user.id}):
        raise missing()


@router.post("/{sid}/recall")
async def recall(sid: SourceId, data: Attempt, user: Student, db: Database):
    args = {"id": sid, "pos": data.position, "uid": user.id}
    row = (await db.execute(text("""SELECT p.*,clock_timestamp() AS server_time,s.passages->>p.position AS quote
        FROM study_prompts p JOIN study_sources s ON s.id=p.source_id
        WHERE s.user_id=:uid AND s.id=:id AND p.position=:pos FOR UPDATE OF p"""), args)).mappings().first()
    if not row:
        raise missing()
    now = row.server_time
    if data.version != row.attempts or row.due_at > now:
        raise HTTPException(409, "Lượt ôn đã thay đổi. Hãy tải câu tiếp theo.")
    correct = clean(data.response).casefold() == row.answer.casefold()
    streak = row.streak + 1 if correct else 0
    delay = timedelta(days=INTERVALS[min(streak - 1, len(INTERVALS)-1)]) if correct else timedelta(minutes=10)
    await db.execute(text("""UPDATE study_prompts SET attempts=attempts+1, streak=:streak,
        mistakes=mistakes+:miss, first_attempt=COALESCE(first_attempt,:now), last_attempt=:now, due_at=:due WHERE source_id=:id AND position=:pos"""),
        {**args, "miss": int(not correct), "streak": streak, "now": now, "due": now + delay})
    return {"correct": correct, "answer": row.answer, "quote": row.quote,
            "position": row.position, "due": now + delay}


@router.post("/{sid}/ask", dependencies=[Depends(answers)])
async def ask(sid: SourceId, data: Ask, user: Student, db: Database):
    source = await owned(db, user, sid)
    if data.position is not None:
        if data.position >= len(source.passages):
            raise HTTPException(422, "Đoạn được chọn không có trong tài liệu.")
        indexes = [data.position]
    else:
        indexes = await asyncio.to_thread(references, source.passages, data.question)
    result = {"positions": indexes, "state": "matches" if indexes else "missing"}
    if not data.use_ai or not indexes:
        return result
    await enforce_ai_quota(db, user.id, "tutor")
    parts = [source.passages[i] for i in indexes]
    uid = user.id
    await db.commit()  # Release the pool connection before the external request.
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            r = await client.post(settings.AI_SERVICE_URL.rstrip("/") + "/api/v1/personal/answer",
                headers={**settings.ai_service_headers, "X-User-Id": str(uid)},
                json={"question": data.question, "passages": parts})
            r.raise_for_status()
            answer, quote = r.json()["answer"], r.json()["quote"]
            if isinstance(answer, str) and answer and isinstance(quote, str) and len(quote) >= 12:
                for i in indexes:
                    if quote in source.passages[i]:
                        return {**result, "state": "answered", "answer": answer, "quote": quote, "position": i}
            return {**result, "state": "unsupported"}
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return {**result, "state": "unavailable"}
