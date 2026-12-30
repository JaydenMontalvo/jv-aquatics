"""Stock movements, bundles and manual sales."""

from __future__ import annotations

import pytest
from helpers import assert_stock_invariant, make_plant, stock_of

from jvaq.errors import Invalid
from jvaq.services import batches, sales, stock


def movements(conn, plant_id):
    return stock.list_movements(conn, plant_id)


def test_stock_units_always_equals_the_sum_of_movements(conn, clock, client):
    plant = make_plant(conn, clock, stock_units=100)
    client.post(f"/api/plants/{plant['id']}/adjust", json={"delta_units": 20, "reason": "purchase"})
    client.post(f"/api/plants/{plant['id']}/adjust", json={"delta_units": -7, "reason": "loss"})
    sale = client.post("/api/sales", json={"plant_id": plant["id"], "quantity": 3}).json()
    client.delete(f"/api/sales/{sale['id']}")
    batch = batches.create_batch(conn, clock, plant["id"], "2026-06-01", 40)
    batches.harvest_batch(conn, clock, batch["id"], 36)

    assert stock_of(conn, plant["id"]) == 100 + 20 - 7 - 15 + 15 + 36
    reasons = [m["reason"] for m in movements(conn, plant["id"])]
    assert sorted(reasons) == sorted(
        ["opening", "purchase", "loss", "sale", "sale_reversal", "propagation"]
    )
    assert_stock_invariant(conn)


def test_adjusting_stock_below_zero_is_rejected_and_changes_nothing(conn, clock, client):
    plant = make_plant(conn, clock, stock_units=4)

    response = client.post(
        f"/api/plants/{plant['id']}/adjust", json={"delta_units": -5, "reason": "loss"}
    )

    assert response.status_code == 400
    assert "Not enough stock" in response.json()["error"]
    assert stock_of(conn, plant["id"]) == 4
    assert len(movements(conn, plant["id"])) == 1
    assert_stock_invariant(conn)


def test_an_adjustment_records_its_reason_and_note(conn, clock, client):
    plant = make_plant(conn, clock, stock_units=10)

    response = client.post(
        f"/api/plants/{plant['id']}/adjust",
        json={"delta_units": -3, "reason": "count_correction", "note": "Recount"},
    )

    assert response.status_code == 200
    assert response.json()["stock_units"] == 7
    newest = movements(conn, plant["id"])[0]
    assert (newest["delta_units"], newest["reason"], newest["note"]) == (
        -3,
        "count_correction",
        "Recount",
    )
    assert_stock_invariant(conn)


@pytest.mark.parametrize(
    "body",
    [
        {"delta_units": 0, "reason": "count_correction"},
        {"delta_units": 5, "reason": "loss"},
        {"delta_units": -5, "reason": "purchase"},
        {"delta_units": -5, "reason": "sale"},  # system reasons are not for clients
        {"delta_units": 1.5, "reason": "purchase"},
    ],
)
def test_nonsense_adjustments_are_rejected(conn, clock, client, body):
    plant = make_plant(conn, clock, stock_units=10)
    response = client.post(f"/api/plants/{plant['id']}/adjust", json=body)
    assert response.status_code == 400
    assert stock_of(conn, plant["id"]) == 10
    assert_stock_invariant(conn)


def test_a_sale_removes_quantity_times_units_per_bundle(conn, clock, client):
    plant = make_plant(conn, clock, stock_units=100, bundle_size=5)

    response = client.post(
        "/api/sales", json={"plant_id": plant["id"], "quantity": 20, "units_per_bundle": 5}
    )

    assert response.status_code == 201
    sale = response.json()
    assert sale["units"] == 100
    assert stock_of(conn, plant["id"]) == 0
    assert_stock_invariant(conn)


def test_a_manual_sale_defaults_bundle_size_and_price_from_the_plant(conn, clock, client):
    plant = make_plant(conn, clock, stock_units=100, bundle_size=5, price_cents=650)

    sale = client.post("/api/sales", json={"plant_id": plant["id"], "quantity": 2}).json()

    assert sale["units_per_bundle"] == 5
    assert sale["unit_price_cents"] == 650
    assert sale["total_cents"] == 1300
    assert (sale["channel"], sale["source"], sale["stock_applied"]) == ("side", "manual", True)
    assert sale["sold_at"] == "2026-06-15T12:00:00Z"
    assert stock_of(conn, plant["id"]) == 90
    assert_stock_invariant(conn)


