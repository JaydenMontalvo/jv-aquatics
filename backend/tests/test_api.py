"""The HTTP contract: shapes, status codes and error mapping."""

from __future__ import annotations

from fastapi.testclient import TestClient
from helpers import assert_stock_invariant, make_plant

from jvaq.api.app import create_app

PLANT_FIELDS = {
    "id",
    "name",
    "scientific_name",
    "category",
    "unit_name",
    "bundle_size",
    "stock_units",
    "stock_bundles",
    "low_stock_bundles",
    "is_low",
    "price_cents",
    "cost_cents",
    "catalog_id",
    "active",
    "notes",
    "created_at",
    "updated_at",
}


def new_plant(client, **fields):
    body = {"name": "Rotala", "category": "stem", "bundle_size": 5, "price_cents": 650, **fields}
    response = client.post("/api/plants", json=body)
    assert response.status_code == 201, response.text
    return response.json()


# ---------------------------------------------------------------------------- errors


def test_errors_are_an_error_string_with_404_400_or_409(conn, client):
    new_plant(client)

    missing = client.get("/api/plants/999")
    invalid = client.post("/api/plants", json={"name": "   "})
    conflict = client.post("/api/plants", json={"name": "rotala"})  # names clash in any case

    assert missing.status_code == 404
    assert missing.json() == {"error": "Plant 999 does not exist"}
    assert invalid.status_code == 400
    assert invalid.json() == {"error": "name is required"}
    assert conflict.status_code == 409
    assert conflict.json() == {"error": "A plant named 'Rotala' already exists"}


def test_malformed_requests_are_400_not_422(client):
    wrong_type = client.post("/api/plants", json={"name": "Rotala", "bundle_size": "five"})
    unknown_field = client.post("/api/plants", json={"name": "Rotala", "colour": "red"})
    missing_field = client.post("/api/sales", json={"quantity": 1})
    bad_category = client.post("/api/plants", json={"name": "Rotala", "category": "tree"})
    not_json = client.post("/api/plants", content="{", headers={"Content-Type": "application/json"})

    for response in (wrong_type, unknown_field, missing_field, bad_category, not_json):
        assert response.status_code == 400
        assert set(response.json()) == {"error"}
        assert isinstance(response.json()["error"], str)
    assert "bundle_size" in wrong_type.json()["error"]
    assert "plant_id" in missing_field.json()["error"]


def test_unknown_api_paths_are_a_json_404(client):
    response = client.get("/api/nothing-here")
    assert response.status_code == 404
    assert set(response.json()) == {"error"}


# ---------------------------------------------------------------------------- plants


def test_creating_a_plant_returns_the_full_plant_with_derived_stock_figures(conn, client):
    plant = new_plant(client, opening_units=23, low_stock_bundles=4)

    assert set(plant) == PLANT_FIELDS
    assert (plant["stock_units"], plant["stock_bundles"]) == (23, 4)  # floor(23 / 5)
    assert plant["is_low"] is True  # 4 bundles is at the low mark of 4
    assert (plant["unit_name"], plant["active"], plant["scientific_name"]) == ("stem", True, None)
    assert plant["created_at"] == "2026-06-15T12:00:00Z"
    movements = client.get(f"/api/plants/{plant['id']}").json()["movements"]
    assert [(m["reason"], m["delta_units"]) for m in movements] == [("opening", 23)]
    assert_stock_invariant(conn)


def test_plant_list_is_by_name_and_hides_inactive_plants_unless_asked(client):
    new_plant(client, name="rotala")
    new_plant(client, name="Anubias")
    retired = new_plant(client, name="Hornwort")
    client.patch(f"/api/plants/{retired['id']}", json={"active": False})

    assert [p["name"] for p in client.get("/api/plants").json()] == ["Anubias", "rotala"]
    everything = client.get("/api/plants?include_inactive=1").json()
    assert [p["name"] for p in everything] == ["Anubias", "Hornwort", "rotala"]
    assert everything[1]["is_low"] is False  # inactive plants are never flagged low


