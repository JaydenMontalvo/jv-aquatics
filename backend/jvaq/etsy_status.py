"""Etsy connection status for the dashboard.

Placeholder: the Etsy integration is not wired in yet, so the shop is always
reported as not configured.
"""

from __future__ import annotations

import sqlite3


def get_etsy_status(conn: sqlite3.Connection) -> dict:
    """Return an EtsyStatus (see docs/api.md) for a shop with no Etsy connection."""
    return {
        "configured": False,
        "connected": False,
        "shop_id": None,
        "shop_name": None,
        "last_sync_at": None,
        "last_sync": None,
        "token_expires_at": None,
    }
