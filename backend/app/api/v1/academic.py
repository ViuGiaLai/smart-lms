from datetime import date, datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.notifications import notify
from app.core.database import get_db
from app.core.security import get_current_active_user, require_admin
from app.models.academic import AcademicCatalogItem, AcademicProfile, AcademicProfileTopic, ProfileChangeRequest
from app.models.user import User, UserRole
from app.models.course import Course, CourseStatus
from app.services.audit_service import record_change

router = APIRouter()
CatalogKind = Literal["organization", "faculty", "department", "major", "specialization", "title", "degree",
                      "academic_year", "semester", "admission_year", "student_group"]
PARENT_KIND = {"faculty": "organization", "department": "faculty", "major": "faculty", "semester": "academic_year",
               "student_group": "major"}
PROFILE_KINDS = {
    "organization_id": "organization", "faculty_id": "faculty", "department_id": "department",
    "major_id": "major", "title_id": "title", "degree_id": "degree", "admission_year_id": "admission_year",
    "student_group_id": "student_group",
}
INSTRUCTOR_FIELDS = {"department_id", "title_id", "degree_id"}
STUDENT_FIELDS = {"major_id", "admission_year_id", "student_group_id"}
CatalogId = Annotated[int, Field(gt=0)]


class CatalogDates(BaseModel):
    starts_on: date | None = None
    ends_on: date | None = None


def validate_period(kind, start, end, parent=None):
    if start is None and end is None:
        if parent and parent.starts_on:
            raise HTTPException(422, "Nhập ngày bắt đầu và kết thúc học kỳ theo năm học.")
        return
    if kind not in ("academic_year", "semester") or not start or not end or start > end:
        raise HTTPException(422, "Khoảng ngày của năm học hoặc học kỳ không hợp lệ.")
    if parent and parent.starts_on and (start < parent.starts_on or end > parent.ends_on):
        raise HTTPException(422, "Học kỳ phải nằm trong thời gian của năm học.")


def catalog_item(item: AcademicCatalogItem) -> dict:
    return {"id": item.id, "name": item.name, "code": item.code, "kind": item.kind,
            "parent_id": item.parent_id, "active": item.active, "starts_on": item.starts_on, "ends_on": item.ends_on}


async def catalog_page(
    db: AsyncSession, kind: CatalogKind, parent_id: int | None, q: str, offset: int, limit: int, active_only: bool,
) -> dict:
    stmt = select(AcademicCatalogItem).where(AcademicCatalogItem.kind == kind)
    if active_only:
        stmt = stmt.where(AcademicCatalogItem.active.is_(True))
    if parent_id is not None:
        stmt = stmt.where(AcademicCatalogItem.parent_id == parent_id)
    if q.strip():
        term = q.strip()
        stmt = stmt.where(or_(AcademicCatalogItem.name.icontains(term, autoescape=True),
                              AcademicCatalogItem.code.icontains(term, autoescape=True)))
    rows = (await db.scalars(stmt.order_by(AcademicCatalogItem.name, AcademicCatalogItem.id)
                            .offset(offset).limit(limit + 1))).all()
    return {"data": [catalog_item(row) for row in rows[:limit]],
            "nextOffset": offset + limit if len(rows) > limit else None}


@router.get("/catalog/academic/{kind}")
async def list_catalog(
    kind: Literal["semester", "academic_year", "specialization"], parent_id: int | None = Query(None, gt=0), q: str = Query("", max_length=100),
    offset: int = Query(0, ge=0), limit: int = Query(25, ge=1, le=100),
    user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db),
):
    if kind in PARENT_KIND and parent_id is None:
        return {"data": [], "nextOffset": None}
    return await catalog_page(db, kind, parent_id, q, offset, limit, True)


