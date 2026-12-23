import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.models.user import User, UserRole
from app.services.personal_study import segment, references, exercises

SAMPLE = "Python hỗ trợ xử lý dữ liệu. Hàm được định nghĩa bằng từ khóa def và có thể nhận tham số."


def test_segmentation_preserves_long_passages():
    parts = segment(SAMPLE + "\n\n" + "a" * 3000 + " Quang hợp cần ánh sáng mặt trời.")
    assert max(map(len, parts)) <= 850
    assert references(parts, "Quang hop") == [len(parts) - 1]
    assert references(parts, "ngân hà") == []
    assert next(exercises(parts))["answer"] == "Python"


@pytest.mark.skipif(os.getenv("LMS_QA_DATABASE") != "1", reason="Isolated PostgreSQL only")
def test_private_study_without_courses(monkeypatch):
    async def seed():
        async with AsyncSessionLocal.begin() as db:
            actors = [User(email=f"{uuid4().hex}@example.org", name="Learner", hashed_password="unused", role=r)
                      for r in (UserRole.student, UserRole.student, UserRole.instructor, UserRole.admin)]
            db.add_all(actors)
            await db.flush()
            return [{"Authorization": "Bearer " + create_access_token({"sub": str(u.id), "role": u.role.value})}
                    for u in actors]

    with TestClient(app) as client:
        users = client.portal.call(seed)
        root = "/api/v1/student/self-study"
        def send(method="GET", path="", user=0, status=200, **kw):
            r = client.request(method, root + path, headers=users[user], **kw)
            assert r.status_code == status, r.text
            assert "no-store" in r.headers["cache-control"]
            return r.json() if r.content else None

        assert not send()["items"]
        send(user=2, status=403)
        send(user=3, status=403)
        send("POST", data={"title": "Word"}, files={"file": ("h.exe", b"no")}, status=415)
        source = send("POST", data={"title": "Python"}, files={"file": ("x.txt", SAMPLE.encode(), "text/plain")}, status=201)
        sid = source["id"]
        p = f"/{sid}"
        assert send("POST", data={"title": "Other", "content": SAMPLE}, status=201) == {"id":sid,"existing":True}
        assert len(send(path="?q=python")["items"]) == 1 and not send(user=1)["items"]
        detail = send(path=p)
        assert detail["new_today"] == detail["fresh"] == 1
        assert "answer" not in detail["prompt"]
        today = datetime.now(timezone(timedelta(hours=7))).date()
        def calendar(user=0):
            response = client.get("/api/v1/calendar", headers=users[user],
                                  params={"start": today, "end": today+timedelta(days=3)})
            assert response.status_code == 200 and "no-store" in response.headers["cache-control"]
            return [event for event in response.json()["data"] if event["href"].split("&")[0]==f"/tutor?id={sid}"]
        send("PUT", p+"/bookmark", json={"position":0}, user=1, status=404)
        send("PUT", p+"/bookmark", json={"position":1}, status=422)
        send("PUT", p+"/bookmark", json={"position":0})
        assert send(path=p)["bookmark"] == 0
        send("PUT", p+"/bookmark", json={"position":None})
        assert send(path=p)["bookmark"] is None
        update = {"goal":today.isoformat(),"revision": detail["revision"],"notes":"ghi nhớ","title":"Học Python"}
        check = {"version": 0, "position": 0, "response": "x"}
        ask = {"question": "Python hỗ trợ gì?"}
        for method, suffix, payload in [("GET","",None),("DELETE","",None),("PUT","",update),
                                         ("POST","/recall",check),("POST","/ask",ask)]:
            send(method, p+suffix, user=1, status=404, json=payload)
        send("PUT", p, json=update)
        send("PUT", p, status=409, json=update)
        assert send(path=p)["notes"] == update["notes"]
        assert send(path="?q=hoc%20Python")["items"][0]["id"] == sid
        for i in range(4):
            result = client.get("/api/v1/search", params={"q":"hoc Python"}, headers=users[i])
            assert result.status_code == 200 and "no-store" in result.headers["cache-control"]
            docs = [x["href"] for x in result.json()["data"] if x["kind"] == "source"]
            assert docs == ([f"/tutor?id={sid}"] if i == 0 else [])
        assert send("POST",p+"/ask",json=ask)["positions"] == [0]
        assert send("POST",p+"/ask",json={"question":"sinh học quang hợp","use_ai":True})["state"] == "missing"
        ask["use_ai"] = True
        async def fake(client, url, **kwargs):
            assert kwargs["json"]["passages"] == [SAMPLE]
            return httpx.Response(200,request=httpx.Request("POST",url),json={"answer":"OK","quote":fake.quote})
        monkeypatch.setattr(httpx.AsyncClient, "post", fake)
        fake.quote = "Không có câu này trong sách."
        assert send("POST",p+"/ask",json=ask)["state"] == "unsupported"
        fake.quote = SAMPLE[:25]
        assert send("POST",p+"/ask",json=ask)["position"] == 0
        scoped = {"question":"Giải thích đoạn này", "position":0, "use_ai":True}
        assert send("POST",p+"/ask",json=scoped)["state"] == "answered"
        send("POST",p+"/ask",json={**scoped,"position":1},status=422)
        send("POST",p+"/ask",json=scoped,user=1,status=404)
        result = send("POST",p+"/recall",json=check)
        assert not result["correct"] and result["answer"] == "Python"
        send("POST",p+"/recall",json=check,status=409)
        weak = send(path=p)
        assert weak["weak"] == 1 and weak["trouble"] == [{"position":0,"mistakes":1,"due_at": result["due"]}]
        assert [e["kind"] for e in calendar()] == ["study_goal","study_review"]
        assert not any(calendar(i) for i in (1,2,3))
        send("PUT",p,json={**update,"goal":None,"revision":weak["revision"]})
        assert [e["kind"] for e in calendar()] == ["study_review"]
        async def make_due():
            async with AsyncSessionLocal.begin() as db:
                await db.execute(text("UPDATE study_prompts SET due_at=now() WHERE source_id=:id"), {"id":sid})
        client.portal.call(make_due)
        assert send()["items"][0]["due"] == 1
        assert send("POST",p+"/recall",json={**check,"version":1,"response":"PYTHON"})["correct"]
        assert not send(path=p)["trouble"] and send(path=p)["weak"] == 0
        send("DELETE",p,status=204)
        assert not send()["items"]
        send(path=p,status=404)
        assert not calendar()
