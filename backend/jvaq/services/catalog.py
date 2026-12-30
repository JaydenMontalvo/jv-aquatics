"""The reference catalog of aquarium plant species.

Loaded from data/reference/catalog_plants.csv, whose columns are those of the
catalog_plants table minus `id`, with booleans written as 0 or 1. Used to suggest
species the shop does not stock and to block ones that are illegal to ship.
"""

from __future__ import annotations

import csv
import sqlite3
from pathlib import Path

from jvaq.db import transaction
from jvaq.errors import Invalid

COLUMNS = (
    "common_name",
    "scientific_name",
    "category",
    "difficulty",
    "growth_rate",
    "needs_co2",
    "propagation",
    "search_terms",
    "federal_noxious",
    "restriction_note",
)
_FLAGS = ("needs_co2", "federal_noxious")
_OPTIONAL_TEXT = ("propagation", "search_terms", "restriction_note")


def load_catalog(conn: sqlite3.Connection, path: Path) -> int:
    """Load the catalog CSV, updating species already present (by scientific name).

    Returns how many species were loaded. A missing file loads nothing: the app
    works without a catalog, it just has no expansion suggestions.
    """
    if not path.is_file():
        return 0
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        missing = [column for column in COLUMNS if column not in (reader.fieldnames or [])]
        if missing:
            raise Invalid(f"{path.name} is missing columns: {', '.join(missing)}")
        records = [_clean(row, path.name, reader.line_num) for row in reader]

    updates = ", ".join(
        f"{column} = excluded.{column}" for column in COLUMNS if column != "scientific_name"
    )
    with transaction(conn):
        conn.executemany(
            f"INSERT INTO catalog_plants ({', '.join(COLUMNS)}) "
            f"VALUES ({', '.join('?' for _ in COLUMNS)}) "
            f"ON CONFLICT (scientific_name) DO UPDATE SET {updates}",
            records,
        )
    return len(records)


def _clean(row: dict, filename: str, line: int) -> tuple:
    record = {column: (row.get(column) or "").strip() for column in COLUMNS}
    for column in ("common_name", "scientific_name", "category", "difficulty", "growth_rate"):
        if not record[column]:
            raise Invalid(f"{filename} line {line}: {column} is empty")
    for column in _FLAGS:
        if record[column] not in ("", "0", "1"):
            raise Invalid(f"{filename} line {line}: {column} must be 0 or 1")
        record[column] = int(record[column] or 0)
    for column in _OPTIONAL_TEXT:
        record[column] = record[column] or None
    return tuple(record[column] for column in COLUMNS)


def stocked_plant_ids(conn: sqlite3.Connection) -> dict[int, sqlite3.Row]:
    """Catalog id to the shop plant that stocks it.

    A plant stocks a species when it is linked by catalog_id, or when its scientific
    name is the same ignoring case. An active plant wins over an inactive one.
    """
    rows = conn.execute(
        "SELECT c.id AS catalog_id, p.id AS plant_id, p.name, p.active "
        "FROM catalog_plants c JOIN plants p "
        "  ON p.catalog_id = c.id "
        "  OR lower(trim(p.scientific_name)) = lower(trim(c.scientific_name)) "
        "ORDER BY p.active, p.id DESC"
    ).fetchall()
    return {row["catalog_id"]: row for row in rows}


def list_catalog(conn: sqlite3.Connection, search: str | None = None) -> list[dict]:
    """Catalog species by common name, optionally filtered by a search over the names."""
    params: tuple = ()
    where = ""
    if search and search.strip():
        like = f"%{search.strip()}%"
        where = "WHERE common_name LIKE ? OR scientific_name LIKE ? OR search_terms LIKE ?"
        params = (like, like, like)
    rows = conn.execute(
        f"SELECT * FROM catalog_plants {where} ORDER BY common_name COLLATE NOCASE", params
    ).fetchall()
    stocked = stocked_plant_ids(conn)
    return [
        {
            "id": row["id"],
            "common_name": row["common_name"],
            "scientific_name": row["scientific_name"],
            "category": row["category"],
            "difficulty": row["difficulty"],
            "growth_rate": row["growth_rate"],
            "needs_co2": bool(row["needs_co2"]),
            "propagation": row["propagation"],
            "federal_noxious": bool(row["federal_noxious"]),
            "restriction_note": row["restriction_note"],
            "stocked_plant_id": stocked[row["id"]]["plant_id"] if row["id"] in stocked else None,
        }
        for row in rows
    ]
