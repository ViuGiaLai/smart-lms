"""Check both course searches against a migrated, isolated QA database."""

import asyncio
import os
from uuid import uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.api.v1 import courses
from app.api.v1.search import quick_search
from app.models.assignment import Assignment
from app.core.config import settings
from app.models.category import LearningCategory
from app.models.course import Course, CourseStatus
from app.models.enrollment import Enrollment
from app.models.lesson import Lesson
from app.models.user import User, UserRole


@pytest.mark.skipif(os.getenv("LMS_QA_DATABASE") != "1", reason="Requires isolated PostgreSQL")
def test_course_search_and_ranking(monkeypatch):
    cache = {}

    async def read(key):
        return cache.get(key)

    async def write(key, data, ttl):
        cache[key] = data

    monkeypatch.setattr(courses, "cache_get_json", read)
    monkeypatch.setattr(courses, "cache_set_json", write)
    asyncio.run(_check_courses())


async def _check_courses():
    engine = create_async_engine(settings.DATABASE_URL, poolclass=NullPool)
    key = uuid4().hex
    # All writes roll back when the session closes, including on assertion failure.
    async with AsyncSession(engine) as db:
        teacher = User(name=f"Giảng viên {key}", email=f"gv-{key}@example.org",
                       hashed_password="unused", role=UserRole.instructor)
        student = User(name="Học viên", email=f"hv-{key}@example.org",
                       hashed_password="unused", role=UserRole.student)
        category = LearningCategory(name=f"Lĩnh vực {key}", slug=key, is_active=True)
        db.add_all([teacher, student, category])
        await db.flush()
        category_id = category.id
        rows = [
            Course(title=title, slug=f"{key}-{i}", instructor_id=teacher.id, category_id=category_id,
                   is_internal=i == 2, status=CourseStatus.draft if i == 3 else CourseStatus.published,
                   target_audience="Sinh viên năm 1–2" if i == 1 else "Năm 3")
            for i, title in enumerate(["Cơ bản", "Dữ liệu - 50%", "Nội bộ", "Bản nháp"])
        ]
        db.add_all(rows)
        await db.flush()
        first, second = [str(row.id) for row in rows[:2]]
        db.add_all([Enrollment(course_id=rows[1].id, user_id=student.id),
                    Lesson(course_id=rows[1].id, title="Bài đọc", duration=120)])
        await db.flush()
        task = Assignment(title="Đồ án " + key, course_id=rows[1].id, instructions="Đọc",
                          max_attempts=1, max_score=10)
        hidden = Lesson(title="Bài đọc " + key, course_id=rows[2].id, duration=120)
        other = User(name="GV", email=f"other-{key}@example.org", hashed_password="unused", role=UserRole.instructor)
        db.add_all([task, hidden, other])
        await db.flush()

        async def links(user, query):
            return {row["href"] for row in (await quick_search(query, user, db))["data"]}

        assert f"/courses/{second}?assignment={task.id}#assignments" in await links(student, "do an " + key)
        assert not await links(other, key)
        assert not await links(student, "bai doc " + key)
        assert f"/courses/{rows[2].id}/learn?lessonId={hidden.id}&preview=true" in await links(teacher, "bai doc " + key)
        assert not await links(student, "__" + key)
        db.expunge_all()

        async def listing(page=1, limit=12, **params):
            return (await courses.list_courses(
                db=db, current_user=None, category_id=category_id,
                page=page, limit=limit, skip=0, **params,
            ))["data"]

        for query in (f"Giảng viên {key}", f"Lĩnh vực {key}"):
            quick = await courses.search_courses(q=query, db=db)
            assert [row["id"] for row in quick["data"]] == [first, second]
            assert quick["data"] == await listing(search=query)
        assert len(await listing()) == 2
        assert {row["id"] for row in await listing(instructor_id=teacher.id)} == {first, second}
        assert await listing(instructor_id=other.id) == []
        assert [row["id"] for row in await listing(instructor_id=teacher.id, ready=True)] == [second]
        for term in ("%", "-", "Du lieu"):
            assert [row["id"] for row in await listing(search=term)] == [second]
        assert await listing(search="_") == []
        assert [row["id"] for row in await listing(target_audience="năm 1 - 2")] == [second]
        best = await listing(sortBy="popularity", limit=1)
        assert best[0]["id"] == second and best[0]["totalStudents"] == 1
        assert best[0]["totalLessons"] == 1 and best[0]["duration"] == 120
        assert (await listing(sortBy="popularity", limit=1, page=2))[0]["id"] == first
