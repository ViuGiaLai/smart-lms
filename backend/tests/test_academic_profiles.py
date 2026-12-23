"""Exercise the academic catalog, approval and avatar APIs on isolated PostgreSQL."""

import os
from io import BytesIO
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.core.security import hash_password
from app.main import app
from app.models.course import Course, CourseStatus
from app.models.user import User, UserRole

pytestmark = pytest.mark.skipif(os.getenv("LMS_QA_DATABASE") != "1", reason="Requires an isolated PostgreSQL database")


def test_instructor_profile_and_avatar(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path))
    monkeypatch.setattr(settings, "R2_ACCESS_KEY_ID", "")
    key = uuid4().hex
    png = BytesIO()
    Image.new("RGB", (24, 24), "#234638").save(png, "PNG")

    async def seed():
        async with AsyncSessionLocal.begin() as db:
            users = [User(name=f"QA {role.value}", email=f"{key}-{i}@example.org", hashed_password="unused",
                          role=role, profile_fields={"university": "Tên đơn vị lịch sử", "field": "CNTT"})
                     for i, role in enumerate((UserRole.admin, UserRole.instructor, UserRole.student))]
            db.add_all(users)
            await db.flush()
            db.add_all(Course(title=title, slug=f"{key}-{index}", instructor_id=users[1].id,
                              status=CourseStatus.published, is_internal=index == 1)
                       for index, title in enumerate(("Khóa công khai", "Khóa nội bộ")))
            headers = [{"Authorization": "Bearer " + create_access_token({"sub": str(user.id), "role": user.role.value})}
                       for user in users]
            return users[1].id, *headers

    with TestClient(app) as client:
        teacher_id, admin, teacher, student = client.portal.call(seed)
        catalog = "/api/v1/admin/academic-catalog"
        profile = "/api/v1/auth/profile"
        review = "/api/v1/admin/profile-change-requests"
        avatar = "/api/v1/auth/avatar"
        public = f"/api/v1/public/instructors/{teacher_id}"
        assert client.get(catalog + "/organization", headers=admin).status_code == 404
        assert client.get(review, headers=admin).status_code == 404
        assert client.patch(profile, headers=teacher, json={"name":"Giảng viên QA","is_public":True}).status_code == 200
        assert client.get(public).status_code == 200
        assert client.post(avatar, headers=teacher, files={"file": ("test.svg", b"<svg/>", "image/svg+xml")}).status_code == 415
        assert client.post(avatar, headers=teacher, files={"file": ("fake.png", b"not an image", "image/png")}).status_code == 422
        paths = []
        for _ in range(2):
            response = client.post(avatar, headers=teacher, files={"file": ("test.png", png.getvalue(), "image/png")})
            assert response.status_code == 200, response.text
            url = urlsplit(response.json()["avatarUrl"])
            paths.append(f"{url.path}?{url.query}")
            assert client.get(paths[-1]).headers["content-type"] == "image/webp"
        assert len(list(tmp_path.rglob("*.webp"))) == 1
        assert client.get(paths[0]).status_code == 404
        assert client.delete(avatar, headers=teacher).status_code == 200
        assert client.get(paths[1]).status_code == 404
        assert list(tmp_path.rglob("*.webp")) == []
        assert client.patch(profile, headers=teacher, json={"name": "Giảng viên QA", "is_public": False}).status_code == 200
        assert client.get(public).status_code == 404


def test_class_scope_and_verified_email_change(monkeypatch):
    import app.api.v1.auth as auth_routes

    key = uuid4().hex
    email = f"{key}-new@example.org"
    delivered = []

    async def deliver(address, url):
        delivered.append((address, url))
        return True

    monkeypatch.setattr(auth_routes, "send_email_change_verification", deliver)
    password = "AcademicTestOnly2026"

    async def seed():
        async with AsyncSessionLocal.begin() as db:
            roles = (UserRole.admin, UserRole.instructor, UserRole.instructor, UserRole.student)
            users = [User(name=f"Class QA {i}", email=f"{key}-{i}@example.org", hashed_password=hash_password(password), role=role)
                     for i, role in enumerate(roles)]
            db.add_all(users)
            await db.flush()
            courses = [Course(title=f"QA course {i}", slug=f"{key}-class-{i}", instructor_id=users[1].id,
                              status=CourseStatus.published, is_internal=i == 0, price=0 if i == 0 else 10000)
                       for i in range(2)]
            db.add_all(courses)
            await db.flush()
            headers = [{"Authorization": "Bearer " + create_access_token({"sub": str(user.id), "role": user.role.value})}
                       for user in users]
            return [course.id for course in courses], headers

    with TestClient(app) as client:
        (course_id, paid_id), (admin, teacher, other, student) = client.portal.call(seed)
        catalog, classes, auth = "/api/v1/admin/academic-catalog", "/api/v1/classes", "/api/v1/auth"
        body = {"course_id": course_id, "name": "Lớp QA",
                "starts_on": "2026-01-01", "ends_on": "2099-12-31"}
        assert client.post(classes, headers=other, json=body).status_code == 403
        assert client.post(classes, headers=student, json=body).status_code == 403
        assert client.post(classes, headers=teacher, json={**body, "ends_on": "2025-01-01"}).status_code == 422
        created = client.post(classes, headers=teacher, json=body)
        assert created.status_code == 201, created.text
        result = created.json()
        class_id, invite = result["data"]["id"], result["invite"]
        assert client.get(classes, headers=other).json()["data"] == []
        assert client.get(f"{classes}/{class_id}/students", headers=other).status_code == 403
        assert client.get(f"{classes}/{class_id}/students", headers=student).status_code == 403
        for _ in range(2):
            joined = client.post(f"{classes}/join", headers=student, json={"invite": invite})
            assert joined.status_code == 200, joined.text
        assert [row["id"] for row in client.get(classes, headers=student).json()["data"]] == [class_id]
        roster = client.get(f"{classes}/{class_id}/students", headers=teacher)
        assert roster.status_code == 200, roster.text
        assert len(roster.json()["data"]) == 1 and "email" not in roster.json()["data"][0]
        rotated = client.post(f"{classes}/{class_id}/rotate-invite", headers=teacher)
        assert rotated.status_code == 200
        assert client.post(f"{classes}/join", headers=student, json={"invite": invite}).status_code == 404
        assert client.get(f"/api/v1/courses/{course_id}", headers=student).json()["data"]["canAccessLessons"]
        paid = client.post(classes, headers=teacher, json={**body, "course_id": paid_id}).json()
        assert client.post(f"{classes}/join", headers=student, json={"invite": paid["invite"]}).status_code == 409

        assert client.post(f"{auth}/email-change", headers=student, json={"email": email, "currentPassword": "incorrect"}).status_code == 400
        requested = client.post(f"{auth}/email-change", headers=student, json={"email": email, "currentPassword": password})
        assert requested.status_code == 200, requested.text
        assert len(delivered) == 1 and delivered[0][0] == email
        assert client.get(f"{auth}/profile", headers=student).json()["data"]["email"] != email
        token = urlsplit(delivered[0][1]).fragment
        confirmed = client.post(f"{auth}/email-change/confirm", json={"token": token})
        assert confirmed.status_code == 200, confirmed.text
        assert client.post(f"{auth}/email-change/confirm", json={"token": token}).status_code == 400
        assert client.get(f"{auth}/profile", headers=student).status_code == 401
        assert client.post(f"{auth}/login", json={"email": email, "password": password}).status_code == 200
