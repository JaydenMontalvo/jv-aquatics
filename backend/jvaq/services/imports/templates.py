"""Downloadable CSV templates: a header row and two example rows for each import kind."""

from __future__ import annotations

from jvaq.errors import NotFound

_TEMPLATES = {
    "stock": (
        "name,stock_units,scientific_name,category,unit_name,bundle_size,"
        "low_stock_bundles,price,cost,notes\n"
        "Rotala Rotundifolia,120,Rotala rotundifolia,stem,stem,5,4,6.50,0.75,Trim weekly\n"
        "Anubias Nana Petite,14,Anubias barteri var. nana 'Petite',rhizome,pot,1,3,9.00,2.50,\n"
    ),
    "sales": (
        "date,plant,quantity,price,units_per_bundle,channel,customer,note\n"
        "2026-03-14,Rotala Rotundifolia,2,6.50,5,side,Sam,Local pickup\n"
        "03/15/2026,Anubias Nana Petite,1,9.00,,side,,\n"
    ),
    "etsy_order_items": (
        "Sale Date,Item Name,Quantity,Price,Transaction ID,Listing ID,Order ID,SKU\n"
        '03/14/26,"Rotala Rotundifolia, 5 Stems",2,6.50,4100000001,1500000001,3200000001,ROT-5\n'
        "03/15/26,Anubias Nana Petite Pot,1,9.00,4100000002,1500000002,3200000002,ANU-P\n"
    ),
    "google_trends": (
        "Category: All categories\n"
        "\n"
        "Week,java moss: (United States),anubias: (United States)\n"
        "2026-01-04,57,31\n"
        "2026-01-11,61,<1\n"
    ),
}


def template_csv(kind: str) -> str:
    """The template for an import kind, as CSV text."""
    try:
        return _TEMPLATES[kind]
    except KeyError:
        raise NotFound(f"There is no import template for '{kind}'") from None
