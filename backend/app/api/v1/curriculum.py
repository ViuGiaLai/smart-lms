from datetime import datetime, timezone
from typing import Annotated, Literal

from app.services.search_text import matches_text

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime, BaseModel, EmailStr, Field, StringConstraints
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.notifications import notify
from app.core.database import get_db
from app.core.security import require_instructor
from app.models.course import Course, CourseStatus
from app.models.course_section import CourseSection
from app.models.quiz import Quiz
from app.models.teaching import ClassGradePolicy
from app.models.lesson import Lesson
from app.services.lesson_order import ordered_lessons
from app.models.outcomes import Certificate, EnrollmentRequest
from app.models.user import User, UserRole
from app.services.audit_service import record_change
from app.services.completion import check_admission
from app.services.enrollment_service import ensure_enrollment

router = APIRouter(prefix="/courses/{course_id}/curriculum", tags=["Curriculum"])
SectionTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]


class SectionInput(BaseModel):
    title: SectionTitle


class SectionPlacement(BaseModel):
    sectionId: int | None
    lessonIds: list[int] = Field(max_length=10000)


class CurriculumOrder(BaseModel):
    sections: list[SectionPlacement] = Field(max_length=1000)


class InviteStudent(BaseModel):
    email: EmailStr


async def curriculum_sections(db: AsyncSession, course_id: int) -> list[CourseSection]:
    rows = await db.scalars(select(CourseSection).where(CourseSection.course_id == course_id)
                            .order_by(CourseSection.order_index, CourseSection.id))
    return list(rows)


async def require_editor(db: AsyncSession, user: User, course_id: int) -> Course:
    course = await db.get(Course, course_id, with_for_update=True)
    if not course:
        raise HTTPException(404, "Không tìm thấy khóa học.")
    if user.role != UserRole.admin and course.instructor_id != user.id:
        raise HTTPException(403, "Bạn không có quyền sửa giáo trình này.")
    if course.status == CourseStatus.in_review:
        raise HTTPException(409, "Hãy rút yêu cầu duyệt trước khi chỉnh sửa giáo trình.")
    return course