async def populate_profile(db: AsyncSession, user: User) -> dict:
    profile = await db.get(AcademicProfile, user.id)
    topics = (await db.scalars(select(AcademicProfileTopic.topic_id).where(
        AcademicProfileTopic.user_id == user.id).order_by(AcademicProfileTopic.topic_id))).all() if profile else []
    labels = (await db.scalars(select(AcademicCatalogItem).where(AcademicCatalogItem.id.in_(topics)))).all() if topics else []
    return {"specialization_ids": list(topics), "catalog_items": [catalog_item(item) for item in labels],
            "is_public": bool(profile and profile.is_public)}


async def update_academic_profile(
    db: AsyncSession, user: User, topics: list[int] | None, is_public: bool | None,
) -> None:
    if topics is None and is_public is None:
        return
    if user.role == UserRole.admin or (user.role != UserRole.instructor and is_public is not None):
        raise HTTPException(422, "Các trường đào tạo không phù hợp với vai trò tài khoản.")
    profile = await db.get(AcademicProfile, user.id)
    if profile is None:
        profile = AcademicProfile(user_id=user.id)
        db.add(profile)
        await db.flush()
    if topics is not None:
        existing = set(await db.scalars(select(AcademicProfileTopic.topic_id).where(AcademicProfileTopic.user_id == user.id)))
        wanted = set(topics)
        added = wanted - existing
        if added:
            valid = set(await db.scalars(select(AcademicCatalogItem.id).where(AcademicCatalogItem.id.in_(added),
                        AcademicCatalogItem.kind == "specialization", AcademicCatalogItem.active.is_(True))
                        .order_by(AcademicCatalogItem.id).with_for_update(read=True)))
            if valid != added:
                raise HTTPException(422, "Chuyên môn hoặc lĩnh vực quan tâm đã chọn không hợp lệ.")
        if existing - wanted:
            await db.execute(delete(AcademicProfileTopic).where(AcademicProfileTopic.user_id == user.id,
                                                               AcademicProfileTopic.topic_id.in_(existing - wanted)))
        db.add_all(AcademicProfileTopic(user_id=user.id, topic_id=topic_id) for topic_id in added)
    if is_public is not None:
        profile.is_public = is_public


@router.get("/public/instructors/{instructor_id}")
async def instructor_profile(
    instructor_id: int, before: int | None = Query(None, gt=0), db: AsyncSession = Depends(get_db),
):
    user = await db.get(User, instructor_id)
    profile = await db.get(AcademicProfile, instructor_id) if user and user.role == UserRole.instructor else None
    if not user or not user.is_active or not profile or not profile.is_public:
        raise HTTPException(404, "Hồ sơ giảng viên chưa được công khai.")
    credentials = ("organization_id", "faculty_id", "department_id", "title_id", "degree_id")
    ids = {getattr(profile, key) for key in credentials if profile.verified_at and getattr(profile, key) is not None}
    topics = (await db.scalars(select(AcademicCatalogItem).join(
        AcademicProfileTopic, AcademicProfileTopic.topic_id == AcademicCatalogItem.id
    ).where(AcademicProfileTopic.user_id == user.id).order_by(AcademicCatalogItem.name))).all()
    labels = {item.id: item.name for item in (await db.scalars(select(AcademicCatalogItem).where(
        AcademicCatalogItem.id.in_(ids)))).all()} if ids else {}
    stmt = select(Course.id, Course.slug, Course.title).where(
        Course.instructor_id == user.id, Course.status == CourseStatus.published, Course.is_internal.is_(False))
    if before:
        stmt = stmt.where(Course.id < before)
    rows = (await db.execute(stmt.order_by(Course.id.desc()).limit(13))).all()
    return {"data": {
        "name": user.name, "avatarUrl": user.avatar_url, "bio": (user.profile_fields or {}).get("bio"),
        "credentials": {key: labels.get(getattr(profile, key)) for key in credentials},
        "specializations": [item.name for item in topics],
        "courses": [{"id": course.id, "slug": course.slug, "title": course.title} for course in rows[:12]],
    }, "nextBefore": rows[11].id if len(rows) > 12 else None}
