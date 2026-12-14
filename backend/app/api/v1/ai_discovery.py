from __future__ import annotations

from pydantic import ValidationError
import re
import unicodedata
from typing import Any
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import func, select, desc
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.cache import invalidate_course_caches
from app.core.database import get_db
from app.core.security import get_current_active_user, require_instructor
from app.models.user import User, UserRole
from app.models.course import Course, CourseStatus
from app.models.lesson import Lesson
from app.models.category import LearningCategory
from app.models.education_level import EducationLevel
from app.models.discovery import DiscoveryJob, DiscoveryItem, DiscoveryStatus
from app.services.course_service import CourseService
from app.schemas.discovery import (
    DiscoveryJobCreate,
    DiscoveryBlueprint,
    DiscoveryJobResponse,
    DiscoveryItemResponse,
    ConvertDiscoveryToCourseRequest,
)

router = APIRouter(prefix="/ai-discovery", tags=["AI Discovery"])


def _validated_blueprint(raw: dict) -> dict:
    from app.api.v1.lessons import _youtube_video_id

    try:
        blueprint = DiscoveryBlueprint.model_validate(raw).model_dump(exclude_none=True)
    except ValidationError:
        raise HTTPException(502, "Đề cương AI có dữ liệu không hợp lệ. Vui lòng tạo lại đề xuất.")
    seen_videos = set()
    for lesson in blueprint["lessons"]:
        video_id = _youtube_video_id(lesson.get("video_url"))
        if video_id and video_id in seen_videos:
            lesson.pop("video_url", None)
        elif video_id:
            seen_videos.add(video_id)
    return blueprint


def _slugify(text: str) -> str:
    t = (text or "").replace("đ", "d").replace("Đ", "D")
    slug = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^\w\s-]", "", slug).strip().lower()
    return re.sub(r"[-\s]+", "-", slug)


def _normalize(text: str | None) -> str:
    """Bỏ dấu + hạ chữ thường để so khớp tên danh mục / cấp học."""
    t = (text or "").replace("đ", "d").replace("Đ", "D")
    return (
        unicodedata.normalize("NFKD", t)
        .encode("ascii", "ignore")
        .decode("ascii")
        .lower()
        .strip()
    )


# Từ khoá cấp học -> mã cấp học chuẩn trong bảng education_levels.
_LEVEL_KEYWORDS: list[tuple[str, str]] = [
    ("dai cuong", "GENERAL"), ("nam 1", "GENERAL"), ("nam nhat", "GENERAL"), ("nam 2", "GENERAL"),
    ("co so nganh", "FOUNDATION"), ("nen tang", "FOUNDATION"),
    ("chuyen nganh", "MAJOR"), ("nam 3", "MAJOR"), ("nam 4", "MAJOR"), ("nang cao", "MAJOR"),
    ("do an", "CAPSTONE"), ("khoa luan", "CAPSTONE"), ("tot nghiep", "CAPSTONE"), ("thuc tap", "CAPSTONE"),
    ("chuan dau ra", "CERTIFICATION"), ("chung chi", "CERTIFICATION"), ("toeic", "CERTIFICATION"), ("ielts", "CERTIFICATION"),
    ("sau dai hoc", "POSTGRADUATE"), ("thac si", "POSTGRADUATE"), ("nghien cuu", "POSTGRADUATE"),
    ("dai hoc", "MAJOR"), ("university", "MAJOR"), ("professional", "CERTIFICATION"),
]

# Từ quá chung, không dùng để đoán lĩnh vực.
_GENERIC_WORDS = {"hoc", "pho", "thong", "cua", "va", "ky", "nang"}


