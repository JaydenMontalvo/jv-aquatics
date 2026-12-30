"""Listings: how a plant is sold on a channel, and how many units one sale contains.

Imported sales are matched to a plant through these (see imports/matching.py).
"""

from __future__ import annotations

import sqlite3

from jvaq.clock import Clock
from jvaq.db import transaction
from jvaq.errors import Conflict, Invalid
from jvaq.services._common import clean_int, clean_text, require_reference, require_row

_FIELDS = ("plant_id", "title", "units_per_sale", "external_listing_id", "sku", "price_cents")

_SELECT = "SELECT l.*, p.name AS plant_name FROM listings l JOIN plants p ON p.id = l.plant_id"


def to_listing(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "plant_id": row["plant_id"],
        "plant_name": row["plant_name"],
        "channel": row["channel"],
        "external_listing_id": row["external_listing_id"],
        "sku": row["sku"],
        "title": row["title"],
        "units_per_sale": row["units_per_sale"],
        "price_cents": row["price_cents"],
        "active": bool(row["active"]),
        "created_at": row["created_at"],
    }


def list_listings(conn: sqlite3.Connection, plant_id: int | None = None) -> list[dict]:
    where, params = ("WHERE l.plant_id = ?", (plant_id,)) if plant_id is not None else ("", ())
    rows = conn.execute(
        f"{_SELECT} {where} ORDER BY p.name COLLATE NOCASE, l.units_per_sale, l.id", params
    ).fetchall()
    return [to_listing(row) for row in rows]


def get_listing(conn: sqlite3.Connection, listing_id: int) -> dict:
    require_row(conn, "listings", listing_id, "Listing")
    row = conn.execute(f"{_SELECT} WHERE l.id = ?", (listing_id,)).fetchone()
    return to_listing(row)


def _clean(conn: sqlite3.Connection, data: dict) -> dict:
    unknown = set(data) - set(_FIELDS) - {"active"}
    if unknown:
        raise Invalid(f"Unknown listing field: {', '.join(sorted(unknown))}")
    out: dict[str, object] = {}
    if "plant_id" in data:
        plant_id = clean_int(data["plant_id"], "plant_id")
        require_reference(conn, "plants", plant_id, "Plant")
        out["plant_id"] = plant_id
    if "title" in data:
        out["title"] = clean_text(data["title"], "title", required=True)
    if "units_per_sale" in data:
        out["units_per_sale"] = clean_int(data["units_per_sale"], "units_per_sale", minimum=1)
    if "external_listing_id" in data:
        out["external_listing_id"] = clean_text(data["external_listing_id"], "external_listing_id")
    if "sku" in data:
        out["sku"] = clean_text(data["sku"], "sku")
    if "price_cents" in data:
        out["price_cents"] = clean_int(data["price_cents"], "price_cents", minimum=0, optional=True)
    if "active" in data:
        if not isinstance(data["active"], bool):
            raise Invalid("active must be true or false")
        out["active"] = int(data["active"])
    return out


def _check_external_id_free(
    conn: sqlite3.Connection, external_listing_id: str | None, except_id: int | None = None
) -> None:
    if external_listing_id is None:
        return
    row = conn.execute(
        "SELECT id FROM listings WHERE channel = 'etsy' AND external_listing_id = ?",
        (external_listing_id,),
    ).fetchone()
    if row is not None and row["id"] != except_id:
        raise Conflict(f"A listing with Etsy listing id {external_listing_id} already exists")


def create_listing(conn: sqlite3.Connection, clock: Clock, data: dict) -> dict:
    for field in ("plant_id", "title", "units_per_sale"):
        if data.get(field) is None:
            raise Invalid(f"{field} is required")
    values = _clean(conn, data)
    values.pop("active", None)
    _check_external_id_free(conn, values.get("external_listing_id"))
    columns = [*values, "channel", "created_at"]
    with transaction(conn):
        cursor = conn.execute(
            f"INSERT INTO listings ({', '.join(columns)}) "
            f"VALUES ({', '.join('?' for _ in columns)})",
            [*values.values(), "etsy", clock.timestamp()],
        )
    return get_listing(conn, cursor.lastrowid)


def update_listing(conn: sqlite3.Connection, listing_id: int, changes: dict) -> dict:
    require_row(conn, "listings", listing_id, "Listing")
    values = _clean(conn, changes)
    if "external_listing_id" in values:
        _check_external_id_free(conn, values["external_listing_id"], except_id=listing_id)
    if values:
        assignments = ", ".join(f"{column} = ?" for column in values)
        with transaction(conn):
            conn.execute(
                f"UPDATE listings SET {assignments} WHERE id = ?", [*values.values(), listing_id]
            )
    return get_listing(conn, listing_id)


def delete_listing(conn: sqlite3.Connection, listing_id: int) -> None:
    """Remove a listing. Sales already matched through it keep their plant."""
    require_row(conn, "listings", listing_id, "Listing")
    with transaction(conn):
        conn.execute("DELETE FROM listings WHERE id = ?", (listing_id,))
