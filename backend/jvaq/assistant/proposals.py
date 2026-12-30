"""Proposals: the only way the assistant can affect the shop's records.

The assistant files a proposal. Nothing changes until a person approves it, and
approval runs the same service functions the web app uses, so a proposal can never do
something the owner could not do by hand, and every rule (for example "stock cannot go
below zero") still applies at the moment of approval.
"""

from __future__ import annotations

import json
import sqlite3

from jvaq.clock import Clock
from jvaq.db import transaction
from jvaq.errors import AppError, Conflict, Invalid, NotFound
from jvaq.services import batches, plants

KINDS = ("adjust_stock", "set_price", "set_low_stock", "start_propagation", "add_plant_note")
# Reasons the assistant may give for a stock change. 'opening' is left out on purpose:
# opening stock is something the owner sets when adding a plant.
ADJUST_REASONS = ("count_correction", "loss", "purchase", "propagation")
MAX_NOTE = 500


def _whole(value: object, field: str, *, minimum: int | None = None) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise Invalid(f"{field} must be a whole number")
    if minimum is not None and value < minimum:
        raise Invalid(f"{field} must be at least {minimum}")
    return value


def _text(value: object, field: str, *, required: bool = False) -> str | None:
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise Invalid(f"{field} is required")
        return None
    if not isinstance(value, str):
        raise Invalid(f"{field} must be text")
    if len(value) > MAX_NOTE:
        raise Invalid(f"{field} is too long (limit {MAX_NOTE} characters)")
    return value.strip()


def validate(conn: sqlite3.Connection, kind: str, payload: dict) -> dict:
    """Check a proposal's payload and return it with only the fields its kind uses."""
    if kind not in KINDS:
        raise Invalid(f"kind must be one of: {', '.join(KINDS)}")
    plant_id = _whole(payload.get("plant_id"), "plant_id")
    plants.get_plant(conn, plant_id)  # raises NotFound for an unknown plant

    if kind == "adjust_stock":
        delta = _whole(payload.get("delta_units"), "delta_units")
        if delta == 0:
            raise Invalid("delta_units cannot be zero")
        reason = payload.get("reason")
        if reason not in ADJUST_REASONS:
            raise Invalid(f"reason must be one of: {', '.join(ADJUST_REASONS)}")
        return {
            "plant_id": plant_id,
            "delta_units": delta,
            "reason": reason,
            "note": _text(payload.get("note"), "note"),
        }
    if kind == "set_price":
        return {
            "plant_id": plant_id,
            "price_cents": _whole(payload.get("price_cents"), "price_cents", minimum=0),
        }
    if kind == "set_low_stock":
        return {
            "plant_id": plant_id,
            "low_stock_bundles": _whole(
                payload.get("low_stock_bundles"), "low_stock_bundles", minimum=0
            ),
        }
    if kind == "start_propagation":
        return {
            "plant_id": plant_id,
            "expected_units": _whole(payload.get("expected_units"), "expected_units", minimum=1),
            "expected_ready_on": _text(payload.get("expected_ready_on"), "expected_ready_on"),
            "note": _text(payload.get("note"), "note"),
        }
    return {"plant_id": plant_id, "note": _text(payload.get("note"), "note", required=True)}


def to_proposal(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "conversation_id": row["conversation_id"],
        "message_id": row["message_id"],
        "kind": row["kind"],
        "payload": json.loads(row["payload"]),
        "summary": row["summary"],
        "rationale": row["rationale"],
        "status": row["status"],
        "result": row["result"],
        "created_at": row["created_at"],
        "decided_at": row["decided_at"],
    }


def create(
    conn: sqlite3.Connection,
    clock: Clock,
    *,
    kind: str,
    payload: dict,
    summary: str,
    rationale: str,
    conversation_id: int | None = None,
) -> dict:
    clean = validate(conn, kind, payload)
    summary = _text(summary, "summary", required=True)
    rationale = _text(rationale, "rationale", required=True)
    cursor = conn.execute(
        "INSERT INTO proposals (conversation_id, kind, payload, summary, rationale, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (conversation_id, kind, json.dumps(clean), summary, rationale, clock.timestamp()),
    )
    return get(conn, cursor.lastrowid)