async def _resolve_category(
    db: AsyncSession,
    slug: str | None,
    domain: str | None,
    topic: str,
) -> tuple[int | None, str | None, str | None]:
    """Ánh xạ danh mục AI đề xuất về một danh mục CÓ THẬT trong DB.

    LLM thường bịa slug (VD: "toan-lop-8-phan-thuc-dai-so") hoặc trả về danh mục
    chung chung, khiến khóa học được tạo ra nằm sai lĩnh vực. Hàm này chỉ trả về
    bản ghi tồn tại, ưu tiên khớp chính xác tên lĩnh vực mà người dùng chọn.
    """
    rows = (
        await db.execute(
            select(
                LearningCategory.id,
                LearningCategory.slug,
                LearningCategory.name,
                LearningCategory.parent_id,
            ).where(LearningCategory.is_active == True)  # noqa: E712
        )
    ).all()
    if not rows:
        return None, None, None

    if slug:
        for cid, cslug, cname, _parent in rows:
            if cslug == slug:
                return cid, cslug, cname

    domain_norm = _normalize(domain)
    if domain_norm:
        exact = [r for r in rows if _normalize(r[2]) == domain_norm]
        if not exact:
            exact = [r for r in rows if domain_norm in _normalize(r[2]) or _normalize(r[2]) in domain_norm]
        if exact:
            # Ưu tiên môn học con (cụ thể hơn) khi trùng tên với nhóm gốc.
            exact.sort(key=lambda r: 0 if r[3] is not None else 1)
            return exact[0][0], exact[0][1], exact[0][2]

    haystack = set(_normalize(f"{topic} {domain}").replace("&", " ").split())
    best: tuple | None = None
    best_score = 0
    for row in rows:
        words = [
            w for w in _normalize(row[2]).replace("&", " ").split()
            if len(w) >= 3 and w not in _GENERIC_WORDS
        ]
        score = sum(len(w) for w in words if w in haystack)
        if score > best_score:
            best, best_score = row, score
    if best is not None:
        return best[0], best[1], best[2]
    return None, None, None


async def _resolve_education_level(
    db: AsyncSession,
    code: str | None,
    *labels: str | None,
) -> tuple[int | None, str | None, str | None]:
    """Ánh xạ cấp học AI đề xuất về mã cấp học CÓ THẬT trong bảng education_levels."""
    rows = (
        await db.execute(
            select(EducationLevel.id, EducationLevel.code, EducationLevel.name).where(
                EducationLevel.is_active == True  # noqa: E712
            )
        )
    ).all()
    if not rows:
        return None, None, None
    by_code = {row[1]: row for row in rows}
    if code and code in by_code:
        return by_code[code]

    haystack = _normalize(" ".join(label for label in labels if label))
    for keyword, target in _LEVEL_KEYWORDS:
        if keyword in haystack and target in by_code:
            return by_code[target]
    return None, None, None


