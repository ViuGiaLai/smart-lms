"""Regression tests for the student, instructor and public paths on an isolated DB."""
import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.api.v1.quiz import finish_due_sessions
from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.models.academic import AcademicCatalogItem
from app.models.course import Course, CourseStatus
from app.models.lesson import Lesson
from app.models.lesson_material import LessonMaterial
from app.models.quiz import QuizSession
from app.models.user import User, UserRole

pytestmark = pytest.mark.skipif(os.getenv("LMS_QA_DATABASE") != "1", reason="Isolated PostgreSQL only")


def test_end_to_end_outcomes():
    key = uuid4().hex
    now = datetime.now(timezone.utc)
    async def seed():
        async with AsyncSessionLocal.begin() as db:
            users = [User(name=f"QA {i}", email=f"{key}.{i}@example.org", role=role, hashed_password="unused")
                     for i, role in enumerate([UserRole.instructor, UserRole.student, UserRole.student, UserRole.instructor, UserRole.admin])]
            term = AcademicCatalogItem(name="QA", kind="semester", code=key)
            db.add_all([*users, term])
            await db.flush()
            course = Course(title="Outcomes", slug=key, instructor_id=users[0].id, status=CourseStatus.published)
            db.add(course)
            await db.flush()
            lessons = [Lesson(course_id=course.id, title="Bài " + str(i), order_index=i) for i in range(2)]
            db.add_all(lessons)
            await db.flush()
            return users, course.id, lessons[0].id, term.id

    with TestClient(app) as client:
        users, cid, lid, term = client.portal.call(seed)
        root = f"/courses/{cid}"
        rules = root + "/curriculum"
        cert = f"/student/certificates/{cid}"
        def send(i, method, path, data=None, expect=200):
            u = users[i]
            headers = {"Authorization": "Bearer " + create_access_token({"sub": str(u.id), "role": u.role.value})}
            r = client.request(method, "/api/v1" + path, headers=headers, json=data)
            assert r.status_code == expect, (path, r.text)
            return r.json()

        ticket = send(1, "POST", "/support", {"subject":"Điểm danh", "message":"Cần xem lại buổi học"}, 201)["id"]
        thread = f"/support?state=open&ticket={ticket}"
        assert send(4, "GET", "/notifications")["data"][0]["href"] == f"/help?ticket={ticket}#support"
        assert send(1, "GET", "/support?state=open&q=diem")["data"][0]["id"] == ticket
        assert not send(2, "GET", thread)["data"]
        assert not send(0, "GET", thread)["data"]
        reply = {"message":"Đã cập nhật điểm danh."}
        send(0, "PUT", f"/support/{ticket}/resolve", reply, 403)
        send(4, "PUT", f"/support/{ticket}/resolve", reply)
        send(4, "PUT", f"/support/{ticket}/resolve", reply, 409)
        assert send(1, "GET", thread)["data"][0]["response"] == reply["message"]
        assert send(1, "GET", "/notifications")["data"][0]["href"] == f"/help?ticket={ticket}&state=resolved#support"

        policy = dict(required_lessons=[lid], minimum_grade=6, certificate_enabled=True, approval_required=True,
                      enrollment_limit=1)
        send(3, "PUT", rules + "/rules", policy, 403)
        send(0, "PUT", rules + "/rules", {**policy, "prerequisite_id": cid}, 422)
        send(0, "PUT", rules + "/rules", policy)
        assert send(1, "POST", root + "/enroll")["data"]["status"] == "pending"
        badge = f"/courses/membership?ids={cid}"
        assert send(1, "GET", badge)["data"] == {str(cid): "pending"}
        assert send(2, "GET", badge)["data"] == {}
        send(0, "GET", badge, expect=403)
        pending_path = "/student/admissions"
        queue_path = rules + "/records?kind=admissions"
        before = send(1, "GET", pending_path)["data"][0]
        assert before["courseId"] == str(cid) and before["requiresApproval"]
        assert not send(2, "GET", pending_path)["data"]
        send(0, "GET", pending_path, expect=403)
        send(3, "GET", queue_path, expect=404)
        assert send(4, "GET", queue_path)["data"][0]["requestedAt"] == before["requestedAt"]
        from urllib.parse import urlencode
        withdraw = pending_path + "/" + str(cid) + "?" + urlencode({"requested_at": before["requestedAt"]})
        send(2, "DELETE", withdraw, expect=409)
        send(1, "DELETE", withdraw)
        assert not send(0, "GET", queue_path)["data"]
        assert not send(1, "GET", badge)["data"]
        assert not send(1, "GET", pending_path)["data"]
        send(1, "POST", root + "/enroll")
        send(1, "DELETE", withdraw, expect=409)
        send(0, "POST", rules + f"/requests/{users[1].id}", {"approve": True, "requestedAt":before["requestedAt"]}, 409)
        summary = send(0, "GET", rules + "/rules?summary=true")
        assert summary["pendingCount"] == 1 and "certificates" not in summary and "requests" not in summary
        cards = "/student/cards"
        payload = {"lessonId": lid, "question": "Ôn gì?", "answer": "Bài 1"}
        send(1, "POST", cards, payload, 404)
        send(0, "GET", cards, expect=403)
        assert any(row["id"] == cid for row in send(0, "GET", "/instructor/dashboard")["data"]["queues"])
        assert not send(3, "GET", "/instructor/dashboard")["data"]["queues"]
        send(1, "GET", cert, expect=404)
        send(0, "POST", rules + f"/requests/{users[1].id}", {"approve": True})
        assert not send(1, "GET", pending_path)["data"]
        assert not send(0, "GET", queue_path)["data"]
        assert send(1, "GET", badge)["data"] == {str(cid): "enrolled"}
        enrolled = send(1, "GET", "/courses/enrolled")["data"][0]
        assert enrolled["course"]["totalLessons"] == 2 and enrolled["totalLessons"] == 1
        assert enrolled["lastAccessedAt"] is None and enrolled["progress"] == 0

        async def history_seed():
            from app.models.chat_message import ChatMessage
            async with AsyncSessionLocal.begin() as db:
                for i in range(5):
                    db.add(ChatMessage(user_id=users[1].id, course_id=cid, lesson_id=lid, role="user", content=f"Tin {i}"))
                db.add(ChatMessage(user_id=users[2].id, course_id=cid, lesson_id=lid, role="user", content="Riêng tư"))

        client.portal.call(history_seed)
        history = f"/ai-tutor/history?lesson_id={lid}&limit=3"
        page1 = send(1, "GET", history)
        page2 = send(1, "GET", history + "&before=" + str(page1["nextBefore"]))
        assert [row["content"] for row in page2["data"] + page1["data"]] == [f"Tin {i}" for i in range(5)]
        assert page2["nextBefore"] is None
        send(2, "GET", history, expect=403)
        send(1, "POST", "/ai-tutor/chat", {"lesson_id":lid, "question":"  "}, 422)
        send(2, "POST", root + "/enroll", expect=409)
        assert send(1, "GET", f"/student/lesson-options/{cid}")[0]["id"] == lid
        send(2, "GET", f"/student/lesson-options/{cid}", expect=403)
        send(1, "POST", cards, dict(payload, question=" "), 422)
        item = cards + "/" + str(send(1, "POST", cards, payload, 201)["id"])
        send(1, "POST", cards, payload, 409)
        assert send(1, "GET", cards)["due"] == 1
        assert send(2, "GET", cards)["total"] == 0
        mark = {"rating": "remember", "revision": 1}
        send(2, "POST", item + "/review", mark, 404)
        send(1, "POST", item + "/review", mark)
        send(1, "POST", item + "/review", mark, 409)
        assert send(1, "GET", cards)["due"] == 0
        assert send(1, "GET", cards + "?due=false")["items"][0]["interval"] == 3
        roster_path = f"/instructor/students?course_id={cid}"
        person_path = f"/instructor/students/{users[1].id}/courses/{cid}"
        assert send(0, "GET", roster_path + "&state=new")["data"]["students"][0]["totalLessons"] == 1
        assert not send(3, "GET", roster_path)["data"]["students"]
        send(3, "GET", person_path, expect=404)
        send(1, "GET", person_path, expect=403)
        send(0, "GET", f"/instructor/students/{users[2].id}/courses/{cid}", expect=404)
        assert send(0, "GET", person_path)["activities"][0]["id"] == lid
        assert send(1, "GET", cert)["data"]["nextActivity"]["id"] == lid
        optional = send(1, "GET", f"/student/lesson-options/{cid}")[1]["id"]
        send(1, "PUT", f"/progress/lessons/{optional}", {"percent_complete": 15, "last_position": 5})
        assert send(1, "GET", root + "/progress")["data"]["resumeLessonId"] == str(lid)
        tracking = send(1, "PUT", f"/progress/lessons/{lid}", {"percent_complete": 100})
        assert send(0, "GET", roster_path + "&state=studying&q=qa")["data"]["students"][0]["progress"] == 0
        assert not tracking["is_completed"] and tracking["percent_complete"] == 99
        send(1, "PUT", f"/progress/lessons/{lid}", {"percent_complete": 30, "last_position": 31})
        saved = send(1, "GET", root + "/progress")["data"]
        assert saved["percentages"][str(lid)] == 99
        assert saved["positions"][str(lid)] == 31 and saved["resumeLessonId"] == str(lid)
        send(1, "PUT", f"/progress/lessons/{lid}", {"percent_complete": 25, "last_position": 2147483648}, 422)
        send(1, "POST", root + f"/lessons/{lid}/complete", {})
        after = send(1, "GET", root + "/progress")["data"]
        learned = send(1, "GET", "/courses/enrolled")["data"][0]
        assert learned["lastAccessedAt"] and learned["progress"] == 100
        assert after["resumeLessonId"] != str(lid) and str(lid) not in after["positions"]
        assert send(1, "GET", f"/progress/courses/{cid}")["overall_percent"] == 100
        assert send(0, "GET", roster_path + "&state=lessons_done")["data"]["students"][0]["progress"] == 100
        assert send(1, "GET", root + "/progress")["data"]["percentage"] == 100
        overview = send(1, "GET", "/student/dashboard")["data"]
        assert overview["weekActivity"][overview["todayIndex"]]
        quiz = dict(title="Kiểm tra", max_attempts=1, shuffle=True, pass_score=0.6, lesson_id=lid,
                    closes_at=(now+timedelta(days=2)).isoformat())
        option = lambda k: {"key": k, "text": k}
        questions = [dict(question_text=k, kind=k, correct_answer=answer, explanation="QA",
                       options=[option(x) for x in keys]) for k, answer, keys in [
            ("multiple", "A,C", "ABCD"), ("boolean", "B", "AB"), ("short", "Hà Nội", ""),
            ("fill", "từ", ""), ("essay", "", "")]]
        def exam(qs):
            q = send(0, "POST", root + "/quizzes", {**quiz, "questions": qs}, 201)
            path = "/quizzes/" + str(q["id"])
            summary = send(1, "GET", path)
            assert not summary["questions"] and summary["question_count"] == len(qs)
            assert summary["attempt_status"]["availability"] == "open"
            send(1, "POST", path + "/attempt?resume_only=true", expect=409)
            attempt = send(1, "POST", path + "/attempt")
            status = send(1, "GET", path)["attempt_status"]
            assert status["availability"] == "resume" and status["used"] == 0
            assert "attempt_token" not in status and "answers" not in status
            assert send(1, "POST", path + "/attempt?resume_only=true")["attempt_token"] == attempt["attempt_token"]
            items = attempt["questions"]
            assert all("correct_answer" not in item for item in items)
            token = attempt["attempt_token"]
            return path, token, {x["kind"]: str(x["id"]) for x in items}
        exam1, token, ids = exam(questions[:1])
        exam2, token2, ids2 = exam(questions[1:])
        schedule = "/student/upcoming-assignments?include_quizzes=true"
        assert len(send(1, "GET", schedule)["data"]) == 2
        action = send(1, "GET", cert)["data"]["nextActivity"]
        assert action["availability"] == "resume" and action["actionAt"]
        assert "token" not in action and "draft_answers" not in action
        listing = send(1, "GET", "/student/quizzes")
        assert listing["total"] == 2 and all(row["active"] and "token" not in row for row in listing["data"])
        assert send(2, "GET", "/student/quizzes")["total"] == 0
        send(0, "GET", "/student/results", expect=403)
        first = send(1, "POST", exam1 + "/submit", dict(answers={ids["multiple"]: "C,A"}, attempt_token=token))
        assert first["score"] == 1
        review_path = "/student/results/" + str(first["id"])
        assert send(1, "GET", review_path)["questions"][0]["correct"] is True
        drill = review_path + "/practice/" + str(ids["multiple"])
        send(2, "POST", drill, {"answer": "A"}, 404)
        send(0, "POST", drill, {"answer": "A"}, 403)
        send(1, "POST", drill, {"answer": "A", "score": 1}, 422)
        assert send(1, "POST", drill, {"answer": "A"}) == {"correct": False}
        assert send(1, "POST", drill, {"answer": "A,C"}) == {"correct": True}
        assert send(1, "GET", review_path)["score"] == first["score"]
        send(2, "GET", review_path, expect=404)
        send(0, "GET", review_path, expect=403)
        send(1, "POST", exam1 + "/attempt?resume_only=true", expect=409)
        assert send(1, "GET", exam1)["attempt_status"]["availability"] == "exhausted"
        assert len(send(1, "GET", schedule)["data"]) == 1
        assert send(1, "GET", "/student/mastery")["data"]["courses"][0]["topics"][0]["lessonId"] == lid
        send(1, "POST", exam1 + "/attempt", expect=409)
        assert not send(1, "GET", cert)["data"]["isEligible"]
        answers = {ids2["boolean"]: "B", ids2["short"]: "hà    nội", ids2["fill"]: "TỪ", ids2["essay"]: "Nội dung"}
        send(1, "PUT", exam2 + "/attempt/draft", dict(attempt_token=token2, answers=answers, version=0))
        async def expire():
            async with AsyncSessionLocal.begin() as db:
                row = await db.scalar(select(QuizSession).where(QuizSession.token == token2))
                row.deadline = datetime.now(timezone.utc) - timedelta(seconds=1)
                await db.flush()
                await finish_due_sessions(db)
        client.portal.call(expire)
        sub = send(1, "GET", exam2 + "/submissions")[0]
        assert send(1, "GET", exam2)["attempt_status"]["availability"] == "pending"
        assert sub["pending_review"] and not sub["passed"]
        assert sub["score"] is None and not sub["results"]
        review_path = "/student/results/" + str(sub["id"])
        draft = send(1, "GET", review_path)
        assert draft["pending"] and draft["score"] is None
        assert all("expected" not in q and "mark" not in q and "correct" not in q for q in draft["questions"])
        pending = send(1, "GET", "/student/results?state=pending")
        assert pending["summary"]["graded"] == 1 and pending["summary"]["average"] == 1
        assert len(pending["data"]) == 1 and pending["data"][0]["score"] is None
        selected = send(1, "GET", f"/student/results?quiz_id={pending['data'][0]['quizId']}")
        assert selected["summary"] == {"total": 1, "graded": 0, "best": None, "average": None, "passRate": None}
        assert selected["data"] == pending["data"]
        options = "/instructor/course-options"
        send(1, "GET", options, expect=403)
        assert cid in {row["id"] for row in send(0, "GET", options)["data"]}
        assert cid not in {row["id"] for row in send(3, "GET", options)["data"]}
        assert cid in {row["id"] for row in send(4, "GET", options)["data"]}
        report = f"/instructor/courses/{cid}/analytics?days=7"
        send(3, "GET", report, expect=403)
        daily = send(0, "GET", report)["data"]
        stats = daily["summary"]
        assert len(daily["dailyActivity"]) == daily["windowDays"] == 7
        assert stats["avgProgressPercent"] == 100 and stats["possibleCompletions"] == 1
        assert stats["completedLessons"] == 1 and stats["requiredLessons"] == 1
        assert stats["avgQuizScorePercent"] == 100 and stats["pendingReviews"] == 1
        assert send(1, "GET", "/student/quizzes?q=Outcomes")["passed"] == 1
        notices = send(1, "GET", "/notifications?unread=true")["data"]
        target = f"/notifications/{notices[0]['id']}"
        send(1, "PATCH", target + "/read")
        assert all(row["id"] != notices[0]["id"] for row in send(1, "GET", "/notifications?unread=true")["data"])
        send(2, "PATCH", target + "/unread", expect=404)
        send(1, "PATCH", target + "/unread")
        assert send(1, "GET", "/notifications?unread=true")["data"][0]["id"] == notices[0]["id"]
        queue = root + "/quizzes/reviews/pending/list?page_size=10&focus=" + str(sub["id"])
        send(3, "GET", queue, expect=403)
        row = send(0, "GET", queue)["data"][0]
        assert row["id"] == sub["id"] and row["essays"][0]["answer"] == "Nội dung"
        grade = root + exam2 + "/reviews/" + str(sub["id"])
        marks = dict(marks={ids2["essay"]: 8}, feedback="Khá")
        send(3, "POST", grade, marks, 403)
        assert send(0, "POST", grade, marks)["score"] == pytest.approx(0.95)
        assert send(0, "GET", queue) == {"total": 0, "data": [], "nextOffset": None}
        reviewed = send(1, "GET", review_path)
        assert reviewed["score"] == pytest.approx(0.95) and reviewed["feedback"] == "Khá"
        assert next(q for q in reviewed["questions"] if q["kind"] == "essay")["mark"] == 8
        send(0, "POST", grade, marks, 409)
        task = send(0, "POST", root + "/assignments", dict(title="Bài tập QA", instructions="Nộp nội dung",
            max_attempts=2,
            due_at=(now-timedelta(days=1)).isoformat(), late_until=(now+timedelta(days=1)).isoformat()), 201)
        path = root + "/assignments/" + str(task["id"]) + "/submissions"
        assert send(1, "GET", schedule)["data"][0]["kind"] == "late"
        feed = "/student/assignments"
        assert send(1, "GET", feed + "?state=late&q=bai%20tap")["data"][0]["canSubmit"]
        assert not send(1, "GET", feed + "?state=overdue")["data"]
        calendar = f"/calendar?start={(now-timedelta(days=3)).date()}&end={(now+timedelta(days=3)).date()}"
        events = send(0, "GET", calendar)["data"]
        assert any(e["kind"] == "assignment_late" and f"assignment={task['id']}" in e["href"] for e in events)
        student_view = send(1, "GET", cert)["data"]
        teacher_view = send(0, "GET", person_path)
        assert student_view["activities"] == teacher_view["activities"]
        assert student_view["nextActivity"]["availability"] == "late"
        assert student_view["nextActivity"]["id"] == task["id"]
        assert not teacher_view["isComplete"] and teacher_view["activities"][0]["state"] == "missing"
        body = {"content":"Đã làm", "expected_attempt": 1}
        submission = send(1, "POST", path, body, 201)
        send(1, "POST", path, body, 409)
        assert len(send(1, "GET", path)["data"]) == 1
        old_id = submission["id"]
        submission = send(1, "POST", path, {"content":"Đã sửa", "expected_attempt":2}, 201)
        queue = send(0, "GET", "/instructor/dashboard")["data"]
        assert queue["pendingGrading"] == 1
        assert queue["gradingCourses"][0]["submissionId"] == submission["id"]
        assert send(0, "GET", path + f"?focus={old_id}")["data"][0]["latest_id"] == submission["id"]
        send(0, "PUT", path + "/" + str(old_id) + "/grade", {"score":40, "feedback":"Bản cũ"}, 409)
        assert send(0, "GET", person_path)["activities"][0]["state"] == "pending"
        assert send(1, "GET", cert)["data"]["nextActivity"]["availability"] == "pending"
        assert send(1, "GET", feed + "?state=submitted")["data"][0]["attempts"] == 2
        send(1, "POST", cert, expect=409)
        send(0, "PUT", path + "/" + str(submission["id"]) + "/grade", {"score":90, "feedback":"Tốt"})
        assert send(0, "GET", "/instructor/dashboard")["data"]["pendingGrading"] == 0
        group = send(0, "POST", "/classes", dict(course_id=cid, semester_id=term, name="Lớp QA",
                     starts_on="2025-01-01", ends_on="2099-01-01"), 201)
        send(1, "POST", "/classes/join", {"invite":group["invite"]})
        group_path = "/classes/" + str(group["data"]["id"])
        send(0, "PUT", group_path + "/facilitator", {"email": users[3].email})
        assert send(3, "GET", group_path)["data"]["facilitating"]
        meetings = group_path + "/meetings"
        meeting = send(0, "POST", meetings, dict(title="Buổi QA", starts_at=(now-timedelta(hours=1)).isoformat(),
                        ends_at=(now+timedelta(hours=1)).isoformat()), 201)
        other_class = send(0, "POST", "/classes", dict(course_id=cid, semester_id=term, name="Nhóm khác",
                           starts_on="2025-01-01", ends_on="2099-01-01"), 201)
        other_path = "/classes/" + str(other_class["data"]["id"])
        def slot(hours):
            return dict(title="Thảo luận", starts_at=(now+timedelta(hours=hours)).isoformat(),
                        ends_at=(now+timedelta(hours=hours+1)).isoformat())
        added = send(3, "POST", meetings, slot(3), 201)
        edit_path = meetings + "/" + str(added["id"])
        send(0, "POST", other_path + "/meetings", slot(3), 201)
        send(0, "PUT", other_path + "/facilitator", {"email": users[3].email}, 409)
        send(0, "PUT", group_path + "/facilitator", {"email": None}, 409)
        send(3, "PATCH", edit_path, {**slot(5), "expected": slot(3)})
        send(0, "PATCH", edit_path, {**slot(4), "expected": slot(3)}, 409)
        send(0, "PUT", other_path + "/facilitator", {"email": users[3].email})
        send(0, "POST", other_path + "/meetings", slot(5), 409)
        send(3, "PATCH", edit_path, {**slot(3), "expected": slot(5)}, 409)
        href = group_path + "#meeting-" + str(added["id"])
        assert any(e["href"] == href for e in send(1, "GET", calendar)["data"])
        assert send(1, "GET", "/notifications")["data"][0]["href"] == href
        send(2, "GET", meetings, expect=404)
        agenda = schedule + "&include_meetings=true"
        assert any(x["kind"] == "live" for x in send(1, "GET", agenda)["data"])
        assert not send(2, "GET", agenda)["data"]
        roll = meetings + "/" + str(meeting["id"]) + "/attendance"
        send(0, "PUT", roll, {"states":{users[2].id:"present"}}, 422)
        assert send(0, "GET", roll + "?only_missing=true")["counts"]["missing"] > 0
        present = {"states": {users[1].id: "present"}, "expected": {users[1].id: None}}
        send(3, "PUT", roll, present)
        send(0, "PUT", roll, present, 409)
        roster = send(0, "GET", roll)
        assert roster["editable"] and roster["counts"]["present"] == 1
        assert not send(1, "GET", roll)["counts"]
        assert send(1, "GET", meetings)["data"][0]["attendance"] == "present"
        assert send(0, "GET", meetings)["data"][0]["attendance"] is None
        assert all(row["id"] != users[1].id for row in send(0, "GET", roll + "?only_missing=true")["data"])
        present["expected"][users[1].id] = next(x["recorded_at"] for x in roster["data"] if x["id"] == users[1].id)
        send(0, "PUT", roll, present)
        assert send(1, "GET", roll)["data"][0]["state"] == "present"
        send(2, "GET", roll, expect=404)
        book = group_path + "/gradebook"
        send(3, "GET", book, expect=403)
        send(0, "PUT", book + "/policy", {"assignments":50,"quizzes":25,"midterm":25,
                "midterm_quiz_id": int(exam1.split("/")[-1]), "final":0})
        send(1, "POST", cert, expect=409)
        send(0, "POST", book + "/publish")
        result = send(1, "POST", cert)["data"]
        assert result["isEligible"] and result["grade"] == 9.38
        assert result["nextActivity"] is None
        assert send(0, "GET", person_path)["activities"] == result["activities"]
        decision = {"published_at": send(1, "GET", book)["publishedAt"], "reason": "Xem lại điểm bài tập"}
        send(1, "POST", book + "/appeals", decision)
        dashboard = "/instructor/dashboard"
        assert send(0, "GET", dashboard)["data"]["appeals"][0]["id"] == group["data"]["id"]
        assert not send(3, "GET", dashboard)["data"]["appeals"]
        send(0, "PUT", book + "/appeals/" + str(users[1].id), decision)
        assert not send(0, "GET", dashboard)["data"]["appeals"]
        assert result["certificateCode"] == send(1, "POST", cert)["data"]["certificateCode"]
        verify = "/public/certificates/verify/" + result["certificateCode"]
        assert send(2, "GET", verify)["data"]["valid"]
        send(0, "PUT", path + "/" + str(submission["id"]) + "/grade", {"score":80, "feedback":"Đã điều chỉnh"})
        send(2, "GET", verify, expect=404)
        send(0, "POST", book + "/publish")
        assert send(2, "GET", verify)["data"]["valid"]
        entry = send(0, "GET", rules + "/rules")["certificates"][0]
        lookup = rules + "/records?kind=certificates&q=" + entry["code"].lower()
        assert send(0, "GET", lookup)["data"][0]["id"] == entry["id"]
        send(1, "GET", lookup, expect=403)
        send(0, "POST", rules + "/certificates/" + str(entry["id"]) + "/revoke", {"reason":"Điều chỉnh"})
        send(2, "GET", verify, expect=404)
        assert not send(1, "GET", cert)["data"]["isEligible"]


