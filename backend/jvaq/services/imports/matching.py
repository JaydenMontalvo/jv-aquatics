"""Matching an imported sale line to a listing, and through it to a plant.

A line is matched by the first of these that finds a listing:
  1. the channel's listing id (`external_listing_id`)
  2. the SKU
  3. the exact title, ignoring case and surrounding whitespace

The order runs from most to least reliable: listing ids never change, SKUs are set
by the shop, and titles get edited.
"""

from __future__ import annotations

import sqlite3


def normalize(value: str | None) -> str:
    """The form in which titles and SKUs are compared."""
    return (value or "").strip().casefold()


def find_listing(
    conn: sqlite3.Connection,
    *,
    external_listing_id: str | None,
    sku: str | None,
    title: str | None,
    channel: str = "etsy",
) -> sqlite3.Row | None:
    """The listing an imported line belongs to, or None when nothing matches."""
    # Active listings first, so a retired listing never shadows its replacement.
    listings = conn.execute(
        "SELECT * FROM listings WHERE channel = ? ORDER BY active DESC, id", (channel,)
    ).fetchall()

    listing_id = (external_listing_id or "").strip()
    if listing_id:
        for listing in listings:
            if listing["external_listing_id"] == listing_id:
                return listing

    wanted_sku = normalize(sku)
    if wanted_sku:
        for listing in listings:
            if normalize(listing["sku"]) == wanted_sku:
                return listing

    wanted_title = normalize(title)
    if wanted_title:
        for listing in listings:
            if normalize(listing["title"]) == wanted_title:
                return listing

    return None
