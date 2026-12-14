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


class CatalogInput(CatalogDates):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    kind: CatalogKind
    parent_id: CatalogId | None = None
    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=2, max_length=180)


class CatalogUpdate(CatalogDates):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=2, max_length=180)
    active: bool


class AcademicFields(BaseModel):
    model_config = ConfigDict(extra="forbid")

    organization_id: CatalogId | None = None
    faculty_id: CatalogId | None = None
    department_id: CatalogId | None = None
    major_id: CatalogId | None = None
    title_id: CatalogId | None = None
    degree_id: CatalogId | None = None
    admission_year_id: CatalogId | None = None
    student_group_id: CatalogId | None = None


class ProfileProposal(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    academic: AcademicFields
    reason: str = Field(min_length=5, max_length=1000)


class ReviewDecision(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    decision: Literal["approved", "rejected"]
    note: str = Field(default="", max_length=1000)
    institutional_code: str | None = Field(default=None, min_length=1, max_length=60)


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
    kind: CatalogKind, parent_id: int | None = Query(None, gt=0), q: str = Query("", max_length=100),
    offset: int = Query(0, ge=0), limit: int = Query(25, ge=1, le=100),
    user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db),
):
    if kind in PARENT_KIND and parent_id is None:
        return {"data": [], "nextOffset": None}
    return await catalog_page(db, kind, parent_id, q, offset, limit, True)


@router.get("/admin/academic-catalog/{kind}")
async def list_admin_catalog(
    kind: CatalogKind, parent_id: int | None = Query(None, gt=0), q: str = Query("", max_length=100),
    offset: int = Query(0, ge=0), limit: int = Query(25, ge=1, le=100),
    admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db),
):
    return await catalog_page(db, kind, parent_id, q, offset, limit, False)


@router.post("/admin/academic-catalog", status_code=201)
async def create_catalog_item(payload: CatalogInput, admin: User = Depends(require_admin),
                              db: AsyncSession = Depends(get_db)):
    parent_kind = PARENT_KIND.get(payload.kind)
    if parent_kind:
        parent = await db.get(AcademicCatalogItem, payload.parent_id, with_for_update=True) if payload.parent_id else None
        if not parent or parent.kind != parent_kind or not parent.active:
            raise HTTPException(422, "Danh mục cha không hợp lệ hoặc đã ngừng hoạt động.")
    elif payload.parent_id:
        raise HTTPException(422, "Loại danh mục này không sử dụng danh mục cha.")
    validate_period(payload.kind, payload.starts_on, payload.ends_on, parent if payload.kind == "semester" else None)
    row = AcademicCatalogItem(**payload.model_dump())
    db.add(row)
    try:
        await db.flush()
    except IntegrityError as exc:
        raise HTTPException(409, "Mã danh mục đã tồn tại.") from exc
    record_change(db, admin.id, "academic_catalog.create", "academic_catalog", row.id, kind=row.kind)
    return {"data": catalog_item(row)}


@router.patch("/admin/academic-catalog/items/{item_id}")
async def update_catalog_item(item_id: int, payload: CatalogUpdate, admin: User = Depends(require_admin),
                              db: AsyncSession = Depends(get_db)):
    row = await db.get(AcademicCatalogItem, item_id)
    if row is None:
        raise HTTPException(404, "Không tìm thấy mục danh mục.")
    if row.parent_id and payload.active:
        parent = await db.get(AcademicCatalogItem, row.parent_id, with_for_update=True)
        if not parent or not parent.active:
            raise HTTPException(409, "Hãy kích hoạt danh mục cha trước.")
    await db.refresh(row, with_for_update=True)
    if row.active and not payload.active:
        child = await db.scalar(select(AcademicCatalogItem.id).where(
            AcademicCatalogItem.parent_id == row.id, AcademicCatalogItem.active.is_(True)).limit(1))
        if child:
            raise HTTPException(409, "Hãy vô hiệu hóa các mục con đang hoạt động trước.")
    changes = payload.model_dump(exclude_unset=True)
    if "starts_on" in changes or "ends_on" in changes:
        from app.models.teaching import CourseClass
        start = changes.get("starts_on", row.starts_on)
        end = changes.get("ends_on", row.ends_on)
        year = await db.get(AcademicCatalogItem, row.parent_id, with_for_update=True) if row.kind == "semester" else None
        validate_period(row.kind, start, end, year)
        if start and end:
            if row.kind == "academic_year":
                conflict = select(AcademicCatalogItem.id).where(AcademicCatalogItem.parent_id == row.id,
                    or_(AcademicCatalogItem.starts_on.is_(None), AcademicCatalogItem.starts_on < start,
                        AcademicCatalogItem.ends_on > end))
            else:
                conflict = select(CourseClass.id).where(CourseClass.semester_id == row.id,
                    or_(CourseClass.starts_on < start, CourseClass.ends_on > end))
            if await db.scalar(conflict.limit(1)):
                raise HTTPException(409, "Khoảng thời gian mới không bao phủ hết học kỳ hoặc lớp đã tạo.")
    for key, value in changes.items():
        setattr(row, key, value)
    try:
        await db.flush()
    except IntegrityError as exc:
        raise HTTPException(409, "Mã danh mục đã tồn tại.") from exc
    record_change(db, admin.id, "academic_catalog.update", "academic_catalog", row.id, active=row.active)
    return {"data": catalog_item(row)}


