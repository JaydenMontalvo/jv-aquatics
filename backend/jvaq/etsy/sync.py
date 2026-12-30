"""Pull the shop's orders from Etsy into the sales table."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timedelta, timezone

from jvaq.clock import Clock
from jvaq.db import transaction
from jvaq.errors import Invalid
from jvaq.etsy import store
from jvaq.etsy.client import BadReceipt, EtsyClient, EtsyError, receipt_lines
from jvaq.services import imports, sales

# Each sync re-reads a few days before the newest sale already stored. Lines that are
# already in the database are skipped by their id, so overlap costs nothing and guards
# against an order that was still being paid for during the previous sync.
OVERLAP_DAYS = 3


def _since_epoch(conn: sqlite3.Connection, since: str | None) -> int | None:
    if since:
        try:
            moment = datetime.fromisoformat(since.replace("Z", "+00:00"))
        except ValueError:
            raise Invalid("since must be a date or timestamp, for example 2026-01-31") from None
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        return int(moment.timestamp())
    newest = conn.execute("SELECT MAX(sold_at) FROM sales WHERE source = 'etsy_api'").fetchone()[0]
    if newest is None:
        return None  # first sync: everything Etsy has
    moment = datetime.fromisoformat(newest.replace("Z", "+00:00")) - timedelta(days=OVERLAP_DAYS)
    return int(moment.timestamp())


def sync(
    conn: sqlite3.Connection, clock: Clock, client: EtsyClient, since: str | None = None
) -> dict:
    """Fetch receipts and store their lines. Returns the import record."""
    folder = store.folder_of(conn)
    saved = store.load_token(folder)
    if saved is None:
        raise Invalid("Etsy is not connected yet")
    token = store.token_of(saved)
    shop = {"shop_id": saved["shop_id"], "shop_name": saved["shop_name"]}
    try:
        if token.expired(clock.now()):
            token = client.refresh(token, clock.now())
            store.save_token(folder, token, shop)
        receipts = client.receipts(token, shop["shop_id"], _since_epoch(conn, since))
    except EtsyError as error:
        raise Invalid(str(error)) from error

    tally = {"imported": 0, "unmatched": 0, "duplicate": 0}
    problems: list[dict] = []
    total = 0
    with transaction(conn):
        import_id = conn.execute(
            "INSERT INTO imports (kind, filename, created_at) VALUES ('etsy_api', NULL, ?)",
            (clock.timestamp(),),
        ).lastrowid
        for receipt in receipts:
            try:
                lines = receipt_lines(receipt)
            except BadReceipt as bad:
                total += 1
                problems.append({"line": total, "message": f"An order was skipped: {bad}"})
                continue
            for line in lines:
                total += 1
                outcome = sales.record_imported_sale(
                    conn, clock, channel="etsy", source="etsy_api", import_id=import_id, **line
                )
                tally[outcome["status"]] += 1
        conn.execute(
            "UPDATE imports SET rows_total = ?, rows_imported = ?, rows_duplicate = ?, "
            "rows_unmatched = ?, rows_invalid = ?, detail = ? WHERE id = ?",
            (
                total,
                tally["imported"] + tally["unmatched"],
                tally["duplicate"],
                tally["unmatched"],
                len(problems),
                json.dumps(problems) if problems else None,
                import_id,
            ),
        )
    return imports.get_import(conn, import_id)