def test_a_sale_can_use_a_different_bundle_size_from_the_plant_default(conn, clock, client):
    plant = make_plant(conn, clock, stock_units=100, bundle_size=5)

    sale = client.post(
        "/api/sales",
        json={
            "plant_id": plant["id"],
            "quantity": 2,
            "units_per_bundle": 10,
            "unit_price_cents": 1100,
            "sold_at": "2026-06-10",
        },
    ).json()

    assert sale["units"] == 20
    assert sale["sold_at"] == "2026-06-10T12:00:00Z"
    assert stock_of(conn, plant["id"]) == 80
    assert_stock_invariant(conn)


def test_a_manual_sale_that_would_take_stock_below_zero_is_a_400(conn, clock, client):
    plant = make_plant(conn, clock, stock_units=9, bundle_size=5)

    response = client.post("/api/sales", json={"plant_id": plant["id"], "quantity": 2})

    assert response.status_code == 400
    assert stock_of(conn, plant["id"]) == 9
    assert client.get("/api/sales").json()["total"] == 0
    assert_stock_invariant(conn)


def test_a_manual_sale_needs_a_price_from_somewhere(conn, clock):
    plant = make_plant(conn, clock, price_cents=None)
    with pytest.raises(Invalid, match="no price"):
        sales.create_manual_sale(conn, clock, plant_id=plant["id"], quantity=1)


def test_deleting_a_sale_puts_its_units_back_with_a_reversal_movement(conn, clock, client):
    plant = make_plant(conn, clock, stock_units=50, bundle_size=5)
    sale = client.post("/api/sales", json={"plant_id": plant["id"], "quantity": 4}).json()
    assert stock_of(conn, plant["id"]) == 30

    response = client.delete(f"/api/sales/{sale['id']}")

    assert response.status_code == 204
    assert stock_of(conn, plant["id"]) == 50
    newest = movements(conn, plant["id"])[0]
    assert (newest["reason"], newest["delta_units"], newest["ref_id"]) == (
        "sale_reversal",
        20,
        sale["id"],
    )
    assert client.delete(f"/api/sales/{sale['id']}").status_code == 404
    assert_stock_invariant(conn)


def test_deleting_a_sale_whose_stock_was_never_applied_leaves_stock_alone(conn, clock, client):
    plant = make_plant(conn, clock, stock_units=50)
    outcome = sales.record_imported_sale(
        conn,
        clock,
        channel="etsy",
        source="etsy_csv",
        quantity=3,
        unit_price_cents=650,
        sold_at="2026-06-10T12:00:00Z",
        listing_title="Something with no listing",
        external_line_id="1-1",
    )
    assert outcome["status"] == "unmatched"

    assert client.delete(f"/api/sales/{outcome['sale_id']}").status_code == 204

    assert stock_of(conn, plant["id"]) == 50
    assert [m["reason"] for m in movements(conn, plant["id"])] == ["opening"]
    assert_stock_invariant(conn)


def test_sales_list_is_newest_first_and_filters_by_date_channel_and_plant(conn, clock, client):
    rotala = make_plant(conn, clock, "Rotala")
    moss = make_plant(conn, clock, "Java Moss", bundle_size=1)
    for plant, day in ((rotala, "2026-06-01"), (moss, "2026-06-05"), (rotala, "2026-06-09")):
        client.post("/api/sales", json={"plant_id": plant["id"], "quantity": 1, "sold_at": day})

    everything = client.get("/api/sales").json()
    assert [s["sold_at"][:10] for s in everything["items"]] == [
        "2026-06-09",
        "2026-06-05",
        "2026-06-01",
    ]
    assert (everything["total"], everything["unmatched_total"]) == (3, 0)

    june_first_week = client.get("/api/sales?from=2026-06-01&to=2026-06-05").json()
    assert june_first_week["total"] == 2
    assert client.get(f"/api/sales?plant_id={moss['id']}").json()["total"] == 1
    assert client.get("/api/sales?channel=etsy").json()["total"] == 0
    paged = client.get("/api/sales?limit=1&offset=1").json()
    assert (len(paged["items"]), paged["total"]) == (1, 3)
    assert client.get("/api/sales?channel=ebay").status_code == 400
