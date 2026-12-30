"""Google Trends "Interest over time" CSV.

The export looks like this:

    Category: All categories

    Week,java moss: (United States),anubias: (United States)
    2026-01-04,57,31
    2026-01-11,<1,28

A preamble, a blank line, then a header whose first cell names the period (Week,
Month, Day or Time) and whose other cells are search terms with a region suffix.
Values are Google's 0 to 100 index; '<1' is stored as 0. Monthly files write the
period as '2026-01', stored as the first of the month.

Importing a term again replaces its points for the periods in the new file. Note
that the index is relative within one export, so series from separate exports
are comparable in shape (rising or falling) but not in height.
"""

from __future__ import annotations

import re
import sqlite3

from jvaq.clock import Clock
from jvaq.services.imports.parsing import Plan, PlannedRow, parse_date, read_rows

PERIOD_HEADERS = ("week", "month", "day", "time")
_REGION_SUFFIX = re.compile(r":\s*\([^)]*\)\s*$")
_MONTH = re.compile(r"^\d{4}-\d{2}$")


def term_from_header(cell: str) -> str:
    """'Java Moss: (United States)' to 'java moss'. Terms are stored lower-cased."""
    return _REGION_SUFFIX.sub("", cell).strip().lower()


def plan(conn: sqlite3.Connection, text: str) -> Plan:
    rows = read_rows(text)
    header_at = next(
        (
            index
            for index, (_, cells) in enumerate(rows)
            if len(cells) >= 2 and cells[0].strip().lower() in PERIOD_HEADERS
        ),
        None,
    )
    if header_at is None:
        found = [cell.strip() for cell in rows[0][1] if cell.strip()] if rows else []
        return Plan(columns_found=found, columns_missing=["Week, Month or Day"])

    header = [cell.strip() for cell in rows[header_at][1]]
    # Column index to term. 'isPartial' is a flag column some exports add.
    terms = {
        index: term_from_header(cell)
        for index, cell in enumerate(header)
        if index > 0 and term_from_header(cell) and cell.lower() != "ispartial"
    }
    result = Plan(columns_found=[cell for cell in header if cell], columns_missing=[])
    if not terms:
        result.columns_missing = ["a search term column"]
        return result

    for line, cells in rows[header_at + 1 :]:
        try:
            period = _parse_period(cells[0])
            values = {}
            for index, term in terms.items():
                raw = cells[index].strip() if index < len(cells) else ""
                if raw:
                    values[term] = _parse_value(raw, term)
        except ValueError as error:
            result.rows.append(PlannedRow(line, "invalid", str(error), cells[0].strip()))
            continue
        summary = f"{period}: " + ", ".join(f"{term} {value}" for term, value in values.items())
        data = {"period_start": period, "values": values}
        result.rows.append(PlannedRow(line, "ready", None, summary, data))
    return result


def _parse_period(cell: str) -> str:
    text = cell.strip()
    if _MONTH.match(text):
        text += "-01"
    return parse_date(text, "period")


def _parse_value(raw: str, term: str) -> int:
    if raw.startswith("<"):
        return 0
    try:
        value = int(raw)
    except ValueError:
        raise ValueError(f"value '{raw}' for '{term}' is not a number") from None
    if not 0 <= value <= 100:
        raise ValueError(f"value {value} for '{term}' is outside 0 to 100")
    return value


def apply(conn: sqlite3.Connection, clock: Clock, row: PlannedRow, import_id: int) -> str:
    for term, value in row.data["values"].items():
        conn.execute(
            "INSERT INTO trend_points (term, period_start, value, import_id) VALUES (?, ?, ?, ?) "
            "ON CONFLICT (term, period_start) DO UPDATE "
            "SET value = excluded.value, import_id = excluded.import_id",
            (term, row.data["period_start"], value, import_id),
        )
    return "imported"
