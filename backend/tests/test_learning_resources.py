"""Version pinning, access scope and calendar integration on PostgreSQL."""

import os
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.media_worker import process_next
from app.models.course import Course, CourseStatus
from app.models.enrollment import Enrollment
from app.models.lesson import Lesson
from app.models.user import User, UserRole

pytestmark = pytest.mark.skipif(os.getenv("LMS_QA_DATABASE") != "1", reason="Requires an isolated PostgreSQL database")


async def seed():
    key = uuid4().hex
    async with AsyncSessionLocal.begin() as db:
        users = [User(name=f"QA {index}", email=f"{key}-{index}@example.org", hashed_password="unused", role=role)
                 for index, role in enumerate((UserRole.instructor, UserRole.instructor, UserRole.student, UserRole.student))]
        db.add_all(users)
        await db.flush()
        course = Course(title="Khóa kiểm thử", slug=key, instructor_id=users[0].id, status=CourseStatus.published)
        db.add(course)
        await db.flush()
        lessons = [Lesson(course_id=course.id, title=f"Bài {index}", order_index=index) for index in (1, 2)]
        db.add_all([*lessons, Enrollment(course_id=course.id, user_id=users[2].id)])
        await db.flush()
        headers = [{"Authorization": "Bearer " + create_access_token({"sub": str(user.id), "role": user.role.value})}
                   for user in users]
        return course.id, [item.id for item in lessons], headers


def test_bank_versions_and_schedule():
    with TestClient(app) as client:
        course, _, (teacher, other, student, outsider) = client.portal.call(seed)
        bank, quiz_api = "/api/v1/question-bank", f"/api/v1/courses/{course}/quizzes"
        question = {"course_id": course, "difficulty": "medium", "bloom": "apply", "status": "approved",
                    "content": {"question_text": "Phiên bản 1", "correct_answer": "A", "explanation": "A đúng",
                                "options": [{"key": key, "text": key} for key in "ABCD"]}}
        created = client.post(bank, headers=teacher, json=question)
        assert created.status_code == 201, created.text
        question_id = created.json()["id"]
        assert not any(row["id"] == question_id for row in client.get(bank, headers=other).json()["data"])
        assert client.get(bank, headers=student).status_code == 403
        assert client.put(f"{bank}/{question_id}", headers=other, json=question).status_code == 403
        assert client.post(quiz_api, headers=teacher, json={"title": "Trùng", "bank_question_ids": [question_id] * 2}).status_code == 422
        now = datetime.now(timezone.utc)
        closes = (now + timedelta(days=1)).isoformat()
        response = client.post(quiz_api, headers=teacher, json={"title": "Đề được ghim", "bank_question_ids": [question_id],
                               "closes_at": closes})
        assert response.status_code == 201, response.text
        quiz = response.json()
        updated = client.put(f"{bank}/{question_id}", headers=teacher, json={**question, "shared": True,
                             "content": {**question["content"], "question_text": "Phiên bản 2", "correct_answer": "B"}})
        assert updated.status_code == 200, updated.text
        assert updated.json()["version"] == 2
        assert any(row["id"] == question_id for row in client.get(bank, headers=other).json()["data"])
        assert [item["version"] for item in client.get(f"{bank}/{question_id}/versions", headers=teacher).json()["data"]] == [2, 1]
        quiz_path = f"/api/v1/quizzes/{quiz['id']}"
        assert client.get(quiz_path, headers=student).json()["questions"] == []
        attempt = client.post(f"{quiz_path}/attempt", headers=student)
        assert attempt.status_code == 200, attempt.text
        view = attempt.json()
        assert view["questions"][0]["question_text"] == "Phiên bản 1"
        assert "correct_answer" not in view["questions"][0]
        submission = client.post(f"{quiz_path}/submit", headers=student, json={
            "attempt_token": attempt.json()["attempt_token"], "answers": {str(view["questions"][0]["id"]): "A"}})
        assert submission.status_code == 200, submission.text
        assert submission.json()["score"] == 1
        assert client.delete(f"{quiz_api}/{quiz['id']}", headers=teacher).status_code == 409
        assert client.put(f"{quiz_api}/{quiz['id']}", headers=teacher, json={"closes_at": None}).status_code == 409
        future = client.post(quiz_api, headers=teacher, json={"title": "Đề chưa mở", "bank_question_ids": [question_id],
                             "opens_at": closes})
        assert future.status_code == 201, future.text
        future_path = f"/api/v1/quizzes/{future.json()['id']}"
        assert client.get(future_path, headers=student).json()["questions"] == []
        assert client.post(f"{future_path}/attempt", headers=student).status_code == 409

        window = {"start": (now - timedelta(days=1)).date(), "end": (now + timedelta(days=3)).date()}
        due = client.post(f"/api/v1/courses/{course}/assignments", headers=teacher,
                          json={"title": "Bài tập", "instructions": "Nộp báo cáo", "due_at": closes})
        assert due.status_code == 201, due.text
        for member in (teacher, student):
            event_rows = client.get("/api/v1/calendar", headers=member, params=window).json()["data"]
            assert any(row["id"] == f"quiz_close-{quiz['id']}" for row in event_rows)
            assert any(row["id"] == f"assignment-{due.json()['id']}" for row in event_rows)
        for nonmember in (other, outsider):
            assert client.get("/api/v1/calendar", headers=nonmember, params=window).json()["data"] == []


