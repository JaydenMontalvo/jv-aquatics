"""Conversations with the assistant: storing turns and running a new one."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from jvaq.assistant import prompt, proposals
from jvaq.assistant.runner import AgentRunner, AssistantUnavailable
from jvaq.clock import Clock
from jvaq.errors import Invalid, NotFound
from jvaq.services import settings

MAX_MESSAGE_CHARS = 4000
TITLE_CHARS = 60


def to_conversation(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "title": row["title"],
        "created_at": row["created_at"],
        "message_count": row["message_count"],
    }


_CONVERSATION_SQL = (
    "SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) "
    "AS message_count FROM conversations c"
)


def list_conversations(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(f"{_CONVERSATION_SQL} ORDER BY c.id DESC").fetchall()
    return [to_conversation(row) for row in rows]


def get_conversation(conn: sqlite3.Connection, conversation_id: int) -> dict:
    row = conn.execute(f"{_CONVERSATION_SQL} WHERE c.id = ?", (conversation_id,)).fetchone()
    if row is None:
        raise NotFound(f"Conversation {conversation_id} does not exist")
    return to_conversation(row)


def create_conversation(conn: sqlite3.Connection, clock: Clock, title: str | None = None) -> dict:
    title = (title or "").strip()[:TITLE_CHARS] or "New conversation"
    cursor = conn.execute(
        "INSERT INTO conversations (title, created_at) VALUES (?, ?)", (title, clock.timestamp())
    )
    return get_conversation(conn, cursor.lastrowid)


def delete_conversation(conn: sqlite3.Connection, conversation_id: int) -> None:
    get_conversation(conn, conversation_id)
    conn.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))


def to_message(conn: sqlite3.Connection, row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "conversation_id": row["conversation_id"],
        "role": row["role"],
        "content": row["content"],
        "trace": json.loads(row["trace"]) if row["trace"] else None,
        "error": row["error"],
        "proposals": proposals.list_proposals(conn, message_id=row["id"])[::-1],
        "created_at": row["created_at"],
    }


def list_messages(conn: sqlite3.Connection, conversation_id: int) -> list[dict]:
    rows = conn.execute(
        "SELECT * FROM messages WHERE conversation_id = ? ORDER BY id", (conversation_id,)
    ).fetchall()
    return [to_message(conn, row) for row in rows]


def _store(
    conn: sqlite3.Connection,
    clock: Clock,
    conversation_id: int,
    role: str,
    content: str,
    trace: list | None = None,
    error: str | None = None,
) -> int:
    return conn.execute(
        "INSERT INTO messages (conversation_id, role, content, trace, error, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (
            conversation_id,
            role,
            content,
            json.dumps(trace) if trace is not None else None,
            error,
            clock.timestamp(),
        ),
    ).lastrowid


def send_message(
    conn: sqlite3.Connection,
    clock: Clock,
    runner: AgentRunner,
    db_path: Path,
    conversation_id: int,
    content: str,
) -> dict:
    """Store the owner's message, run the assistant, store and return its reply."""
    content = (content or "").strip()
    if not content:
        raise Invalid("Type a message first")
    if len(content) > MAX_MESSAGE_CHARS:
        raise Invalid(f"That message is too long (limit {MAX_MESSAGE_CHARS} characters)")
    conversation = get_conversation(conn, conversation_id)
    history = list_messages(conn, conversation_id)
    shop = settings.get_settings(conn)

    user_id = _store(conn, clock, conversation_id, "user", content)
    if conversation["message_count"] == 0 and conversation["title"] == "New conversation":
        conn.execute(
            "UPDATE conversations SET title = ? WHERE id = ?",
            (content[:TITLE_CHARS], conversation_id),
        )

    try:
        reply = runner.run(
            system=prompt.system_prompt(shop["shop_name"], clock.today().isoformat()),
            prompt=prompt.transcript(history, content),
            model=shop["assistant_model"],
            db_path=db_path,
            conversation_id=conversation_id,
        )
        text, trace, error = reply.text, reply.trace, reply.error
    except AssistantUnavailable as unavailable:
        text, trace, error = "", [], str(unavailable)

    if error and not text:
        text = "I could not answer that just now."
    assistant_id = _store(conn, clock, conversation_id, "assistant", text, trace, error)
    proposals.attach_to_message(conn, conversation_id, assistant_id)

    rows = {
        row["id"]: row
        for row in conn.execute(
            "SELECT * FROM messages WHERE id IN (?, ?)", (user_id, assistant_id)
        ).fetchall()
    }
    return {
        "user": to_message(conn, rows[user_id]),
        "assistant": to_message(conn, rows[assistant_id]),
    }
