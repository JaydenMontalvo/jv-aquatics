"""Expenses: what the shop spends, by category and day."""

from __future__ import annotations

import sqlite3

from jvaq.clock import Clock
from jvaq.db import transaction
from jvaq.services._common import clean_date, clean_int, clean_text, require_row

_COLUMNS = "id, category, amount_cents, spent_on, note"


def list_expenses(
    conn: sqlite3.Connection, date_from: str | None = None, date_to: str | None = None
) -> list[dict]:
    """Expenses, newest first, optionally limited to a date range (inclusive)."""
    clauses, params = [], []
    if date_from:
        clauses.append("spent_on >= ?")
        params.append(clean_date(date_from, "from"))
    if date_to:
        clauses.append("spent_on <= ?")
        params.append(clean_date(date_to, "to"))
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"SELECT {_COLUMNS} FROM expenses {where} ORDER BY spent_on DESC, id DESC", params
    ).fetchall()
    return [dict(row) for row in rows]


def create_expense(
    conn: sqlite3.Connection,
    clock: Clock,
    category: str,
    amount_cents: int,
    spent_on: str,
    note: str | None = None,
) -> dict:
    values = (
        clean_text(category, "category", required=True),
        clean_int(amount_cents, "amount_cents", minimum=0),
        clean_date(spent_on, "spent_on"),
        clean_text(note, "note"),
        clock.timestamp(),
    )
    with transaction(conn):
        cursor = conn.execute(
            "INSERT INTO expenses (category, amount_cents, spent_on, note, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            values,
        )
    row = conn.execute(
        f"SELECT {_COLUMNS} FROM expenses WHERE id = ?", (cursor.lastrowid,)
    ).fetchone()
    return dict(row)


def delete_expense(conn: sqlite3.Connection, expense_id: int) -> None:
    require_row(conn, "expenses", expense_id, "Expense")
    with transaction(conn):
        conn.execute("DELETE FROM expenses WHERE id = ?", (expense_id,))
