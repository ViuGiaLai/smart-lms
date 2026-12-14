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


def test_academic_profile_lifecycle(monkeypatch, tmp_path):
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

        def create(kind, suffix, parent=None):
            response = client.post(catalog, headers=admin, json={
                "kind": kind, "code": f"{key}-{suffix}", "name": f"Danh mục {suffix}", "parent_id": parent,
            })
            assert response.status_code == 201, response.text
            return response.json()["data"]

        def set_active(item, active):
            return client.patch(f"{catalog}/items/{item['id']}", headers=admin,
                                json={"code": item["code"], "name": item["name"], "active": active})

        assert client.get(f"{catalog}/organization", headers=teacher).status_code == 403
        assert client.get(review, headers=student).status_code == 403
        school = create("organization", "1")
        second = create("organization", "2")
        faculty = create("faculty", "3", school["id"])
        dept = create("department", "4", faculty["id"])
        major = create("major", "5", faculty["id"])
        topic = create("specialization", "6")
        degree = create("degree", "7")
        values = {"organization_id": school["id"], "faculty_id": faculty["id"], "department_id": dept["id"],
                  "degree_id": degree["id"]}
        assert client.post(catalog, headers=admin, json={"kind": "organization", "code": school["code"].upper(),
                           "name": "Tên trùng mã"}).status_code == 409
        assert client.get("/api/v1/catalog/academic/faculty", headers=teacher,
                          params={"parent_id": second["id"]}).json()["data"] == []
        assert set_active(school, False).status_code == 409
        assert client.patch(profile, headers=teacher, json={
            "name": "Giảng viên QA", "academic": {**values, "organization_id": second["id"]},
        }).status_code == 422
        assert client.patch(profile, headers=teacher, json={
            "name": "Giảng viên QA", "academic": {**values, "major_id": major["id"]},
        }).status_code == 422
        response = client.patch(profile, headers=teacher, json={"name": "Giảng viên QA", "academic": values,
                                "specialization_ids": [topic["id"]], "bio": "Giới thiệu", "is_public": True})
        assert response.status_code == 200, response.text
        assert response.json()["data"]["profile"]["university"] == "Tên đơn vị lịch sử"
        preview = client.get(public).json()["data"]
        assert preview["credentials"]["degree_id"] is None
        assert [course["title"] for course in preview["courses"]] == ["Khóa công khai"]
        assert not {"email", "institutional_code"} & preview.keys()

        proposal = {"reason": "Xác minh hồ sơ giảng viên", "academic": values}
        response = client.post("/api/v1/auth/profile-change-requests", headers=teacher, json=proposal)
        assert response.status_code == 201, response.text
        request_id = response.json()["id"]
        assert client.post("/api/v1/auth/profile-change-requests", headers=teacher, json=proposal).status_code == 409
        assert client.patch(f"{review}/{request_id}", headers=teacher, json={"decision": "approved"}).status_code == 403
        response = client.patch(f"{review}/{request_id}", headers=admin,
                                json={"decision": "approved", "institutional_code": "GV-QA-20"})
        assert response.status_code == 200, response.text
        assert client.get(public).json()["data"]["credentials"]["degree_id"] == degree["name"]
        assert client.get(profile, headers=teacher).json()["data"]["institutional_code"] == "GV-QA-20"
        assert client.patch(profile, headers=teacher, json={
            "name": "Giảng viên QA", "academic": {"degree_id": None},
        }).status_code == 409
        assert set_active(topic, False).status_code == 200
        assert client.get(profile, headers=teacher).json()["data"]["specialization_ids"] == [topic["id"]]
        assert client.patch(profile, headers=student, json={
            "name": "Học viên QA", "specialization_ids": [topic["id"]],
        }).status_code == 422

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
        year = client.post(catalog, headers=admin, json={"kind": "academic_year", "code": key, "name": "Năm học QA"})
        assert year.status_code == 201, year.text
        semester = client.post(catalog, headers=admin, json={"kind": "semester", "code": key, "name": "Học kỳ QA",
                               "parent_id": year.json()["data"]["id"]})
        assert semester.status_code == 201, semester.text
        body = {"course_id": course_id, "semester_id": semester.json()["data"]["id"], "name": "Lớp QA",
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
