"""Sales: manual side sales, imported sales, and matching imported lines to plants.

A sale is `quantity` bundles of `units_per_bundle` units each, so it takes
quantity * units_per_bundle units out of stock. `stock_applied` records whether it
has done so: an imported line with no plant yet has not.
"""

from __future__ import annotations

import sqlite3

from jvaq.clock import Clock
from jvaq.db import transaction
from jvaq.errors import Conflict, Invalid
from jvaq.services import stock
from jvaq.services._common import (
    clean_date,
    clean_int,
    clean_text,
    clean_timestamp,
    require_reference,
    require_row,
)
from jvaq.services.imports.matching import find_listing, normalize

CHANNELS = ("side", "etsy")
MAX_PAGE = 1000

_SELECT = (
    "SELECT s.*, p.name AS plant_name, c.name AS customer_name "
    "FROM sales s "
    "LEFT JOIN plants p ON p.id = s.plant_id "
    "LEFT JOIN customers c ON c.id = s.customer_id"
)


def to_sale(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "plant_id": row["plant_id"],
        "plant_name": row["plant_name"],
        "channel": row["channel"],
        "source": row["source"],
        "quantity": row["quantity"],
        "units_per_bundle": row["units_per_bundle"],
        "units": row["quantity"] * row["units_per_bundle"],
        "unit_price_cents": row["unit_price_cents"],
        "total_cents": row["quantity"] * row["unit_price_cents"],
        "sold_at": row["sold_at"],
        "customer_id": row["customer_id"],
        "customer_name": row["customer_name"],
        "external_order_id": row["external_order_id"],
        "listing_title": row["listing_title"],
        "sku": row["sku"],
        "note": row["note"],
        "stock_applied": bool(row["stock_applied"]),
    }


def get_sale(conn: sqlite3.Connection, sale_id: int) -> dict:
    require_row(conn, "sales", sale_id, "Sale")
    return to_sale(conn.execute(f"{_SELECT} WHERE s.id = ?", (sale_id,)).fetchone())


def list_sales(
    conn: sqlite3.Connection,
    *,
    date_from: str | None = None,
    date_to: str | None = None,
    channel: str | None = None,
    plant_id: int | None = None,
    unmatched: bool = False,
    limit: int = 200,
    offset: int = 0,
) -> dict:
    """A page of sales, newest first, with the total for the filters.

    `unmatched_total` ignores the filters: it is the size of the matching queue.
    """
    clauses, params = [], []
    if date_from:
        clauses.append("substr(s.sold_at, 1, 10) >= ?")
        params.append(clean_date(date_from, "from"))
    if date_to:
        clauses.append("substr(s.sold_at, 1, 10) <= ?")
        params.append(clean_date(date_to, "to"))
    if channel:
        if channel not in CHANNELS:
            raise Invalid(f"channel must be one of: {', '.join(CHANNELS)}")
        clauses.append("s.channel = ?")
        params.append(channel)
    if plant_id is not None:
        clauses.append("s.plant_id = ?")
        params.append(plant_id)
    if unmatched:
        clauses.append("s.plant_id IS NULL")
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    limit = max(1, min(clean_int(limit, "limit"), MAX_PAGE))
    offset = clean_int(offset, "offset", minimum=0)

    rows = conn.execute(
        f"{_SELECT} {where} ORDER BY s.sold_at DESC, s.id DESC LIMIT ? OFFSET ?",
        [*params, limit, offset],
    ).fetchall()
    total = conn.execute(f"SELECT COUNT(*) FROM sales s {where}", params).fetchone()[0]
    return {
        "items": [to_sale(row) for row in rows],
        "total": total,
        "unmatched_total": count_unmatched(conn),
    }


def count_unmatched(conn: sqlite3.Connection) -> int:
    return conn.execute("SELECT COUNT(*) FROM sales WHERE plant_id IS NULL").fetchone()[0]