def test_patching_a_plant_changes_only_the_fields_sent(clock, client):
    plant = new_plant(client, notes="Trim weekly", opening_units=10)
    clock.advance(hours=1)

    patched = client.patch(
        f"/api/plants/{plant['id']}", json={"price_cents": 700, "notes": None}
    ).json()

    assert (patched["price_cents"], patched["notes"]) == (700, None)
    assert (patched["name"], patched["bundle_size"], patched["stock_units"]) == ("Rotala", 5, 10)
    assert patched["updated_at"] == "2026-06-15T13:00:00Z"
    assert patched["created_at"] == "2026-06-15T12:00:00Z"
    assert client.patch(f"/api/plants/{plant['id']}", json={"bundle_size": 0}).status_code == 400
    assert client.patch(f"/api/plants/{plant['id']}", json={"stock_units": 5}).status_code == 400
    assert client.patch("/api/plants/999", json={"price_cents": 1}).status_code == 404
    other = new_plant(client, name="Anubias")
    assert client.patch(f"/api/plants/{other['id']}", json={"name": "ROTALA"}).status_code == 409


def test_plant_detail_adds_movements_listings_batches_and_90_day_sales(conn, client):
    plant = new_plant(client, opening_units=100)
    client.post(
        "/api/listings", json={"plant_id": plant["id"], "title": "Rotala 5", "units_per_sale": 5}
    )
    client.post(
        "/api/batches",
        json={"plant_id": plant["id"], "started_on": "2026-06-01", "expected_units": 40},
    )
    client.post("/api/sales", json={"plant_id": plant["id"], "quantity": 2})
    client.post(
        "/api/sales", json={"plant_id": plant["id"], "quantity": 1, "sold_at": "2026-01-01"}
    )

    detail = client.get(f"/api/plants/{plant['id']}").json()

    assert set(detail) == PLANT_FIELDS | {"movements", "listings", "batches", "sales_90d"}
    assert len(detail["movements"]) == 3
    assert detail["movements"][0]["created_at"] >= detail["movements"][-1]["created_at"]
    assert [item["title"] for item in detail["listings"]] == ["Rotala 5"]
    assert [batch["expected_units"] for batch in detail["batches"]] == [40]
    assert detail["sales_90d"] == {"bundles": 2, "units": 10, "revenue_cents": 1300, "orders": 1}
    assert_stock_invariant(conn)


# -------------------------------------------------------------------------- listings


def test_listing_create_update_and_delete(client):
    plant = new_plant(client)
    body = {
        "plant_id": plant["id"],
        "title": "Rotala, 10 Stems",
        "units_per_sale": 10,
        "external_listing_id": "1501",
        "sku": "ROT-10",
        "price_cents": 1150,
    }

    created = client.post("/api/listings", json=body)
    assert created.status_code == 201
    listing = created.json()
    assert listing == {
        **body,
        "id": listing["id"],
        "plant_name": "Rotala",
        "channel": "etsy",
        "active": True,
        "created_at": "2026-06-15T12:00:00Z",
    }

    assert client.post("/api/listings", json=body).status_code == 409  # same Etsy listing id
    assert client.post("/api/listings", json={**body, "plant_id": 999}).status_code == 400
    assert client.post("/api/listings", json={**body, "units_per_sale": 0}).status_code == 400

    patched = client.patch(
        f"/api/listings/{listing['id']}", json={"active": False, "units_per_sale": 12}
    ).json()
    assert (patched["active"], patched["units_per_sale"], patched["title"]) == (
        False,
        12,
        "Rotala, 10 Stems",
    )

    assert client.delete(f"/api/listings/{listing['id']}").status_code == 204
    assert client.delete(f"/api/listings/{listing['id']}").status_code == 404
    assert client.get("/api/listings").json() == []


# ------------------------------------------------- customers, batches, expenses


def test_customers_can_be_created_listed_and_edited(client):
    created = client.post("/api/customers", json={"name": "Sam", "contact": "sam@example.test"})
    assert created.status_code == 201
    customer = created.json()
    assert customer == {
        "id": customer["id"],
        "name": "Sam",
        "contact": "sam@example.test",
        "notes": None,
        "created_at": "2026-06-15T12:00:00Z",
    }

    edited = client.patch(f"/api/customers/{customer['id']}", json={"notes": "Pays cash"}).json()
    assert (edited["name"], edited["notes"]) == ("Sam", "Pays cash")
    assert client.get("/api/customers").json() == [edited]
    assert client.post("/api/customers", json={"name": ""}).status_code == 400
    assert client.patch("/api/customers/999", json={"name": "X"}).status_code == 404

    plant = new_plant(client, opening_units=10)
    sale = client.post(
        "/api/sales", json={"plant_id": plant["id"], "quantity": 1, "customer_id": customer["id"]}
    ).json()
    assert sale["customer_name"] == "Sam"


