"""Shared test helpers."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient

from jvaq.clock import Clock, FixedClock
from jvaq.services import listings, plants, stock

DATA = Path(__file__).parent / "data"


OPENED_AT = "2026-01-01T09:00:00Z"


def assert_stock_invariant(conn: sqlite3.Connection) -> None:
    """Every plant's stock_units equals the sum of its movements."""
    assert stock.invariant_violations(conn) == []


def stock_of(conn: sqlite3.Connection, plant_id: int) -> int:
    return conn.execute("SELECT stock_units FROM plants WHERE id = ?", (plant_id,)).fetchone()[0]


def make_plant(
    conn: sqlite3.Connection, clock: Clock, name: str = "Rotala", stock_units: int = 100, **fields
) -> dict:
    data = {
        "name": name,
        "category": "stem",
        "unit_name": "stem",
        "bundle_size": 5,
        "price_cents": 650,
        **fields,
    }
    # Opening stock is a count, and sales older than a plant's last count do not change
    # stock. The fixture sales are dated in the weeks before the tests' "now", so the
    # plants are opened well before them.
    return plants.create_plant(conn, FixedClock(OPENED_AT), data, opening_units=stock_units)


def make_listing(conn: sqlite3.Connection, clock: Clock, plant_id: int, title: str, **fields):
    data = {"plant_id": plant_id, "title": title, "units_per_sale": 5, **fields}
    return listings.create_listing(conn, clock, data)


def make_shop(conn: sqlite3.Connection, clock: Clock) -> dict[str, dict]:
    """Two plants with the Etsy listings the fixture files refer to."""
    rotala = make_plant(conn, clock, "Rotala", 100, scientific_name="Rotala rotundifolia")
    moss = make_plant(
        conn, clock, "Java Moss", 10, category="moss", unit_name="portion", bundle_size=1
    )
    make_listing(
        conn,
        clock,
        rotala["id"],
        "Rotala Rotundifolia, 5 Stems",
        external_listing_id="1501",
        sku="ROT-5",
    )
    make_listing(
        conn,
        clock,
        moss["id"],
        "Java Moss Portion",
        external_listing_id="1502",
        sku="JMOSS-1",
        units_per_sale=1,
    )
    return {"rotala": rotala, "moss": moss}


def preview(client: TestClient, kind: str, content: bytes | str, filename: str = "file.csv"):
    if isinstance(content, str):
        content = content.encode("utf-8")
    return client.post(
        "/api/imports/preview",
        data={"kind": kind},
        files={"file": (filename, content, "text/csv")},
    )


def import_file(client: TestClient, kind: str, content: bytes | str) -> dict:
    """Preview then commit, asserting both succeed. Returns the ImportResult."""
    previewed = preview(client, kind, content)
    assert previewed.status_code == 200, previewed.text
    committed = client.post("/api/imports/commit", json={"token": previewed.json()["token"]})
    assert committed.status_code == 200, committed.text
    return committed.json()


def table_counts(conn: sqlite3.Connection) -> dict[str, int]:
    tables = [row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")]
    return {table: conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in tables}


def all_text(conn: sqlite3.Connection) -> str:
    """Every value in every table, joined. For checking something was never stored."""
    parts = []
    for table in table_counts(conn):
        for row in conn.execute(f"SELECT * FROM {table}"):
            parts.extend(str(value) for value in row)
    return "\n".join(parts)
