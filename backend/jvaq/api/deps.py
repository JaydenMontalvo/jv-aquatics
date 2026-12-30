"""Per-request dependencies: a database connection, the clock, the preview store."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, Request

from jvaq import db
from jvaq.clock import Clock
from jvaq.services.imports import PreviewStore


def get_conn(request: Request) -> Iterator[sqlite3.Connection]:
    """One connection per request, closed when the request ends."""
    conn = db.connect(request.app.state.db_path)
    try:
        yield conn
    finally:
        conn.close()


def get_clock(request: Request) -> Clock:
    return request.app.state.clock


def get_preview_store(request: Request) -> PreviewStore:
    return request.app.state.preview_store


Conn = Annotated[sqlite3.Connection, Depends(get_conn)]
AppClock = Annotated[Clock, Depends(get_clock)]
Previews = Annotated[PreviewStore, Depends(get_preview_store)]