def test_harvesting_a_batch_adds_its_units_to_stock(conn, client):
    plant = new_plant(client, opening_units=10)
    created = client.post(
        "/api/batches",
        json={
            "plant_id": plant["id"],
            "started_on": "2026-05-01",
            "expected_ready_on": "2026-06-10",
            "expected_units": 40,
        },
    )
    assert created.status_code == 201
    batch = created.json()
    assert (batch["status"], batch["plant_name"], batch["harvested_units"]) == (
        "growing",
        "Rotala",
        None,
    )
    assert batch["is_overdue"] is True  # due on the 10th, today is the 15th

    harvested = client.post(f"/api/batches/{batch['id']}/harvest", json={"harvested_units": 36})

    assert harvested.status_code == 200
    body = harvested.json()
    assert (body["status"], body["harvested_units"], body["finished_on"]) == (
        "harvested",
        36,
        "2026-06-15",
    )
    assert body["is_overdue"] is False
    detail = client.get(f"/api/plants/{plant['id']}").json()
    assert detail["stock_units"] == 46
    newest = detail["movements"][0]
    assert (newest["reason"], newest["ref_type"], newest["ref_id"]) == (
        "propagation",
        "batch",
        batch["id"],
    )
    again = client.post(f"/api/batches/{batch['id']}/harvest", json={"harvested_units": 36})
    assert again.status_code == 409
    assert_stock_invariant(conn)


def test_failing_a_batch_leaves_stock_alone_and_batches_filter_by_status(conn, client):
    plant = new_plant(client, opening_units=10)
    body = {"plant_id": plant["id"], "started_on": "2026-06-01", "expected_units": 20}
    lost = client.post("/api/batches", json=body).json()
    client.post("/api/batches", json={**body, "expected_ready_on": "2026-07-01"})

    failed = client.post(f"/api/batches/{lost['id']}/fail", json={"note": "Melted"}).json()
    assert (failed["status"], failed["note"], failed["finished_on"]) == (
        "failed",
        "Melted",
        "2026-06-15",
    )
    assert client.post(f"/api/batches/{lost['id']}/fail").status_code == 409

    assert client.get(f"/api/plants/{plant['id']}").json()["stock_units"] == 10
    assert len(client.get("/api/batches").json()) == 2
    growing = client.get("/api/batches?status=growing").json()
    assert [(b["status"], b["is_overdue"]) for b in growing] == [("growing", False)]
    assert client.get("/api/batches?status=wilted").status_code == 400
    assert client.post("/api/batches", json={**body, "plant_id": 999}).status_code == 400
    assert client.post("/api/batches", json={**body, "started_on": "June 1"}).status_code == 400
    assert client.post("/api/batches/999/harvest", json={"harvested_units": 1}).status_code == 404
    assert_stock_invariant(conn)


def test_expenses_can_be_added_listed_by_date_and_deleted(client):
    for day, amount in (("2026-05-01", 1000), ("2026-06-01", 2500)):
        created = client.post(
            "/api/expenses", json={"category": "Shipping", "amount_cents": amount, "spent_on": day}
        )
        assert created.status_code == 201
    newest = client.get("/api/expenses").json()[0]
    assert newest == {
        "id": newest["id"],
        "category": "Shipping",
        "amount_cents": 2500,
        "spent_on": "2026-06-01",
        "note": None,
    }

    in_may = client.get("/api/expenses?from=2026-05-01&to=2026-05-31").json()
    assert [expense["amount_cents"] for expense in in_may] == [1000]
    negative = {"category": "Shipping", "amount_cents": -1, "spent_on": "2026-06-01"}
    assert client.post("/api/expenses", json=negative).status_code == 400
    assert client.delete(f"/api/expenses/{newest['id']}").status_code == 204
    assert client.delete(f"/api/expenses/{newest['id']}").status_code == 404
    assert len(client.get("/api/expenses").json()) == 1


# ------------------------------------------------------------- dashboard, settings


