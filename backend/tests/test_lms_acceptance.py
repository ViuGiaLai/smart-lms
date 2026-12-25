"""Run against a migrated, isolated PostgreSQL database with LMS_QA_DATABASE=1."""

import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.media_worker import process_next
from app.models.category import LearningCategory
from app.models.education_level import EducationLevel
from app.models.user import User, UserRole

pytestmark = pytest.mark.skipif(os.getenv("LMS_QA_DATABASE") != "1", reason="Requires an isolated PostgreSQL database")


def test_review_enroll_learning_and_quiz(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "REQUIRE_COURSE_REVIEW", True)
    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path))
    monkeypatch.setattr(settings, "R2_ACCESS_KEY_ID", "")
    api = "/api/v1"
    key = uuid4().hex

    async def seed():
        async with AsyncSessionLocal.begin() as db:
            teachers = [
                User(name=role.value, email=f"{key}-{index}@example.org", hashed_password="unused", role=role)
                for index, role in enumerate((UserRole.instructor, UserRole.admin, UserRole.student, UserRole.instructor))
            ]
            parent = LearningCategory(name="Nhóm ngành QA", slug=f"parent-{key}", is_active=True)
            db.add(parent)
            await db.flush()
            category = LearningCategory(parent_id=parent.id, name="Danh mục QA", slug=key, is_active=True)
            level = EducationLevel(name="Cấp học QA", code=key, is_active=True)
            db.add_all([*teachers, category, level])
            await db.flush()
            headers = [
                {"Authorization": "Bearer " + create_access_token({"sub": str(user.id), "role": user.role.value})}
                for user in teachers
            ]
            return *headers, category.id, level.id, parent.id

    with TestClient(app) as client:
        instructor, admin, stranger, other_teacher, category_id, level_id, parent_id = client.portal.call(seed)

        def parse(response, expected=200):
            assert response.status_code == expected, response.text
            return response.json()

        login_data = {"email": f"{key}-learner@example.org", "password": "AcceptanceOnly2026"}
        parse(client.post(f"{api}/auth/register", json={**login_data, "fullName": "Học viên QA"}), 201)
        credentials = parse(client.post(f"{api}/auth/login", json=login_data))["data"]
        student = {"Authorization": "Bearer " + credentials["accessToken"]}

        course = parse(client.post(f"{api}/courses", headers=instructor, json={
            "title": f"Khóa QA {key}", "description": "Nội dung khóa học QA", "price": 0,
            "category_id": category_id, "education_level_id": level_id,
        }), 201)
        path = f"{api}/courses/{course['id']}"
        listing = f"{api}/instructor/courses?category_id={parent_id}&limit=12"
        owned = parse(client.get(listing, headers=instructor))
        assert owned["total"] == 1
        assert [str(item["id"]) for item in owned["data"]] == [str(course["id"])]
        assert parse(client.get(listing, headers=other_teacher))["total"] == 0
        assert client.get(listing, headers=student).status_code == 403
        for term in (str(course["id"]), f"#{course['id']}"):
            params = {"q": term}
            assert parse(client.get(listing, headers=instructor, params=params))["total"] == 1
            assert parse(client.get(listing, headers=other_teacher, params=params))["total"] == 0
        check = f"{path}/publication"
        assert client.get(check, headers=student).status_code == 403
        assert client.get(check, headers=other_teacher).status_code == 403
        before = client.get(check, headers=instructor)
        assert before.headers["cache-control"] == "private, no-store"
        assert [item["target"] for item in parse(before)["issues"]] == ["newLesson"]
        assert client.patch(f"{path}/publish", headers=instructor).status_code == 422
        lesson = parse(client.post(f"{path}/lessons", headers=instructor, json={
            "title": "Bài đọc QA", "description": "Nội dung bài đọc", "transcript": "Nội dung riêng",
        }), 201)
        async def preview_ai(_client, url, *, json, headers):
            assert json["course_title"] == course["title"]
            assert json["lesson_id"] == lesson["id"] and json["lesson_title"] == lesson["title"]
            return httpx.Response(200, request=httpx.Request("POST", url), json={"questions": [{
                "question": "Theo tài liệu, cách làm nào phù hợp?", "options": ["A1", "B1", "C1", "D1"],
                "correct_answer": 1, "explanation": "Phương án B đáp ứng yêu cầu."
            }]})

        with monkeypatch.context() as scope:
            scope.setattr(httpx.AsyncClient, "post", preview_ai)
            preview = parse(client.post(f"{api}/ai-quiz-gen/preview", headers=instructor, json={
                "course_id": course["id"], "lesson_id": lesson["id"], "topic": lesson["title"],
            }))
            assert preview["total_questions"] == 1

        for action in ("preview", "generate"):
            endpoint = f"{api}/ai-quiz-gen/{action}"
            request = {"course_id": course["id"], "lesson_id": lesson["id"], "topic": lesson["title"]}
            assert client.post(endpoint, headers=student, json=request).status_code == 403
            assert client.post(endpoint, headers=other_teacher, json=request).status_code == 403
            assert client.post(endpoint, headers=instructor, json={**request, "lesson_id": -1}).status_code == 400
            assert client.post(endpoint, headers=instructor, json={**request, "topic": "  "}).status_code == 422
        from app.services import youtube_service, subtitle_service

        async def metadata(video_id):
            assert video_id == "0k2G_Z4qZpQ"
            return 476

        monkeypatch.setattr(youtube_service, "lesson_duration", metadata)
        video = parse(client.post(f"{path}/lessons", headers=instructor, json={
            "title": "Bài học thử", "duration": 123, "order_index": 1, "video_url": "https://youtu.be/0k2G_Z4qZpQ",
            "transcript": "[00:00 - 00:05] Phụ đề riêng",
        }), 201)
        assert video["duration"] == 476
        video_path = f"{path}/lessons/{video['id']}"
        assert parse(client.put(video_path, headers=instructor, json={"duration": 33}))["duration"] == 476
        assert client.put(video_path, headers=instructor, json={"resources_url": "javascript:void(0)"}).status_code == 422
        document_path = f"{path}/lessons/{lesson['id']}/documents"
        upload = parse(client.post(f"{document_path}/upload", headers=instructor, data={"run_in_background": "true"},
                                   files={"file": ("lesson.pdf", b"%PDF-1.7\nQA payload", "application/pdf")}))
        assert upload["material"]["status"] == "queued"
        assert upload["material"]["file_url"] == ""
        assert client.patch(f"{path}/publish", headers=instructor).status_code == 422

        async def run_worker():
            async def outage(request):
                return httpx.Response(503)

            async with httpx.AsyncClient(transport=httpx.MockTransport(outage)) as ai:
                with pytest.raises(httpx.HTTPStatusError):
                    await process_next(ai)

            async def ingest(request):
                assert "/documents/upload" in request.url.path
                assert b"QA payload" in await request.aread()
                return httpx.Response(200, json={"total_chunks": 1})

            async with httpx.AsyncClient(transport=httpx.MockTransport(ingest)) as ai:
                assert await process_next(ai)

        client.portal.call(run_worker)
        assert parse(client.get(document_path, headers=instructor))[0]["status"] == "ready"
        quiz = parse(client.post(f"{path}/quizzes", headers=instructor, json={
            "title": "Bài kiểm tra QA", "lesson_id": lesson["id"], "time_limit": 300,
            "questions": [{
                "question_text": "Đáp án nào đúng?",
                "options": [{"key": letter, "text": letter} for letter in "ABCD"],
                "correct_answer": "A", "explanation": "A là đáp án đúng.",
            }],
        }), 201)

        ready = parse(client.get(check, headers=instructor))
        assert ready["issues"] == []
        assert "file_url" not in ready["materials"][str(lesson["id"])][0]
        assert parse(client.patch(f"{path}/publish", headers=instructor))["status"] == "in_review"
        inbox = parse(client.get(f"{api}/notifications", headers=admin))["data"]
        assert any(n["href"] == f"/courses/{course['id']}/manage" for n in inbox)
        revision = parse(client.get(check, headers=admin))["revision"]
        withdrawal = f"{path}/withdraw-review"
        params = {"expected_revision": revision}
        assert client.patch(withdrawal, headers=admin, params=params).status_code == 403
        parse(client.patch(withdrawal, headers=instructor, params=params))
        assert client.patch(withdrawal, headers=instructor, params=params).status_code == 409
        parse(client.patch(f"{path}/publish", headers=instructor))
        assert client.get(path).status_code == 404
        assert client.post(f"{path}/lessons", headers=instructor, json={"title": "Sửa khi duyệt"}).status_code == 409
        filters = {"state": "in_review", "q": key, "limit": 1}
        pending = parse(client.get(f"{api}/admin/courses", headers=admin, params=filters))
        assert pending["total"] == 1 and pending["data"][0]["id"] == str(course["id"])
        assert pending["data"][0]["totalLessons"] == 2
        assert not parse(client.get(f"{api}/admin/courses", headers=admin,
                                    params={**filters, "offset": 1}))["data"]
        assert client.get(f"{api}/admin/courses", headers=instructor, params=filters).status_code == 403
        moderation = f"{api}/admin/courses/{course['id']}/status"
        assert client.patch(moderation, headers=admin, params={"new_status": "draft"}).status_code == 422
        assert client.patch(moderation, headers=admin, params={"new_status": "published"},
                            json={"expected_revision": revision}).status_code == 409
        parse(client.patch(moderation, headers=admin, params={"new_status": "draft"}, json={
            "review_note": "Kiểm tra lại.", "expected_revision": pending["data"][0]["revision"],
        }))
        assert parse(client.get(path, headers=instructor))["data"]["reviewNote"] == "Kiểm tra lại."
        returned = f"{api}/instructor/courses?state=returned"
        assert len(parse(client.get(returned, headers=instructor))["data"]) == 1
        assert not parse(client.get(returned, headers=other_teacher))["data"]
        dashboard = f"{api}/instructor/dashboard"
        assert parse(client.get(dashboard, headers=instructor))["data"]["coursesReturned"] == 1
        parse(client.patch(f"{path}/publish", headers=instructor))
        assert not parse(client.get(returned, headers=instructor))["data"]
        assert parse(client.get(dashboard, headers=instructor))["data"]["coursesReturned"] == 0
        parse(client.patch(moderation, headers=admin, params={"new_status": "published"}))

        lesson_path = f"{path}/lessons/{lesson['id']}"
        public_lessons = parse(client.get(path))["data"]["lessons"]
        assert all(item["transcript"] == item["description"] == "" for item in public_lessons)
        assert all(not item["description"] for item in parse(client.get(path, headers=student))["data"]["lessons"])
        assert parse(client.get(path, headers=instructor))["data"]["lessons"][0]["description"] == "Nội dung bài đọc"
        assert public_lessons[1]["isFree"] and public_lessons[1]["youtubeVideoId"] == "0k2G_Z4qZpQ"
        assert client.post(video_path + "/captions", headers=student).status_code == 403
        assert client.get(lesson_path, headers=student).status_code == 403
        assert client.get(document_path, headers=student).status_code == 403
        assert client.post(f"{api}/ai-tutor/chat", headers=student, json={
            "question": "Nội dung bài học là gì?", "lesson_id": lesson["id"], "course_id": course["id"],
        }).status_code == 403
        assert client.post(f"{api}/checkout/courses/{course['id']}", headers=student).status_code == 404
        assert parse(client.post(f"{path}/enroll", headers=student))["data"]["status"] == "enrolled"
        assert parse(client.post(f"{path}/enroll", headers=student))["data"]["status"] == "enrolled"
        assert "demoAmount" not in parse(client.get(f"{api}/admin/stats", headers=admin))["data"]
        manual = parse(client.post(video_path + "/captions", headers=student))
        assert manual["source"] == "manual"
        assert manual["transcript"] == "[00:00 - 00:05] Phụ đề riêng"
        # Untimed notes must not prevent importing the video's actual captions.
        parse(client.put(video_path, headers=instructor, json={"transcript": "Dàn ý của giảng viên"}))
        imports = []

        async def subtitles(video_id):
            imports.append(video_id)
            return {"language": "vi", "content": "WEBVTT\n\n00:00:01.000 --> 00:00:05.000\nVí dụ thực tế"}

        monkeypatch.setattr(subtitle_service, "subtitle_enabled", lambda: True)
        monkeypatch.setattr(subtitle_service, "download_public_subtitles", subtitles)
        for _ in range(2):
            result = parse(client.post(video_path + "/captions", headers=student, json={"transcript": "ignored"}))
            assert "Ví dụ thực tế" in result["transcript"] and result["status"] == "ready"
        assert imports == ["0k2G_Z4qZpQ"]
        assert client.post(video_path + "/captions", headers=stranger).status_code == 403
        assert client.post(video_path + "/captions", headers=instructor).status_code == 403
        assert client.post(lesson_path + "/captions", headers=student).status_code == 422

        def enrollment_point():
            data = parse(client.get(f"{api}/courses/enrolled", headers=student))["data"]
            return next(item for item in data if item["courseId"] == str(course["id"]))

        assert enrollment_point()["lastAccessedAt"] is None
        parse(client.put(f"{api}/progress/lessons/{lesson['id']}", headers=student,
                         json={"percent_complete": 14, "last_position": 39}))
        resume = enrollment_point()["resumeLesson"]
        assert resume["id"] == str(lesson["id"]) and resume["position"] == 39
        assert resume["accessedAt"] and resume["title"] == lesson["title"]
        assert enrollment_point()["learningStatus"] == "in_progress"
        assert not parse(client.get(f"{api}/courses/enrolled", headers=stranger))["data"]
        parse(client.post(f"{lesson_path}/complete", headers=student, json={"watchedSeconds": 900}))
        assert enrollment_point()["resumeLesson"]["id"] != resume["id"]
        time_stats = parse(client.get(f"{api}/student/dashboard", headers=student))["data"]
        assert time_stats["totalWatchTime"] == time_stats["studySeconds"] == 0
        assert parse(client.get(f"{path}/progress", headers=student))["data"]["percentage"] == 50

        quiz_path = f"{api}/quizzes/{quiz['id']}"
        assert client.post(f"{quiz_path}/attempt", headers=admin).status_code == 403
        assert parse(client.get(quiz_path, headers=student))["questions"] == []
        assert parse(client.get(path, headers=student))["data"]["quizzes"][0]["questions"] == []
        attempt = parse(client.post(f"{quiz_path}/attempt", headers=student))
        question = attempt["questions"][0]
        assert "correct_answer" not in question
        answers = {"attempt_token": attempt["attempt_token"], "answers": {str(question["id"]): "A"}}
        first = parse(client.post(f"{quiz_path}/submit", headers=student, json=answers))
        second = parse(client.post(f"{quiz_path}/submit", headers=student, json=answers))
        assert first["score"] == 1 and first["id"] == second["id"]
        assert client.get(f"{path}/progress", headers=stranger).status_code == 403

        practice = f"{lesson_path}/practice"
        practice_data = {"question": "Câu chưa tồn tại", "response": "Một ví dụ"}
        assert client.post(practice, headers=stranger, json=practice_data).status_code == 403
        assert client.post(practice, headers=instructor, json=practice_data).status_code == 403
        assert client.post(practice, headers=student, json=practice_data).status_code == 409
        assert client.post(practice, headers=student, json={**practice_data, "answer": "A"}).status_code == 422
        async def load_practice():
            from sqlalchemy import text
            import json
            async with AsyncSessionLocal.begin() as db:
                await db.execute(text("""
                    UPDATE lesson_reviews SET state='ready',result=CAST(:body AS jsonb)
                    WHERE lesson_id=:lesson
                """), {"lesson": int(lesson["id"]), "body": json.dumps({"flashcards": [
                    {"question": "Vai trò của kho vector?", "answer": "Tìm đoạn liên quan"}
                ]})})

        async def tutor(_client, url, *, json, headers):
            assert url.endswith("/summarizer/explain-card")
            assert json["answer"] == "Tìm đoạn liên quan"
            assert json["response"] == "Tìm văn bản gần câu hỏi"
            return httpx.Response(200, request=httpx.Request("POST", url), json={
                "verdict": "correct", "explanation": "Đúng về bước truy xuất."})

        client.portal.call(load_practice)
        with monkeypatch.context() as patch:
            patch.setattr(httpx.AsyncClient, "post", tutor)
            feedback = parse(client.post(practice, headers=student, json={
                "question": "Vai trò của kho vector?", "response": "Tìm văn bản gần câu hỏi"}))
            assert feedback["verdict"] == "correct"
        rule_path = f"{path}/curriculum/rules"
        original = parse(client.get(rule_path, headers=instructor))["rules"]
        optional = {**original, "optional_quizzes": [int(quiz["id"])]}
        assert client.put(rule_path, headers=student, json=optional).status_code == 403
        assert client.put(rule_path, headers=instructor, json={**optional, "optional_quizzes": [-1]}).status_code == 422
        parse(client.put(rule_path, headers=instructor, json=optional))
        assert parse(client.get(rule_path, headers=instructor))["rules"]["optional_quizzes"] == optional["optional_quizzes"]
        assert parse(client.get(quiz_path, headers=student))["is_required"] is False
        parse(client.put(rule_path, headers=instructor, json=original))
        assert parse(client.get(quiz_path, headers=student))["is_required"] is True

        internal = parse(client.post(f"{api}/courses", headers=instructor, json={
            "title": f"Nội bộ {key}", "description": "Nội dung đào tạo nội bộ", "is_internal": True,
            "category_id": category_id, "education_level_id": level_id,
        }), 201)
        internal_path = f"{api}/courses/{internal['id']}"
        lesson_a = parse(client.post(f"{internal_path}/lessons", headers=instructor, json={
            "title": "A", "description": "Bài học A", "order_index": 1,
        }), 201)
        lesson_b = parse(client.post(f"{internal_path}/lessons", headers=instructor, json={
            "title": "B", "description": "Bài học B", "order_index": 2,
        }), 201)
        curriculum = f"{internal_path}/curriculum"
        assert client.post(f"{curriculum}/sections", headers=student, json={"title": "Sai quyền"}).status_code == 403
        section = parse(client.post(f"{curriculum}/sections", headers=instructor, json={"title": " Chương nền tảng "}), 201)
        assert section["title"] == "Chương nền tảng"
        layout = {"sections": [
            {"sectionId": section["id"], "lessonIds": [lesson_b["id"]]},
            {"sectionId": None, "lessonIds": [lesson_a["id"]]},
        ]}
        crossed = {"sections": [
            {"sectionId": section["id"], "lessonIds": [lesson["id"]]},
            {"sectionId": None, "lessonIds": [lesson_a["id"]]},
        ]}
        assert client.put(f"{curriculum}/order", headers=instructor, json=crossed).status_code == 409
        parse(client.put(f"{curriculum}/order", headers=instructor, json=layout))
        view = parse(client.get(internal_path, headers=instructor))["data"]
        assert view["sections"] == [section]
        for_lesson_picker = parse(client.get(f"{internal_path}/lessons", headers=instructor))
        for_completion = parse(client.get(f"{curriculum}/rules", headers=instructor))["lessons"]
        for selection in (for_lesson_picker, for_completion):
            assert [int(item["id"]) for item in selection] == [lesson_b["id"], lesson_a["id"]]
        assert [int(row["id"]) for row in view["lessons"]] == [lesson_b["id"], lesson_a["id"]]
        assert view["lessons"][0]["section_id"] == section["id"]
        parse(client.delete(f"{curriculum}/sections/{section['id']}", headers=instructor))
        assert len(parse(client.get(internal_path, headers=instructor))["data"]["lessons"]) == 2

        parse(client.patch(f"{internal_path}/publish", headers=instructor))
        parse(client.patch(f"{api}/admin/courses/{internal['id']}/status", headers=admin, params={"new_status": "published"}))
        assert client.get(internal_path, headers=student).status_code == 404
        public_list = parse(client.get(f"{api}/courses", params={"search": internal["title"]}))
        assert all(row["id"] != str(internal["id"]) for row in public_list["data"])
        assert client.get(f"{internal_path}/reviews").status_code == 404
        assert client.post(f"{internal_path}/enroll", headers=student).status_code == 404
        invite_path = f"{curriculum}/enrollments"
        enrollment = parse(client.post(invite_path, headers=instructor, json={"email": login_data["email"]}))
        assert parse(client.post(invite_path, headers=instructor, json={"email": login_data["email"]})) == enrollment
        assert parse(client.get(internal_path, headers=student))["data"]["canAccessLessons"]
        assert client.get(internal_path, headers=stranger).status_code == 404
        assert client.get(f"{api}/admin/audit-logs", headers=student).status_code == 403
        log_data = parse(client.get(f"{api}/admin/audit-logs?limit=1", headers=admin))
        assert log_data["data"][0]["action"] == "course.enroll" and log_data["nextBefore"] is not None

        assignments_path = f"{internal_path}/assignments"
        exercise = {"title": "Viết API", "instructions": "Nộp README và đường dẫn mã nguồn.", "max_score": 20}
        assignment = parse(client.post(assignments_path, headers=instructor, json=exercise), 201)
        submissions_path = f"{assignments_path}/{assignment['id']}/submissions"
        assert client.get(submissions_path, headers=stranger).status_code == 403
        assert client.post(submissions_path, headers=student, json={"repository_url": "http://example.org"}).status_code == 422
        submission = parse(client.post(submissions_path, headers=student, json={"repository_url": "https://github.com/example/work"}), 201)
        parse(client.post(invite_path, headers=instructor, json={"email": f"{key}-2@example.org"}))
        assert parse(client.get(submissions_path, headers=stranger))["data"] == []
        focus = {"focus": submission["id"]}
        assert not parse(client.get(submissions_path, headers=stranger, params=focus))["data"]
        assert parse(client.get(submissions_path, headers=instructor, params=focus))["data"][0]["id"] == submission["id"]
        tasks = parse(client.get(f"{api}/instructor/dashboard", headers=instructor))["data"]["gradingCourses"]
        assert any(t["assignmentId"] == assignment["id"] and t["submissionId"] == submission["id"] for t in tasks)
        assert client.post(submissions_path, headers=student, json={"content": "Gửi lần hai"}).status_code == 409
        grade_path = f"{submissions_path}/{submission['id']}/grade"
        assert client.put(grade_path, headers=student, json={"score": 20, "feedback": ""}).status_code == 403
        assert client.put(grade_path, headers=instructor, json={"score": 21, "feedback": ""}).status_code == 422
        parse(client.put(grade_path, headers=instructor, json={"score": 18, "feedback": "Bổ sung kiểm thử."}))
        result = parse(client.get(submissions_path, headers=student))["data"][0]
        assert result["score"] == 18 and result["feedback"] == "Bổ sung kiểm thử."
        expired = parse(client.post(assignments_path, headers=instructor, json={
            **exercise, "due_at": "2000-01-01T00:00:00Z",
        }), 201)
        assert client.post(f"{assignments_path}/{expired['id']}/submissions", headers=student,
                           json={"content": "Nộp muộn"}).status_code == 409

        profile_path = f"{api}/auth/profile"
        assert client.patch(profile_path, headers=student, json={"name": "Học viên QA", "role": "admin"}).status_code == 422
        assert client.patch(profile_path, headers=student, json={
            "name": "Sinh viên cập nhật", "field": "CNTT", "avatarUrl": "https://example.org/avatar.png",
        }).status_code == 422
        profile = parse(client.patch(profile_path, headers=student, json={
            "name": "Sinh viên cập nhật", "learning_goal": "Hoàn thành khóa CNTT",
        }))["data"]
        assert profile["role"] == "student" and profile["profile"]["learning_goal"] == "Hoàn thành khóa CNTT"
        assert parse(client.get(profile_path, headers=student))["data"]["name"] == "Sinh viên cập nhật"
        inbox = f"{api}/notifications"
        entries = parse(client.get(inbox, headers=student))["data"]
        assert any("Đã có điểm" in row["title"] for row in entries)
        count = parse(client.get(f"{inbox}/unread-count", headers=student))["count"]
        read_path = f"{inbox}/{entries[0]['id']}/read"
        assert client.patch(read_path, headers=stranger).status_code == 404
        parse(client.patch(read_path, headers=student))
        assert parse(client.get(f"{inbox}/unread-count", headers=student))["count"] == count - 1
        parse(client.post(f"{inbox}/read-all", headers=student))
        assert parse(client.get(f"{inbox}/unread-count", headers=student))["count"] == 0
        dashboard = parse(client.get(f"{api}/student/dashboard", headers=student))["data"]
        assert dashboard["totalEnrolled"] == 2 and dashboard["totalInProgress"] == 1 and dashboard["totalNotStarted"] == 1
        upcoming = f"{api}/student/upcoming-assignments"
        next_assignment = parse(client.post(assignments_path, headers=instructor, json={
            **exercise, "due_at": (datetime.now(timezone.utc) + timedelta(days=1)).isoformat(),
        }), 201)
        assert [row["id"] for row in parse(client.get(upcoming, headers=student))["data"]] == [next_assignment["id"]]
        parse(client.post(f"{assignments_path}/{next_assignment['id']}/submissions", headers=student,
                          json={"content": "Đã làm."}), 201)
        assert parse(client.get(upcoming, headers=student))["data"] == []
        assert client.get(f"{path}/progress", headers=student).status_code == 200
        security = f"{api}/auth/change-password"
        assert client.post(security, headers=student, json={
            "currentPassword": "sai", "newPassword": "UpdatedPassword2026",
        }).status_code == 400
        parse(client.post(security, headers=student, json={
            "currentPassword": login_data["password"], "newPassword": "UpdatedPassword2026",
        }))
        assert client.get(profile_path, headers=student).status_code == 401