def test_demo_settlement_excludes_ambiguous_orders():
    """Run the migration twice inside a rolled-back PostgreSQL transaction."""
    import runpy
    from pathlib import Path
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from app.models.checkout import DemoOrder, DemoEarning, DemoPayment, DemoPayout, DemoRefund

    def check(session):
        # Restore the historical schema only in this rolled-back transaction.
        restore = runpy.run_path(str(Path(__file__).parents[1] / "alembic/versions/0051_retire_modules.py"))["downgrade"]
        with Operations.context(MigrationContext.configure(session.connection())):
            restore()
        upgrade = runpy.run_path(str(Path(__file__).parents[1] / "alembic/versions/0040_demo_payouts.py"))["upgrade"]
        key = uuid4().hex
        people = [User(name="QA", email=f"{key}-{i}@example.org", role=role, hashed_password="unused")
                  for i, role in enumerate([UserRole.instructor, UserRole.instructor, UserRole.student])]
        session.add_all(people)
        session.flush()
        teacher, bulk, student = people
        session.add(DemoPayout(id=uuid4().hex, instructor_id=bulk.id, status="approved", amount=3))
        orders = {}
        for mode in ("ok", "pending", "mismatch", "bulk", "twice"):
            owner = bulk if mode == "bulk" else teacher
            course = Course(title=mode, slug=key + mode, instructor_id=owner.id)
            session.add(course)
            session.flush()
            oid = orders[mode] = uuid4().hex
            session.add(DemoOrder(id=oid, course_id=course.id, user_id=student.id, amount=100, status="paid"))
            session.flush()
            session.add(DemoEarning(order_id=oid, instructor_id=owner.id, instructor_amount=65,
                                    platform_amount=35, instructor_percent=65))
            if mode == "pending":
                session.add(DemoRefund(order_id=oid, reason="QA", status="pending"))
            for _ in range(2 if mode == "twice" else 1):
                session.add(DemoPayment(id=uuid4().hex, order_id=oid, status="success", method="momo_demo",
                                        amount=98 if mode == "mismatch" else 100))
        session.flush()
        with Operations.context(MigrationContext.configure(session.connection())):
            upgrade()
            upgrade()
        records = session.scalars(select(DemoPayout).where(DemoPayout.order_id.in_(list(orders.values())))).all()
        assert len(records) == 1
        assert records[0].order_id == orders["ok"] and records[0].amount == 65

    async def run():
        async with AsyncSessionLocal() as session:
            try:
                await session.run_sync(check)
            finally:
                await session.rollback()

    with TestClient(app) as client:
        client.portal.call(run)


