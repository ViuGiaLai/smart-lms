from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import cache_get_json, cache_set_json
from app.core.database import get_db
from app.models.course import Course, CourseStatus
from app.models.lesson import Lesson
from app.models.user import User, UserRole

router = APIRouter(prefix="/public")


@router.get("/stats")
async def get_public_stats(db: AsyncSession = Depends(get_db)) -> dict:
    """Số liệu thật của nền tảng lấy trực tiếp từ cơ sở dữ liệu (dùng cho trang chủ).     Không trả về bất kỳ con số marketing ước lượng nào — mọi giá trị đều đếm từ DB.
    """
    cache_key = "public:stats"
    cached = await cache_get_json(cache_key)
    if cached is not None:
        return cached

    total_courses = (
        await db.execute(
            select(func.count(Course.id)).where(Course.status == CourseStatus.published, Course.is_internal.is_(False))
        )
    ).scalar() or 0
    total_lessons = (await db.execute(select(func.count(Lesson.id)))).scalar() or 0
    total_students = (
        await db.execute(select(func.count(User.id)).where(User.role == UserRole.student))
    ).scalar() or 0
    total_instructors = (
        await db.execute(select(func.count(User.id)).where(User.role == UserRole.instructor))
    ).scalar() or 0

    payload = {
        "success": True,
        "data": {
            "totalCourses": total_courses,
            "totalLessons": total_lessons,
            "totalStudents": total_students,
            "totalInstructors": total_instructors,
        },
    }
    await cache_set_json(cache_key, payload, ttl=120)
    return payload


@router.get("/certificates/verify/{certificate_code}")
async def verify_certificate(certificate_code: str, db: AsyncSession = Depends(get_db)) -> dict:
    import hmac
    import re
    from fastapi import HTTPException
    from app.api.v1.student import generate_certificate_code
    from app.models.outcomes import Certificate
    from app.services.completion import outcomes

    invalid = HTTPException(404, "Chứng nhận không hợp lệ, đã thu hồi hoặc chưa đủ điều kiện.")
    code = certificate_code.strip().upper()
    entry = await db.scalar(select(Certificate).where(Certificate.code == code))
    if entry:
        course_id, uid = entry.course_id, entry.user_id
    else:
        # Existing signed v1 codes remain verifiable under the same live eligibility rules.
        match = re.fullmatch(r"SLMS-([0-9]{4,10})-([0-9]{5,10})-[A-F0-9]{8}", code)
        if not match:
            raise invalid
        course_id, uid = map(int, match.groups())
        if not hmac.compare_digest(code, generate_certificate_code(course_id, uid)):
            raise invalid
    result = (await outcomes(db, uid, [course_id])).get(course_id)
    if not result or not result["isEligible"]:
        raise invalid
    user = await db.get(User, uid)
    if not user or user.role != UserRole.student or not user.is_active:
        raise invalid
    return {"success": True, "data": {
        "valid": True, "certificateCode": code, "courseId": str(course_id),
        "courseTitle": (await db.get(Course, course_id)).title, "studentName": user.name,
        "completedLessons": result["completedLessons"], "totalLessons": result["totalLessons"],
        "issuedAt": entry.issued_at if entry else None,
    }}
