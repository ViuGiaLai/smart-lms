import asyncio
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.api.v1.support import TicketInput, ResponseInput, open_ticket, resolve_ticket, list_tickets
from app.models.audit_log import AuditLog
from app.models.notification import Notification
from app.models.support import SupportTicket
from app.models.user import User, UserRole


def test_ticket_visibility_and_single_resolution():
    engine = create_engine("sqlite://")
    for table in (User, AuditLog, Notification, SupportTicket):
        table.__table__.create(engine)
    with Session(engine) as session:
        db = AsyncMock()
        db.add = Mock(side_effect=session.add)
        for method in ("get", "execute", "flush", "scalars"):
            getattr(db, method).side_effect = getattr(session, method)
        users = [User(id=i, role=role, name="QA", email=f"{i}@example.org", hashed_password="disabled")
                 for i, role in enumerate((UserRole.student, UserRole.instructor, UserRole.admin), start=1)]
        session.add_all(users)
        student, instructor, admin = users
        run = asyncio.run
        ticket = run(open_ticket(TicketInput(subject="Support", message="Need help"), student, db))
        assert session.query(Notification).one().user_id == admin.id
        assert len(run(list_tickets("open", None, student, db))["data"]) == 1
        assert not run(list_tickets("open", None, instructor, db))["data"]
        assert len(run(list_tickets("open", None, admin, db))["data"]) == 1
        response = ResponseInput(message="Resolved request")
        run(resolve_ticket(ticket["id"], response, admin, db))
        assert run(list_tickets("resolved", None, student, db))["data"][0]["response"] == response.message
        with pytest.raises(HTTPException) as duplicate:
            run(resolve_ticket(ticket["id"], response, admin, db))
        assert duplicate.value.status_code == 409
