"""Etsy connection status, for the dashboard and the settings screen."""

from __future__ import annotations

import sqlite3

from jvaq.etsy import store
from jvaq.services import imports


def get_etsy_status(conn: sqlite3.Connection) -> dict:
    """Return an EtsyStatus (see docs/api.md)."""
    try:
        folder = store.folder_of(conn)
    except RuntimeError:
        folder = None
    configured = folder is not None and store.load_credentials(folder) is not None
    saved = store.load_token(folder) if folder is not None else None
    last = conn.execute(
        "SELECT id, created_at FROM imports WHERE kind = 'etsy_api' ORDER BY id DESC LIMIT 1"
    ).fetchone()
    return {
        "configured": configured,
        "connected": configured and saved is not None,
        "shop_id": saved["shop_id"] if saved else None,
        "shop_name": saved["shop_name"] if saved else None,
        "last_sync_at": last["created_at"] if last else None,
        "last_sync": imports.get_import(conn, last["id"]) if last else None,
        "token_expires_at": saved["expires_at"] if saved else None,
    }
