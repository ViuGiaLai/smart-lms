"""Isolated integration checks for administrative queues."""
import os
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient


from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.models.course import Course, CourseStatus
from app.models.outcomes import Certificate, EnrollmentRequest
from app.models.user import User, UserRole


@pytest.mark.skipif(os.getenv("LMS_QA_DATABASE") != "1", reason="Needs disposable database")
def test_paginated_admissions_and_certificates():
    key = uuid4().hex
    now = datetime.now(timezone.utc)

    async def seed():
        async with AsyncSessionLocal.begin() as db:
            teacher = User(email=f"{key}@example.org", name="Lecturer", role=UserRole.instructor, hashed_password="unused")
            learners = [User(email=f"{key}.{i}@example.org", name=f"Nguyễn Anh {i:03}",
                             role=UserRole.student, hashed_password="unused") for i in range(102)]
            db.add_all([teacher, *learners])
            await db.flush()
            courses = [Course(title=f"Ôn tập {i}", slug=f"{key}-{i}", instructor_id=teacher.id,
                              status=CourseStatus.published, approval_required=i == 0) for i in range(2)]
            db.add_all(courses)
            await db.flush()
            for i, learner in enumerate(learners):
                db.add(EnrollmentRequest(course_id=courses[0].id, user_id=learner.id, state="pending", requested_at=now))
                db.add(Certificate(course_id=courses[1].id, user_id=learner.id, code=f"{key}-{i}"))
            return teacher, [c.id for c in courses]

    with TestClient(app) as client:
        teacher, courses = client.portal.call(seed)

        def get(user, path, **params):
            token = create_access_token({"sub": str(user.id), "role": user.role.value})
            response = client.get("/api/v1/" + path, params=params, headers={"Authorization": "Bearer " + token})
            assert response.status_code == 200, response.text
            return response.json()

        for kind, cid in zip(("admissions", "certificates"), courses):
            seen = set()
            path = f"courses/{cid}/curriculum/records"
            for offset in range(0, 102, 15):
                page = get(teacher, path, kind=kind, offset=offset)
                assert page["nextOffset"] == (offset + 15 if offset + 15 < 102 else None)
                seen.update(item["id"] for item in page["data"])
            assert len(seen) == 102
            match = get(teacher, path, kind=kind, q="nguyen anh 101")
            assert [item["name"] for item in match["data"]] == ["Nguyễn Anh 101"]
        assert not any("checkout" in r.path or "organizations" in r.path or "ai-discovery" in r.path for r in app.routes)