@router.post("/discover", response_model=dict[str, Any])
async def discover_curriculum(
    payload: DiscoveryJobCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_instructor),
):
    """
    AI Discovery Service:
    Tìm kiếm và đề xuất chương trình đào tạo, danh mục, video bài giảng YouTube và tài liệu
    phù hợp với chủ đề và cấp học.
    """
    # 1. Gọi sang AI Service hoặc Fallback AI Blueprint
    ai_url = f"{settings.AI_SERVICE_URL}/api/v1/discovery/search"
    headers = {
        "X-User-Id": str(current_user.id),
        "X-User-Role": current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role),
        **settings.ai_service_headers,
    }

    ai_blueprint = None
    try:
        async with httpx.AsyncClient(timeout=settings.AI_SERVICE_TIMEOUT) as client:
            resp = await client.post(
                ai_url,
                json={
                    "topic": payload.topic,
                    "target_level": payload.target_level,
                    "domain_category": payload.domain_category,
                    "target_audience": payload.target_audience,
                },
                headers=headers,
            )
            if resp.status_code == 200:
                ai_blueprint = resp.json()
    except Exception:
        ai_blueprint = None

    if not isinstance(ai_blueprint, dict) or not isinstance(ai_blueprint.get("lessons"), list) or not ai_blueprint["lessons"]:
        raise HTTPException(503, "Chưa nhận được đề cương từ dịch vụ AI. Vui lòng thử lại.")
    ai_blueprint = _validated_blueprint(ai_blueprint)

    # 2. Chuẩn hoá danh mục & cấp học về đúng bản ghi có thật trong DB để khóa học
    #    tạo ra không bị nằm sai lĩnh vực (VD: Toán lớp 8 bị xếp vào Lập trình).
    cat_id, cat_slug, cat_name = await _resolve_category(
        db,
        ai_blueprint.get("category_slug"),
        ai_blueprint.get("domain") or payload.domain_category,
        payload.topic,
    )
    lvl_id, lvl_code, lvl_name = await _resolve_education_level(
        db,
        ai_blueprint.get("level_code"),
        payload.target_level,
        ai_blueprint.get("grade_label"),
    )
    ai_blueprint.update(
        {
            "category_id": cat_id,
            "category_slug": cat_slug,
            "category_name": cat_name,
            "education_level_id": lvl_id,
            "level_code": lvl_code,
            "education_level_name": lvl_name,
        }
    )

    # 3. Tạo DiscoveryJob trong DB
    job = DiscoveryJob(
        user_id=current_user.id,
        topic=payload.topic,
        target_level=payload.target_level,
        domain_category=payload.domain_category,
        status=DiscoveryStatus.pending,
        summary=ai_blueprint.get("summary", f"Đề xuất khung đào tạo cho chủ đề '{payload.topic}'"),
        proposed_blueprint=ai_blueprint,
    )
    db.add(job)
    await db.flush()

    # 3. Thêm các DiscoveryItem tương ứng (bài học, video, tài liệu)
    items_to_add = []
    order_idx = 1
    for lesson in ai_blueprint.get("lessons", []):
        items_to_add.append(
            DiscoveryItem(
                job_id=job.id,
                item_type="lesson",
                title=lesson.get("title", f"Bài học {order_idx}"),
                description=lesson.get("description"),
                source_url=lesson.get("video_url"),
                provider_name="YouTube" if lesson.get("video_url") else "Học liệu mở",
                metadata_info={
                    "duration": lesson.get("duration") or 0,
                    "objectives": lesson.get("objectives", []),
                    "resources": lesson.get("resources", []),
                },
                order_index=order_idx,
                status=DiscoveryStatus.pending,
            )
        )
        order_idx += 1

    for ref in ai_blueprint.get("references", []):
        items_to_add.append(
            DiscoveryItem(
                job_id=job.id,
                item_type="document",
                title=ref.get("title", "Tài liệu tham khảo"),
                description=ref.get("description"),
                source_url=ref.get("url"),
                provider_name=ref.get("provider", "Open Educational Resource"),
                metadata_info={"type": ref.get("type", "pdf")},
                order_index=order_idx,
                status=DiscoveryStatus.pending,
            )
        )
        order_idx += 1

    db.add_all(items_to_add)
    await db.commit()
    await db.refresh(job)

    return {
        "success": True,
        "message": f"AI đã khám phá và xây dựng khung chương trình thành công cho: {payload.topic}",
        "data": {
            "jobId": job.id,
            "topic": job.topic,
            "summary": job.summary,
            "blueprint": job.proposed_blueprint,
            "status": job.status.value,
        },
    }


@router.get("/jobs", response_model=dict[str, Any])
async def list_discovery_jobs(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_instructor),
):
    """Lấy danh sách các phiên khám phá học liệu gần nhất."""
    stmt = (
        select(DiscoveryJob)
        .options(selectinload(DiscoveryJob.items))
        .order_by(desc(DiscoveryJob.created_at))
        .limit(30)
    )
    if current_user.role != UserRole.admin:
        stmt = stmt.where(DiscoveryJob.user_id == current_user.id)

    res = await db.execute(stmt)
    jobs = res.scalars().all()

    return {
        "success": True,
        "data": [
            {
                "id": j.id,
                "topic": j.topic,
                "targetLevel": j.target_level,
                "domainCategory": j.domain_category,
                "status": j.status.value,
                "summary": j.summary,
                "itemCount": len(j.items),
                "createdAt": j.created_at.isoformat(),
            }
            for j in jobs
        ],
    }