def test_student_feeds_paginate_after_filtering_and_exclude_pending_scores():
    from app.models.enrollment import Enrollment
    from app.models.assignment import Assignment
    from app.models.quiz import Quiz, QuizSubmission

    async def seed():
        key = uuid4().hex
        async with AsyncSessionLocal.begin() as db:
            teacher, learner, other = [User(name=role.value, role=role, email=f"{key}.{i}@example.org",
                                            hashed_password="unused") for i, role in enumerate(
                (UserRole.instructor, UserRole.student, UserRole.student))]
            db.add_all([teacher, learner, other])
            await db.flush()
            course = Course(title="Học phần", slug=key, instructor_id=teacher.id, status=CourseStatus.published)
            db.add(course)
            await db.flush()
            db.add_all([Enrollment(user_id=u.id, course_id=course.id) for u in (learner, other)])
            quizzes = [Quiz(course_id=course.id, title="Đại số " + str(i)) for i in range(23)]
            db.add_all(quizzes + [Assignment(course_id=course.id, title="Đại số " + str(i), instructions="Nộp báo cáo",
                                              max_attempts=1, max_score=100) for i in range(23)])
            await db.flush()
            db.add_all([QuizSubmission(quiz_id=q.id, user_id=learner.id, score=0 if i == 0 else 0.75,
                                       pending_review=i == 0, passed=i != 0) for i,q in enumerate(quizzes)])
            db.add(QuizSubmission(quiz_id=quizzes[0].id, user_id=other.id, score=1, passed=True))
            group = [User(name=f"Class {i}", email=f"{key}.student{i}@example.org",
                          role=UserRole.student, hashed_password="unused") for i in range(32)]
            db.add_all(group)
            await db.flush()
            db.add_all([Enrollment(user_id=u.id, course_id=course.id) for u in group])
            db.add_all([QuizSubmission(quiz_id=quizzes[0].id, user_id=u.id, pending_review=True) for u in group])
            return learner.id, teacher.id

    with TestClient(app) as client:
        uid, teacher = client.portal.call(seed)
        def headers(i, role):
            return {"Authorization": "Bearer " + create_access_token({"sub": str(i), "role": role})}

        def page(path, **params):
            response = client.get("/api/v1/student/" + path, params=params, headers=headers(uid, "student"))
            assert response.status_code == 200, response.text
            return response.json()

        for name in ("assignments", "quizzes", "results"):
            params = {} if name == "results" else {"q": "dai so"}
            first = page(name, **params)
            assert first["nextOffset"] == 20 and len(first["data"]) == 20
            last = page(name, offset=20, **params)
            assert last["nextOffset"] is None and len(last["data"]) == 3
            assert len({x["id"] for x in first["data"] + last["data"]}) == 23
            assert client.get("/api/v1/student/" + name, headers=headers(teacher, "instructor")).status_code == 403
        assert not page("quizzes", q="abc")["data"]
        assert len(page("assignments", q="dai so 21")["data"]) == 1
        assert page("quizzes")["passed"] == 22
        assert len(page("quizzes", state="pending")["data"]) == 1
        assert len(page("quizzes", state="passed", offset=20)["data"]) == 2
        for state in ("available", "upcoming", "active", "closed"):
            assert not page("quizzes", state=state)["data"]
        pending = page("results", state="pending")
        assert pending["summary"] == {"total": 23, "graded": 22, "best": .75, "average": .75, "passRate": 1}
        assert len(pending["data"]) == 1 and pending["data"][0]["score"] is None
        cid = int(pending["data"][0]["courseId"])
        assert page("results", course_id=cid)["summary"] == pending["summary"]
        assert page("results", course_id=cid + 1)["summary"]["total"] == 0
        path = f"/api/v1/courses/{cid}/quizzes/reviews/pending/list"
        def reviews(**params):
            response = client.get(path, params=params, headers=headers(teacher, "instructor"))
            assert response.status_code == 200, response.text
            return response.json()
        assert reviews(page_size=0) == {"total": 33, "data": [], "nextOffset": None}
        first = reviews(page_size=30)
        last = reviews(page_size=30, offset=first["nextOffset"])
        assert first["nextOffset"] == 30 and last["nextOffset"] is None
        assert len({x["id"] for x in first["data"] + last["data"]}) == 33
        target = last["data"][-1]["id"]
        assert reviews(page_size=10, focus=target)["data"][0]["id"] == target


