"""Stock count import.

Columns: name, stock_units; optional scientific_name, category, unit_name,
bundle_size, low_stock_bundles, price, cost, notes.

A plant that does not exist is created. A plant that does exist has its stock set
to the file's count, by writing an 'import' movement for the difference; its other
fields are left alone, so a quick recount file cannot overwrite prices or notes.
"""

from __future__ import annotations

import sqlite3

from jvaq.clock import Clock
from jvaq.services import plants, stock
from jvaq.services._common import plural
from jvaq.services.imports.parsing import (
    Plan,
    PlannedRow,
    parse_cents,
    parse_int,
    read_table,
)

REQUIRED = ("name", "stock_units")
OPTIONAL = (
    "scientific_name",
    "category",
    "unit_name",
    "bundle_size",
    "low_stock_bundles",
    "price",
    "cost",
    "notes",
)


def plan(conn: sqlite3.Connection, text: str) -> Plan:
    table = read_table(text)
    result = Plan(columns_found=table.columns, columns_missing=table.missing(REQUIRED))
    if result.columns_missing:
        return result

    seen: set[str] = set()
    for line, values in table.rows:
        try:
            data = _parse_row(values)
            key = data["name"].casefold()
            if key in seen:
                raise ValueError(f"'{data['name']}' appears more than once in this file")
            seen.add(key)
        except ValueError as error:
            name = values.get("name") or "(no name)"
            result.rows.append(PlannedRow(line, "invalid", str(error), name))
            continue
        result.rows.append(PlannedRow(line, "ready", None, _summary(conn, data), data))
    return result


def _parse_row(values: dict[str, str]) -> dict:
    name = values.get("name", "")
    if not name:
        raise ValueError("name is missing")
    data: dict = {
        "name": name,
        "stock_units": parse_int(values.get("stock_units", ""), "stock_units", minimum=0),
        "fields": {},
    }
    fields = data["fields"]
    for column in ("scientific_name", "unit_name", "notes"):
        if values.get(column):
            fields[column] = values[column]
    if values.get("category"):
        category = values["category"].lower()
        if category not in plants.CATEGORIES:
            raise ValueError(
                f"category '{values['category']}' is not one of: {', '.join(plants.CATEGORIES)}"
            )
        fields["category"] = category
    if values.get("bundle_size"):
        fields["bundle_size"] = parse_int(values["bundle_size"], "bundle_size", minimum=1)
    if values.get("low_stock_bundles"):
        fields["low_stock_bundles"] = parse_int(
            values["low_stock_bundles"], "low_stock_bundles", minimum=0
        )
    if values.get("price"):
        fields["price_cents"] = parse_cents(values["price"], "price")
    if values.get("cost"):
        fields["cost_cents"] = parse_cents(values["cost"], "cost")
    return data


def _summary(conn: sqlite3.Connection, data: dict) -> str:
    target = data["stock_units"]
    existing = plants.find_by_name(conn, data["name"])
    if existing is None:
        return f"Create '{data['name']}' with {plural(target, 'unit')} in stock"
    change = target - existing["stock_units"]
    if change == 0:
        return f"'{existing['name']}' already has {plural(target, 'unit')}: no change"
    return (
        f"Set '{existing['name']}' stock from {existing['stock_units']} to {target} ({change:+d})"
    )


def apply(conn: sqlite3.Connection, clock: Clock, row: PlannedRow, import_id: int) -> str:
    data = row.data
    existing = plants.find_by_name(conn, data["name"])
    if existing is None:
        plant_id = plants.create_plant(conn, clock, {"name": data["name"], **data["fields"]})["id"]
    else:
        plant_id = existing["id"]
    stock.set_stock(
        conn,
        clock,
        plant_id,
        data["stock_units"],
        "import",
        ref_type="import",
        ref_id=import_id,
        note="Stock count import",
    )
    return "imported"
