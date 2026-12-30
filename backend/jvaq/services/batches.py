"""Propagation batches: plants being grown out for sale."""

from __future__ import annotations

import sqlite3

from jvaq.clock import Clock
from jvaq.db import transaction
from jvaq.errors import Conflict, Invalid
from jvaq.services import stock
from jvaq.services._common import (
    MIDDAY,
    clean_date,
    clean_int,
    clean_text,
    require_reference,
    require_row,
)

STATUSES = ("growing", "harvested", "failed")

_SELECT = (
    "SELECT b.*, p.name AS plant_name FROM propagation_batches b JOIN plants p ON p.id = b.plant_id"
)


def to_batch(row: sqlite3.Row, today: str) -> dict:
    expected = row["expected_ready_on"]
    return {
        "id": row["id"],
        "plant_id": row["plant_id"],
        "plant_name": row["plant_name"],
        "started_on": row["started_on"],
        "expected_ready_on": expected,
        "expected_units": row["expected_units"],
        "status": row["status"],
        "harvested_units": row["harvested_units"],
        "finished_on": row["finished_on"],
        "note": row["note"],
        "is_overdue": row["status"] == "growing" and expected is not None and expected < today,
    }


def list_batches(
    conn: sqlite3.Connection,
    clock: Clock,
    status: str | None = None,
    plant_id: int | None = None,
) -> list[dict]:
    """Batches, growing ones first (soonest ready on top), then the most recent."""
    clauses, params = [], []
    if status:
        if status not in STATUSES:
            raise Invalid(f"status must be one of: {', '.join(STATUSES)}")
        clauses.append("b.status = ?")
        params.append(status)
    if plant_id is not None:
        clauses.append("b.plant_id = ?")
        params.append(plant_id)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"{_SELECT} {where} "
        "ORDER BY b.status <> 'growing', "
        "         CASE WHEN b.status = 'growing' THEN b.expected_ready_on END, "
        "         b.started_on DESC, b.id DESC",
        params,
    ).fetchall()
    today = clock.today().isoformat()
    return [to_batch(row, today) for row in rows]


def get_batch(conn: sqlite3.Connection, clock: Clock, batch_id: int) -> dict:
    require_row(conn, "propagation_batches", batch_id, "Batch")
    row = conn.execute(f"{_SELECT} WHERE b.id = ?", (batch_id,)).fetchone()
    return to_batch(row, clock.today().isoformat())


def create_batch(
    conn: sqlite3.Connection,
    clock: Clock,
    plant_id: int,
    started_on: str,
    expected_units: int,
    expected_ready_on: str | None = None,
    note: str | None = None,
) -> dict:
    require_reference(conn, "plants", clean_int(plant_id, "plant_id"), "Plant")
    started_on = clean_date(started_on, "started_on")
    expected_units = clean_int(expected_units, "expected_units", minimum=1)
    if expected_ready_on is not None:
        expected_ready_on = clean_date(expected_ready_on, "expected_ready_on")
        if expected_ready_on < started_on:
            raise Invalid("expected_ready_on cannot be before started_on")
    with transaction(conn):
        cursor = conn.execute(
            "INSERT INTO propagation_batches "
            "(plant_id, started_on, expected_ready_on, expected_units, note, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                plant_id,
                started_on,
                expected_ready_on,
                expected_units,
                clean_text(note, "note"),
                clock.timestamp(),
            ),
        )
    return get_batch(conn, clock, cursor.lastrowid)


def _require_growing(conn: sqlite3.Connection, batch_id: int) -> sqlite3.Row:
    row = require_row(conn, "propagation_batches", batch_id, "Batch")
    if row["status"] != "growing":
        raise Conflict(f"Batch {batch_id} is already {row['status']}")
    return row


def harvest_batch(
    conn: sqlite3.Connection,
    clock: Clock,
    batch_id: int,
    harvested_units: int,
    finished_on: str | None = None,
) -> dict:
    """Finish a batch and add what it produced to the plant's stock."""
    row = _require_growing(conn, batch_id)
    harvested_units = clean_int(harvested_units, "harvested_units", minimum=0)
    today = clock.today().isoformat()
    finished_on = clean_date(finished_on, "finished_on") if finished_on else today
    if finished_on < row["started_on"]:
        raise Invalid("finished_on cannot be before the batch was started")
    with transaction(conn):
        conn.execute(
            "UPDATE propagation_batches "
            "SET status = 'harvested', harvested_units = ?, finished_on = ? WHERE id = ?",
            (harvested_units, finished_on, batch_id),
        )
        if harvested_units:
            stock.apply_movement(
                conn,
                clock,
                row["plant_id"],
                harvested_units,
                "propagation",
                ref_type="batch",
                ref_id=batch_id,
                at=None if finished_on == today else finished_on + MIDDAY,
            )
    return get_batch(conn, clock, batch_id)


def fail_batch(
    conn: sqlite3.Connection, clock: Clock, batch_id: int, note: str | None = None
) -> dict:
    """Mark a batch as lost. Stock does not change."""
    row = _require_growing(conn, batch_id)
    note = clean_text(note, "note") or row["note"]
    with transaction(conn):
        conn.execute(
            "UPDATE propagation_batches SET status = 'failed', finished_on = ?, note = ? "
            "WHERE id = ?",
            (clock.today().isoformat(), note, batch_id),
        )
    return get_batch(conn, clock, batch_id)
