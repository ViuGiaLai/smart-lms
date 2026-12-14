from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from secrets import token_hex, token_urlsafe

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.curriculum import require_editor
from app.core.database import get_db
from app.core.config import settings
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import get_current_active_user, require_instructor
from app.models.academic import AcademicCatalogItem, AcademicProfile
from app.models.course import Course, CourseStatus
from app.models.enrollment import Enrollment
from app.models.teaching import ClassMeeting, ClassMembership, CourseClass
from app.models.user import User, UserRole
from app.services.audit_service import record_change
from app.services.enrollment_service import ensure_enrollment

router = APIRouter(prefix="/classes", tags=["Course classes"])
join_limiter = SlidingWindowRateLimiter(lambda: settings.LOGIN_RATE_LIMIT_PER_MINUTE)


class ClassDates(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    semester_id: int = Field(gt=0)
    name: str = Field(min_length=2, max_length=180)
    starts_on: date
    ends_on: date
    is_open: bool = True

    @model_validator(mode="after")
    def validate_dates(self):
        if self.starts_on > self.ends_on:
            raise ValueError("Ngày kết thúc phải từ ngày bắt đầu trở đi.")
        return self


class ClassCreate(ClassDates):
    course_id: int = Field(gt=0)


class ClassJoin(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    invite: str = Field(min_length=15, max_length=64)


def invite_digest(invite: str) -> str:
    return sha256(invite.encode()).hexdigest()


def class_data(row: CourseClass, title: str | None = None, semester: str | None = None) -> dict:
    return {"id": row.id, "course_id": row.course_id, "course_title": title, "semester_id": row.semester_id,
            "semester_name": semester, "name": row.name, "code": row.code, "starts_on": row.starts_on,
            "ends_on": row.ends_on, "is_open": row.is_open}


async def validate_semester(db: AsyncSession, semester_id: int, start: date, end: date, keep: int | None = None) -> None:
    item = await db.get(AcademicCatalogItem, semester_id, with_for_update={"read": True})
    if not item or item.kind != "semester" or (not item.active and item.id != keep):
        raise HTTPException(422, "Chọn một học kỳ đang hoạt động.")
    if item.starts_on and (start < item.starts_on or end > item.ends_on):
        raise HTTPException(422, "Ngày học của lớp phải nằm trong học kỳ đã chọn.")


def visible_classes(user: User):
    instructor = User.__table__.alias("class_instructor")
    stmt = (select(CourseClass, Course.title, AcademicCatalogItem.name, instructor.c.name, AcademicCatalogItem.parent_id, Course.status)
            .join(Course, Course.id == CourseClass.course_id)
            .join(instructor, instructor.c.id == Course.instructor_id)
            .join(AcademicCatalogItem, AcademicCatalogItem.id == CourseClass.semester_id))
    if user.role == UserRole.student:
        stmt = stmt.join(ClassMembership, ClassMembership.class_id == CourseClass.id).join(
            Enrollment, Enrollment.id == ClassMembership.enrollment_id
        ).where(Enrollment.user_id == user.id)
    elif user.role == UserRole.instructor:
        stmt = stmt.where(Course.instructor_id == user.id)
    return stmt


@router.get("")
async def list_classes(before: int | None = Query(None, gt=0), db: AsyncSession = Depends(get_db),
                       user: User = Depends(get_current_active_user)):
    stmt = visible_classes(user)
    if before:
        stmt = stmt.where(CourseClass.id < before)
    rows = (await db.execute(stmt.order_by(CourseClass.id.desc()).limit(21))).all()
    return {"data": [{**class_data(row, title, semester), "instructor_name": teacher, "academic_year_id": year}
                     for row, title, semester, teacher, year, status in rows[:20]],
            "nextBefore": rows[19][0].id if len(rows) > 20 else None}


@router.get("/{class_id}")
async def class_detail(class_id: int, db: AsyncSession = Depends(get_db),
                       user: User = Depends(get_current_active_user)):
    result = (await db.execute(visible_classes(user).where(CourseClass.id == class_id))).one_or_none()
    if result is None:
        raise HTTPException(404, "Lớp học không có trong danh sách của bạn.")
    row, title, semester, teacher, year, status = result
    members = await db.scalar(select(func.count()).select_from(ClassMembership)
                              .where(ClassMembership.class_id == row.id))
    today = datetime.now(timezone(timedelta(hours=7))).date()
    return {"data": {**class_data(row, title, semester), "instructor_name": teacher,
                     "member_count": members, "course_published": status == CourseStatus.published,
                     "phase": "upcoming" if today < row.starts_on else "ended" if today > row.ends_on else "active"}}


@router.post("", status_code=201)
async def create_class(payload: ClassCreate, db: AsyncSession = Depends(get_db),
                       user: User = Depends(require_instructor)):
    await require_editor(db, user, payload.course_id)
    await validate_semester(db, payload.semester_id, payload.starts_on, payload.ends_on)
    invite = token_urlsafe(15)
    row = CourseClass(**payload.model_dump(), code=f"LOP-{token_hex(7).upper()}", invite_hash=invite_digest(invite))
    db.add(row)
    await db.flush()
    record_change(db, user.id, "class.create", "course_class", row.id, courseId=row.course_id)
    return {"data": class_data(row), "invite": invite}


async def class_for_editor(db: AsyncSession, user: User, class_id: int) -> CourseClass:
    row = await db.get(CourseClass, class_id, with_for_update=True)
    if row is None:
        raise HTTPException(404, "Không tìm thấy lớp học.")
    await require_editor(db, user, row.course_id)
    return row


@router.patch("/{class_id}")
async def update_class(class_id: int, payload: ClassDates, db: AsyncSession = Depends(get_db),
                       user: User = Depends(require_instructor)):
    row = await class_for_editor(db, user, class_id)
    await validate_semester(db, payload.semester_id, payload.starts_on, payload.ends_on, row.semester_id)
    zone = timezone(timedelta(hours=7))
    lower = datetime.combine(payload.starts_on, datetime.min.time(), zone)
    upper = datetime.combine(payload.ends_on + timedelta(days=1), datetime.min.time(), zone)
    conflicts = select(ClassMeeting.id).where(ClassMeeting.class_id == class_id,
        (ClassMeeting.starts_at < lower) | (ClassMeeting.ends_at >= upper)).limit(1)
    if await db.scalar(conflicts):
        raise HTTPException(409, "Điều chỉnh các buổi học nằm ngoài khoảng ngày mới trước khi lưu lớp.")
    for field, value in payload.model_dump().items():
        setattr(row, field, value)
    record_change(db, user.id, "class.update", "course_class", row.id)
    return {"data": class_data(row)}


@router.post("/{class_id}/rotate-invite")
async def rotate_invite(class_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(require_instructor)):
    row = await class_for_editor(db, user, class_id)
    invite = token_urlsafe(15)
    row.invite_hash = invite_digest(invite)
    record_change(db, user.id, "class.rotate_invite", "course_class", row.id)
    return {"invite": invite}


@router.post("/join", dependencies=[Depends(join_limiter)])
async def join_class(payload: ClassJoin, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    if user.role != UserRole.student:
        raise HTTPException(403, "Chỉ học viên có thể tham gia lớp.")
    row = await db.scalar(select(CourseClass).where(CourseClass.invite_hash == invite_digest(payload.invite)).with_for_update())
    if row is None:
        raise HTTPException(404, "Mã tham gia lớp không hợp lệ.")
    course = await db.get(Course, row.course_id, with_for_update=True)
    if not course:
        raise HTTPException(404, "Không tìm thấy khóa học.")
    enrollment = await db.scalar(select(Enrollment).where(Enrollment.course_id == course.id, Enrollment.user_id == user.id))
    if enrollment and await db.get(ClassMembership, (row.id, enrollment.id)):
        return {"data": class_data(row, course.title)}
    today = datetime.now(timezone(timedelta(hours=7))).date()
    if not row.is_open or row.ends_on < today or course.status != CourseStatus.published:
        raise HTTPException(409, "Lớp chưa nhận hoặc đã ngừng nhận học viên.")
    if enrollment is None:
        if course.price and course.price > 0 and not course.is_internal:
            raise HTTPException(409, "Bạn cần ghi danh vào khóa học trước khi tham gia lớp.")
        enrollment = await ensure_enrollment(db, user.id, course.id)
    db.add(ClassMembership(class_id=row.id, enrollment_id=enrollment.id))
    return {"data": class_data(row, course.title)}


@router.get("/{class_id}/students")
async def class_students(class_id: int, before: int | None = Query(None, gt=0),
                         db: AsyncSession = Depends(get_db), user: User = Depends(require_instructor)):
    row = await db.get(CourseClass, class_id)
    course = await db.get(Course, row.course_id) if row else None
    if not course:
        raise HTTPException(404, "Không tìm thấy lớp học.")
    if user.role != UserRole.admin and course.instructor_id != user.id:
        raise HTTPException(403, "Bạn không có quyền quản lý lớp này.")
    stmt = (select(Enrollment.id, User.name, User.avatar_url, ClassMembership.joined_at, AcademicProfile.institutional_code)
            .select_from(ClassMembership)
            .join(Enrollment, Enrollment.id == ClassMembership.enrollment_id)
            .join(User, User.id == Enrollment.user_id)
            .outerjoin(AcademicProfile, AcademicProfile.user_id == User.id)
            .where(ClassMembership.class_id == row.id))
    if before:
        stmt = stmt.where(Enrollment.id < before)
    rows = (await db.execute(stmt.order_by(Enrollment.id.desc()).limit(21))).all()
    return {"data": [{"id": enrollment_id, "name": name, "avatarUrl": avatar, "joined_at": joined,
                      "institutional_code": student_code} for enrollment_id, name, avatar, joined, student_code in rows[:20]],
            "nextBefore": rows[19][0] if len(rows) > 20 else None}

class MeetingInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=2, max_length=180)
    starts_at: AwareDatetime
    ends_at: AwareDatetime


@router.get("/{class_id}/meetings")
async def meetings(class_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    if not (await db.execute(visible_classes(user).where(CourseClass.id == class_id))).first():
        raise HTTPException(404, "Không tìm thấy lớp học.")
    rows = await db.scalars(select(ClassMeeting).where(ClassMeeting.class_id == class_id).order_by(ClassMeeting.starts_at))
    return {"data": [{"id": row.id, "title": row.title, "starts_at": row.starts_at, "ends_at": row.ends_at} for row in rows]}


@router.post("/{class_id}/meetings", status_code=201)
async def add_meeting(class_id: int, payload: MeetingInput, db: AsyncSession = Depends(get_db), user: User = Depends(require_instructor)):
    row = await class_for_editor(db, user, class_id)
    zone = timezone(timedelta(hours=7))
    if not (row.starts_on <= payload.starts_at.astimezone(zone).date()
            <= payload.ends_at.astimezone(zone).date() <= row.ends_on) or payload.starts_at >= payload.ends_at:
        raise HTTPException(422, "Buổi học phải nằm trong thời gian của lớp và kết thúc sau giờ bắt đầu.")
    overlap = select(ClassMeeting.id).where(ClassMeeting.class_id == class_id,
        ClassMeeting.starts_at < payload.ends_at, ClassMeeting.ends_at > payload.starts_at).limit(1)
    if await db.scalar(overlap):
        raise HTTPException(409, "Lớp đã có buổi học trong khung giờ này.")
    meeting = ClassMeeting(class_id=class_id, **payload.model_dump())
    db.add(meeting)
    await db.flush()
    record_change(db, user.id, "meeting.create", "class_meeting", meeting.id, classId=class_id)
    return {"id": meeting.id}


@router.delete("/{class_id}/meetings/{meeting_id}", status_code=204)
async def cancel_meeting(class_id: int, meeting_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(require_instructor)):
    await class_for_editor(db, user, class_id)
    meeting = await db.get(ClassMeeting, meeting_id)
    if not meeting or meeting.class_id != class_id:
        raise HTTPException(404, "Không tìm thấy buổi học.")
    record_change(db, user.id, "meeting.cancel", "class_meeting", meeting.id, classId=class_id, title=meeting.title)
    await db.delete(meeting)
