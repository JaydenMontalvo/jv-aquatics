"""Stock changes. The only module that writes stock_movements or plants.stock_units.

The rule it protects: a plant's stock_units always equals the sum of its movements'
delta_units. Both are written together inside one transaction, so every change to
stock has a recorded reason.
"""

from __future__ import annotations

import sqlite3

from jvaq.clock import Clock
from jvaq.db import transaction
from jvaq.errors import Invalid, NotFound

# Reasons a person can give when adjusting stock by hand.
CLIENT_REASONS = ("opening", "propagation", "purchase", "loss", "count_correction")
# Reasons only the system writes.
SYSTEM_REASONS = ("sale", "sale_reversal", "import")

_ADDS_STOCK = ("opening", "propagation", "purchase")


def apply_movement(
    conn: sqlite3.Connection,
    clock: Clock,
    plant_id: int,
    delta_units: int,
    reason: str,
    *,
    ref_type: str | None = None,
    ref_id: int | None = None,
    note: str | None = None,
    allow_negative: bool = False,
    at: str | None = None,
) -> int:
    """Change a plant's stock by delta_units and record why. Returns the new stock.

    `at` dates the movement (default: now). Sales are dated when they were sold, so
    the stock history can be replayed day by day.
    `allow_negative` is for imported sales only: the shop did sell them, so the
    books go negative and the plant is flagged for a count.
    """
    if reason not in CLIENT_REASONS + SYSTEM_REASONS:
        raise Invalid(f"Unknown stock reason '{reason}'")
    if isinstance(delta_units, bool) or not isinstance(delta_units, int):
        raise Invalid("delta_units must be a whole number")
    if delta_units == 0:
        raise Invalid("A stock change of zero units does nothing")

    with transaction(conn):
        row = conn.execute(
            "SELECT name, stock_units FROM plants WHERE id = ?", (plant_id,)
        ).fetchone()
        if row is None:
            raise NotFound(f"Plant {plant_id} does not exist")
        new_stock = row["stock_units"] + delta_units
        if new_stock < 0 and delta_units < 0 and not allow_negative:
            raise Invalid(
                f"Not enough stock of {row['name']}: {row['stock_units']} units on hand, "
                f"{-delta_units} needed"
            )
        conn.execute(
            "INSERT INTO stock_movements "
            "(plant_id, delta_units, reason, ref_type, ref_id, note, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (plant_id, delta_units, reason, ref_type, ref_id, note, at or clock.timestamp()),
        )
        conn.execute("UPDATE plants SET stock_units = ? WHERE id = ?", (new_stock, plant_id))
    return new_stock


def adjust(
    conn: sqlite3.Connection,
    clock: Clock,
    plant_id: int,
    delta_units: int,
    reason: str,
    note: str | None = None,
) -> int:
    """A stock change made by a person. Cannot take stock below zero."""
    if reason not in CLIENT_REASONS:
        raise Invalid(f"reason must be one of: {', '.join(CLIENT_REASONS)}")
    if reason in _ADDS_STOCK and isinstance(delta_units, int) and delta_units < 0:
        raise Invalid(f"A '{reason}' adjustment adds stock, so delta_units must be positive")
    if reason == "loss" and isinstance(delta_units, int) and delta_units > 0:
        raise Invalid("A 'loss' adjustment removes stock, so delta_units must be negative")
    return apply_movement(conn, clock, plant_id, delta_units, reason, note=note)


def set_stock(
    conn: sqlite3.Connection,
    clock: Clock,
    plant_id: int,
    target_units: int,
    reason: str,
    *,
    ref_type: str | None = None,
    ref_id: int | None = None,
    note: str | None = None,
) -> int:
    """Bring stock to an exact count by writing a movement for the difference.

    Returns the difference. Writes nothing when the count already matches.
    """
    row = conn.execute("SELECT stock_units FROM plants WHERE id = ?", (plant_id,)).fetchone()
    if row is None:
        raise NotFound(f"Plant {plant_id} does not exist")
    delta = target_units - row["stock_units"]
    if delta != 0:
        apply_movement(
            conn,
            clock,
            plant_id,
            delta,
            reason,
            ref_type=ref_type,
            ref_id=ref_id,
            note=note,
            allow_negative=True,
        )
    return delta


def list_movements(conn: sqlite3.Connection, plant_id: int, limit: int = 100) -> list[dict]:
    """A plant's stock movements, newest first."""
    rows = conn.execute(
        "SELECT id, plant_id, delta_units, reason, ref_type, ref_id, note, created_at "
        "FROM stock_movements WHERE plant_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
        (plant_id, limit),
    ).fetchall()
    return [dict(row) for row in rows]


def invariant_violations(conn: sqlite3.Connection) -> list[dict]:
    """Plants whose stock_units differs from the sum of their movements. Should be empty."""
    rows = conn.execute(
        "SELECT p.id AS plant_id, p.name, p.stock_units, "
        "       COALESCE(SUM(m.delta_units), 0) AS movement_total "
        "FROM plants p LEFT JOIN stock_movements m ON m.plant_id = p.id "
        "GROUP BY p.id HAVING p.stock_units <> COALESCE(SUM(m.delta_units), 0)"
    ).fetchall()
    return [dict(row) for row in rows]
