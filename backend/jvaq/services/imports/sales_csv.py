"""Past sales from the shop's own records.

Columns: date, plant, quantity, price; optional units_per_bundle, channel,
customer, note. `quantity` is bundles and `price` is per bundle.

A row whose plant name is not in the app is still imported, with no plant, and
waits in the matching queue under the name it was written down as.

The file has no ids of its own, so each row gets one made from its contents plus a
counter for identical rows. Importing the same file twice therefore adds nothing.
"""

from __future__ import annotations

import hashlib
import sqlite3
from collections import Counter

from jvaq.clock import Clock
from jvaq.services import customers, plants, sales
from jvaq.services._common import MIDDAY, format_money
from jvaq.services.imports.etsy_order_items import ALREADY_COUNTED
from jvaq.services.imports.parsing import (
    Plan,
    PlannedRow,
    parse_cents,
    parse_date,
    parse_int,
    read_table,
)

REQUIRED = ("date", "plant", "quantity", "price")
OPTIONAL = ("units_per_bundle", "channel", "customer", "note")


def plan(conn: sqlite3.Connection, text: str) -> Plan:
    table = read_table(text)
    result = Plan(columns_found=table.columns, columns_missing=table.missing(REQUIRED))
    if result.columns_missing:
        return result

    repeats: Counter[str] = Counter()
    for line, values in table.rows:
        try:
            data = _parse_row(values)
        except ValueError as error:
            label = values.get("plant") or "(no plant)"
            result.rows.append(PlannedRow(line, "invalid", str(error), label))
            continue

        plant = plants.find_by_name(conn, data["plant"])
        if plant is not None:
            data["plant_id"] = plant["id"]
            data["plant"] = plant["name"]
            data["units_per_bundle"] = data["units_per_bundle"] or plant["bundle_size"]
        else:
            data["plant_id"] = None
            data["units_per_bundle"] = data["units_per_bundle"] or 1

        content = "|".join(
            str(data[key]).casefold()
            for key in ("date", "plant", "quantity", "price_cents", "channel", "customer")
        )
        repeats[content] += 1
        digest = hashlib.sha1(f"{content}|{repeats[content]}".encode()).hexdigest()[:20]
        data["line_id"] = f"csv:{digest}"

        summary = (
            f"{data['date']}: {data['quantity']} x {data['plant']} "
            f"({data['units_per_bundle']} per bundle) at {format_money(data['price_cents'])} "
            f"each, {data['channel']}"
        )
        if _already_imported(conn, data):
            status, message = "duplicate", "Already imported"
        elif plant is None:
            status = "unmatched"
            message = f"No plant named '{data['plant']}': it will wait in the matching queue"
        else:
            status, message = "ready", None
            if sales.counted_since(conn, plant["id"], data["date"] + MIDDAY):
                summary += f"; {ALREADY_COUNTED}"
        result.rows.append(PlannedRow(line, status, message, summary, data))
    return result


def _parse_row(values: dict[str, str]) -> dict:
    plant = values.get("plant", "")
    if not plant:
        raise ValueError("plant is missing")
    channel = (values.get("channel") or "side").lower()
    if channel not in sales.CHANNELS:
        raise ValueError(f"channel '{values['channel']}' must be side or etsy")
    units = values.get("units_per_bundle")
    return {
        "date": parse_date(values.get("date", "")),
        "plant": plant,
        "quantity": parse_int(values.get("quantity", ""), "quantity", minimum=1),
        "price_cents": parse_cents(values.get("price", "")),
        "units_per_bundle": parse_int(units, "units_per_bundle", minimum=1) if units else None,
        "channel": channel,
        "customer": values.get("customer") or None,
        "note": values.get("note") or None,
    }


def _already_imported(conn: sqlite3.Connection, data: dict) -> bool:
    return (
        conn.execute(
            "SELECT 1 FROM sales WHERE channel = ? AND external_line_id = ?",
            (data["channel"], data["line_id"]),
        ).fetchone()
        is not None
    )


def apply(conn: sqlite3.Connection, clock: Clock, row: PlannedRow, import_id: int) -> str:
    data = row.data
    customer_id = None
    if data["customer"] and not _already_imported(conn, data):
        customer_id = customers.find_or_create(conn, clock, data["customer"])
    outcome = sales.record_imported_sale(
        conn,
        clock,
        channel=data["channel"],
        source="import",
        quantity=data["quantity"],
        unit_price_cents=data["price_cents"],
        sold_at=data["date"] + MIDDAY,
        plant_id=data["plant_id"],
        units_per_bundle=data["units_per_bundle"],
        auto_match=False,
        customer_id=customer_id,
        external_line_id=data["line_id"],
        listing_title=None if data["plant_id"] else data["plant"],
        note=data["note"],
        import_id=import_id,
    )
    return outcome["status"]
