"""Customers of in-person and side sales.

Etsy buyers are never stored here: the Etsy import ignores buyer names and addresses.
"""

from __future__ import annotations

import sqlite3

from jvaq.clock import Clock
from jvaq.db import transaction
from jvaq.errors import Invalid
from jvaq.services._common import clean_text, require_row

_FIELDS = ("name", "contact", "notes")


def list_customers(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute("SELECT * FROM customers ORDER BY name COLLATE NOCASE, id").fetchall()
    return [dict(row) for row in rows]


def get_customer(conn: sqlite3.Connection, customer_id: int) -> dict:
    return dict(require_row(conn, "customers", customer_id, "Customer"))


def create_customer(
    conn: sqlite3.Connection,
    clock: Clock,
    name: str,
    contact: str | None = None,
    notes: str | None = None,
) -> dict:
    values = (
        clean_text(name, "name", required=True),
        clean_text(contact, "contact"),
        clean_text(notes, "notes"),
        clock.timestamp(),
    )
    with transaction(conn):
        cursor = conn.execute(
            "INSERT INTO customers (name, contact, notes, created_at) VALUES (?, ?, ?, ?)", values
        )
    return get_customer(conn, cursor.lastrowid)


def update_customer(conn: sqlite3.Connection, customer_id: int, changes: dict) -> dict:
    require_row(conn, "customers", customer_id, "Customer")
    unknown = set(changes) - set(_FIELDS)
    if unknown:
        raise Invalid(f"Unknown customer field: {', '.join(sorted(unknown))}")
    values = {
        field: clean_text(changes[field], field, required=field == "name") for field in changes
    }
    if values:
        assignments = ", ".join(f"{column} = ?" for column in values)
        with transaction(conn):
            conn.execute(
                f"UPDATE customers SET {assignments} WHERE id = ?", [*values.values(), customer_id]
            )
    return get_customer(conn, customer_id)


def find_or_create(conn: sqlite3.Connection, clock: Clock, name: str) -> int:
    """The id of the customer with this name (ignoring case), created if new."""
    name = clean_text(name, "customer", required=True)
    row = conn.execute(
        "SELECT id FROM customers WHERE lower(name) = lower(?) ORDER BY id LIMIT 1", (name,)
    ).fetchone()
    if row is not None:
        return row["id"]
    return create_customer(conn, clock, name)["id"]
