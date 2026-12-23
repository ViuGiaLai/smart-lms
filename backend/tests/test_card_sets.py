import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.models.user import User, UserRole
from app.models.course import Course, CourseStatus
from app.models.lesson import Lesson
from app.models.enrollment import Enrollment


@pytest.mark.skipif(os.getenv("LMS_QA_DATABASE") != "1", reason="Isolated PostgreSQL only")
def test_card_library():
    key = uuid4().hex

    async def seed():
        async with AsyncSessionLocal.begin() as db:
            users = [User(email=f"{key}-{i}@example.org", name=f"Author {i}", hashed_password="unused",
                          role=UserRole.instructor if i == 0 else UserRole.student) for i in range(3)]
            db.add_all(users)
            await db.flush()
            teacher, student, other = users
            course = Course(title=key, slug=key, instructor_id=teacher.id, status=CourseStatus.published)
            db.add(course)
            await db.flush()
            lesson=Lesson(title="Private lesson",course_id=course.id)
            db.add_all([lesson,Enrollment(user_id=student.id,course_id=course.id)])
            await db.flush()
            await db.execute(text("""UPDATE lesson_reviews SET state='ready',
                result=CAST(:value AS jsonb) WHERE lesson_id=:id"""),
                {"id":lesson.id,"value":'{"flashcards":[{"question":"Lesson content","answer":"OK"}]}'})
            return users, course.id

    with TestClient(app) as client:
        users,course_id = client.portal.call(seed)

        def send(i,method="GET",path="",data=None,status=200):
            token=create_access_token({"sub":str(users[i].id),"role":users[i].role.value})
            r=client.request(method,"/api/v1/card-sets"+path,json=data,
                             headers={"Authorization":"Bearer "+token})
            assert r.status_code==status, r.text
            return r.json() if status!=204 else None

        ai=send(1,path="?scope=lesson&q="+key)["items"][0]
        send(2,path="/"+str(ai["id"]),status=404)
        draft=dict(title=key,subject="Python",cards=[dict(question="def",answer="Hàm"),dict(question="for",answer="Lặp")])
        root="/"+str(send(0,"POST","",draft,201)["id"])
        send(1,path=root,status=404)
        assert not send(1,path="?q="+key+"&scope=private")["items"]
        from datetime import date, timedelta
        token=create_access_token({"sub":str(users[0].id),"role":users[0].role.value})
        body=dict(course_id=course_id,name="Học theo nhóm",starts_on=str(date.today()),ends_on=str(date.today()+timedelta(days=7)))
        created=client.post("/api/v1/classes",headers={"Authorization":"Bearer "+token},json=body)
        assert created.status_code==201,created.text
        group=created.json()
        student_token=create_access_token({"sub":str(users[1].id),"role":users[1].role.value})
        joined=client.post("/api/v1/classes/join",headers={"Authorization":"Bearer "+student_token},json={"invite":group["invite"]})
        assert joined.status_code==200,joined.text
        assert send(0,path="/groups")
        send(0,"PUT",root+"?version=1",dict(draft,visibility="org",target=group["data"]["id"]),422)
        send(0,"PUT",root+"?version=1",dict(draft,visibility="class",target=group["data"]["id"]))
        send(2,path=root,status=404)
        send(1,"PUT",root+"/save?saved=true")
        assert send(1,path="?tab=saved&q=def")["items"][0]["size"]==2
        rating=dict(position=0,version=1,remembered=True)
        send(1,"POST",root+"/review",rating)
        send(1,"POST",root+"/review",rating,409)
        assert send(1,path=root)["due"]==1
        assert send(0,path=root)["due"]==2
        send(1,"DELETE",root,status=404)
        send(0,"PUT",root+"?version=1",draft)
        assert not send(1,path="?tab=saved")["items"]
        send(1,path=root,status=404)
        send(0,"PUT",root+"?version=1",dict(draft,visibility="public"),422)
        send(2,path=root,status=404)
        send(0,"DELETE",root,status=204)
        send(1,path=root,status=404)