def test_dashboard_gathers_the_home_screen(conn, clock, client):
    low = new_plant(client, name="Rotala", opening_units=20, low_stock_bundles=2)
    new_plant(client, name="Anubias", opening_units=50, bundle_size=1)
    batch = {"plant_id": low["id"], "started_on": "2026-05-01", "expected_units": 20}
    client.post("/api/batches", json={**batch, "expected_ready_on": "2026-06-10"})  # overdue
    client.post("/api/batches", json={**batch, "expected_ready_on": "2026-06-29"})  # in 14 days
    client.post("/api/batches", json={**batch, "expected_ready_on": "2026-06-30"})  # in 15 days
    for day in ("2026-06-14", "2026-05-17", "2026-05-16", "2026-04-16"):
        client.post("/api/sales", json={"plant_id": low["id"], "quantity": 1, "sold_at": day})
    for day, amount in (("2026-06-01", 400), ("2026-05-01", 300)):
        client.post(
            "/api/expenses", json={"category": "Fees", "amount_cents": amount, "spent_on": day}
        )
    conn.execute(
        "INSERT INTO proposals (kind, payload, summary, rationale, created_at) "
        "VALUES ('set_price', '{}', 'Raise a price', 'Because', '2026-06-15T12:00:00Z')"
    )

    home = client.get("/api/dashboard").json()

    assert set(home) == {
        "today",
        "totals_30d",
        "totals_prev_30d",
        "low_stock",
        "negative_stock",
        "unmatched_sales",
        "overdue_batches",
        "ready_soon_batches",
        "pending_proposals",
        "recent_sales",
        "etsy",
    }
    assert home["today"] == "2026-06-15"
    # The last 30 days are 17 May to 15 June; the 30 before are 17 April to 16 May.
    assert home["totals_30d"] == {
        "revenue_cents": 1300,
        "orders": 2,
        "bundles": 2,
        "expenses_cents": 400,
    }
    assert home["totals_prev_30d"] == {
        "revenue_cents": 650,
        "orders": 1,
        "bundles": 1,
        "expenses_cents": 300,
    }
    assert [plant["name"] for plant in home["low_stock"]] == ["Rotala"]
    assert home["negative_stock"] == []
    assert home["unmatched_sales"] == 0
    assert [b["expected_ready_on"] for b in home["overdue_batches"]] == ["2026-06-10"]
    assert [b["expected_ready_on"] for b in home["ready_soon_batches"]] == ["2026-06-29"]
    assert home["pending_proposals"] == 1
    assert [sale["sold_at"][:10] for sale in home["recent_sales"]][:2] == [
        "2026-06-14",
        "2026-05-17",
    ]
    assert home["etsy"] == {
        "configured": False,
        "connected": False,
        "shop_id": None,
        "shop_name": None,
        "last_sync_at": None,
        "last_sync": None,
        "token_expires_at": None,
    }


def test_dashboard_shows_only_the_last_8_sales(conn, clock, client):
    plant = make_plant(conn, clock, stock_units=100, bundle_size=1)
    for _ in range(10):
        client.post("/api/sales", json={"plant_id": plant["id"], "quantity": 1})
    assert len(client.get("/api/dashboard").json()["recent_sales"]) == 8


def test_settings_start_at_the_documented_defaults_and_can_be_changed(client):
    assert client.get("/api/settings").json() == {
        "shop_name": "JV Aquatics",
        "currency": "USD",
        "assistant_can_see_etsy_records": False,
        "assistant_model": "sonnet",
    }

    changed = client.patch(
        "/api/settings", json={"shop_name": "Test Shop", "assistant_can_see_etsy_records": True}
    )

    assert changed.status_code == 200
    assert changed.json() == {
        "shop_name": "Test Shop",
        "currency": "USD",
        "assistant_can_see_etsy_records": True,
        "assistant_model": "sonnet",
    }
    assert client.get("/api/settings").json() == changed.json()
    assert client.patch("/api/settings", json={"theme": "dark"}).status_code == 400
    assert client.patch("/api/settings", json={"shop_name": ""}).status_code == 400
    assert client.patch("/api/settings", json={"currency": None}).status_code == 400


# --------------------------------------------------------------------------- web app


def test_the_built_web_app_is_served_with_a_fallback_to_index_for_app_routes(db_path, tmp_path):
    web = tmp_path / "web_dist"
    (web / "assets").mkdir(parents=True)
    (web / "index.html").write_text("<html>app shell</html>", encoding="utf-8")
    (web / "assets" / "app.js").write_text("console.log('hi')", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("do not serve", encoding="utf-8")

    with TestClient(create_app(db_path, web_dir=web)) as client:
        assert client.get("/").text == "<html>app shell</html>"
        assert client.get("/assets/app.js").text == "console.log('hi')"
        assert client.get("/plants/12").text == "<html>app shell</html>"
        assert client.get("/%2e%2e/secret.txt").text == "<html>app shell</html>"
        assert client.get("/api/nothing-here").status_code == 404
        assert client.get("/api/nothing-here").json() == {"error": "Not found"}
        assert client.get("/api/plants").json() == []