def test_published_lessons_keep_accessible_content(monkeypatch):
    key = uuid4().hex

    async def seed():
        async with AsyncSessionLocal.begin() as db:
            owner = User(name="Instructor", email=f"{key}@example.org", role=UserRole.instructor, hashed_password="unused")
            db.add(owner)
            await db.flush()
            course = Course(title="Reading", description="Overview", slug=key, instructor_id=owner.id, status=CourseStatus.published)
            db.add(course)
            await db.flush()
            lesson = Lesson(course_id=course.id, title="Read", description="Text", is_required=True)
            optional = Lesson(course_id=course.id, title="Video", video_url="/media/lesson.mp4", source_type="upload", is_required=False)
            db.add_all([lesson, optional])
            await db.flush()
            video = LessonMaterial(lesson_id=optional.id, title="Video", kind="video", file_url=optional.video_url, status="ready")
            db.add(video)
            await db.flush()
            return owner.id, course.id, lesson.id, optional.id, video.id

    with TestClient(app) as client:
        owner, cid, lid, optional, mid = client.portal.call(seed)
        client.headers.update({"Authorization": "Bearer " + create_access_token({"sub": str(owner), "role": "instructor"})})
        root = f"/api/v1/courses/{cid}"
        lessons = root + "/lessons"
        assert client.put(root, json={"description": "  "}).status_code == 422
        assert client.post(lessons, json={"title": "No content"}).status_code == 422
        assert client.post(lessons, json={"title": "  ", "description": "Text"}).status_code == 422
        assert client.delete(f"{lessons}/{lid}").status_code == 409
        assert client.put(f"{lessons}/{lid}", json={"description": " "}).status_code == 409
        assert client.get(f"{lessons}/{lid}").json()["description"] == "Text"
        assert client.delete(f"{lessons}/{optional}/documents/{mid}").status_code == 409
        assert client.get(f"{lessons}/{optional}").json()["video_url"]
        assert client.post(lessons, json={"title": "Second", "description": "New text"}).status_code == 201
        assert client.delete(f"{lessons}/{lid}").status_code == 204

        # No object storage write or provider call during the upload test.
        from unittest.mock import AsyncMock
        from app.api.v1 import documents
        monkeypatch.setattr(documents, "_require_storage", lambda: None)
        monkeypatch.setattr(documents, "store_stream", AsyncMock(return_value="/media/new.mp4"))
        video_url = f"{lessons}/{optional}/documents/video"
        files = {"file": ("intro.mp4", b"0000ftypisom", "video/mp4")}
        assert client.post(video_url, data={"transcript": "New subtitles"}, files=files).status_code == 201
        assert client.get(f"{lessons}/{optional}").json()["transcript"] == "New subtitles"
        assert client.post(video_url, files=files).status_code == 201
        assert client.get(f"{lessons}/{optional}").json()["transcript"] is None