def get(conn: sqlite3.Connection, proposal_id: int) -> dict:
    row = conn.execute("SELECT * FROM proposals WHERE id = ?", (proposal_id,)).fetchone()
    if row is None:
        raise NotFound(f"Suggestion {proposal_id} does not exist")
    return to_proposal(row)


def list_proposals(
    conn: sqlite3.Connection, status: str | None = None, message_id: int | None = None
) -> list[dict]:
    clauses, params = [], []
    if status:
        clauses.append("status = ?")
        params.append(status)
    if message_id is not None:
        clauses.append("message_id = ?")
        params.append(message_id)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(f"SELECT * FROM proposals {where} ORDER BY id DESC", params).fetchall()
    return [to_proposal(row) for row in rows]


def attach_to_message(conn: sqlite3.Connection, conversation_id: int, message_id: int) -> None:
    """Tie proposals filed during one reply to the message that reply became."""
    conn.execute(
        "UPDATE proposals SET message_id = ? "
        "WHERE conversation_id = ? AND message_id IS NULL AND status = 'pending'",
        (message_id, conversation_id),
    )


def _apply(conn: sqlite3.Connection, clock: Clock, kind: str, payload: dict) -> str:
    plant_id = payload["plant_id"]
    if kind == "adjust_stock":
        plant = plants.adjust_stock(
            conn, clock, plant_id, payload["delta_units"], payload["reason"], payload["note"]
        )
        return f"Stock is now {plant['stock_units']} {plant['unit_name']}s."
    if kind == "set_price":
        plants.update_plant(conn, clock, plant_id, {"price_cents": payload["price_cents"]})
        return f"Price set to ${payload['price_cents'] / 100:.2f} a bundle."
    if kind == "set_low_stock":
        plants.update_plant(
            conn, clock, plant_id, {"low_stock_bundles": payload["low_stock_bundles"]}
        )
        return f"Low-stock warning set to {payload['low_stock_bundles']} bundles."
    if kind == "start_propagation":
        batch = batches.create_batch(
            conn,
            clock,
            plant_id,
            clock.today().isoformat(),
            payload["expected_units"],
            payload["expected_ready_on"],
            payload["note"],
        )
        return f"Batch started, expecting {batch['expected_units']} units."
    plant = plants.get_plant(conn, plant_id)
    existing = (plant["notes"] or "").strip()
    combined = f"{existing}\n{payload['note']}".strip()
    plants.update_plant(conn, clock, plant_id, {"notes": combined})
    return "Note added."


def approve(conn: sqlite3.Connection, clock: Clock, proposal_id: int) -> dict:
    """Apply a pending proposal. A change the rules refuse is recorded as failed."""
    proposal = get(conn, proposal_id)
    if proposal["status"] != "pending":
        raise Conflict(f"This suggestion was already {proposal['status']}")
    try:
        with transaction(conn):
            result = _apply(conn, clock, proposal["kind"], proposal["payload"])
        status = "approved"
    except AppError as error:
        status, result = "failed", str(error)
    conn.execute(
        "UPDATE proposals SET status = ?, result = ?, decided_at = ? WHERE id = ?",
        (status, result, clock.timestamp(), proposal_id),
    )
    return get(conn, proposal_id)


def reject(
    conn: sqlite3.Connection, clock: Clock, proposal_id: int, note: str | None = None
) -> dict:
    proposal = get(conn, proposal_id)
    if proposal["status"] != "pending":
        raise Conflict(f"This suggestion was already {proposal['status']}")
    conn.execute(
        "UPDATE proposals SET status = 'rejected', result = ?, decided_at = ? WHERE id = ?",
        (_text(note, "note"), clock.timestamp(), proposal_id),
    )
    return get(conn, proposal_id)
