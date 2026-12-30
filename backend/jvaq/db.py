"""SQLite access: one connection helper, schema setup and a transaction helper.

Connections run in autocommit mode, so nothing is held open by accident. Every
write goes through `transaction`, which makes the start and end explicit.
"""

from __future__ import annotations

import itertools
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from jvaq.paths import SCHEMA_PATH

_savepoint_ids = itertools.count(1)


def connect(path: str | Path) -> sqlite3.Connection:
    """Open the database with rows addressable by column name and foreign keys enforced."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    # check_same_thread is off because the web framework may open and use a request's
    # connection on different worker threads. A connection is never shared between
    # requests, so it is still only used by one thread at a time.
    conn = sqlite3.connect(str(path), isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    """Create any missing tables. Safe to run on an existing database."""
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))


@contextmanager
def transaction(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """Run a block atomically: commit if it finishes, roll back if it raises.

    Can be nested. An inner block becomes a savepoint, so a service that opens its
    own transaction can also be called from inside a larger one.
    """
    if conn.in_transaction:
        name = f"sp_{next(_savepoint_ids)}"
        conn.execute(f"SAVEPOINT {name}")
        try:
            yield conn
        except BaseException:
            conn.execute(f"ROLLBACK TO SAVEPOINT {name}")
            conn.execute(f"RELEASE SAVEPOINT {name}")
            raise
        conn.execute(f"RELEASE SAVEPOINT {name}")
        return

    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")