@router.get("/jobs/{job_id}", response_model=dict[str, Any])
async def get_discovery_job(
    job_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_instructor),
):
    """Xem chi tiết đề xuất khóa học của phiên khám phá."""
    stmt = (
        select(DiscoveryJob)
        .options(selectinload(DiscoveryJob.items))
        .where(DiscoveryJob.id == job_id)
    )
    res = await db.execute(stmt)
    job = res.scalar_one_or_none()
    if not job:
        raise HTTPException(status_code=404, detail="Phiên khám phá không tồn tại")

    if current_user.role != UserRole.admin and job.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Không có quyền truy cập đề xuất này")

    return {
        "success": True,
        "data": {
            "id": job.id,
            "topic": job.topic,
            "targetLevel": job.target_level,
            "domainCategory": job.domain_category,
            "status": job.status.value,
            "summary": job.summary,
            "blueprint": job.proposed_blueprint,
            "items": [
                {
                    "id": item.id,
                    "type": item.item_type,
                    "title": item.title,
                    "description": item.description,
                    "sourceUrl": item.source_url,
                    "provider": item.provider_name,
                    "order": item.order_index,
                    "status": item.status.value,
                }
                for item in sorted(job.items, key=lambda x: x.order_index)
            ],
            "createdAt": job.created_at.isoformat(),
        },
    }


@router.post("/jobs/{job_id}/approve", response_model=dict[str, Any])
async def approve_discovery_job(
    job_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_instructor),
):
    """Giảng viên/Admin duyệt đề xuất học liệu."""
    res = await db.execute(select(DiscoveryJob).where(DiscoveryJob.id == job_id).with_for_update())
    job = res.scalar_one_or_none()
    if not job:
        raise HTTPException(status_code=404, detail="Phiên khám phá không tồn tại")

    # Đề xuất học liệu là tài sản riêng của người tạo; Admin được quyền giám sát.
    # Thiếu kiểm tra này thì giảng viên khác duyệt được đề xuất không phải của mình.
    if current_user.role != UserRole.admin and job.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Không có quyền thao tác trên đề xuất này")

    if job.status == DiscoveryStatus.converted:
        raise HTTPException(409, "Đề xuất đã được chuyển thành khóa học.")
    job.status = DiscoveryStatus.approved
    await db.commit()
    return {"success": True, "message": "Đã phê duyệt đề xuất chương trình học."}


