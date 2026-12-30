"""Small validation helpers shared by the services."""

from __future__ import annotations

import sqlite3
from datetime import date, datetime, timedelta

from jvaq.clock import UTC, to_timestamp
from jvaq.errors import Invalid, NotFound

# A sale or movement recorded with only a date is placed at midday, so it stays on
# the same calendar day whatever is later done with the timestamp.
MIDDAY = "T12:00:00Z"

# SQL for "which order is this sale line part of". Lines of one Etsy order share its
# order id; a sale with no order id is an order of its own.
ORDER_KEY = "COALESCE(channel || ':' || external_order_id, 'sale:' || id)"


def require_row(conn: sqlite3.Connection, table: str, row_id: int, label: str) -> sqlite3.Row:
    """Fetch a row by id or raise NotFound. `table` is always a literal from our own code."""
    row = conn.execute(f"SELECT * FROM {table} WHERE id = ?", (row_id,)).fetchone()
    if row is None:
        raise NotFound(f"{label} {row_id} does not exist")
    return row


def require_reference(conn: sqlite3.Connection, table: str, row_id: int, label: str) -> sqlite3.Row:
    """Like require_row, for an id sent in a request body: a bad one is invalid input."""
    row = conn.execute(f"SELECT * FROM {table} WHERE id = ?", (row_id,)).fetchone()
    if row is None:
        raise Invalid(f"{label} {row_id} does not exist")
    return row


def clean_text(value: object, field: str, *, required: bool = False) -> str | None:
    """Trim a text field. Empty becomes None, or an error when the field is required."""
    if value is None:
        text = ""
    elif isinstance(value, str):
        text = value.strip()
    else:
        raise Invalid(f"{field} must be text")
    if not text:
        if required:
            raise Invalid(f"{field} is required")
        return None
    return text


def clean_int(
    value: object, field: str, *, minimum: int | None = None, optional: bool = False
) -> int | None:
    """Check a whole number, optionally with a lower bound."""
    if value is None:
        if optional:
            return None
        raise Invalid(f"{field} is required")
    if isinstance(value, bool) or not isinstance(value, int):
        raise Invalid(f"{field} must be a whole number")
    if minimum is not None and value < minimum:
        raise Invalid(f"{field} must be at least {minimum}")
    return value


def clean_date(value: object, field: str) -> str:
    """Check a YYYY-MM-DD date and return it."""
    if isinstance(value, date) and not isinstance(value, datetime):
        return value.isoformat()
    if not isinstance(value, str):
        raise Invalid(f"{field} must be a date like 2026-03-31")
    try:
        return date.fromisoformat(value.strip()).isoformat()
    except ValueError:
        raise Invalid(f"{field} must be a date like 2026-03-31") from None


def clean_timestamp(value: object, field: str) -> str:
    """Accept a date or an ISO 8601 date-time and return a UTC timestamp ending in Z."""
    if not isinstance(value, str) or not value.strip():
        raise Invalid(f"{field} must be a date or an ISO 8601 date and time")
    text = value.strip()
    if len(text) == 10:
        return clean_date(text, field) + MIDDAY
    try:
        moment = datetime.fromisoformat(text.replace("Z", "+00:00").replace("z", "+00:00"))
    except ValueError:
        raise Invalid(f"{field} must be a date or an ISO 8601 date and time") from None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return to_timestamp(moment)


def day_range(today: date, days: int) -> tuple[str, str]:
    """The first and last date of a window of `days` days ending today, inclusive."""
    return (today - timedelta(days=days - 1)).isoformat(), today.isoformat()


def format_money(cents: int) -> str:
    """4.50 for 450. Used in messages only; the currency symbol is the web app's job."""
    return f"{cents // 100}.{cents % 100:02d}"


def plural(count: int, noun: str) -> str:
    """'1 stem', '5 stems'."""
    return f"{count} {noun}" if abs(count) == 1 else f"{count} {noun}s"
