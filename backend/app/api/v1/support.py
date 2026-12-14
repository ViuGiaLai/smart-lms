from datetime import datetime, timezone
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.notifications import notify
from app.core.database import get_db
from app.core.security import get_current_active_user, require_admin
from app.models.support import SupportTicket
from app.models.user import User, UserRole
from app.services.audit_service import record_change

router = APIRouter(prefix="/support", tags=["Support"])


class ResponseInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    message: str = Field(min_length=5, max_length=5000)


class TicketInput(ResponseInput):
    subject: str = Field(min_length=3, max_length=160)


@router.post("", status_code=201)
async def open_ticket(payload: TicketInput, user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    ticket = SupportTicket(owner_id=user.id, subject=payload.subject, message=payload.message)
    db.add(ticket)
    await db.flush()
    return {"id": ticket.id}


@router.get("")
async def list_tickets(state: Literal["open", "resolved"], before: int | None = Query(None, gt=0),
                       user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    query = select(SupportTicket, User.name).join(User, User.id == SupportTicket.owner_id)
    if user.role != UserRole.admin:
        query = query.where(SupportTicket.owner_id == user.id)
    query = query.where(SupportTicket.resolved_at.is_(None) if state == "open" else SupportTicket.resolved_at.is_not(None))
    if before:
        query = query.where(SupportTicket.id < before)
    rows = (await db.execute(query.order_by(SupportTicket.id.desc()).limit(21))).all()
    return {"data": [{"id": t.id, "name": name, "subject": t.subject, "message": t.message, "response": t.response,
                      "created_at": t.created_at, "resolved_at": t.resolved_at} for t, name in rows[:20]],
            "nextBefore": rows[19][0].id if len(rows) > 20 else None}


@router.put("/{ticket_id}/resolve")
async def resolve_ticket(ticket_id: int, payload: ResponseInput, user: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    ticket = await db.get(SupportTicket, ticket_id, with_for_update=True)
    if ticket is None:
        raise HTTPException(404, "Yêu cầu không tồn tại.")
    if ticket.resolved_at is not None:
        raise HTTPException(409, "Yêu cầu đã được xử lý.")
    ticket.reviewer_id = user.id
    ticket.response = payload.message
    ticket.resolved_at = datetime.now(timezone.utc)
    record_change(db, user.id, "support.resolve", "support_ticket", ticket.id)
    notify(db, ticket.owner_id, "Đã có phản hồi yêu cầu hỗ trợ", "/help?state=resolved#support")
    return {"id": ticket.id}
