"""Reading CSV files that people export or type up, which are rarely tidy.

Tolerates a UTF-8 byte order mark, CRLF or LF line ends, header names in any case
with stray spaces, extra columns, and the usual ways of writing prices and dates.
Value parsers raise ValueError with a message meant for the person importing.
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from jvaq.errors import Invalid

MAX_FILE_BYTES = 10 * 1024 * 1024


@dataclass
class PlannedRow:
    """What one line of a file will do when the import is committed."""

    line: int
    status: str  # 'ready', 'duplicate', 'unmatched' or 'invalid'
    message: str | None  # why, for anything not ready
    summary: str  # one line describing what the row will do
    data: dict | None = None  # the parsed values commit needs; None for invalid rows


@dataclass
class Plan:
    """A parsed file: which columns it had and what each row will do."""

    columns_found: list[str]
    columns_missing: list[str]
    rows: list[PlannedRow] = field(default_factory=list)


@dataclass
class Table:
    """A CSV file as rows keyed by lower-cased header name."""

    columns: list[str]  # header names as written, trimmed
    rows: list[tuple[int, dict[str, str]]]  # (line number in the file, values)

    def missing(self, required: tuple[str, ...]) -> list[str]:
        have = {column.casefold() for column in self.columns}
        return [name for name in required if name.casefold() not in have]


def decode(data: bytes) -> str:
    """Bytes to text. UTF-8 with or without a BOM, falling back to Windows-1252."""
    if len(data) > MAX_FILE_BYTES:
        raise Invalid("The file is larger than 10 MB")
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", errors="replace")
    if not text.strip():
        raise Invalid("The file is empty")
    return text


def read_rows(text: str) -> list[tuple[int, list[str]]]:
    """Every non-blank CSV record with the line number it starts on."""
    reader = csv.reader(io.StringIO(text, newline=""))
    rows = []
    start = 1
    for cells in reader:
        if any(cell.strip() for cell in cells):
            rows.append((start, cells))
        start = reader.line_num + 1
    return rows


def read_table(text: str) -> Table:
    """Parse a CSV whose first non-blank line is the header."""
    rows = read_rows(text)
    if not rows:
        raise Invalid("The file is empty")
    columns = [cell.strip() for cell in rows[0][1]]
    keys = [column.casefold() for column in columns]
    records = []
    for line, cells in rows[1:]:
        values = {key: cell.strip() for key, cell in zip(keys, cells, strict=False) if key}
        records.append((line, values))
    return Table(columns=[column for column in columns if column], rows=records)


def parse_cents(value: str, name: str = "price") -> int:
    """'4.50', '$4.50' or '1,204.00' to integer cents."""
    cleaned = value.strip().replace("$", "").replace(",", "").replace(" ", "")
    if not cleaned:
        raise ValueError(f"{name} is missing")
    try:
        amount = Decimal(cleaned)
    except InvalidOperation:
        raise ValueError(f"{name} '{value}' is not an amount of money") from None
    if not amount.is_finite():
        raise ValueError(f"{name} '{value}' is not an amount of money")
    if amount < 0:
        raise ValueError(f"{name} cannot be negative")
    return int((amount * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def parse_date(value: str, name: str = "date") -> str:
    """'2026-03-31', '03/31/2026' or '03/31/26' to 'YYYY-MM-DD'.

    Slash dates are read month first, as US exports write them. An ISO date may be
    followed by a time, which is dropped.
    """
    text = value.strip()
    if not text:
        raise ValueError(f"{name} is missing")
    try:
        if "/" in text:
            month, day, year = (int(part) for part in text.split("/"))
            if year < 100:
                year += 2000
            return date(year, month, day).isoformat()
        return date.fromisoformat(text[:10]).isoformat()
    except ValueError:
        raise ValueError(
            f"{name} '{value}' is not a date (use 2026-03-31, 03/31/2026 or 03/31/26)"
        ) from None


def parse_int(value: str, name: str, *, minimum: int | None = None) -> int:
    """A whole number, allowing thousands separators and a trailing '.0'."""
    text = value.strip().replace(",", "")
    if not text:
        raise ValueError(f"{name} is missing")
    try:
        number = Decimal(text)
    except InvalidOperation:
        raise ValueError(f"{name} '{value}' is not a whole number") from None
    if not number.is_finite() or number != number.to_integral_value():
        raise ValueError(f"{name} '{value}' is not a whole number")
    result = int(number)
    if minimum is not None and result < minimum:
        raise ValueError(f"{name} must be at least {minimum}")
    return result