def academic_values(profile: AcademicProfile | None, role: UserRole) -> dict:
    excluded = STUDENT_FIELDS if role == UserRole.instructor else INSTRUCTOR_FIELDS
    return {key: getattr(profile, key, None) if role != UserRole.admin and key not in excluded else None
            for key in PROFILE_KINDS}


async def verify_academic_fields(db: AsyncSession, role: UserRole, values: dict, previous: dict) -> None:
    disallowed = STUDENT_FIELDS if role == UserRole.instructor else INSTRUCTOR_FIELDS
    if role == UserRole.admin or any(values.get(key) is not None for key in disallowed):
        raise HTTPException(422, "Các trường đào tạo không phù hợp với vai trò tài khoản.")
    ids = {value for value in values.values() if value is not None}
    items = {item.id: item for item in (await db.scalars(
        select(AcademicCatalogItem).where(AcademicCatalogItem.id.in_(ids))
        .order_by(AcademicCatalogItem.id).with_for_update(read=True))).all()}
    for key, item_id in values.items():
        if item_id is None:
            continue
        item = items.get(item_id)
        kind = PROFILE_KINDS[key]
        parent = PARENT_KIND.get(kind)
        if (not item or item.kind != kind or (not item.active and item_id != previous.get(key))
                or (parent and item.parent_id != values.get(f"{parent}_id"))):
            raise HTTPException(422, "Trường, khoa, bộ môn, ngành hoặc danh mục đã chọn không hợp lệ.")


async def populate_profile(db: AsyncSession, user: User) -> dict:
    profile = await db.get(AcademicProfile, user.id)
    picks = academic_values(profile, user.role)
    topics = (await db.scalars(select(AcademicProfileTopic.topic_id).where(
        AcademicProfileTopic.user_id == user.id).order_by(AcademicProfileTopic.topic_id))).all() if profile else []
    ids = set(topics) | {value for value in picks.values() if value is not None}
    labels = (await db.scalars(select(AcademicCatalogItem).where(AcademicCatalogItem.id.in_(ids)))).all() if ids else []
    request = await db.scalar(select(ProfileChangeRequest).where(ProfileChangeRequest.user_id == user.id)
                              .order_by(ProfileChangeRequest.id.desc()).limit(1)) if user.role != UserRole.admin else None
    return {"academic": picks, "specialization_ids": list(topics), "catalog_items": [catalog_item(item) for item in labels],
            "institutional_code": profile.institutional_code if profile else None,
            "verified_at": profile.verified_at if profile else None, "is_public": bool(profile and profile.is_public),
            "latest_request": {"status": request.status, "note": request.review_note} if request else None}


async def update_academic_profile(
    db: AsyncSession, user: User, fields: AcademicFields | None, topics: list[int] | None, is_public: bool | None,
) -> None:
    if fields is None and topics is None and is_public is None:
        return
    if user.role == UserRole.admin or (user.role != UserRole.instructor and is_public is not None):
        raise HTTPException(422, "Các trường đào tạo không phù hợp với vai trò tài khoản.")
    profile = await db.get(AcademicProfile, user.id)
    if fields is not None:
        previous = academic_values(profile, user.role)
        proposed = {**previous, **fields.model_dump(exclude_unset=True)}
        if proposed != previous:
            pending = await db.scalar(select(ProfileChangeRequest.id).where(
                ProfileChangeRequest.user_id == user.id, ProfileChangeRequest.status == "pending"))
            if (profile and profile.verified_at) or pending:
                raise HTTPException(409, "Thông tin đào tạo đang được xác minh hoặc đã được khóa. Hãy dùng yêu cầu cập nhật.")
        await verify_academic_fields(db, user.role, proposed, previous)
    if profile is None:
        profile = AcademicProfile(user_id=user.id)
        db.add(profile)
        await db.flush()
    if fields is not None:
        excluded = STUDENT_FIELDS if user.role == UserRole.instructor else INSTRUCTOR_FIELDS
        for key, value in fields.model_dump(exclude_unset=True).items():
            if key not in excluded:
                setattr(profile, key, value)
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


