from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from secrets import token_hex, token_urlsafe

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import aliased
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.curriculum import require_editor
from app.core.database import get_db
from app.core.config import settings
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import get_current_active_user, require_instructor
from app.models.academic import AcademicCatalogItem, AcademicProfile
from app.models.course import Course, CourseStatus
from app.models.enrollment import Enrollment
from app.models.outcomes import Attendance
from app.api.v1.notifications import notify
from app.models.teaching import ClassMeeting, ClassMembership, CourseClass
from app.models.user import User, UserRole
from app.services.search_text import matches_text
from app.services.audit_service import record_change
from app.services.enrollment_service import ensure_enrollment

router = APIRouter(prefix="/classes", tags=["Course classes"])
join_limiter = SlidingWindowRateLimiter(lambda: settings.LOGIN_RATE_LIMIT_PER_MINUTE)


class ClassDates(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    semester_id: int | None = Field(default=None, gt=0)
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
            "ends_on": row.ends_on, "is_open": row.is_open, "facilitator_id": row.facilitator_id}


async def resolve_term(db: AsyncSession, payload: ClassDates, keep: int | None = None) -> None:
    # Historical classes have a required FK. Classes with independent dates share
    # a reserved, unbounded term, created only when the first such class is saved.
    if "semester_id" not in payload.model_fields_set and keep is not None:
        payload.semester_id = keep
    if payload.semester_id is None:
        from sqlalchemy.dialects.postgresql import insert
        code = "lms-flexible"
        lookup = select(AcademicCatalogItem.id).where(
            AcademicCatalogItem.kind == "semester", AcademicCatalogItem.parent_id.is_(None),
            func.lower(AcademicCatalogItem.code) == code)
        payload.semester_id = await db.scalar(lookup)
        if payload.semester_id is None:
            await db.execute(insert(AcademicCatalogItem).values(kind="semester", code=code,
                name="Theo lịch lớp", active=True).on_conflict_do_nothing())
            payload.semester_id = await db.scalar(lookup)
    semester_id, start, end = payload.semester_id, payload.starts_on, payload.ends_on
    item = await db.get(AcademicCatalogItem, semester_id, with_for_update={"read": True})
    if not item or item.kind != "semester" or (not item.active and item.id != keep):
        raise HTTPException(422, "Chọn một học kỳ đang hoạt động.")
    if item.starts_on and (start < item.starts_on or end > item.ends_on):
        raise HTTPException(422, "Ngày học của lớp phải nằm trong học kỳ đã chọn.")


def visible_classes(user: User):
    instructor = User.__table__.alias("class_instructor")
    stmt = (select(CourseClass, Course.title, AcademicCatalogItem.name, instructor.c.name, AcademicCatalogItem.parent_id, Course.status, Course.instructor_id)
            .join(Course, Course.id == CourseClass.course_id)
            .join(instructor, instructor.c.id == func.coalesce(CourseClass.facilitator_id, Course.instructor_id))
            .join(AcademicCatalogItem, AcademicCatalogItem.id == CourseClass.semester_id))
    if user.role == UserRole.student:
        stmt = stmt.join(ClassMembership, ClassMembership.class_id == CourseClass.id).join(
            Enrollment, Enrollment.id == ClassMembership.enrollment_id
        ).where(Enrollment.user_id == user.id)
    elif user.role == UserRole.instructor:
        stmt = stmt.where((Course.instructor_id == user.id) | (CourseClass.facilitator_id == user.id))
    return stmt


@router.get("")
async def list_classes(before: int | None = Query(None, gt=0), db: AsyncSession = Depends(get_db),
                       user: User = Depends(get_current_active_user)):
    stmt = visible_classes(user)
    if before:
        stmt = stmt.where(CourseClass.id < before)
    rows = (await db.execute(stmt.order_by(CourseClass.id.desc()).limit(21))).all()
    return {"data": [{**class_data(row, title, semester), "instructor_name": teacher, "academic_year_id": year, "facilitating": user.role == UserRole.instructor and owner != user.id}
                     for row, title, semester, teacher, year, status, owner in rows[:20]],
            "nextBefore": rows[19][0].id if len(rows) > 20 else None}


@router.get("/{class_id}")
async def class_detail(class_id: int, db: AsyncSession = Depends(get_db),
                       user: User = Depends(get_current_active_user)):
    result = (await db.execute(visible_classes(user).where(CourseClass.id == class_id))).one_or_none()
    if result is None:
        raise HTTPException(404, "Lớp học không có trong danh sách của bạn.")
    row, title, semester, teacher, year, status, owner = result
    members = await db.scalar(select(func.count()).select_from(ClassMembership)
                              .where(ClassMembership.class_id == row.id))
    today = datetime.now(timezone(timedelta(hours=7))).date()
    return {"data": {**class_data(row, title, semester), "instructor_name": teacher,
                     "facilitating": user.role == UserRole.instructor and owner != user.id,
                     "member_count": members, "course_published": status == CourseStatus.published,
                     "phase": "upcoming" if today < row.starts_on else "ended" if today > row.ends_on else "active"}}


