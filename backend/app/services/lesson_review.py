"""Generate once per committed lesson revision, outside the request transaction."""
import asyncio
import json
import logging
import re

import httpx
from fastapi import HTTPException
from sqlalchemy import text

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.services.video_segments import lesson_captions, review_windows
from app.services.ai_quota import enforce_ai_quota

log = logging.getLogger(__name__)


def clean_transcript(source):
    lines = []
    source = re.sub(r"(?m)^\d+\s*\n(?=\d\d:\d\d:\d\d[.,])", "", source or "")
    for line in source.splitlines():
        line = re.sub(r"^\s*(?:\d\d:)?\d\d:\d\d[.,]\d+\s*-->.*$", "", line)
        line = re.sub(r"^\s*\[\d{1,2}:\d\d(?::\d\d)?(?:\s*[–-]\s*\d{1,2}:\d\d(?::\d\d)?)?\]\s*", "", line).strip()
        if line and (not lines or lines[-1] != line):
            lines.append(line)
    return "\n".join(lines)


def spread(value, budget):
    """Preserve short sources. For longer ones keep twelve windows including the end."""
    if len(value) <= budget:
        return value
    width = (budget - 33) // 12
    starts = [i * (len(value) - width) // 11 for i in range(12)]
    return "\n…\n".join(value[i:i+width] for i in starts)


def source_text(transcript, documents, description):
    video = clean_transcript(transcript)
    docs = "\n\n".join(dict.fromkeys(
        body.strip() for name, body in documents
        if body and not (video and (name or "").startswith("youtube-subtitle-"))
    ))
    if not docs and len(video) < 80:
        docs = (description or "").strip()
    if len(video) < 80 and docs:
        video = ""
    if len(video) + len(docs) < 80:
        return ""
    budget = 34900
    share = min(len(video), max(30000, budget - len(docs)))
    parts = []
    if video:
        parts.append("Phụ đề:\n" + spread(video, share))
    if docs:
        parts.append("Nội dung bài học:\n" + spread(docs, budget - share))
    return "\n\n".join(parts)


async def review_status(db, lesson_id, prepare=False):
    if prepare:
        # Legacy lessons without a cached review. Repeated reads never restart a job.
        await db.execute(text("""
            INSERT INTO lesson_reviews(lesson_id) VALUES (:id)
            ON CONFLICT (lesson_id) DO NOTHING
        """), {"id": lesson_id})
    row = (await db.execute(text("""
        SELECT state,result FROM lesson_reviews WHERE lesson_id=:id
    """), {"id": lesson_id})).first()
    return {"state": row.state if row else "missing", "data": row.result if row else None}


async def refresh_review_context(db, course_id: int, lesson_id: int | None = None):
    """The content triggers do not cover changes to the teaching context."""
    await db.execute(text("""
        UPDATE lesson_reviews r
        SET revision=gen_random_uuid(), state='queued', attempts=0,
            result=NULL, due_at=now()+interval '8 seconds'
        FROM lessons l
        WHERE r.lesson_id=l.id AND l.course_id=:course
          AND (CAST(:lesson AS integer) IS NULL OR l.id=:lesson)
          AND r.state IN ('ready','processing','failed')
    """), {"course": course_id, "lesson": lesson_id})


async def claim():
    async with AsyncSessionLocal.begin() as db:
        row = (await db.execute(text("""
            WITH candidate AS (
                SELECT lesson_id FROM lesson_reviews
                WHERE state IN ('queued','processing','quota') AND due_at<=now()
                AND NOT EXISTS (SELECT 1 FROM lesson_materials m
                    WHERE m.lesson_id=lesson_reviews.lesson_id AND m.status IN ('queued','processing')
                    AND m.created_at > now()-interval '10 minutes')
                ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED
            )
            UPDATE lesson_reviews r SET state='processing', attempts=attempts+1,
                revision=gen_random_uuid(), due_at=now()+make_interval(secs=>:lease)
            FROM candidate c WHERE c.lesson_id=r.lesson_id
            RETURNING r.lesson_id,r.revision,r.attempts
        """), {"lease": settings.AI_SERVICE_TIMEOUT + 90})).mappings().first()
        return dict(row) if row else None


async def finish(job, state, result=None, delay=0):
    async with AsyncSessionLocal.begin() as db:
        # An edit or lease recovery supersedes an in-flight provider response.
        await db.execute(text("""
            UPDATE lesson_reviews SET state=:state, result=CAST(:result AS jsonb),
                due_at=now()+make_interval(secs=>:delay)
            WHERE lesson_id=:lesson_id AND revision=:revision AND state='processing'
        """), {**job, "state": state, "delay": delay,
               "result": json.dumps(result) if result else None})


async def generate(job):
    async with AsyncSessionLocal() as db:
        lesson = (await db.execute(text("""
            SELECT l.transcript,l.subtitle_srt,l.description,l.title AS lesson_title,
                   l.duration,l.source_type,l.youtube_video_id,l.video_url,
                   c.title AS course_title,coalesce(cat.name,c.category) AS category,c.instructor_id,u.role
            FROM lessons l JOIN courses c ON c.id=l.course_id JOIN users u ON u.id=c.instructor_id
            LEFT JOIN learning_categories cat ON cat.id=c.category_id
            WHERE l.id=:lesson_id AND c.status!='archived' AND u.is_active
        """), job)).first()
        if not lesson:
            return None
        docs = []
        if await db.scalar(text("SELECT to_regclass('public.document_chunks') IS NOT NULL")):
            docs = (await db.execute(text("""
                WITH ordered AS (
                    SELECT document_id,content,row_number() OVER w AS pos,count(*) OVER () AS total
                    FROM document_chunks d WHERE lesson_id=:lesson_id
                    AND (coalesce(document_id,'') NOT LIKE 'material:%' OR EXISTS (
                        SELECT 1 FROM lesson_materials m WHERE m.lesson_id=d.lesson_id
                        AND 'material:'||m.id=d.document_id AND m.status='ready'))
                    WINDOW w AS (ORDER BY document_id,chunk_index,id)
                )
                SELECT document_id,left(content,5000) FROM ordered
                WHERE total<=200 OR pos=total OR (pos-1)%ceil(total/200.0)=0 ORDER BY pos
            """), job)).all()
        source, origin = lesson_captions(lesson)
        if origin in ("mismatch", "invalid"):
            docs = [(name, body) for name, body in docs if not (name or "").startswith("youtube-subtitle-")]
        content = source_text(source, docs, lesson.description)
        windows = review_windows(source)
        if not content:
            return None
        await enforce_ai_quota(db, lesson.instructor_id, "summarizer")
    async with httpx.AsyncClient(timeout=settings.AI_SERVICE_TIMEOUT) as client:
        response = await client.post(
            settings.AI_SERVICE_URL.rstrip("/") + "/api/v1/summarizer/summarize",
            headers={"X-User-Id": str(lesson.instructor_id), "X-User-Role": str(lesson.role),
                     **settings.ai_service_headers},
            json={"content": content, "lesson_title": lesson.lesson_title, "course_title": lesson.course_title,
                  "course_category": lesson.category, "num_key_points": 6, "num_flashcards": 6,
                  "lesson_id": job["lesson_id"], "segments": [part.text for part in windows]},
        )
        response.raise_for_status()
        data = response.json()
    if not data.get("summary", "").strip() or not data.get("key_points") or not data.get("flashcards"):
        raise ValueError("Incomplete review")
    # Only the worker can attach authoritative positions to AI-generated questions.
    pending = data.pop("checkpoints", [])
    by_segment = {q["segment"]: q for q in pending if isinstance(q, dict)
                  and type(q.get("segment")) is int} if isinstance(pending, list) else {}
    data["checkpoints"] = [
        {**by_segment[i], "start": part.start, "end": part.end}
        for i, part in enumerate(windows) if i in by_segment
    ]
    return data


async def process(job):
    try:
        result = await generate(job)
    except HTTPException as exc:
        if exc.status_code != 429:
            raise
        await finish(job, "quota", delay=int(exc.headers["Retry-After"]))
    except Exception as exc:
        log.warning("Review lesson=%s attempt=%s failed (%s)", job["lesson_id"],
                    job["attempts"], type(exc).__name__)
        retry = job["attempts"] < 3
        await finish(job, "queued" if retry else "failed", delay=min(300, 30 * job["attempts"]))
    else:
        await finish(job, "ready" if result else "empty", result)


async def review_worker():
    while True:
        try:
            job = await claim()
            if job:
                await process(job)
            else:
                await asyncio.sleep(5)
        except Exception:
            log.exception("Lesson review queue unavailable")
            await asyncio.sleep(30)