@router.post("/auth/profile-change-requests", status_code=201)
async def request_profile_change(payload: ProfileProposal, user: User = Depends(get_current_active_user),
                                 db: AsyncSession = Depends(get_db)):
    await db.refresh(user, with_for_update=True)
    profile = await db.get(AcademicProfile, user.id)
    previous = academic_values(profile, user.role)
    proposed = {**previous, **payload.academic.model_dump(exclude_unset=True)}
    if proposed["organization_id"] is None:
        raise HTTPException(422, "Chọn trường hoặc tổ chức đào tạo trước khi gửi yêu cầu.")
    await verify_academic_fields(db, user.role, proposed, previous)
    if await db.scalar(select(ProfileChangeRequest.id).where(ProfileChangeRequest.user_id == user.id,
                                                             ProfileChangeRequest.status == "pending")):
        raise HTTPException(409, "Bạn đã có một yêu cầu đang chờ duyệt.")
    entry = ProfileChangeRequest(user_id=user.id, proposed=proposed, reason=payload.reason)
    db.add(entry)
    await db.flush()
    return {"id": entry.id, "status": entry.status}


@router.get("/admin/profile-change-requests")
async def list_profile_requests(
    before: int | None = Query(None, gt=0), state: Literal["pending", "approved", "rejected"] = "pending",
    admin: User = Depends(require_admin), db: AsyncSession = Depends(get_db),
):
    stmt = (select(ProfileChangeRequest, User.name, User.role, AcademicProfile.institutional_code)
            .join(User, User.id == ProfileChangeRequest.user_id)
            .outerjoin(AcademicProfile, AcademicProfile.user_id == User.id)
            .where(ProfileChangeRequest.status == state))
    if before:
        stmt = stmt.where(ProfileChangeRequest.id < before)
    rows = (await db.execute(stmt.order_by(ProfileChangeRequest.id.desc()).limit(21))).all()
    ids = {value for entry, *_ in rows[:20] for value in entry.proposed.values() if value is not None}
    labels = {item.id: item.name for item in (await db.scalars(
        select(AcademicCatalogItem).where(AcademicCatalogItem.id.in_(ids)))).all()}
    return {"data": [{"id": entry.id, "name": name, "role": role, "reason": entry.reason,
                       "proposed": {key: labels.get(value) for key, value in entry.proposed.items()},
                       "note": entry.review_note, "created_at": entry.created_at, "institutional_code": code}
                      for entry, name, role, code in rows[:20]],
            "nextBefore": rows[19][0].id if len(rows) > 20 else None}


@router.patch("/admin/profile-change-requests/{request_id}")
async def review_profile_request(request_id: int, payload: ReviewDecision, admin: User = Depends(require_admin),
                                 db: AsyncSession = Depends(get_db)):
    user_id = await db.scalar(select(ProfileChangeRequest.user_id).where(ProfileChangeRequest.id == request_id))
    user = await db.get(User, user_id, with_for_update=True) if user_id is not None else None
    entry = await db.get(ProfileChangeRequest, request_id, with_for_update=True) if user else None
    if not entry:
        raise HTTPException(404, "Không tìm thấy yêu cầu.")
    if entry.status != "pending":
        raise HTTPException(409, "Yêu cầu đã được xử lý.")
    if payload.decision == "rejected" and not payload.note:
        raise HTTPException(422, "Nhập lý do từ chối.")
    now = datetime.now(timezone.utc)
    if payload.decision == "approved":
        if not user or not user.is_active:
            raise HTTPException(409, "Tài khoản đã ngừng hoạt động.")
        profile = await db.get(AcademicProfile, user.id)
        await verify_academic_fields(db, user.role, entry.proposed, academic_values(profile, user.role))
        if profile is None:
            profile = AcademicProfile(user_id=user.id)
            db.add(profile)
        excluded = STUDENT_FIELDS if user.role == UserRole.instructor else INSTRUCTOR_FIELDS
        for key, value in entry.proposed.items():
            if key not in excluded:
                setattr(profile, key, value)
        if "institutional_code" in payload.model_fields_set:
            profile.institutional_code = payload.institutional_code
        profile.verified_at = now
    entry.status = payload.decision
    entry.reviewer_id = admin.id
    entry.review_note = payload.note or None
    entry.reviewed_at = now
    record_change(db, admin.id, f"profile_change.{entry.status}", "profile_change_request", entry.id)
    title = "Yêu cầu cập nhật hồ sơ đã được duyệt" if entry.status == "approved" else "Yêu cầu cập nhật hồ sơ bị từ chối"
    notify(db, entry.user_id, title, "/account/profile")
    return {"status": entry.status}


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
