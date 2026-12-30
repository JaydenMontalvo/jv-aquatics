"""Reading the values people actually type into CSV files."""

from __future__ import annotations

import pytest

from jvaq.services.imports import parsing
from jvaq.services.imports.google_trends import term_from_header


@pytest.mark.parametrize(
    ("text", "cents"),
    [("4.50", 450), ("$4.50", 450), ("1,204.00", 120400), (" $ 7 ", 700), ("0.5", 50), ("0", 0)],
)
def test_prices_are_read_as_integer_cents(text, cents):
    assert parsing.parse_cents(text) == cents


@pytest.mark.parametrize("text", ["", "free", "-4.50", "4.50.1", "NaN"])
def test_a_price_that_is_not_money_is_refused_with_a_plain_message(text):
    with pytest.raises(ValueError, match="price"):
        parsing.parse_cents(text)


@pytest.mark.parametrize(
    ("text", "iso"),
    [
        ("2026-03-31", "2026-03-31"),
        ("03/31/2026", "2026-03-31"),
        ("03/31/26", "2026-03-31"),
        ("3/1/26", "2026-03-01"),
        ("2026-03-31T18:04:00Z", "2026-03-31"),
    ],
)
def test_dates_are_read_as_iso_or_us_month_first(text, iso):
    assert parsing.parse_date(text) == iso


@pytest.mark.parametrize("text", ["", "31/03/2026", "2026-02-30", "yesterday", "03/31"])
def test_a_date_that_does_not_exist_is_refused(text):
    with pytest.raises(ValueError, match="date"):
        parsing.parse_date(text)


def test_whole_numbers_allow_separators_but_not_fractions():
    assert parsing.parse_int("1,200", "quantity") == 1200
    assert parsing.parse_int("3.0", "quantity") == 3
    for text in ("2.5", "two", ""):
        with pytest.raises(ValueError, match="quantity"):
            parsing.parse_int(text, "quantity")
    with pytest.raises(ValueError, match="at least 1"):
        parsing.parse_int("0", "quantity", minimum=1)


def test_table_reading_survives_bom_crlf_header_case_and_quoted_line_breaks():
    data = b'\xef\xbb\xbf Name ,NOTES\r\nRotala,"two\r\nlines"\r\n\r\nAnubias,plain\r\n'

    table = parsing.read_table(parsing.decode(data))

    assert table.columns == ["Name", "NOTES"]
    assert table.rows == [
        (2, {"name": "Rotala", "notes": "two\r\nlines"}),
        (5, {"name": "Anubias", "notes": "plain"}),
    ]
    assert table.missing(("name", "Stock_Units")) == ["Stock_Units"]


def test_text_that_is_not_utf8_is_still_read():
    table = parsing.read_table(parsing.decode("name\nCaf\xe9 moss\n".encode("cp1252")))
    assert table.rows[0][1]["name"] == "Caf\xe9 moss"


def test_trend_terms_lose_their_region_suffix():
    assert term_from_header("java moss: (United States)") == "java moss"
    assert term_from_header("Anubias: (Worldwide)") == "anubias"
    assert term_from_header("pearl weed") == "pearl weed"