def test_library_reuse_and_worker(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path / "media"))
    monkeypatch.setattr(settings, "R2_ACCESS_KEY_ID", "")
    monkeypatch.setattr(settings, "ENVIRONMENT", "demo")
    with TestClient(app) as client:
        course, lessons, (teacher, other, student, outsider) = client.portal.call(seed)
        endpoint = "/api/v1/library"
        pdf = {"file": ("report.pdf", b"%PDF-1.7\nContent V1", "application/pdf")}
        response = client.post(endpoint, headers=teacher, files=pdf, data={"title": "Học liệu"})
        assert response.status_code == 201, response.text
        asset = f"{endpoint}/{response.json()['id']}"
        assert client.get(f"{asset}/versions", headers=other).status_code == 404
        assert client.get(endpoint, headers=student).status_code == 403
        for lesson in lessons:
            attached = client.post(f"{asset}/attachments", headers=teacher, json={"course_id": course, "lesson_id": lesson, "version": 1})
            assert attached.status_code == 202, attached.text
        assert len(list(tmp_path.rglob("*.pdf"))) == 1
        assert client.post(f"{asset}/attachments", headers=teacher, json={"course_id": course, "lesson_id": lessons[0], "version": 1}).status_code == 409
        observed = []

        async def ai(request):
            body = await request.aread()
            assert b"Content V1" in body
            observed.append(body)
            return httpx.Response(200, json={"total_chunks": 1})

        async def run_worker():
            async with httpx.AsyncClient(transport=httpx.MockTransport(ai)) as upstream:
                assert await process_next(upstream)
                assert await process_next(upstream)

        client.portal.call(run_worker)
        assert len(observed) == 2
        for lesson in lessons:
            documents = f"/api/v1/courses/{course}/lessons/{lesson}/documents"
            assert client.get(documents, headers=outsider).status_code == 403
            result = client.get(documents, headers=student)
            assert result.status_code == 200, result.text
            location = urlsplit(result.json()[0]["file_url"])
            assert client.get(location.path).status_code == 422
            assert client.get(f"{location.path}?{location.query}").content.endswith(b"Content V1")
        latest = client.post(f"{asset}/versions", headers=teacher, files={
            "file": ("report.pdf", b"%PDF-1.7\nContent V2", "application/pdf")})
        assert latest.status_code == 201, latest.text
        assert latest.json()["version"] == 2
        assert client.patch(asset, headers=teacher, json={"shared": True, "archived": False}).status_code == 200
        assert client.get(f"{asset}/versions/1/download", headers=other).status_code == 404
        assert client.get(f"{asset}/versions/2/download", headers=other).status_code == 200
        assert client.delete(f"/api/v1/courses/{course}/lessons/{lessons[0]}", headers=teacher).status_code == 409
