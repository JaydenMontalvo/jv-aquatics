"""App settings, kept in the settings table as JSON values.

Only settings that have been changed are stored, so changing a default later
reaches every shop that never touched that setting.
"""

from __future__ import annotations

import json
import sqlite3

from jvaq.db import transaction
from jvaq.errors import Invalid

DEFAULTS: dict[str, object] = {
    "shop_name": "JV Aquatics",
    "currency": "USD",
    # Off by default: whether Etsy sales records may be shown to the assistant is the
    # shop owner's decision to make after reading Etsy's terms. See docs/api.md.
    "assistant_can_see_etsy_records": False,
    "assistant_model": "sonnet",
}


def get_settings(conn: sqlite3.Connection) -> dict:
    stored = {
        row["key"]: json.loads(row["value"])
        for row in conn.execute("SELECT key, value FROM settings")
    }
    return {key: stored.get(key, default) for key, default in DEFAULTS.items()}


def update_settings(conn: sqlite3.Connection, changes: dict) -> dict:
    """Change some settings. Unknown keys and values of the wrong type are rejected."""
    cleaned: dict[str, object] = {}
    for key, value in changes.items():
        if key not in DEFAULTS:
            raise Invalid(f"Unknown setting '{key}'")
        if isinstance(DEFAULTS[key], bool):
            if not isinstance(value, bool):
                raise Invalid(f"{key} must be true or false")
        else:
            if not isinstance(value, str) or not value.strip():
                raise Invalid(f"{key} must be text and cannot be empty")
            value = value.strip()
        cleaned[key] = value
    with transaction(conn):
        for key, value in cleaned.items():
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) "
                "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                (key, json.dumps(value)),
            )
    return get_settings(conn)
