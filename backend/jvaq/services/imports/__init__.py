"""File imports, always in two steps.

`preview` parses and checks a file without writing anything, and hands back a token.
`commit` takes the token and writes what the preview showed, in one transaction,
and records the file in the `imports` table. Nothing reaches the database before
a person has seen what the file contains.

Previews are held in memory for 30 minutes. That is enough for a single-user local
app: a restart only means previewing the file again.
"""

from __future__ import annotations

import json
import secrets
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timedelta

from jvaq.clock import Clock
from jvaq.db import transaction
from jvaq.errors import Invalid
from jvaq.services.imports import etsy_order_items, google_trends, sales_csv, stock_csv
from jvaq.services.imports.parsing import Plan, decode

HANDLERS = {
    "stock": stock_csv,
    "sales": sales_csv,
    "etsy_order_items": etsy_order_items,
    "google_trends": google_trends,
}

PREVIEW_TTL = timedelta(minutes=30)
PREVIEW_ROW_LIMIT = 200
# How many per-row problems are kept with the import record.
DETAIL_LIMIT = 500

_RESULT_COLUMNS = (
    "id, kind, filename, rows_total, rows_imported, rows_duplicate, rows_unmatched, "
    "rows_invalid, created_at"
)


@dataclass
class _Pending:
    kind: str
    filename: str
    plan: Plan
    can_commit: bool
    expires_at: datetime


class PreviewStore:
    """Previews waiting to be committed, keyed by a random token."""

    def __init__(self) -> None:
        self._pending: dict[str, _Pending] = {}

    def put(self, pending: _Pending, now: datetime) -> str:
        self._drop_expired(now)
        token = secrets.token_urlsafe(24)
        self._pending[token] = pending
        return token

    def get(self, token: str, now: datetime) -> _Pending | None:
        self._drop_expired(now)
        return self._pending.get(token)

    def discard(self, token: str) -> None:
        self._pending.pop(token, None)

    def _drop_expired(self, now: datetime) -> None:
        expired = [token for token, item in self._pending.items() if item.expires_at <= now]
        for token in expired:
            del self._pending[token]


def _count(plan: Plan) -> dict:
    counts = {"total": len(plan.rows), "ready": 0, "duplicate": 0, "unmatched": 0, "invalid": 0}
    for row in plan.rows:
        counts[row.status] += 1
    return counts


def preview(
    conn: sqlite3.Connection,
    clock: Clock,
    store: PreviewStore,
    kind: str,
    filename: str | None,
    data: bytes,
) -> dict:
    """Parse a file and describe what committing it would do. Writes nothing."""
    handler = HANDLERS.get(kind)
    if handler is None:
        raise Invalid(f"kind must be one of: {', '.join(HANDLERS)}")
    plan = handler.plan(conn, decode(data))
    counts = _count(plan)
    # A file of nothing but duplicates can still be committed: it writes no sales,
    # but leaves a record that the file was brought in again.
    can_commit = not plan.columns_missing and counts["total"] > counts["invalid"]
    filename = filename or f"{kind}.csv"
    token = store.put(
        _Pending(kind, filename, plan, can_commit, clock.now() + PREVIEW_TTL), clock.now()
    )
    return {
        "token": token,
        "kind": kind,
        "filename": filename,
        "columns_found": plan.columns_found,
        "columns_missing": plan.columns_missing,
        "can_commit": can_commit,
        "counts": counts,
        "rows": [
            {"line": row.line, "status": row.status, "message": row.message, "summary": row.summary}
            for row in plan.rows[:PREVIEW_ROW_LIMIT]
        ],
    }


def commit(conn: sqlite3.Connection, clock: Clock, store: PreviewStore, token: str) -> dict:
    """Write a previewed file. All of it is stored, or none of it."""
    pending = store.get(token, clock.now())
    if pending is None:
        raise Invalid("This import preview has expired or does not exist. Preview the file again.")
    if not pending.can_commit:
        raise Invalid("This file cannot be imported: fix the problems shown in the preview first.")

    handler = HANDLERS[pending.kind]
    tally = {"imported": 0, "duplicate": 0, "unmatched": 0, "invalid": 0}
    problems = []
    with transaction(conn):
        import_id = conn.execute(
            "INSERT INTO imports (kind, filename, created_at) VALUES (?, ?, ?)",
            (pending.kind, pending.filename, clock.timestamp()),
        ).lastrowid
        for row in pending.plan.rows:
            if row.status == "invalid":
                tally["invalid"] += 1
                problems.append({"line": row.line, "message": row.message})
            elif row.status == "duplicate":
                tally["duplicate"] += 1
            else:
                # 'imported', 'unmatched', or 'duplicate' if the line arrived by
                # another route between the preview and now.
                tally[handler.apply(conn, clock, row, import_id)] += 1
        conn.execute(
            "UPDATE imports SET rows_total = ?, rows_imported = ?, rows_duplicate = ?, "
            "rows_unmatched = ?, rows_invalid = ?, detail = ? WHERE id = ?",
            (
                len(pending.plan.rows),
                tally["imported"] + tally["unmatched"],
                tally["duplicate"],
                tally["unmatched"],
                tally["invalid"],
                json.dumps({"problems": problems[:DETAIL_LIMIT]}) if problems else None,
                import_id,
            ),
        )
    store.discard(token)
    return get_import(conn, import_id)


def get_import(conn: sqlite3.Connection, import_id: int) -> dict:
    row = conn.execute(
        f"SELECT {_RESULT_COLUMNS} FROM imports WHERE id = ?", (import_id,)
    ).fetchone()
    return dict(row)


def list_imports(conn: sqlite3.Connection) -> list[dict]:
    """Every import, newest first."""
    rows = conn.execute(
        f"SELECT {_RESULT_COLUMNS} FROM imports ORDER BY created_at DESC, id DESC"
    ).fetchall()
    return [dict(row) for row in rows]
