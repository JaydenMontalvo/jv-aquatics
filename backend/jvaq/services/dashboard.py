"""Everything the home screen shows, in one call."""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta

from jvaq.clock import Clock
from jvaq.etsy_status import get_etsy_status
from jvaq.services import batches, plants, sales
from jvaq.services._common import ORDER_KEY

TOTALS_DAYS = 30
READY_SOON_DAYS = 14
RECENT_SALES = 8


def _totals(conn: sqlite3.Connection, first: date, last: date) -> dict:
    span = (first.isoformat(), last.isoformat())
    row = conn.execute(
        "SELECT COALESCE(SUM(quantity * unit_price_cents), 0) AS revenue_cents, "
        f"      COUNT(DISTINCT {ORDER_KEY}) AS orders, "
        "       COALESCE(SUM(quantity), 0) AS bundles "
        "FROM sales WHERE substr(sold_at, 1, 10) BETWEEN ? AND ?",
        span,
    ).fetchone()
    expenses = conn.execute(
        "SELECT COALESCE(SUM(amount_cents), 0) FROM expenses WHERE spent_on BETWEEN ? AND ?", span
    ).fetchone()[0]
    return {**dict(row), "expenses_cents": expenses}


def get_dashboard(conn: sqlite3.Connection, clock: Clock) -> dict:
    today = clock.today()
    period = timedelta(days=TOTALS_DAYS)
    current_start = today - period + timedelta(days=1)

    active = plants.list_plants(conn)
    growing = batches.list_batches(conn, clock, status="growing")
    soon = (today + timedelta(days=READY_SOON_DAYS)).isoformat()
    pending = conn.execute("SELECT COUNT(*) FROM proposals WHERE status = 'pending'").fetchone()[0]

    return {
        "today": today.isoformat(),
        "totals_30d": _totals(conn, current_start, today),
        "totals_prev_30d": _totals(conn, current_start - period, current_start - timedelta(days=1)),
        # A plant with negative stock is listed under negative_stock only: it needs a
        # count before "low" means anything.
        "low_stock": [p for p in active if p["is_low"] and p["stock_units"] >= 0],
        "negative_stock": [p for p in active if p["stock_units"] < 0],
        "unmatched_sales": sales.count_unmatched(conn),
        "overdue_batches": [b for b in growing if b["is_overdue"]],
        "ready_soon_batches": [
            b
            for b in growing
            if b["expected_ready_on"] is not None
            and today.isoformat() <= b["expected_ready_on"] <= soon
        ],
        "pending_proposals": pending,
        "recent_sales": sales.list_sales(conn, limit=RECENT_SALES)["items"],
        "etsy": get_etsy_status(conn),
    }
