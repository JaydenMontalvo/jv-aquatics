"""Matching imported Etsy lines to listings, and the matching queue."""

from __future__ import annotations

from helpers import assert_stock_invariant, make_listing, make_plant, stock_of

from jvaq.services import sales
from jvaq.services.imports.matching import find_listing


def etsy_line(conn, clock, line_id, title, *, listing_id=None, sku=None, quantity=1):
    return sales.record_imported_sale(
        conn,
        clock,
        channel="etsy",
        source="etsy_csv",
        quantity=quantity,
        unit_price_cents=650,
        sold_at="2026-06-10T12:00:00Z",
        external_order_id=line_id.split("-")[0],
        external_line_id=line_id,
        external_listing_id=listing_id,
        sku=sku,
        listing_title=title,
    )


def three_listings(conn, clock):
    """Three plants whose listings each match the probe line by a different key."""
    by_id = make_plant(conn, clock, "Matched By Id")
    by_sku = make_plant(conn, clock, "Matched By Sku")
    by_title = make_plant(conn, clock, "Matched By Title")
    make_listing(conn, clock, by_id["id"], "Some other title", external_listing_id="111")
    make_listing(conn, clock, by_sku["id"], "Another title", sku="SKU-1")
    make_listing(conn, clock, by_title["id"], "Rotala 5 Stems")
    return by_id, by_sku, by_title


def test_a_line_matches_by_listing_id_before_sku_before_title(conn, clock):
    by_id, by_sku, by_title = three_listings(conn, clock)

    def plant_for(**keys):
        return find_listing(conn, **keys)["plant_id"]

    all_three = {"external_listing_id": "111", "sku": "SKU-1", "title": "Rotala 5 Stems"}
    assert plant_for(**all_three) == by_id["id"]
    assert plant_for(**{**all_three, "external_listing_id": "999"}) == by_sku["id"]
    assert (
        plant_for(external_listing_id="999", sku="OTHER", title="Rotala 5 Stems") == by_title["id"]
    )
    assert find_listing(conn, external_listing_id="999", sku="OTHER", title="Nope") is None


def test_title_matching_ignores_case_and_surrounding_whitespace_but_is_otherwise_exact(conn, clock):
    plant = make_plant(conn, clock)
    make_listing(conn, clock, plant["id"], "Rotala Rotundifolia, 5 Stems")

    def by_title(title):
        return find_listing(conn, external_listing_id=None, sku=None, title=title)

    assert by_title("  rotala ROTUNDIFOLIA, 5 stems  ") is not None
    assert by_title("Rotala Rotundifolia, 10 Stems") is None
    assert by_title("Rotala Rotundifolia") is None


def test_a_matched_import_takes_its_bundle_size_from_the_listing(conn, clock):
    plant = make_plant(conn, clock, stock_units=100, bundle_size=5)
    make_listing(conn, clock, plant["id"], "Rotala 10 Stems", units_per_sale=10)

    outcome = etsy_line(conn, clock, "1-1", "Rotala 10 Stems", quantity=3)

    sale = sales.get_sale(conn, outcome["sale_id"])
    assert outcome["status"] == "imported"
    assert (sale["quantity"], sale["units_per_bundle"], sale["units"]) == (3, 10, 30)
    assert stock_of(conn, plant["id"]) == 70
    assert_stock_invariant(conn)


def test_an_unmatched_line_is_stored_with_no_plant_and_no_stock_change(conn, clock):
    plant = make_plant(conn, clock, stock_units=100)

    outcome = etsy_line(conn, clock, "1-1", "Mystery Box")

    sale = sales.get_sale(conn, outcome["sale_id"])
    assert outcome["status"] == "unmatched"
    assert sale["plant_id"] is None
    assert sale["stock_applied"] is False
    assert stock_of(conn, plant["id"]) == 100
    assert_stock_invariant(conn)


def test_matching_a_sale_sets_the_plant_and_bundle_size_and_takes_stock(conn, clock, client):
    plant = make_plant(conn, clock, stock_units=100)
    sale_id = etsy_line(conn, clock, "1-1", "Mystery Box", quantity=2)["sale_id"]

    response = client.post(
        f"/api/sales/{sale_id}/match",
        json={"plant_id": plant["id"], "units_per_bundle": 15, "remember": False},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["also_matched"] == 0
    assert body["sale"]["plant_id"] == plant["id"]
    assert body["sale"]["units"] == 30
    assert body["sale"]["stock_applied"] is True
    assert stock_of(conn, plant["id"]) == 70
    assert client.get("/api/listings").json() == []
    assert_stock_invariant(conn)


def test_match_with_remember_creates_the_listing_and_matches_every_other_fitting_sale(
    conn, clock, client
):
    plant = make_plant(conn, clock, stock_units=100)
    first = etsy_line(conn, clock, "1-1", "Mystery Box", listing_id="777", sku="BOX")["sale_id"]
    etsy_line(conn, clock, "2-1", "Mystery Box (renamed)", listing_id="777")  # same listing id
    etsy_line(conn, clock, "3-1", "Different title", sku="box")  # same SKU
    etsy_line(conn, clock, "4-1", " mystery box ")  # same title
    etsy_line(conn, clock, "5-1", "Unrelated item", listing_id="888")

    response = client.post(
        f"/api/sales/{first}/match",
        json={"plant_id": plant["id"], "units_per_bundle": 5, "remember": True},
    )

    assert response.status_code == 200
    assert response.json()["also_matched"] == 3
    listing = client.get("/api/listings").json()[0]
    assert (listing["title"], listing["sku"], listing["external_listing_id"]) == (
        "Mystery Box",
        "BOX",
        "777",
    )
    assert (listing["plant_id"], listing["units_per_sale"]) == (plant["id"], 5)
    assert client.get("/api/sales?unmatched=1").json()["total"] == 1
    assert stock_of(conn, plant["id"]) == 100 - 4 * 5
    assert_stock_invariant(conn)

    # The listing is remembered: the next import of that item matches by itself.
    later = etsy_line(conn, clock, "6-1", "Mystery Box", listing_id="777")
    assert later["status"] == "imported"
    assert_stock_invariant(conn)


def test_matching_is_refused_for_a_matched_sale_a_missing_sale_or_a_missing_plant(
    conn, clock, client
):
    plant = make_plant(conn, clock)
    sale_id = etsy_line(conn, clock, "1-1", "Mystery Box")["sale_id"]
    body = {"plant_id": plant["id"], "units_per_bundle": 5, "remember": False}

    assert client.post("/api/sales/9999/match", json=body).status_code == 404
    assert (
        client.post(f"/api/sales/{sale_id}/match", json={**body, "plant_id": 9999}).status_code
        == 400
    )
    assert client.post(f"/api/sales/{sale_id}/match", json=body).status_code == 200
    assert client.post(f"/api/sales/{sale_id}/match", json=body).status_code == 409
    assert_stock_invariant(conn)