def create_manual_sale(
    conn: sqlite3.Connection,
    clock: Clock,
    *,
    plant_id: int,
    quantity: int,
    units_per_bundle: int | None = None,
    unit_price_cents: int | None = None,
    sold_at: str | None = None,
    customer_id: int | None = None,
    note: str | None = None,
) -> dict:
    """Record a side sale. Bundle size and price default to the plant's.

    Rejected when there is not enough stock: a sale typed in by hand that the books
    cannot cover is more likely a typo or a missed count than a real sale.
    """
    plant = require_reference(conn, "plants", clean_int(plant_id, "plant_id"), "Plant")
    quantity = clean_int(quantity, "quantity", minimum=1)
    if units_per_bundle is None:
        units_per_bundle = plant["bundle_size"]
    units_per_bundle = clean_int(units_per_bundle, "units_per_bundle", minimum=1)
    if unit_price_cents is None:
        unit_price_cents = plant["price_cents"]
        if unit_price_cents is None:
            raise Invalid(f"{plant['name']} has no price set, so unit_price_cents is required")
    unit_price_cents = clean_int(unit_price_cents, "unit_price_cents", minimum=0)
    sold_at = clean_timestamp(sold_at, "sold_at") if sold_at else clock.timestamp()
    if customer_id is not None:
        require_reference(conn, "customers", clean_int(customer_id, "customer_id"), "Customer")

    with transaction(conn):
        cursor = conn.execute(
            "INSERT INTO sales (plant_id, channel, source, quantity, units_per_bundle, "
            "unit_price_cents, sold_at, customer_id, note, stock_applied, created_at) "
            "VALUES (?, 'side', 'manual', ?, ?, ?, ?, ?, ?, 1, ?)",
            (
                plant_id,
                quantity,
                units_per_bundle,
                unit_price_cents,
                sold_at,
                customer_id,
                clean_text(note, "note"),
                clock.timestamp(),
            ),
        )
        sale_id = cursor.lastrowid
        stock.apply_movement(
            conn,
            clock,
            plant_id,
            -quantity * units_per_bundle,
            "sale",
            ref_type="sale",
            ref_id=sale_id,
            at=sold_at,
        )
    return get_sale(conn, sale_id)


def record_imported_sale(
    conn: sqlite3.Connection,
    clock: Clock,
    *,
    channel: str,
    source: str,
    quantity: int,
    unit_price_cents: int,
    sold_at: str,
    plant_id: int | None = None,
    units_per_bundle: int | None = None,
    auto_match: bool = True,
    customer_id: int | None = None,
    external_order_id: str | None = None,
    external_line_id: str | None = None,
    external_listing_id: str | None = None,
    sku: str | None = None,
    listing_title: str | None = None,
    note: str | None = None,
    import_id: int | None = None,
) -> dict:
    """Store one sale line that came from a file or from Etsy.

    Returns `{"status": ..., "sale_id": ...}` where status is:
      'duplicate'  a line with this external_line_id is already stored; nothing written
      'imported'   stored against a plant, and its units taken out of stock
      'unmatched'  stored with no plant; stock untouched until someone matches it

    With no `plant_id`, and `auto_match` on, the plant and bundle size are looked up
    from the shop's listings. Imported sales are never refused for lack of stock:
    the shop did sell them, so stock may go negative.

    A sale dated before the plant's stock was last counted does not change stock (see
    `counted_since`), so bringing in old sales cannot undo a count.
    """
    with transaction(conn):
        if external_line_id is not None:
            existing = conn.execute(
                "SELECT id FROM sales WHERE channel = ? AND external_line_id = ?",
                (channel, external_line_id),
            ).fetchone()
            if existing is not None:
                return {"status": "duplicate", "sale_id": existing["id"]}

        if plant_id is None and auto_match:
            listing = find_listing(
                conn,
                external_listing_id=external_listing_id,
                sku=sku,
                title=listing_title,
                channel=channel,
            )
            if listing is not None:
                plant_id = listing["plant_id"]
                units_per_bundle = listing["units_per_sale"]

        cursor = conn.execute(
            "INSERT INTO sales (plant_id, channel, source, quantity, units_per_bundle, "
            "unit_price_cents, sold_at, customer_id, external_order_id, external_line_id, "
            "external_listing_id, sku, listing_title, note, stock_applied, import_id, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)",
            (
                plant_id,
                channel,
                source,
                quantity,
                units_per_bundle or 1,
                unit_price_cents,
                sold_at,
                customer_id,
                external_order_id,
                external_line_id,
                external_listing_id,
                sku,
                listing_title,
                note,
                import_id,
                clock.timestamp(),
            ),
        )
        sale_id = cursor.lastrowid
        if plant_id is None:
            return {"status": "unmatched", "sale_id": sale_id}
        _take_stock(conn, clock, sale_id)
    return {"status": "imported", "sale_id": sale_id}


COUNT_REASONS = ("opening", "import", "count_correction")


def counted_since(conn: sqlite3.Connection, plant_id: int, sold_at: str) -> bool:
    """Was this plant's stock counted after the moment a sale happened?

    A count (opening stock, a stock-list import, or a correction after counting the
    tank) is the owner saying "this is what is there now". Any sale from before that
    moment is already reflected in the number, so taking it out again would count it
    twice. This is what makes it safe to import years of past sales into a shop whose
    current stock has already been entered.
    """
    marks = ", ".join("?" for _ in COUNT_REASONS)
    latest = conn.execute(
        f"SELECT MAX(created_at) FROM stock_movements WHERE plant_id = ? AND reason IN ({marks})",
        (plant_id, *COUNT_REASONS),
    ).fetchone()[0]
    return latest is not None and sold_at < latest