@router.post("", status_code=201)
async def create_class(payload: ClassCreate, db: AsyncSession = Depends(get_db),
                       user: User = Depends(require_instructor)):
    await require_editor(db, user, payload.course_id)
    await resolve_term(db, payload)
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
    await resolve_term(db, payload, row.semester_id)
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
        if course.needs_approval:
            raise HTTPException(409, "Cần được duyệt ghi danh vào khóa học trước khi tham gia lớp.")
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
    if user.role != UserRole.admin and course.instructor_id != user.id and row.facilitator_id != user.id:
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

class FacilitatorInput(BaseModel):
    email: str | None = Field(None, max_length=254)


@router.put("/{class_id}/facilitator")
async def assign_facilitator(class_id: int, payload: FacilitatorInput, db: AsyncSession = Depends(get_db),
                             user: User = Depends(require_instructor)):
    row = await class_for_editor(db, user, class_id)
    teacher = None
    if payload.email:
        teacher = await db.scalar(select(User).where(func.lower(User.email) == payload.email.strip().lower(),
                                  User.role == UserRole.instructor, User.is_active.is_(True)))
        if not teacher:
            raise HTTPException(422, "Không tìm thấy giảng viên đang hoạt động với email này.")
    next_id = teacher.id if teacher else None
    if row.facilitator_id == next_id:
        return {"facilitatorId": next_id}
    await check_teacher_schedule(db, row, next_id)
    if teacher:
        notify(db, teacher.id, f"Bạn được phân công phụ trách buổi học lớp {row.name}", f"/classes/{class_id}")
    previous = row.facilitator_id
    if previous:
        notify(db, previous, f"Đã gỡ phân công phụ trách lớp {row.name}", "/classes")
    row.facilitator_id = next_id
    record_change(db, user.id, "class.facilitator", "class", class_id, previous=previous, current=row.facilitator_id)
    return {"facilitatorId": row.facilitator_id}


async def meeting_editor(db, user, class_id):
    row = await db.get(CourseClass, class_id, with_for_update=True)
    if row and row.facilitator_id == user.id and user.role == UserRole.instructor:
        return row
    return await class_for_editor(db, user, class_id)


class MeetingInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=2, max_length=180)
    starts_at: AwareDatetime
    ends_at: AwareDatetime


async def check_teacher_schedule(db, row, facilitator_id, slot: MeetingInput | None = None):
    """Serialize timetable checks even for two different classes of the same instructor."""
    teacher = facilitator_id or await db.scalar(select(Course.instructor_id).where(Course.id == row.course_id))
    await db.scalar(select(User.id).where(User.id == teacher).with_for_update())
    conflict = (select(ClassMeeting.id)
                .join(CourseClass, ClassMeeting.class_id == CourseClass.id)
                .join(Course, Course.id == CourseClass.course_id)
                .where(CourseClass.id != row.id, func.coalesce(CourseClass.facilitator_id, Course.instructor_id) == teacher))
    if slot:
        conflict = conflict.where(ClassMeeting.starts_at < slot.ends_at, ClassMeeting.ends_at > slot.starts_at)
    else:
        # A new facilitator inherits all remaining time slots of the class.
        own = aliased(ClassMeeting)
        conflict = conflict.join(own, (own.class_id == row.id) & (own.ends_at > func.now())
                                 & (own.starts_at < ClassMeeting.ends_at) & (own.ends_at > ClassMeeting.starts_at))
    if await db.scalar(conflict.limit(1)):
        raise HTTPException(409, "Giảng viên phụ trách đã có lịch dạy ở lớp khác trong khung giờ này.")


