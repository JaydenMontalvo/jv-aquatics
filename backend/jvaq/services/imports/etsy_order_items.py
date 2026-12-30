"""The "Order Items" CSV from Etsy Shop Manager (Settings > Options > Download Data).

One row is one listing bought in one order. For this shop `Quantity` is BUNDLES:
a buyer who takes 2 of a "5 stems" listing bought 2 bundles, 10 stems. The bundle
size is not in the file; it comes from the matched listing's `units_per_sale`.
`Price` is per item, so it is stored as the per-bundle price.

NOTE: the column names below are taken from Etsy's documented export format and
have not yet been checked against a file downloaded from a live shop. If an import
reports a missing column, compare these names with the file's header row first.

Privacy: buyer names and shipping addresses (`Buyer`, `Ship Name`, `Ship Address1`
and the rest) are in the file but are deliberately never read or stored.
"""

from __future__ import annotations

import sqlite3

from jvaq.clock import Clock
from jvaq.services import sales
from jvaq.services._common import MIDDAY, format_money
from jvaq.services.imports.matching import find_listing
from jvaq.services.imports.parsing import (
    Plan,
    PlannedRow,
    parse_cents,
    parse_date,
    parse_int,
    read_table,
)

# Without these a row cannot become a sale.
REQUIRED = ("Sale Date", "Item Name", "Quantity", "Price", "Order ID", "Transaction ID")

# Used when present. Without `Transaction ID` the line id falls back to the order
# id, title and a counter; without `Listing ID` and `SKU`, matching is by title only.
OPTIONAL = ("Listing ID", "SKU")

# Every other column Etsy documents for this export. Listed so the reader can see
# they are known and ignored on purpose; none of them is read.
IGNORED = (
    "Buyer",
    "Coupon Code",
    "Coupon Details",
    "Discount Amount",
    "Shipping Discount",
    "Order Shipping",
    "Order Sales Tax",
    "Item Total",
    "Currency",
    "Date Paid",
    "Date Shipped",
    "Ship Name",
    "Ship Address1",
    "Ship Address2",
    "Ship City",
    "Ship State",
    "Ship Zipcode",
    "Ship Country",
    "Variations",
    "Order Type",
    "Listings Type",
    "Payment Type",
    "InPerson Discount",
    "InPerson Location",
    "VAT Paid by Buyer",
)

CHANNEL = "etsy"
ALREADY_COUNTED = "sold before this plant's stock was last counted, so the count stays as it is"


def plan(conn: sqlite3.Connection, text: str) -> Plan:
    table = read_table(text)
    result = Plan(columns_found=table.columns, columns_missing=table.missing(REQUIRED))
    if result.columns_missing:
        return result

    seen: set[str] = set()
    for line, values in table.rows:
        title = values.get("item name", "")
        try:
            data = _parse_row(values)
        except ValueError as error:
            result.rows.append(PlannedRow(line, "invalid", str(error), title or "(no item name)"))
            continue

        what = f"{data['date']}: {data['quantity']} x '{title}' at {format_money(data['price'])}"
        if data["line_id"] in seen or _already_imported(conn, data["line_id"]):
            result.rows.append(PlannedRow(line, "duplicate", "Already imported", what, data))
            continue
        seen.add(data["line_id"])

        listing = find_listing(
            conn, external_listing_id=data["listing_id"], sku=data["sku"], title=title
        )
        if listing is None:
            data["plant_id"] = data["units_per_bundle"] = None
            message = "No listing matches this item: it will wait in the matching queue"
            result.rows.append(PlannedRow(line, "unmatched", message, what, data))
            continue

        data["plant_id"] = listing["plant_id"]
        data["units_per_bundle"] = listing["units_per_sale"]
        plant = conn.execute(
            "SELECT name, unit_name FROM plants WHERE id = ?", (listing["plant_id"],)
        ).fetchone()
        units = data["quantity"] * listing["units_per_sale"]
        if sales.counted_since(conn, listing["plant_id"], data["date"] + MIDDAY):
            effect = f"{plant['name']}, {ALREADY_COUNTED}"
        else:
            effect = f"takes {units} {plant['unit_name']}(s) of {plant['name']} from stock"
        summary = f"{what}: {effect}"
        result.rows.append(PlannedRow(line, "ready", None, summary, data))
    return result


def _parse_row(values: dict[str, str]) -> dict:
    title = values.get("item name", "")
    if not title:
        raise ValueError("Item Name is missing")
    order_id = values.get("order id", "")
    if not order_id:
        raise ValueError("Order ID is missing")
    transaction_id = values.get("transaction id", "")
    if not transaction_id:
        raise ValueError("Transaction ID is missing")
    return {
        "date": parse_date(values.get("sale date", ""), "Sale Date"),
        "title": title,
        "quantity": parse_int(values.get("quantity", ""), "Quantity", minimum=1),
        "price": parse_cents(values.get("price", ""), "Price"),
        "order_id": order_id,
        "listing_id": values.get("listing id") or None,
        "sku": values.get("sku") or None,
        "line_id": line_id(order_id, transaction_id),
    }


def line_id(order_id: str, transaction_id: str) -> str:
    """The id that makes a re-import skip a line it has already stored.

    Etsy's transaction id identifies one line of one order. The Etsy sync builds the
    same id from the same two numbers (`jvaq.etsy.client.receipt_lines`), so an order
    that arrives once from a file and once from the sync is stored once.
    """
    return f"{order_id}-{transaction_id}"


def _already_imported(conn: sqlite3.Connection, external_line_id: str) -> bool:
    return (
        conn.execute(
            "SELECT 1 FROM sales WHERE channel = ? AND external_line_id = ?",
            (CHANNEL, external_line_id),
        ).fetchone()
        is not None
    )


def apply(conn: sqlite3.Connection, clock: Clock, row: PlannedRow, import_id: int) -> str:
    data = row.data
    outcome = sales.record_imported_sale(
        conn,
        clock,
        channel=CHANNEL,
        source="etsy_csv",
        quantity=data["quantity"],
        unit_price_cents=data["price"],
        sold_at=data["date"] + MIDDAY,
        plant_id=data["plant_id"],
        units_per_bundle=data["units_per_bundle"],
        auto_match=False,
        external_order_id=data["order_id"],
        external_line_id=data["line_id"],
        external_listing_id=data["listing_id"],
        sku=data["sku"],
        listing_title=data["title"],
        import_id=import_id,
    )
    return outcome["status"]
