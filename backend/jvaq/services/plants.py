"""Plants: what the shop grows and sells, and how much is on hand."""

from __future__ import annotations

import sqlite3
from datetime import timedelta

from jvaq.clock import Clock
from jvaq.db import transaction
from jvaq.errors import Conflict, Invalid
from jvaq.services import batches, listings, stock
from jvaq.services._common import ORDER_KEY, clean_int, clean_text, require_reference, require_row

CATEGORIES = ("stem", "rosette", "rhizome", "carpet", "moss", "floating", "bulb", "other")

# Columns a client may set, with the value a new plant gets when one is left out.
_DEFAULTS: dict[str, object] = {
    "name": None,
    "scientific_name": None,
    "category": "other",
    "unit_name": "stem",
    "bundle_size": 1,
    "low_stock_bundles": 0,
    "price_cents": None,
    "cost_cents": None,
    "catalog_id": None,
    "active": True,
    "notes": None,
}


def to_plant(row: sqlite3.Row) -> dict:
    """Shape a plants row as the API's Plant, adding the figures derived from stock."""
    stock_bundles = row["stock_units"] // row["bundle_size"]
    active = bool(row["active"])
    return {
        "id": row["id"],
        "name": row["name"],
        "scientific_name": row["scientific_name"],
        "category": row["category"],
        "unit_name": row["unit_name"],
        "bundle_size": row["bundle_size"],
        "stock_units": row["stock_units"],
        "stock_bundles": stock_bundles,
        "low_stock_bundles": row["low_stock_bundles"],
        "is_low": active and stock_bundles <= row["low_stock_bundles"],
        "price_cents": row["price_cents"],
        "cost_cents": row["cost_cents"],
        "catalog_id": row["catalog_id"],
        "active": active,
        "notes": row["notes"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_plants(conn: sqlite3.Connection, include_inactive: bool = False) -> list[dict]:
    where = "" if include_inactive else "WHERE active = 1"
    rows = conn.execute(f"SELECT * FROM plants {where} ORDER BY name COLLATE NOCASE").fetchall()
    return [to_plant(row) for row in rows]


def get_plant(conn: sqlite3.Connection, plant_id: int) -> dict:
    return to_plant(require_row(conn, "plants", plant_id, "Plant"))


def find_by_name(conn: sqlite3.Connection, name: str) -> sqlite3.Row | None:
    """Look a plant up by name, ignoring case and surrounding spaces."""
    return conn.execute(
        "SELECT * FROM plants WHERE lower(name) = lower(?)", (name.strip(),)
    ).fetchone()


def _clean(conn: sqlite3.Connection, data: dict) -> dict:
    """Validate the fields present in `data` and return them ready to store."""
    unknown = set(data) - set(_DEFAULTS)
    if unknown:
        raise Invalid(f"Unknown plant field: {', '.join(sorted(unknown))}")
    out: dict[str, object] = {}
    if "name" in data:
        out["name"] = clean_text(data["name"], "name", required=True)
    if "scientific_name" in data:
        out["scientific_name"] = clean_text(data["scientific_name"], "scientific_name")
    if "category" in data:
        if data["category"] not in CATEGORIES:
            raise Invalid(f"category must be one of: {', '.join(CATEGORIES)}")
        out["category"] = data["category"]
    if "unit_name" in data:
        out["unit_name"] = clean_text(data["unit_name"], "unit_name", required=True)
    if "bundle_size" in data:
        out["bundle_size"] = clean_int(data["bundle_size"], "bundle_size", minimum=1)
    if "low_stock_bundles" in data:
        out["low_stock_bundles"] = clean_int(
            data["low_stock_bundles"], "low_stock_bundles", minimum=0
        )
    for field in ("price_cents", "cost_cents"):
        if field in data:
            out[field] = clean_int(data[field], field, minimum=0, optional=True)
    if "catalog_id" in data:
        catalog_id = clean_int(data["catalog_id"], "catalog_id", optional=True)
        if catalog_id is not None:
            require_reference(conn, "catalog_plants", catalog_id, "Catalog plant")
        out["catalog_id"] = catalog_id
    if "active" in data:
        if not isinstance(data["active"], bool):
            raise Invalid("active must be true or false")
        out["active"] = int(data["active"])
    if "notes" in data:
        out["notes"] = clean_text(data["notes"], "notes")
    return out


def _check_name_free(conn: sqlite3.Connection, name: str, except_id: int | None = None) -> None:
    existing = find_by_name(conn, name)
    if existing is not None and existing["id"] != except_id:
        raise Conflict(f"A plant named '{existing['name']}' already exists")


def create_plant(
    conn: sqlite3.Connection, clock: Clock, data: dict, opening_units: int = 0
) -> dict:
    """Add a plant. `opening_units` becomes its first stock movement."""
    values = _clean(conn, {**_DEFAULTS, **data})
    opening_units = clean_int(opening_units, "opening_units", minimum=0)
    _check_name_free(conn, values["name"])
    now = clock.timestamp()
    columns = [*values, "created_at", "updated_at"]
    with transaction(conn):
        cursor = conn.execute(
            f"INSERT INTO plants ({', '.join(columns)}) VALUES ({', '.join('?' for _ in columns)})",
            [*values.values(), now, now],
        )
        plant_id = cursor.lastrowid
        if opening_units:
            stock.apply_movement(conn, clock, plant_id, opening_units, "opening")
    return get_plant(conn, plant_id)


def update_plant(conn: sqlite3.Connection, clock: Clock, plant_id: int, changes: dict) -> dict:
    """Change some of a plant's fields. Stock is not one of them: use adjust_stock."""
    require_row(conn, "plants", plant_id, "Plant")
    values = _clean(conn, changes)
    if "name" in values:
        _check_name_free(conn, values["name"], except_id=plant_id)
    if values:
        assignments = ", ".join(f"{column} = ?" for column in values)
        with transaction(conn):
            conn.execute(
                f"UPDATE plants SET {assignments}, updated_at = ? WHERE id = ?",
                [*values.values(), clock.timestamp(), plant_id],
            )
    return get_plant(conn, plant_id)


def adjust_stock(
    conn: sqlite3.Connection,
    clock: Clock,
    plant_id: int,
    delta_units: int,
    reason: str,
    note: str | None = None,
) -> dict:
    """Add or remove units by hand, with a reason. Cannot take stock below zero."""
    stock.adjust(conn, clock, plant_id, delta_units, reason, clean_text(note, "note"))
    return get_plant(conn, plant_id)


def plant_detail(conn: sqlite3.Connection, clock: Clock, plant_id: int) -> dict:
    """A plant with its recent movements, listings, batches and 90-day sales."""
    plant = get_plant(conn, plant_id)
    since = (clock.today() - timedelta(days=89)).isoformat()
    totals = conn.execute(
        "SELECT COALESCE(SUM(quantity), 0) AS bundles, "
        "       COALESCE(SUM(quantity * units_per_bundle), 0) AS units, "
        "       COALESCE(SUM(quantity * unit_price_cents), 0) AS revenue_cents, "
        f"       COUNT(DISTINCT {ORDER_KEY}) AS orders "
        "FROM sales WHERE plant_id = ? AND substr(sold_at, 1, 10) >= ?",
        (plant_id, since),
    ).fetchone()
    return {
        **plant,
        "movements": stock.list_movements(conn, plant_id, limit=100),
        "listings": listings.list_listings(conn, plant_id=plant_id),
        "batches": batches.list_batches(conn, clock, plant_id=plant_id),
        "sales_90d": dict(totals),
    }
