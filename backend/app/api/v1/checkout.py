from decimal import Decimal, ROUND_HALF_UP
from datetime import datetime, timezone
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select, func, or_, delete, case
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_active_user
from app.models.checkout import DemoOrder, DemoPayment, DemoFinanceSettings, DemoEarning, DemoPayout, DemoRefund
from app.models.enrollment import Enrollment
from app.models.course import Course, CourseStatus
from app.models.user import User, UserRole
from app.services.enrollment_service import enrolled_course_ids, ensure_enrollment
from app.services.audit_service import record_change
from app.api.v1.notifications import notify

router = APIRouter(prefix="/checkout", tags=["Demo checkout"])


async def require_demo_student(user: User = Depends(get_current_active_user)) -> User:
    if not settings.demo_checkout_enabled:
        raise HTTPException(status_code=404, detail="Thanh toán Demo chưa được bật.")
    if user.role != UserRole.student:
        raise HTTPException(status_code=403, detail="Chỉ học viên có thể ghi danh.")
    return user


class DemoConfirmation(BaseModel):
    method: Literal["momo_demo", "vnpay_demo", "bank_demo"]
    outcome: Literal["success", "failed", "cancelled"]
    expected_amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)


@router.post("/courses/{course_id}")
async def create_order(course_id: int, user: User = Depends(require_demo_student), db: AsyncSession = Depends(get_db)):
    course = await db.get(Course, course_id)
    if course is None or course.is_internal or course.status != CourseStatus.published or course.price <= 0:
        raise HTTPException(status_code=404, detail="Khóa học không có trong danh mục thanh toán.")
    if course_id in await enrolled_course_ids(db, user.id):
        return {"enrolled": True}
    await db.execute(insert(DemoOrder).values(
        id=uuid4().hex, user_id=user.id, course_id=course_id, amount=course.price, status="pending",
    ).on_conflict_do_nothing(index_elements=[DemoOrder.user_id, DemoOrder.course_id]))
    order = (await db.execute(select(DemoOrder).where(
        DemoOrder.user_id == user.id, DemoOrder.course_id == course_id,
    ).with_for_update())).scalar_one()
    if order.status == "paid":
        return {"enrolled": True}
    if order.status == "refunded":
        raise HTTPException(409, "Đơn hàng này đã hoàn tiền Demo.")
    if order.status == "cancelled":
        order.status = "pending"
    order.amount = course.price
    return {"orderId": order.id, "amount": str(order.amount), "title": course.title, "enrolled": False}


