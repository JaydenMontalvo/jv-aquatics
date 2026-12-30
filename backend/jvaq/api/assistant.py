"""Assistant and suggestion endpoints. See docs/api.md."""

from __future__ import annotations

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, ConfigDict

from jvaq.api.deps import AppClock, Conn
from jvaq.assistant import proposals, service
from jvaq.assistant.runner import AgentRunner
from jvaq.services import settings

router = APIRouter(prefix="/api")


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class NewConversation(_Body):
    title: str | None = None


class NewMessage(_Body):
    content: str


class RejectNote(_Body):
    note: str | None = None


def _runner(request: Request) -> AgentRunner:
    return request.app.state.assistant_runner


@router.get("/assistant/status")
def status(request: Request, conn: Conn) -> dict:
    reason = _runner(request).availability()
    return {
        "available": reason is None,
        "reason": reason,
        "model": settings.get_settings(conn)["assistant_model"],
    }


@router.get("/assistant/conversations")
def conversations(conn: Conn) -> list[dict]:
    return service.list_conversations(conn)


@router.post("/assistant/conversations", status_code=201)
def new_conversation(conn: Conn, clock: AppClock, body: NewConversation | None = None) -> dict:
    return service.create_conversation(conn, clock, body.title if body else None)


@router.get("/assistant/conversations/{conversation_id}")
def conversation(conn: Conn, conversation_id: int) -> dict:
    return {
        "conversation": service.get_conversation(conn, conversation_id),
        "messages": service.list_messages(conn, conversation_id),
    }


@router.delete("/assistant/conversations/{conversation_id}", status_code=204)
def remove_conversation(conn: Conn, conversation_id: int) -> Response:
    service.delete_conversation(conn, conversation_id)
    return Response(status_code=204)


@router.post("/assistant/conversations/{conversation_id}/messages")
def send(
    request: Request, conn: Conn, clock: AppClock, conversation_id: int, body: NewMessage
) -> dict:
    return service.send_message(
        conn, clock, _runner(request), request.app.state.db_path, conversation_id, body.content
    )


@router.get("/proposals")
def list_proposals(conn: Conn, status: str | None = None) -> list[dict]:
    return proposals.list_proposals(conn, status=status)


@router.post("/proposals/{proposal_id}/approve")
def approve(conn: Conn, clock: AppClock, proposal_id: int) -> dict:
    return proposals.approve(conn, clock, proposal_id)


@router.post("/proposals/{proposal_id}/reject")
def reject(conn: Conn, clock: AppClock, proposal_id: int, body: RejectNote | None = None) -> dict:
    return proposals.reject(conn, clock, proposal_id, body.note if body else None)
