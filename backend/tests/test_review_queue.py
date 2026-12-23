"""Use an empty, migrated local QA database without a running review worker."""
import asyncio
import os
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.core.database import AsyncSessionLocal, engine
from app.models.course import Course, CourseStatus
from app.models.lesson import Lesson
from app.models.lesson_material import LessonMaterial
from app.models.user import User, UserRole
from app.services.lesson_review import claim, finish, refresh_review_context, review_status


@pytest.mark.skipif(os.getenv("LMS_QA_DATABASE") != "1", reason="Requires isolated PostgreSQL")
def test_review_revision_and_upload():
    async def exercise():
        key = uuid4().hex
        async with AsyncSessionLocal.begin() as db:
            teacher = User(name="Teacher", role=UserRole.instructor, email=key+"@example.org", hashed_password="unused")
            db.add(teacher)
            await db.flush()
            course = Course(title=key, slug=key, instructor_id=teacher.id, status=CourseStatus.published)
            db.add(course)
            await db.flush()
            lesson = Lesson(title=key, course_id=course.id, transcript="A" * 30000)
            db.add(lesson)
            await db.flush()
            lid = lesson.id
            assert (await review_status(db, lid))["state"] == "queued"
            await db.execute(text("UPDATE lesson_reviews SET due_at=now()-interval '1 year' WHERE lesson_id=:lid"), {"lid": lid})
        old = await claim()
        assert old["lesson_id"] == lid
        async with AsyncSessionLocal.begin() as db:
            assert (await review_status(db, lid, True))["state"] == "processing"
            row = await db.get(Lesson, lid)
            row.transcript = "B" * 500
        await finish(old, "ready", {"summary": "obsolete"})
        async with AsyncSessionLocal.begin() as db:
            assert await review_status(db, lid) == {"state": "queued", "data": None}
            await db.execute(text("UPDATE lesson_reviews SET due_at=now()-interval '1 year' WHERE lesson_id=:lid"), {"lid": lid})
        fresh = await claim()
        assert fresh["lesson_id"] == lid and fresh["revision"] != old["revision"]
        await finish(fresh, "ready", {"summary": "new"})
        async with AsyncSessionLocal.begin() as db:
            assert (await review_status(db, lid, True))["data"]["summary"] == "new"
            await refresh_review_context(db, course.id, lid + 1)
            assert (await review_status(db, lid))["state"] == "ready"
            await refresh_review_context(db, course.id)
            assert await review_status(db, lid) == {"state": "queued", "data": None}
            await db.execute(text("UPDATE lesson_reviews SET due_at=now()-interval '1 year' WHERE lesson_id=:lid"), {"lid": lid})
        current = await claim()
        assert current["lesson_id"] == lid and current["revision"] != fresh["revision"]
        await finish(current, "ready", {"summary": "updated"})
        async with AsyncSessionLocal.begin() as db:
            material = LessonMaterial(lesson_id=lid, kind="document", title="Notes", file_url="file", status="queued")
            db.add(material)
            await db.flush()
            assert (await review_status(db, lid))["state"] == "queued"
            material.status = "ready"
            await db.flush()
            assert (await review_status(db, lid))["data"] is None
            await db.delete(material)
            await db.flush()
            await db.delete(await db.get(Lesson, lid))
            await db.flush()
            assert (await review_status(db, lid))["state"] == "missing"
            await db.delete(await db.get(Course, course.id))
            await db.flush()
            await db.delete(await db.get(User, teacher.id))
        await engine.dispose()
    asyncio.run(exercise())