@router.post("/orders/{order_id}/confirm")
async def confirm_order(order_id: str, payload: DemoConfirmation, user: User = Depends(require_demo_student), db: AsyncSession = Depends(get_db)):
    order = (await db.execute(select(DemoOrder).where(
        DemoOrder.id == order_id, DemoOrder.user_id == user.id,
    ).with_for_update())).scalar_one_or_none()
    if order is None:
        raise HTTPException(status_code=404, detail="Không tìm thấy đơn hàng.")
    if order.status == "paid":
        return {"status": "paid"}
    if order.status != "pending":
        raise HTTPException(409, "Đơn hàng đã hủy. Hãy tạo lại đơn trước khi thanh toán.")
    course = await db.get(Course, order.course_id, with_for_update=True)
    if (
        course is None or course.is_internal or course.status != CourseStatus.published or course.price <= 0
        or course.price != order.amount or payload.expected_amount != order.amount
    ):
        raise HTTPException(status_code=409, detail="Khóa học hoặc giá đã thay đổi. Hãy tải lại trang thanh toán.")
    if course.id in await enrolled_course_ids(db, user.id):
        return {"status": "enrolled"}

    payment_id = uuid4().hex
    db.add(DemoPayment(
        id=payment_id, order_id=order.id, amount=order.amount, method=payload.method, status=payload.outcome,
    ))
    record_change(db, user.id, "checkout.demo", "payment", payment_id, orderId=order.id, outcome=payload.outcome)
    if payload.outcome == "success":
        config = await db.get(DemoFinanceSettings, 1, with_for_update=True)
        if config is None:
            raise HTTPException(503, "Chưa cấu hình doanh thu Demo.")
        share = (order.amount * Decimal(config.instructor_percent) / 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        db.add(DemoEarning(order_id=order.id, instructor_id=course.instructor_id,
                           instructor_percent=config.instructor_percent, instructor_amount=share,
                           platform_amount=order.amount - share))
        await ensure_enrollment(db, user.id, course.id)
        order.status = "paid"
        notify(db, course.instructor_id, f"Đã ghi nhận doanh thu Demo {share:,.2f} đ cho khóa học {course.title}", "/finance")
        notify(db, user.id, f"Đã ghi danh qua thanh toán Demo: {course.title}", f"/courses/{course.id}")
    await db.commit()
    return {"status": order.status if payload.outcome == "success" else payload.outcome}


@router.get("/history")
async def payment_history(user: User = Depends(require_demo_student), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(
        select(DemoPayment, Course.title)
        .join(DemoOrder, DemoOrder.id == DemoPayment.order_id)
        .join(Course, Course.id == DemoOrder.course_id)
        .where(DemoOrder.user_id == user.id)
        .order_by(DemoPayment.created_at.desc(), DemoPayment.id.desc()).limit(50)
    )).all()
    return {"data": [
        {"id": payment.id, "title": title, "amount": str(payment.amount), "method": payment.method,
         "status": payment.status, "createdAt": payment.created_at}
        for payment, title in rows
    ]}

async def finance_user(user: User = Depends(get_current_active_user)):
    if not settings.demo_checkout_enabled:
        raise HTTPException(404, "Thanh toán Demo chưa được bật.")
    return user


@router.get("/finance")
async def finance(search: str = "", status: str = "", before: datetime | None = None,
                  user: User = Depends(finance_user), db: AsyncSession = Depends(get_db)):
    query = (select(DemoOrder, Course.title, User.name, DemoEarning, DemoRefund)
             .join(Course, Course.id == DemoOrder.course_id)
             .join(User, User.id == DemoOrder.user_id)
             .outerjoin(DemoEarning, DemoEarning.order_id == DemoOrder.id)
             .outerjoin(DemoRefund, DemoRefund.order_id == DemoOrder.id))
    if user.role == UserRole.student:
        query = query.where(DemoOrder.user_id == user.id)
    elif user.role == UserRole.instructor:
        query = query.where(DemoEarning.instructor_id == user.id)
    if search:
        query = query.where(or_(DemoOrder.id.ilike(f"%{search[:100]}%"), Course.title.ilike(f"%{search[:100]}%")))
    if status:
        if status not in ("pending", "paid", "cancelled", "failed", "refunded", "refund_pending"):
            raise HTTPException(422, "Trạng thái đơn không hợp lệ.")
        if status == "refund_pending":
            query = query.where(DemoRefund.status == "pending")
        elif status == "failed":
            query = query.where(DemoOrder.status == "pending", DemoOrder.id.in_(
                select(DemoPayment.order_id).where(DemoPayment.status == "failed")))
        else:
            query = query.where(DemoOrder.status == status)
    if before:
        query = query.where(DemoOrder.created_at < before)
    rows = (await db.execute(query.order_by(DemoOrder.created_at.desc(), DemoOrder.id.desc()).limit(100))).all()
    ids = [row[0].id for row in rows]
    payments = (await db.execute(select(DemoPayment).where(DemoPayment.order_id.in_(ids))
                .order_by(DemoPayment.created_at.desc()))).scalars().all() if ids else []
    grouped = {}
    for payment in payments:
        grouped.setdefault(payment.order_id, []).append({"id": payment.id, "amount": str(payment.amount),
            "status": payment.status, "method": payment.method, "createdAt": payment.created_at.isoformat()})
    totals = select(func.count(DemoEarning.order_id).filter(DemoOrder.status == "paid"), func.coalesce(func.sum(case((DemoOrder.status == "paid", DemoEarning.instructor_amount), else_=0)), 0),
                    func.coalesce(func.sum(case((DemoOrder.status == "paid", DemoEarning.platform_amount), else_=0)), 0)).join(DemoOrder, DemoOrder.id == DemoEarning.order_id)
    if user.role == UserRole.instructor:
        totals = totals.where(DemoEarning.instructor_id == user.id)
    if user.role == UserRole.student:
        count, teacher_total, platform_total = 0, Decimal("0"), Decimal("0")
    else:
        count, teacher_total, platform_total = (await db.execute(totals)).one()
    course_summary = []
    missing_snapshots = 0
    if user.role in (UserRole.admin, UserRole.instructor):
        summary_query = (select(Course.id, Course.title, func.count(DemoEarning.order_id),
                         func.sum(DemoEarning.instructor_amount), func.sum(DemoEarning.platform_amount))
                         .join(DemoOrder, DemoOrder.course_id == Course.id)
                         .join(DemoEarning, DemoEarning.order_id == DemoOrder.id).where(DemoOrder.status == "paid"))
        if user.role == UserRole.instructor:
            summary_query = summary_query.where(DemoEarning.instructor_id == user.id)
        summary_rows = (await db.execute(summary_query.group_by(Course.id, Course.title)
                         .order_by(func.sum(DemoEarning.instructor_amount).desc()).limit(100))).all()
        course_summary = [{"courseId": cid, "title": title, "count": count,
                           "instructor": str(teacher), "platform": str(platform)}
                          for cid, title, count, teacher, platform in summary_rows]
        missing_query = (select(func.count(DemoOrder.id)).join(Course, Course.id == DemoOrder.course_id)
                         .outerjoin(DemoEarning, DemoEarning.order_id == DemoOrder.id)
                         .where(DemoOrder.status == "paid", DemoEarning.order_id.is_(None)))
        if user.role == UserRole.instructor:
            missing_query = missing_query.where(Course.instructor_id == user.id)
        missing_snapshots = await db.scalar(missing_query)
    student_paid = Decimal("0")
    student_count = 0
    if user.role == UserRole.student:
        student_count, student_paid = (await db.execute(select(func.count(DemoOrder.id),
            func.coalesce(func.sum(DemoOrder.amount), 0)).where(
            DemoOrder.user_id == user.id, DemoOrder.status == "paid"))).one()
    config = await db.get(DemoFinanceSettings, 1)
    payouts = []
    if user.role in (UserRole.instructor, UserRole.admin):
        pq = select(DemoPayout, User.name).join(User, User.id == DemoPayout.instructor_id)
        if user.role == UserRole.instructor:
            pq = pq.where(DemoPayout.instructor_id == user.id)
        payouts = [{"id": p.id, "amount": str(p.amount), "status": p.status, "name": name,
                    "reason": p.reason, "createdAt": p.created_at.isoformat()}
                   for p, name in (await db.execute(pq.order_by(DemoPayout.created_at.desc()).limit(100))).all()]
    reserved = Decimal("0")
    paid = Decimal("0")
    if user.role == UserRole.instructor:
        reserved = await db.scalar(select(func.coalesce(func.sum(DemoPayout.amount), 0)).where(
            DemoPayout.instructor_id == user.id, DemoPayout.status == "pending"))
        paid = await db.scalar(select(func.coalesce(func.sum(DemoPayout.amount), 0)).where(
            DemoPayout.instructor_id == user.id, DemoPayout.status == "approved"))
    return {"orders": [{"id": o.id, "courseId": o.course_id, "title": title, "buyer": name,
             "amount": str(o.amount), "status": o.status, "createdAt": o.created_at.isoformat(),
             "earning": str(e.instructor_amount) if e else None,
             "platform": str(e.platform_amount) if e else None,
             "percent": e.instructor_percent if e else None, "payments": grouped.get(o.id, []),
             "refund": {"status": refund.status, "reason": refund.reason, "note": refund.decision_note,
                        "reviewedAt": refund.reviewed_at} if refund and user.role != UserRole.instructor else None,
             "refundPending": bool(refund and refund.status == "pending")}
            for o, title, name, e, refund in rows],
            "totals": {"studentCount": student_count, "studentPaid": str(student_paid), "count": count, "instructor": str(teacher_total), "platform": str(platform_total),
                       "available": str(max(Decimal(0), teacher_total - reserved - paid)), "shortfall": str(max(Decimal(0), reserved + paid - teacher_total)), "pending": str(reserved), "paid": str(paid)},
            "percent": config.instructor_percent if config else None, "payouts": payouts,
            "courseSummary": course_summary, "missingSnapshots": missing_snapshots,
            "nextBefore": rows[-1][0].created_at.isoformat() if len(rows) == 100 else None}


class RevenueConfig(BaseModel):
    instructor_percent: int = Field(ge=0, le=100)


@router.put("/finance/config")
async def configure_finance(payload: RevenueConfig, user: User = Depends(finance_user), db: AsyncSession = Depends(get_db)):
    if user.role != UserRole.admin:
        raise HTTPException(403, "Chỉ quản trị viên được thay đổi tỷ lệ.")
    config = await db.get(DemoFinanceSettings, 1, with_for_update=True)
    previous = config.instructor_percent
    config.instructor_percent = payload.instructor_percent
    record_change(db, user.id, "finance.ratio", "demo_finance", 1, previous=previous, current=config.instructor_percent)
    return {"percent": config.instructor_percent}


@router.post("/orders/{order_id}/cancel")
async def cancel_order(order_id: str, user: User = Depends(require_demo_student), db: AsyncSession = Depends(get_db)):
    order = await db.scalar(select(DemoOrder).where(DemoOrder.id == order_id, DemoOrder.user_id == user.id).with_for_update())
    if not order:
        raise HTTPException(404, "Không tìm thấy đơn hàng.")
    if order.status != "pending":
        raise HTTPException(409, "Chỉ có thể hủy đơn đang chờ.")
    order.status = "cancelled"
    record_change(db, user.id, "checkout.cancel", "order", order.id)
    return {"status": order.status}


class PayoutDecision(BaseModel):
    decision: Literal["approved", "rejected"]
    reason: str = Field(default="", max_length=2000)


@router.post("/finance/payouts/{payout_id}/decision")
async def decide_payout(payout_id: str, payload: PayoutDecision, user: User = Depends(finance_user), db: AsyncSession = Depends(get_db)):
    if user.role != UserRole.admin:
        raise HTTPException(403, "Chỉ quản trị viên được xử lý yêu cầu.")
    payout = await db.get(DemoPayout, payout_id, with_for_update=True)
    if not payout:
        raise HTTPException(404, "Không tìm thấy yêu cầu.")
    if payout.status != "pending":
        raise HTTPException(409, "Yêu cầu đã được xử lý.")
    if payload.decision == "rejected" and not payload.reason.strip():
        raise HTTPException(422, "Cần nhập lý do từ chối.")
    if payload.decision == "approved":
        await db.get(User, payout.instructor_id, with_for_update={"key_share": True})
        earned = await net_earnings(db, payout.instructor_id)
        paid = await db.scalar(select(func.coalesce(func.sum(DemoPayout.amount), 0)).where(
            DemoPayout.instructor_id == payout.instructor_id, DemoPayout.status == "approved"))
        if paid + payout.amount > earned:
            raise HTTPException(409, "Số dư sau hoàn tiền không đủ để duyệt yêu cầu này.")
    payout.status, payout.reason = payload.decision, payload.reason.strip() or None
    payout.reviewer_id, payout.reviewed_at = user.id, datetime.now(timezone.utc)
    record_change(db, user.id, "finance.payout.decision", "demo_payout", payout.id, decision=payout.status, reason=payout.reason)
    notify(db, payout.instructor_id, "Yêu cầu chi trả Demo đã được xử lý", "/finance")
    return {"status": payout.status}

async def net_earnings(db: AsyncSession, instructor_id: int) -> Decimal:
    return await db.scalar(select(func.coalesce(func.sum(DemoEarning.instructor_amount), 0))
        .join(DemoOrder, DemoOrder.id == DemoEarning.order_id)
        .where(DemoEarning.instructor_id == instructor_id, DemoOrder.status == "paid"))


class RefundInput(BaseModel):
    reason: str = Field(min_length=1, max_length=2000)


@router.post("/orders/{order_id}/refund")
async def request_refund(order_id: str, payload: RefundInput, user: User = Depends(require_demo_student),
                         db: AsyncSession = Depends(get_db)):
    order = await db.scalar(select(DemoOrder).where(DemoOrder.id == order_id,
                            DemoOrder.user_id == user.id).with_for_update())
    if not order:
        raise HTTPException(404, "Không tìm thấy đơn hàng.")
    reason = payload.reason.strip()
    if not reason:
        raise HTTPException(422, "Vui lòng nhập lý do hoàn tiền.")
    if order.status != "paid":
        raise HTTPException(409, "Chỉ đơn đã thanh toán mới có thể yêu cầu hoàn tiền.")
    if await db.get(DemoRefund, order.id):
        raise HTTPException(409, "Đơn này đã có yêu cầu hoàn tiền.")
    db.add(DemoRefund(order_id=order.id, status="pending", reason=reason))
    record_change(db, user.id, "finance.refund.request", "demo_order", order.id, reason=reason)
    return {"status": "pending"}


@router.post("/orders/{order_id}/refund/decision")
async def decide_refund(order_id: str, payload: PayoutDecision, user: User = Depends(finance_user),
                        db: AsyncSession = Depends(get_db)):
    if user.role != UserRole.admin:
        raise HTTPException(403, "Chỉ quản trị viên được xử lý hoàn tiền.")
    order = await db.get(DemoOrder, order_id, with_for_update=True)
    refund = await db.get(DemoRefund, order_id) if order else None
    if not refund:
        raise HTTPException(404, "Không tìm thấy yêu cầu hoàn tiền.")
    if refund.status != "pending" or order.status != "paid":
        raise HTTPException(409, "Yêu cầu hoàn tiền đã được xử lý.")
    note = payload.reason.strip()
    if payload.decision == "rejected" and not note:
        raise HTTPException(422, "Cần nhập lý do từ chối.")
    if payload.decision == "approved":
        earning = await db.get(DemoEarning, order.id)
        if not earning:
            raise HTTPException(409, "Đơn hàng cần đối soát doanh thu trước khi hoàn tiền.")
        await db.get(User, earning.instructor_id, with_for_update={"key_share": True})
        order.status = "refunded"
        db.add(DemoPayment(id=uuid4().hex, order_id=order.id, amount=order.amount,
                           method="refund_demo", status="refunded"))
        await db.execute(delete(Enrollment).where(Enrollment.user_id == order.user_id,
                                                  Enrollment.course_id == order.course_id))
        notify(db, earning.instructor_id, "Đã điều chỉnh doanh thu do hoàn tiền Demo", "/finance")
        record_change(db, user.id, "finance.refund.reversal", "demo_order", order.id,
                      amount=str(order.amount), instructor=str(-earning.instructor_amount),
                      platform=str(-earning.platform_amount))
    refund.status, refund.decision_note = payload.decision, note or None
    refund.reviewer_id, refund.reviewed_at = user.id, datetime.now(timezone.utc)
    record_change(db, user.id, "finance.refund.decision", "demo_order", order.id,
                  decision=refund.status, reason=refund.decision_note)
    notify(db, order.user_id, "Đã xử lý yêu cầu hoàn tiền Demo", "/finance")
    return {"status": refund.status}