@router.post("/jobs/{job_id}/convert-to-course", response_model=dict[str, Any])
async def convert_discovery_to_course(
    job_id: int,
    req: ConvertDiscoveryToCourseRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_instructor),
):
    """
    Tự động chuyển đổi đề xuất đã khám phá thành Khóa học và Bài học thực tế trong LMS!
    Giúp Giảng viên không phải tự tạo thủ công từng bài giảng.
    """
    res = await db.execute(
        select(DiscoveryJob).where(DiscoveryJob.id == job_id).with_for_update()
    )
    job = res.scalar_one_or_none()
    if not job:
        raise HTTPException(status_code=404, detail="Phiên khám phá không tồn tại")

    # Chỉ chủ sở hữu (hoặc Admin) mới được chuyển đề xuất thành khóa học của mình.
    if current_user.role != UserRole.admin and job.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Không có quyền thao tác trên đề xuất này")

    bp = _validated_blueprint(job.proposed_blueprint or {})
    title = req.title or bp.get("course_title") or job.topic
    slug_base = _slugify(title)
    suffix = f"-{job.id}"
    unique_slug = f"{slug_base[:255 - len(suffix)]}{suffix}"

    # ── Duplicate Check (đặc tả AI Discovery §2 và §6) ──
    # 1) Không chuyển lại một phiên đã chuyển đổi (tránh nhân bản khóa học + bài học).
    if job.status == DiscoveryStatus.converted:
        raise HTTPException(
            status_code=409,
            detail="Phiên khám phá này đã được chuyển thành khóa học trước đó.",
        )
    # 2) Không tạo khóa học trùng tiêu đề với khóa học giảng viên đã có.
    dup_res = await db.execute(
        select(Course.id, Course.title, Course.slug).where(
            Course.instructor_id == current_user.id,
            func.lower(Course.title) == title.strip().lower(),
        )
    )
    dup_row = dup_res.first()
    if dup_row is not None:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Khóa học '{dup_row.title}' đã tồn tại (id={dup_row.id}, slug={dup_row.slug}). "
                "Hãy mở khóa học đó để bổ sung học liệu thay vì tạo bản trùng."
            ),
        )

    # Lấy category_id / education_level_id: ưu tiên id đã chuẩn hoá khi khám phá,
    # nếu blueprint cũ chưa có thì tra theo slug/mã (chỉ nhận bản ghi tồn tại).
    cat_id = bp.get("category_id")
    if cat_id is None and bp.get("category_slug"):
        c_res = await db.execute(select(LearningCategory.id).where(LearningCategory.slug == bp.get("category_slug")))
        cat_id = c_res.scalar_one_or_none()

    lvl_id = bp.get("education_level_id")
    if lvl_id is None and bp.get("level_code"):
        l_res = await db.execute(select(EducationLevel.id).where(EducationLevel.code == bp.get("level_code")))
        lvl_id = l_res.scalar_one_or_none()

    new_course = Course(
        title=title,
        slug=unique_slug,
        description=bp.get("description", job.summary),
        instructor_id=current_user.id,
        price=req.price or 0.0,
        thumbnail=bp.get("thumbnail") or None,
        status=CourseStatus.draft,
        category=bp.get("category_name") or bp.get("domain") or job.domain_category or "Đa lĩnh vực",
        level=bp.get("level_label", "intermediate"),
        category_id=cat_id,
        education_level_id=lvl_id,
        grade_label=bp.get("grade_label") or job.target_level,
        proficiency_level=bp.get("proficiency_level"),
        target_audience=bp.get("target_audience") or "Học viên",
        language=bp.get("language", "vi"),
        outcomes=bp.get("outcomes", []),
        prerequisites=bp.get("prerequisites", []),
    )
    db.add(new_course)
    await db.flush()

    # Tạo các Lesson thuộc Course
    lessons_data = bp.get("lessons", [])
    order = 1
    for l_data in lessons_data:
        video_url = l_data.get("video_url")
        from app.api.v1.lessons import _youtube_video_id
        yt_id = _youtube_video_id(video_url)

        lesson = Lesson(
            course_id=new_course.id,
            title=l_data.get("title", f"Bài {order}: {l_data.get('topic', '')}"),
            description=l_data.get("description"),
            video_url=video_url,
            duration=0,
            order_index=order,
            transcript=None,
            resources_url=l_data.get("resources_url"),
            youtube_video_id=yt_id,
            subtitle_status="none",
        )
        db.add(lesson)
        order += 1

    if req.auto_publish:
        await db.flush()
        await CourseService.change_status(db, new_course.id, CourseStatus.published, current_user)
    job.status = DiscoveryStatus.converted
    await db.commit()
    await db.refresh(new_course)
    if req.auto_publish:
        await invalidate_course_caches()

    return {
        "success": True,
        "message": f"Đã khởi tạo khóa học '{new_course.title}' cùng {len(lessons_data)} bài học từ AI Discovery!",
        "data": {
            "courseId": new_course.id,
            "slug": new_course.slug,
            "title": new_course.title,
            "lessonsCount": len(lessons_data),
        },
    }