@router.get("/{class_id}/meetings")
async def meetings(class_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    if not (await db.execute(visible_classes(user).where(CourseClass.id == class_id))).first():
        raise HTTPException(404, "Không tìm thấy lớp học.")
    student = user.role == UserRole.student
    query = (select(ClassMeeting, Attendance.state)
             .outerjoin(Attendance, (Attendance.meeting_id == ClassMeeting.id) & (Attendance.user_id == user.id))
             .where(ClassMeeting.class_id == class_id).order_by(ClassMeeting.starts_at, ClassMeeting.id))
    now = datetime.now(timezone.utc)
    return {"data": [{"id": row.id, "title": row.title, "starts_at": row.starts_at, "ends_at": row.ends_at,
                      "attendance": state if student else None, "canEdit": not student and row.starts_at > now}
                     for row, state in await db.execute(query)]}


async def check_slot(db, row, payload, exclude_id=None):
    zone = timezone(timedelta(hours=7))
    if not (row.starts_on <= payload.starts_at.astimezone(zone).date()
            <= payload.ends_at.astimezone(zone).date() <= row.ends_on) or payload.starts_at >= payload.ends_at:
        raise HTTPException(422, "Buổi học phải nằm trong thời gian của lớp và kết thúc sau giờ bắt đầu.")
    overlap = select(ClassMeeting.id).where(ClassMeeting.class_id == row.id, ClassMeeting.id != exclude_id,
        ClassMeeting.starts_at < payload.ends_at, ClassMeeting.ends_at > payload.starts_at).limit(1)
    if await db.scalar(overlap):
        raise HTTPException(409, "Lớp đã có buổi học trong khung giờ này.")
    await check_teacher_schedule(db, row, row.facilitator_id, payload)


@router.post("/{class_id}/meetings", status_code=201)
async def add_meeting(class_id: int, payload: MeetingInput, db: AsyncSession = Depends(get_db), user: User = Depends(require_instructor)):
    row = await meeting_editor(db, user, class_id)
    await check_slot(db, row, payload)
    zone = timezone(timedelta(hours=7))
    meeting = ClassMeeting(class_id=class_id, **payload.model_dump())
    db.add(meeting)
    await db.flush()
    for uid in await db.scalars(select(Enrollment.user_id).join(ClassMembership).where(ClassMembership.class_id == class_id)):
        notify(db, uid, f"Lịch học mới · {meeting.title} · {meeting.starts_at.astimezone(zone):%d/%m %H:%M}", f"/classes/{class_id}#meeting-{meeting.id}")
    record_change(db, user.id, "meeting.create", "class_meeting", meeting.id, classId=class_id)
    return {"id": meeting.id}


class MeetingChange(MeetingInput):
    expected: MeetingInput


@router.patch("/{class_id}/meetings/{meeting_id}")
async def reschedule(class_id: int, meeting_id: int, payload: MeetingChange,
                     db: AsyncSession = Depends(get_db), user: User = Depends(require_instructor)):
    row = await meeting_editor(db, user, class_id)
    meeting = await db.get(ClassMeeting, meeting_id, with_for_update=True)
    if not meeting or meeting.class_id != class_id:
        raise HTTPException(404, "Không tìm thấy buổi học.")
    previous = MeetingInput.model_validate(meeting, from_attributes=True)
    if previous != payload.expected:
        raise HTTPException(409, "Lịch đã thay đổi. Đóng cửa sổ và tải lại lịch trước khi sửa.")
    now = datetime.now(timezone.utc)
    if min(meeting.starts_at, payload.starts_at) <= now:
        raise HTTPException(409, "Chỉ được đổi lịch buổi học chưa bắt đầu sang thời điểm sắp tới.")
    current = MeetingInput(**payload.model_dump(exclude={"expected"}))
    if current == previous:
        return {"id": meeting_id}
    await check_slot(db, row, current, meeting_id)
    meeting.title, meeting.starts_at, meeting.ends_at = current.title, current.starts_at, current.ends_at
    record_change(db, user.id, "meeting.update", "class_meeting", meeting.id, classId=class_id,
                  previous=previous.model_dump(mode="json"), current=current.model_dump(mode="json"))
    when = current.starts_at.astimezone(timezone(timedelta(hours=7)))
    recipients = set(await db.scalars(class_users(class_id)))
    recipients.add(await db.scalar(select(Course.instructor_id).where(Course.id == row.course_id)))
    if row.facilitator_id:
        recipients.add(row.facilitator_id)
    for uid in recipients - {user.id}:
        notify(db, uid, f"Đổi lịch · {when:%d/%m %H:%M} · {meeting.title}", f"/classes/{class_id}#meeting-{meeting.id}")
    return {"id": meeting_id}


@router.delete("/{class_id}/meetings/{meeting_id}", status_code=204)
async def cancel_meeting(class_id: int, meeting_id: int, db: AsyncSession = Depends(get_db), user: User = Depends(require_instructor)):
    await meeting_editor(db, user, class_id)
    meeting = await db.get(ClassMeeting, meeting_id)
    if not meeting or meeting.class_id != class_id:
        raise HTTPException(404, "Không tìm thấy buổi học.")
    if await db.scalar(select(Attendance.meeting_id).where(Attendance.meeting_id == meeting_id).limit(1)):
        raise HTTPException(409, "Buổi học đã có dữ liệu điểm danh, không thể hủy.")
    record_change(db, user.id, "meeting.cancel", "class_meeting", meeting.id, classId=class_id, title=meeting.title)
    when = meeting.starts_at.astimezone(timezone(timedelta(hours=7)))
    for uid in await db.scalars(class_users(class_id)):
        notify(db, uid, f"Đã hủy buổi học · {meeting.title} · {when:%d/%m %H:%M}", f"/classes/{class_id}#meetings")
    await db.delete(meeting)


class RollCall(BaseModel):
    expected: dict[int, AwareDatetime | None] | None = Field(None, max_length=100)
    states: dict[int, str] = Field(min_length=1, max_length=100)


def class_users(class_id: int):
    return select(Enrollment.user_id).join(ClassMembership).where(ClassMembership.class_id == class_id)


@router.get("/{class_id}/meetings/{meeting_id}/attendance")
async def attendance(class_id: int, meeting_id: int, offset: int = Query(0, ge=0),
                     q: str = Query("", max_length=100), only_missing: bool = False,
                     db: AsyncSession = Depends(get_db), user: User = Depends(get_current_active_user)):
    if not (await db.execute(visible_classes(user).where(CourseClass.id == class_id))).first():
        raise HTTPException(404, "Không tìm thấy lớp học.")
    meeting = await db.get(ClassMeeting, meeting_id)
    if not meeting or meeting.class_id != class_id:
        raise HTTPException(404, "Không tìm thấy buổi học.")
    stmt = select(User.id, User.name, Attendance.state, Attendance.recorded_at).outerjoin(Attendance, (Attendance.user_id == User.id)
        & (Attendance.meeting_id == meeting_id)).where(User.id.in_(class_users(class_id)))
    if user.role == UserRole.student:
        stmt = stmt.where(User.id == user.id)
    counts = {}
    if user.role != UserRole.student:
        roster = stmt.subquery()
        grouped = select(roster.c.state, func.count()).group_by(roster.c.state)
        counts = {state or "missing": n for state, n in await db.execute(grouped)}
        if q.strip():
            stmt = stmt.where(matches_text(User.name, q.strip()))
        if only_missing:
            stmt = stmt.where(Attendance.state.is_(None))
    rows = (await db.execute(stmt.order_by(User.name, User.id).offset(offset).limit(51))).mappings().all()
    return {"data": rows[:50], "more": len(rows) > 50, "title": meeting.title, "counts": counts,
            "editable": user.role != UserRole.student and meeting.starts_at <= datetime.now(timezone.utc)}


@router.put("/{class_id}/meetings/{meeting_id}/attendance")
async def save_attendance(class_id: int, meeting_id: int, payload: RollCall, db: AsyncSession = Depends(get_db),
                          user: User = Depends(require_instructor)):
    from sqlalchemy.dialects.postgresql import insert

    await meeting_editor(db, user, class_id)
    meeting = await db.get(ClassMeeting, meeting_id, with_for_update=True)
    if not meeting or meeting.class_id != class_id:
        raise HTTPException(404, "Không tìm thấy buổi học.")
    if meeting.starts_at > datetime.now(timezone.utc):
        raise HTTPException(409, "Buổi học chưa bắt đầu.")
    members = set(await db.scalars(class_users(class_id).where(Enrollment.user_id.in_(list(payload.states)))))
    if members != payload.states.keys() or not set(payload.states.values()) <= {"present", "late", "absent", "excused"}:
        raise HTTPException(422, "Học viên hoặc trạng thái điểm danh không hợp lệ.")
    if payload.expected is not None:
        versions = dict((await db.execute(select(Attendance.user_id, Attendance.recorded_at).where(
            Attendance.meeting_id == meeting_id, Attendance.user_id.in_(members)))).all())
        if payload.expected != {uid: versions.get(uid) for uid in members}:
            raise HTTPException(409, "Điểm danh đã thay đổi. Hãy tải lại danh sách trước khi lưu.")
    stmt = insert(Attendance).values([dict(meeting_id=meeting_id, user_id=uid, state=state, recorded_by=user.id)
                                      for uid, state in payload.states.items()])
    await db.execute(stmt.on_conflict_do_update(index_elements=[Attendance.meeting_id, Attendance.user_id],
                     set_={"state": stmt.excluded.state, "recorded_by": user.id, "recorded_at": func.now()}))
    record_change(db, user.id, "meeting.attendance", "class_meeting", meeting_id, states=payload.states)
    return {"count": len(payload.states)}
