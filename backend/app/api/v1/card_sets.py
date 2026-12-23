"""Shared study sets. All read paths use the same live membership checks."""
from typing import Annotated, Literal

from app.services.answer_feedback import explain_answer
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text

from app.api.v1.study_cards import Database, INTERVALS
from app.core.security import get_current_active_user
from app.models.user import User, UserRole

router = APIRouter(prefix="/card-sets", tags=["Card sets"])


def learner(user: User = Depends(get_current_active_user)):
    if user.role not in (UserRole.student, UserRole.instructor):
        raise HTTPException(403, "Dành cho học viên và giảng viên.")
    return user


Actor = Annotated[User, Depends(learner)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Pair(Input):
    question: str = Field(min_length=1, max_length=400)
    answer: str = Field(min_length=1, max_length=2000)


class Draft(Input):
    title: str = Field(min_length=3, max_length=150)
    subject: str = Field(min_length=1, max_length=80)
    visibility: Literal["private", "class"] = "private"
    target: int | None = Field(None, gt=0)
    cards: list[Pair] = Field(min_length=2, max_length=60)

    @model_validator(mode="after")
    def check_scope(self):
        if (self.visibility == "class") != bool(self.target):
            raise ValueError("Chọn lớp hoặc tổ chức hợp lệ.")
        if len({p.question.casefold() for p in self.cards}) != len(self.cards):
            raise ValueError("Câu hỏi bị trùng.")
        return self


class Rating(Input):
    position: int = Field(ge=0)
    version: int = Field(gt=0)
    remembered: bool


class Mistake(Input):
    position: int = Field(ge=0)
    version: int = Field(gt=0)
    response: str = Field(min_length=1, max_length=2000)


GROUPS = """
    SELECT 'class' AS kind,k.id,k.name FROM course_classes k JOIN courses c ON c.id=k.course_id
    WHERE c.status='published' AND (c.instructor_id=:uid OR k.facilitator_id=:uid OR EXISTS
      (SELECT FROM class_memberships m JOIN enrollments e ON e.id=m.enrollment_id
       WHERE m.class_id=k.id AND e.course_id=c.id AND e.user_id=:uid))
"""

VISIBLE = f"""
WITH groups_for_user AS ({GROUPS}), visible AS (
 SELECT s.id, s.visibility, s.version, s.updated_at,
   coalesce(s.title,l.title) AS title, coalesce(s.subject,c.title) AS subject,
   coalesce(s.cards,r.result->'flashcards') AS cards, u.name AS author,
   coalesce(s.owner_id=:uid,false) AS mine, f.set_id IS NOT NULL AS saved,
   coalesce(s.org_id,s.class_id) AS target, g.name AS audience,
   s.lesson_id AS "lessonId", l.course_id AS "courseId"
 FROM card_sets s
 LEFT JOIN lessons l ON l.id=s.lesson_id
 LEFT JOIN courses c ON c.id=l.course_id
 LEFT JOIN lesson_reviews r ON r.lesson_id=l.id AND r.state='ready'
 JOIN users u ON u.id=coalesce(s.owner_id,c.instructor_id) AND u.is_active
 LEFT JOIN card_set_saves f ON f.set_id=s.id AND f.user_id=:uid
 LEFT JOIN groups_for_user g ON g.kind=s.visibility AND g.id=coalesce(s.org_id,s.class_id)
 WHERE (s.visibility IN ('private','class') AND s.owner_id=:uid) OR (s.visibility='class' AND g.id IS NOT NULL)
 OR (s.visibility='lesson' AND jsonb_array_length(r.result->'flashcards')>0
     AND (c.instructor_id=:uid OR (c.status='published' AND EXISTS
        (SELECT FROM enrollments e WHERE e.course_id=c.id AND e.user_id=:uid))))
), decks AS (
 SELECT v.*,jsonb_array_length(cards) AS size,
   jsonb_array_length(cards)-(SELECT count(*) FROM card_set_progress p
    WHERE p.user_id=:uid AND p.set_id=v.id AND p.version=v.version AND p.due_at>now()) AS due
 FROM visible v
)
"""


@router.get("/groups")
async def groups(user: Actor, db: Database):
    return (await db.execute(text(GROUPS+" ORDER BY name"), {"uid":user.id})).mappings().all()


@router.get("")
async def browse(user: Actor, db: Database, q: str = Query("", max_length=100),
                 tab: Literal["discover","mine","saved","due"]="discover",
                 scope: Literal["all","lesson","class","private"]="all",
                 offset: int = Query(0, ge=0)):
    sql = VISIBLE + """
        SELECT id,title,subject,visibility,version,author,mine,saved,audience,size,due
        FROM decks WHERE (:scope='all' OR visibility=:scope)
        AND (:tab='discover' OR (:tab='mine' AND (mine OR saved))
          OR (:tab='saved' AND saved) OR (:tab='due' AND (mine OR saved) AND due>0))
        AND (:q='' OR strpos(lower(concat_ws(' ',title,subject,author,audience)),lower(:q))>0
             OR EXISTS(SELECT FROM jsonb_array_elements(cards) p
                 WHERE strpos(lower(p->>'question'),lower(:q))>0))
        ORDER BY updated_at DESC,id DESC OFFSET :offset LIMIT 13
    """
    rows = (await db.execute(text(sql), dict(uid=user.id, q=q.strip(),scope=scope,
                                            tab=tab,offset=offset))).mappings().all()
    return {"items":rows[:12],"more":len(rows)>12}


async def find(db, uid, sid):
    deck = (await db.execute(text(VISIBLE+" SELECT * FROM decks WHERE id=:sid"),
                             {"uid":uid,"sid":sid})).mappings().first()
    if not deck:
        raise HTTPException(404,"Bộ thẻ không tồn tại hoặc bạn không còn quyền xem.")
    return deck


@router.get("/{sid}")
async def detail(sid: int, user: Actor, db: Database):
    deck = await find(db,user.id,sid)
    later = list(await db.scalars(text("""
        SELECT position FROM card_set_progress
        WHERE user_id=:uid AND set_id=:sid AND version=:v AND due_at>now()
    """),dict(uid=user.id,sid=sid,v=deck.version)))
    return {**deck, "later":later}


async def write(db,user,data,sid=None,version=None):
    import json
    if data.target and not await db.scalar(text(f"""
        SELECT 1 FROM ({GROUPS}) t WHERE t.kind=:kind AND t.id=:target
    """),dict(uid=user.id,kind=data.visibility,target=data.target)):
        raise HTTPException(403,"Bạn chưa thuộc nhóm này.")
    args = dict(uid=user.id,title=data.title,subject=data.subject,visibility=data.visibility,
                org=None,
                cls=data.target if data.visibility=="class" else None,
                cards=json.dumps([card.model_dump() for card in data.cards]))
    if sid is None:
        sql = """INSERT INTO card_sets(owner_id,title,subject,visibility,org_id,class_id,cards)
                 VALUES(:uid,:title,:subject,:visibility,:org,:cls,CAST(:cards AS jsonb)) RETURNING id"""
    else:
        sql = """UPDATE card_sets SET title=:title,subject=:subject,visibility=:visibility,
                 org_id=:org,class_id=:cls,cards=CAST(:cards AS jsonb),updated_at=now(),
                 version=version+(cards<>CAST(:cards AS jsonb))::int
                 WHERE id=:sid AND owner_id=:uid AND version=:version RETURNING id"""
        args.update(sid=sid,version=version)
    result = await db.scalar(text(sql),args)
    if not result:
        raise HTTPException(409,"Bộ thẻ đã thay đổi hoặc bạn không có quyền sửa.")
    return {"id":result}


@router.post("",status_code=201)
async def create(data: Draft,user: Actor,db: Database):
    return await write(db,user,data)


@router.put("/{sid}")
async def edit(sid: int,version: int,data: Draft,user: Actor,db: Database):
    return await write(db,user,data,sid,version)


@router.delete("/{sid}",status_code=204)
async def remove(sid: int,user: Actor,db: Database):
    if not await db.scalar(text("DELETE FROM card_sets WHERE id=:sid AND owner_id=:uid RETURNING id"),
                           dict(sid=sid,uid=user.id)):
        raise HTTPException(404,"Không tìm thấy bộ thẻ của bạn.")


@router.put("/{sid}/save")
async def save(sid: int,saved: bool,user: Actor,db: Database):
    if saved:
        await find(db,user.id,sid)
    sql = ("INSERT INTO card_set_saves VALUES(:uid,:sid) ON CONFLICT DO NOTHING" if saved
           else "DELETE FROM card_set_saves WHERE user_id=:uid AND set_id=:sid")
    await db.execute(text(sql),dict(uid=user.id,sid=sid))
    return {"saved":saved}


async def check_card(db,user,sid,data):
    deck = await find(db,user.id,sid)
    if deck.version != data.version or data.position >= deck.size:
        raise HTTPException(409,"Bộ thẻ đã thay đổi. Vui lòng tải lại.")
    return deck


@router.post("/{sid}/review")
async def review(sid: int,data: Rating,user: Actor,db: Database):
    deck = await check_card(db,user,sid,data)
    if not (deck.mine or deck.saved):
        raise HTTPException(409,"Lưu bộ thẻ trước khi đặt lịch ôn.")
    due = await db.scalar(text("""
        INSERT INTO card_set_progress AS p(user_id,set_id,position,version,step,due_at)
        VALUES(:uid,:sid,:pos,:v,CASE WHEN :ok THEN 1 ELSE 0 END,
               now()+CASE WHEN :ok THEN interval '1 day' ELSE interval '10 minutes' END)
        ON CONFLICT(user_id,set_id,position) DO UPDATE SET version=:v,
          step=CASE WHEN NOT :ok THEN 0 WHEN p.version<>:v THEN 1 ELSE least(p.step+1,5) END,
          due_at=now()+CASE WHEN NOT :ok THEN interval '10 minutes'
            WHEN p.version<>:v THEN interval '1 day'
            ELSE make_interval(days=>(CAST(:days AS integer[]))[p.step+1]) END
        WHERE p.due_at<=now() OR p.version<>:v RETURNING due_at
    """),dict(uid=user.id,sid=sid,pos=data.position,v=data.version,
              ok=data.remembered,days=list(INTERVALS)))
    if not due:
        raise HTTPException(409,"Lịch ôn đã được cập nhật.")
    return {"dueAt":due}


@router.post("/{sid}/explain")
async def explain(sid: int,data: Mistake,user: Actor,db: Database):
    deck = await check_card(db,user,sid,data)
    return await explain_answer(db, user, deck.cards[data.position], data.response)