def _take_stock(conn: sqlite3.Connection, clock: Clock, sale_id: int) -> None:
    """Take an imported, matched sale's units out of stock, allowing a negative result.

    Skipped, leaving `stock_applied` at 0, for a sale older than the plant's last count.
    """
    sale = conn.execute("SELECT * FROM sales WHERE id = ?", (sale_id,)).fetchone()
    if counted_since(conn, sale["plant_id"], sale["sold_at"]):
        return
    stock.apply_movement(
        conn,
        clock,
        sale["plant_id"],
        -sale["quantity"] * sale["units_per_bundle"],
        "sale",
        ref_type="sale",
        ref_id=sale_id,
        allow_negative=True,
        at=sale["sold_at"],
    )
    conn.execute("UPDATE sales SET stock_applied = 1 WHERE id = ?", (sale_id,))


def delete_sale(conn: sqlite3.Connection, clock: Clock, sale_id: int) -> None:
    """Remove a sale. Its units go back into stock only if they had been taken out."""
    sale = require_row(conn, "sales", sale_id, "Sale")
    with transaction(conn):
        if sale["stock_applied"] and sale["plant_id"] is not None:
            stock.apply_movement(
                conn,
                clock,
                sale["plant_id"],
                sale["quantity"] * sale["units_per_bundle"],
                "sale_reversal",
                ref_type="sale",
                ref_id=sale_id,
                note="Sale deleted",
            )
        conn.execute("DELETE FROM sales WHERE id = ?", (sale_id,))


def match_sale(
    conn: sqlite3.Connection,
    clock: Clock,
    sale_id: int,
    *,
    plant_id: int,
    units_per_bundle: int,
    remember: bool = False,
) -> dict:
    """Tell the app which plant an unmatched sale was, and how many units per bundle.

    Takes the units out of stock. With `remember`, the answer is kept: on Etsy as a
    listing built from the sale's title, SKU and listing id; and every other sale
    in the queue that the answer fits is matched too (`also_matched`).
    """
    sale = require_row(conn, "sales", sale_id, "Sale")
    if sale["plant_id"] is not None:
        raise Conflict(f"Sale {sale_id} is already matched to a plant")
    require_reference(conn, "plants", clean_int(plant_id, "plant_id"), "Plant")
    units_per_bundle = clean_int(units_per_bundle, "units_per_bundle", minimum=1)

    also_matched = 0
    with transaction(conn):
        _assign(conn, clock, sale_id, plant_id, units_per_bundle)
        if remember:
            fits = _remember(conn, clock, sale, plant_id, units_per_bundle)
            queue = conn.execute(
                "SELECT * FROM sales WHERE plant_id IS NULL AND channel = ? ORDER BY id",
                (sale["channel"],),
            ).fetchall()
            for other in queue:
                if fits(other):
                    _assign(conn, clock, other["id"], plant_id, units_per_bundle)
                    also_matched += 1
    return {"sale": get_sale(conn, sale_id), "also_matched": also_matched}


def _assign(
    conn: sqlite3.Connection, clock: Clock, sale_id: int, plant_id: int, units_per_bundle: int
) -> None:
    conn.execute(
        "UPDATE sales SET plant_id = ?, units_per_bundle = ? WHERE id = ?",
        (plant_id, units_per_bundle, sale_id),
    )
    _take_stock(conn, clock, sale_id)


def _remember(
    conn: sqlite3.Connection, clock: Clock, sale: sqlite3.Row, plant_id: int, units_per_bundle: int
):
    """Keep a match for next time. Returns a test for 'does this other sale fit it too?'."""
    if sale["channel"] != "etsy":
        # Only Etsy has listings. A side sale from the shop's own records carries just
        # the name it was written down under, so other lines with that name fit.
        wanted = normalize(sale["listing_title"])
        return lambda other: bool(wanted) and normalize(other["listing_title"]) == wanted

    title = sale["listing_title"] or sale["sku"] or sale["external_listing_id"]
    if not title:
        raise Invalid("This sale has no title, SKU or listing id to remember it by")
    existing = None
    if sale["external_listing_id"]:
        existing = conn.execute(
            "SELECT id FROM listings WHERE channel = 'etsy' AND external_listing_id = ?",
            (sale["external_listing_id"],),
        ).fetchone()
    if existing is not None:
        listing_id = existing["id"]
        conn.execute(
            "UPDATE listings SET plant_id = ?, units_per_sale = ?, active = 1 WHERE id = ?",
            (plant_id, units_per_bundle, listing_id),
        )
    else:
        listing_id = conn.execute(
            "INSERT INTO listings (plant_id, channel, external_listing_id, sku, title, "
            "units_per_sale, price_cents, created_at) VALUES (?, 'etsy', ?, ?, ?, ?, ?, ?)",
            (
                plant_id,
                sale["external_listing_id"],
                sale["sku"],
                title,
                units_per_bundle,
                sale["unit_price_cents"],
                clock.timestamp(),
            ),
        ).lastrowid

    def fits(other: sqlite3.Row) -> bool:
        found = find_listing(
            conn,
            external_listing_id=other["external_listing_id"],
            sku=other["sku"],
            title=other["listing_title"],
        )
        return found is not None and found["id"] == listing_id

    return fits