@router.post("/enrollments")
async def enroll_internal_student(course_id: int, payload: InviteStudent,
                                  user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    course = await require_editor(db, user, course_id)
    if not course.is_internal or course.status != CourseStatus.published:
        raise HTTPException(409, "Chỉ có thể ghi danh vào khóa nội bộ đã xuất bản.")
    student = await db.scalar(select(User).where(
        func.lower(User.email) == payload.email.lower(), User.role == UserRole.student, User.is_active.is_(True),
    ).order_by(User.id).limit(1))
    if not student:
        raise HTTPException(404, "Không tìm thấy tài khoản học viên đang hoạt động.")
    enrollment = await ensure_enrollment(db, student.id, course_id)
    record_change(db, user.id, "course.enroll", "course", course_id, studentId=student.id)
    return {"enrollmentId": enrollment.id}


@router.post("/sections", status_code=201)
async def add_section(course_id: int, payload: SectionInput, user: User = Depends(require_instructor),
                      db: AsyncSession = Depends(get_db)):
    await require_editor(db, user, course_id)
    sections = await curriculum_sections(db, course_id)
    section = CourseSection(course_id=course_id, title=payload.title,
                            order_index=sections[-1].order_index + 1 if sections else 1)
    db.add(section)
    await db.flush()
    return {"id": section.id, "title": section.title}


@router.put("/sections/{section_id}")
async def rename_section(course_id: int, section_id: int, payload: SectionInput,
                         user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    await require_editor(db, user, course_id)
    section = await db.get(CourseSection, section_id)
    if not section or section.course_id != course_id:
        raise HTTPException(404, "Không tìm thấy chương.")
    section.title = payload.title
    return {"id": section.id, "title": section.title}


@router.delete("/sections/{section_id}")
async def remove_section(course_id: int, section_id: int, user: User = Depends(require_instructor),
                         db: AsyncSession = Depends(get_db)):
    await require_editor(db, user, course_id)
    section = await db.get(CourseSection, section_id)
    if not section or section.course_id != course_id:
        raise HTTPException(404, "Không tìm thấy chương.")
    lessons = list(await db.scalars(select(Lesson).where(Lesson.course_id == course_id)
                                    .order_by(Lesson.order_index, Lesson.id)))
    for position, lesson in enumerate(sorted(lessons, key=lambda item: item.section_id == section.id), start=1):
        lesson.order_index = position
        if lesson.section_id == section.id:
            lesson.section_id = None
    await db.delete(section)
    return {"id": section_id}


@router.put("/order")
async def save_order(course_id: int, payload: CurriculumOrder, user: User = Depends(require_instructor),
                     db: AsyncSession = Depends(get_db)):
    await require_editor(db, user, course_id)
    sections = {section.id: section for section in await curriculum_sections(db, course_id)}
    lessons = {lesson.id: lesson for lesson in await db.scalars(select(Lesson).where(Lesson.course_id == course_id))}
    section_ids = [entry.sectionId for entry in payload.sections]
    lesson_ids = [lesson_id for entry in payload.sections for lesson_id in entry.lessonIds]
    if len(section_ids) != len(set(section_ids)) or set(section_ids) != {*sections, None}:
        raise HTTPException(409, "Danh sách chương đã thay đổi. Hãy tải lại giáo trình.")
    if len(lesson_ids) != len(set(lesson_ids)) or set(lesson_ids) != set(lessons):
        raise HTTPException(409, "Danh sách bài học đã thay đổi. Hãy tải lại giáo trình.")
    lesson_index = 1
    for index, entry in enumerate(sorted(payload.sections, key=lambda entry: entry.sectionId is None), start=1):
        if entry.sectionId is not None:
            sections[entry.sectionId].order_index = index
        for lesson_id in entry.lessonIds:
            lesson = lessons[lesson_id]
            lesson.section_id = entry.sectionId
            lesson.order_index = lesson_index
            lesson_index += 1
    return {"saved": True}


class CourseRules(BaseModel):
    minimum_grade: int = Field(ge=0, le=10)
    certificate_enabled: bool
    required_lessons: list[int]
    optional_quizzes: list[int] | None = None
    enrollment_limit: int | None = Field(None, ge=1)
    enrollment_deadline: AwareDatetime | None = None
    approval_required: bool = False
    prerequisite_id: int | None = Field(None, gt=0)


async def check_manager(db, user, course_id):
    course = await db.get(Course, course_id)
    if not course or (user.role != UserRole.admin and course.instructor_id != user.id):
        raise HTTPException(404, "Không tìm thấy khóa học.")
    return course


def pending_for(course_id):
    return (select(User.id, User.name, EnrollmentRequest.requested_at)
            .join(EnrollmentRequest, User.id == EnrollmentRequest.user_id)
            .where(EnrollmentRequest.course_id == course_id, EnrollmentRequest.state == "pending"))


async def records_page(db, course_id, kind, q, offset, size):
    if kind == "admissions":
        query = pending_for(course_id).order_by(EnrollmentRequest.requested_at, User.id)
        if q:
            query = query.where(matches_text(User.name, q))
        rows = (await db.execute(query.offset(offset).limit(size + 1))).all()
        items = [{"id": x.id, "name": x.name, "requestedAt": x.requested_at} for x in rows[:size]]
    else:
        query = (select(Certificate, User.name).join(User, Certificate.user_id == User.id)
                 .where(Certificate.course_id == course_id).order_by(Certificate.id.desc()))
        if q:
            query = query.where(matches_text(User.name, q) | Certificate.code.icontains(q, autoescape=True))
        rows = (await db.execute(query.offset(offset).limit(size + 1))).all()
        items = [{"id": x.id, "name": name, "code": x.code, "issued": x.issued_at,
                  "revoked": x.revoked_at, "reason": x.reason} for x, name in rows[:size]]
    return {"data": items, "nextOffset": offset + size if len(rows) > size else None}


@router.get("/records")
async def records(course_id: int, kind: Literal["admissions", "certificates"], q: str = Query("", max_length=100),
                  offset: int = Query(0, ge=0), user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db)):
    await check_manager(db, user, course_id)
    return await records_page(db, course_id, kind, q.strip(), offset, 15)


@router.get("/rules")
async def rules(course_id: int, user: User = Depends(require_instructor), db: AsyncSession = Depends(get_db),
                summary: bool = False):
    course = await check_manager(db, user, course_id)
    lessons = (await db.execute(ordered_lessons(course_id, Lesson.id, Lesson.title, Lesson.is_required))).all()
    quizzes = (await db.execute(select(Quiz.id, Quiz.title, Quiz.is_required, Quiz.lesson_id)
                               .where(Quiz.course_id == course_id).order_by(Quiz.id))).all()
    result = {"quizzes": [{"id": q.id, "title": q.title, "lessonId": q.lesson_id} for q in quizzes],
              "rules": {**{key: getattr(course, key) for key in CourseRules.model_fields
                           if key not in {"required_lessons", "optional_quizzes"}},
                        "optional_quizzes": [q.id for q in quizzes if not q.is_required],
                        "required_lessons": [x.id for x in lessons if x.is_required]},
              "lessons": [{"id": x.id, "title": x.title} for x in lessons],
              "pendingCount": await db.scalar(pending_for(course_id).with_only_columns(func.count(User.id)))}
    if not summary:
        result["requests"] = (await records_page(db, course_id, "admissions", "", 0, 50))["data"]
        result["certificates"] = (await records_page(db, course_id, "certificates", "", 0, 100))["data"]
    return result


@router.put("/rules")
async def save_rules(course_id: int, payload: CourseRules, user: User = Depends(require_instructor),
                     db: AsyncSession = Depends(get_db)):
    from sqlalchemy import text
    await db.execute(text("SELECT pg_advisory_xact_lock(61730438)"))
    course = await require_editor(db, user, course_id)
    if payload.approval_required and (course.price or course.is_internal):
        raise HTTPException(422, "Duyệt yêu cầu chỉ áp dụng cho khóa công khai cho phép cấu hình.")
    seen = {course_id}
    parent = payload.prerequisite_id
    while parent:
        if parent in seen:
            raise HTTPException(422, "Các khóa tiên quyết không thể phụ thuộc vòng vào nhau.")
        seen.add(parent)
        item = await db.get(Course, parent)
        if not item or item.status != CourseStatus.published or item.is_internal:
            raise HTTPException(422, "Chọn khóa tiên quyết công khai đã xuất bản.")
        parent = item.prerequisite_id
    lessons = list(await db.scalars(select(Lesson).where(Lesson.course_id == course_id)))
    required = set(payload.required_lessons)
    if (lessons and not required) or not required.issubset({lesson.id for lesson in lessons}):
        raise HTTPException(422, "Chọn ít nhất một bài bắt buộc thuộc khóa này.")
    if payload.optional_quizzes is not None:
        quizzes = list(await db.scalars(select(Quiz).where(Quiz.course_id == course_id)
                                       .order_by(Quiz.id).with_for_update()))
        optional = set(payload.optional_quizzes)
        if not optional.issubset({q.id for q in quizzes}):
            raise HTTPException(422, "Đề tự luyện phải thuộc khóa học đang chỉnh sửa.")
        if optional and await db.scalar(select(ClassGradePolicy.class_id).where(
            ClassGradePolicy.midterm_quiz_id.in_(optional) | ClassGradePolicy.final_quiz_id.in_(optional)
        ).limit(1)):
            raise HTTPException(409, "Đề giữa kỳ hoặc cuối kỳ đang dùng trong bảng điểm lớp phải là đề bắt buộc.")
        for quiz in quizzes:
            quiz.is_required = quiz.id not in optional
    for lesson in lessons:
        lesson.is_required = lesson.id in required
    for key, value in payload.model_dump(exclude={"required_lessons", "optional_quizzes"}).items():
        setattr(course, key, value)
    record_change(db, user.id, "course.rules", "course", course_id, rules=payload.model_dump(mode="json"))
    return {"saved": True}


class Decision(BaseModel):
    approve: bool
    requestedAt: AwareDatetime | None = None


@router.post("/requests/{student_id}")
async def decide(course_id: int, student_id: int, payload: Decision, user: User = Depends(require_instructor),
                 db: AsyncSession = Depends(get_db)):
    course = await require_editor(db, user, course_id)
    request = await db.get(EnrollmentRequest, (course_id, student_id), with_for_update=True)
    if not request or request.state != "pending":
        raise HTTPException(409, "Yêu cầu không còn chờ duyệt.")
    if payload.requestedAt and request.requested_at != payload.requestedAt:
        raise HTTPException(409, "Học viên đã gửi yêu cầu mới. Tải lại trước khi duyệt.")
    if payload.approve:
        student = await db.get(User, student_id)
        if not student or not student.is_active or student.role != UserRole.student:
            raise HTTPException(409, "Tài khoản học viên không còn hoạt động hoặc đã đổi vai trò.")
        if course.is_internal or course.status != CourseStatus.published:
            raise HTTPException(409, "Khóa học không còn mở ghi danh.")
        await ensure_enrollment(db, student_id, course_id)
    request.state = "approved" if payload.approve else "rejected"
    request.reviewed_at = datetime.now(timezone.utc)
    request.reviewer_id = user.id
    notify(db, student_id, ("Đã duyệt ghi danh " if payload.approve else "Đã từ chối ghi danh ") + course.title,
           f"/courses/{course_id}")
    record_change(db, user.id, "course.admission", "course", course_id, studentId=student_id, state=request.state)
    return {"state": request.state}


class Revoke(BaseModel):
    reason: str = Field(min_length=3, max_length=500, pattern=r"\S.{1,}\S")


@router.post("/certificates/{entry_id}/revoke")
async def revoke(course_id: int, entry_id: int, payload: Revoke, user: User = Depends(require_instructor),
                 db: AsyncSession = Depends(get_db)):
    await require_editor(db, user, course_id)
    entry = await db.get(Certificate, entry_id, with_for_update=True)
    if not entry or entry.course_id != course_id or entry.revoked_at:
        raise HTTPException(409, "Không tìm thấy chứng nhận còn hiệu lực.")
    entry.revoked_at = datetime.now(timezone.utc)
    entry.reason = payload.reason.strip()
    record_change(db, user.id, "certificate.revoke", "certificate", entry.id, reason=entry.reason)
    notify(db, entry.user_id, "Chứng nhận đã bị thu hồi. " + entry.reason, f"/certificates/{course_id}")
    return {"revoked": True}
