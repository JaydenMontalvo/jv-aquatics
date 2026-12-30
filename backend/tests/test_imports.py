"""The two-step import flow and each import kind."""

from __future__ import annotations

from helpers import (
    DATA,
    all_text,
    assert_stock_invariant,
    import_file,
    make_plant,
    make_shop,
    preview,
    stock_of,
    table_counts,
)

ETSY = (DATA / "etsy_order_items.csv").read_bytes()
ETSY_MALFORMED = (DATA / "etsy_malformed.csv").read_bytes()
STOCK = (DATA / "stock.csv").read_bytes()
SALES = (DATA / "sales.csv").read_bytes()
TRENDS = (DATA / "google_trends.csv").read_bytes()


def statuses(previewed: dict) -> list[str]:
    return [row["status"] for row in previewed["rows"]]


# ------------------------------------------------------------------ two-step flow


def test_preview_describes_the_file_and_writes_nothing(conn, clock, client):
    make_shop(conn, clock)
    before = table_counts(conn)

    response = preview(client, "etsy_order_items", ETSY, "EtsySoldOrderItems2026.csv")

    assert response.status_code == 200
    body = response.json()
    assert body["kind"] == "etsy_order_items"
    assert body["filename"] == "EtsySoldOrderItems2026.csv"
    assert body["columns_missing"] == []
    assert "Sale Date" in body["columns_found"]
    assert body["can_commit"] is True
    assert body["counts"] == {"total": 3, "ready": 2, "duplicate": 0, "unmatched": 1, "invalid": 0}
    assert statuses(body) == ["ready", "ready", "unmatched"]
    assert [row["line"] for row in body["rows"]] == [2, 3, 4]
    assert body["rows"][0]["message"] is None
    assert "10 stem(s) of Rotala" in body["rows"][0]["summary"]
    assert table_counts(conn) == before


def test_commit_writes_what_the_preview_showed_and_records_the_import(conn, clock, client):
    shop = make_shop(conn, clock)

    result = import_file(client, "etsy_order_items", ETSY)

    assert result["kind"] == "etsy_order_items"
    assert (result["rows_total"], result["rows_imported"]) == (3, 3)
    assert (result["rows_duplicate"], result["rows_unmatched"], result["rows_invalid"]) == (0, 1, 0)
    assert client.get("/api/imports").json() == [result]

    sales = client.get("/api/sales").json()
    assert (sales["total"], sales["unmatched_total"]) == (3, 1)
    rotala_sale = next(s for s in sales["items"] if s["plant_name"] == "Rotala")
    # Etsy's Quantity is bundles; the bundle size comes from the listing.
    assert (rotala_sale["quantity"], rotala_sale["units_per_bundle"]) == (2, 5)
    assert rotala_sale["unit_price_cents"] == 650
    assert rotala_sale["sold_at"] == "2026-06-01T12:00:00Z"
    assert (rotala_sale["channel"], rotala_sale["source"]) == ("etsy", "etsy_csv")
    assert rotala_sale["external_order_id"] == "3001"
    unmatched = next(s for s in sales["items"] if s["plant_id"] is None)
    assert (unmatched["listing_title"], unmatched["unit_price_cents"]) == ("Mystery Stem Box", 1200)
    assert stock_of(conn, shop["rotala"]["id"]) == 90
    assert stock_of(conn, shop["moss"]["id"]) == 9
    assert_stock_invariant(conn)


def test_committing_an_unknown_token_is_a_400(client):
    response = client.post("/api/imports/commit", json={"token": "no-such-token"})
    assert response.status_code == 400
    assert "expired or does not exist" in response.json()["error"]


def test_a_preview_expires_after_30_minutes(conn, clock, client):
    make_shop(conn, clock)
    token = preview(client, "etsy_order_items", ETSY).json()["token"]

    clock.advance(minutes=31)

    assert client.post("/api/imports/commit", json={"token": token}).status_code == 400
    assert client.get("/api/sales").json()["total"] == 0


def test_a_preview_can_be_committed_just_before_it_expires_but_only_once(conn, clock, client):
    make_shop(conn, clock)
    token = preview(client, "etsy_order_items", ETSY).json()["token"]

    clock.advance(minutes=29)

    assert client.post("/api/imports/commit", json={"token": token}).status_code == 200
    assert client.post("/api/imports/commit", json={"token": token}).status_code == 400
    assert client.get("/api/sales").json()["total"] == 3
    assert_stock_invariant(conn)


def test_a_file_missing_a_required_column_cannot_be_committed(conn, clock, client):
    make_shop(conn, clock)
    no_price = (
        b"Sale Date,Item Name,Quantity,Order ID,Transaction ID\n"
        b"06/01/26,Java Moss Portion,1,3001,1\n"
    )

    body = preview(client, "etsy_order_items", no_price).json()

    assert body["columns_missing"] == ["Price"]
    assert body["can_commit"] is False
    response = client.post("/api/imports/commit", json={"token": body["token"]})
    assert response.status_code == 400
    assert table_counts(conn)["imports"] == 0


def test_an_unknown_kind_or_an_empty_file_is_a_400(client):
    assert preview(client, "inventory", STOCK).status_code == 400
    assert preview(client, "stock", b"").status_code == 400
    assert preview(client, "stock", b"  \r\n \r\n").status_code == 400
    assert client.post("/api/imports/preview", data={"kind": "stock"}).status_code == 400


# ------------------------------------------------------------- Etsy order items


def test_importing_the_same_etsy_file_twice_imports_nothing_new(conn, clock, client):
    shop = make_shop(conn, clock)
    import_file(client, "etsy_order_items", ETSY)

    again = preview(client, "etsy_order_items", ETSY).json()
    assert statuses(again) == ["duplicate", "duplicate", "duplicate"]
    assert again["counts"]["duplicate"] == 3
    result = import_file(client, "etsy_order_items", ETSY)

    assert (result["rows_imported"], result["rows_duplicate"]) == (0, 3)
    assert client.get("/api/sales").json()["total"] == 3
    assert stock_of(conn, shop["rotala"]["id"]) == 90
    assert_stock_invariant(conn)


def test_an_etsy_file_must_carry_transaction_ids(conn, clock, client):
    # The transaction id is what lets a line from a file and the same line from the
    # Etsy sync be recognised as one sale, so a file without it is refused outright.
    make_shop(conn, clock)
    content = (
        "Sale Date,Item Name,Quantity,Price,Order ID\n06/01/26,Java Moss Portion,1,7.00,3001\n"
    )
    body = preview(client, "etsy_order_items", content).json()
    assert body["columns_missing"] == ["Transaction ID"] and body["can_commit"] is False

    blank = (
        "Sale Date,Item Name,Quantity,Price,Order ID,Transaction ID\n"
        "06/01/26,Java Moss Portion,1,7.00,3001,\n"
    )
    row = preview(client, "etsy_order_items", blank).json()["rows"][0]
    assert (row["status"], row["message"]) == ("invalid", "Transaction ID is missing")


def test_an_order_seen_in_a_file_and_then_by_the_etsy_sync_is_stored_once(conn, clock, client):
    from jvaq.etsy.client import receipt_lines
    from jvaq.services import sales

    shop = make_shop(conn, clock)
    content = (
        "Sale Date,Item Name,Quantity,Price,Order ID,Transaction ID\n"
        "06/01/26,Java Moss Portion,2,7.00,3200,4100\n"
    )
    import_file(client, "etsy_order_items", content)
    receipt = {
        "receipt_id": 3200, "status": "Completed", "created_timestamp": 1780315200,
        "transactions": [{
            "transaction_id": 4100, "listing_id": 1502, "sku": "JMOSS-1",
            "title": "Java Moss Portion", "quantity": 2,
            "price": {"amount": 700, "divisor": 100},
        }],
    }  # fmt: skip
    (line,) = receipt_lines(receipt)
    outcome = sales.record_imported_sale(conn, clock, channel="etsy", source="etsy_api", **line)
    assert outcome["status"] == "duplicate"
    assert stock_of(conn, shop["moss"]["id"]) == 10 - 2
    assert_stock_invariant(conn)


class TestOldSalesDoNotUndoACount:
    """The owner's plan: enter current stock, then bring in years of past sales."""

    STOCK = "name,stock_units,bundle_size\nRotala,100,5\n"
    HISTORY = "date,plant,quantity,price\n2025-03-01,Rotala,30,6.50\n2025-09-12,Rotala,30,6.50\n"

    def test_history_imported_after_the_count_leaves_stock_alone(self, conn, client):
        import_file(client, "stock", self.STOCK)
        body = preview(client, "sales", self.HISTORY).json()
        assert all("stock was last counted" in row["summary"] for row in body["rows"])
        result = client.post("/api/imports/commit", json={"token": body["token"]}).json()
        assert result["rows_imported"] == 2
        plant = client.get("/api/plants").json()[0]
        assert plant["stock_units"] == 100
        saved = client.get("/api/sales").json()
        assert saved["total"] == 2 and not any(s["stock_applied"] for s in saved["items"])
        assert_stock_invariant(conn)

    def test_the_history_still_counts_as_sales(self, conn, client):
        import_file(client, "stock", self.STOCK)
        import_file(client, "sales", self.HISTORY)
        overview = client.get("/api/insights/overview?days=730").json()
        assert overview["bundles"] == 60 and overview["revenue_cents"] == 60 * 650

    def test_a_sale_after_the_count_does_come_out_of_stock(self, conn, clock, client):
        import_file(client, "stock", self.STOCK)
        clock.advance(days=3)
        recent = "date,plant,quantity,price\n2026-06-17,Rotala,4,6.50\n"
        import_file(client, "sales", recent)
        assert client.get("/api/plants").json()[0]["stock_units"] == 100 - 4 * 5
        assert_stock_invariant(conn)

    def test_deleting_an_uncounted_old_sale_does_not_add_stock(self, conn, client):
        import_file(client, "stock", self.STOCK)
        import_file(client, "sales", self.HISTORY)
        sale_id = client.get("/api/sales").json()["items"][0]["id"]
        assert client.delete(f"/api/sales/{sale_id}").status_code == 204
        assert client.get("/api/plants").json()[0]["stock_units"] == 100
        assert_stock_invariant(conn)

    def test_matching_an_old_queued_sale_follows_the_same_rule(self, conn, clock, client):
        rotala = make_plant(conn, clock, "Rotala", 100)
        conn.execute(  # counted today
            "UPDATE stock_movements SET created_at = ? WHERE plant_id = ?",
            (clock.timestamp(), rotala["id"]),
        )
        old = "date,plant,quantity,price\n2025-03-01,Mystery,3,6.50\n"
        import_file(client, "sales", old)
        queued = client.get("/api/sales?unmatched=1").json()["items"][0]
        body = {"plant_id": rotala["id"], "units_per_bundle": 5, "remember": False}
        matched = client.post(f"/api/sales/{queued['id']}/match", json=body).json()["sale"]
        assert matched["plant_id"] == rotala["id"] and matched["stock_applied"] is False
        assert stock_of(conn, rotala["id"]) == 100
        assert_stock_invariant(conn)


def test_etsy_import_never_stores_buyer_names_or_addresses(conn, clock, client):
    make_shop(conn, clock)

    import_file(client, "etsy_order_items", ETSY)

    stored = all_text(conn)
    for private in ("Pat Example", "pexample1", "12 Sample Street", "Springfield", "62701", "Lee"):
        assert private not in stored
    assert table_counts(conn)["customers"] == 0


def test_imported_sales_never_fail_on_stock_and_the_plant_is_flagged_negative(conn, clock, client):
    shop = make_shop(conn, clock)
    content = (
        "Sale Date,Item Name,Quantity,Price,Transaction ID,Listing ID,Order ID\n"
        "06/10/26,Java Moss Portion,12,7.00,4100,1502,3100\n"
    )

    result = import_file(client, "etsy_order_items", content)

    assert result["rows_imported"] == 1
    assert stock_of(conn, shop["moss"]["id"]) == -2
    dashboard = client.get("/api/dashboard").json()
    assert [plant["name"] for plant in dashboard["negative_stock"]] == ["Java Moss"]
    assert "Java Moss" not in [plant["name"] for plant in dashboard["low_stock"]]
    assert_stock_invariant(conn)


def test_a_bad_row_is_reported_with_its_line_number_and_does_not_stop_the_others(
    conn, clock, client
):
    shop = make_shop(conn, clock)

    body = preview(client, "etsy_order_items", ETSY_MALFORMED).json()

    assert statuses(body) == ["ready", "invalid", "invalid", "invalid", "invalid", "ready"]
    problems = {row["line"]: row["message"] for row in body["rows"] if row["status"] == "invalid"}
    assert set(problems) == {3, 4, 5, 6}
    assert "Sale Date 'not a date' is not a date" in problems[3]
    assert "Quantity 'lots' is not a whole number" in problems[4]
    assert "Price 'free' is not an amount of money" in problems[5]
    assert problems[6] == "Item Name is missing"
    assert body["can_commit"] is True

    result = client.post("/api/imports/commit", json={"token": body["token"]}).json()
    assert (result["rows_total"], result["rows_imported"], result["rows_invalid"]) == (6, 2, 4)
    assert stock_of(conn, shop["rotala"]["id"]) == 90
    assert stock_of(conn, shop["moss"]["id"]) == 9
    assert_stock_invariant(conn)


# ------------------------------------------------------------------ CSV robustness


def test_csv_with_bom_crlf_odd_header_case_and_extra_columns_is_accepted(conn, clock, client):
    content = (
        "\ufeff  NAME , Stock_Units ,Shelf,PRICE\r\n"
        "Rotala,120,A1,$6.50\r\n"
        "\r\n"
        'Anubias,14,B2,"1,204.00"\r\n'
    ).encode()

    body = preview(client, "stock", content).json()
    assert body["columns_missing"] == []
    assert body["columns_found"] == ["NAME", "Stock_Units", "Shelf", "PRICE"]
    assert statuses(body) == ["ready", "ready"]
    assert [row["line"] for row in body["rows"]] == [2, 4]

    client.post("/api/imports/commit", json={"token": body["token"]})
    plants = {plant["name"]: plant for plant in client.get("/api/plants").json()}
    assert plants["Rotala"]["price_cents"] == 650
    assert plants["Anubias"]["price_cents"] == 120400
    assert_stock_invariant(conn)


# -------------------------------------------------------------------------- stock


def test_stock_import_creates_new_plants_and_sets_stock_for_existing_ones(conn, clock, client):
    existing = make_plant(conn, clock, "Rotala", stock_units=100, price_cents=700)

    body = preview(client, "stock", STOCK).json()
    assert "from 100 to 120 (+20)" in body["rows"][0]["summary"]
    assert body["rows"][1]["summary"].startswith("Create 'Anubias Nana Petite' with 14 units")
    result = client.post("/api/imports/commit", json={"token": body["token"]}).json()

    assert result["rows_imported"] == 2
    plants = {plant["name"]: plant for plant in client.get("/api/plants").json()}
    assert plants["Rotala"]["stock_units"] == 120
    assert plants["Rotala"]["price_cents"] == 700  # an existing plant keeps its own fields
    anubias = plants["Anubias Nana Petite"]
    assert (anubias["stock_units"], anubias["category"], anubias["unit_name"]) == (
        14,
        "rhizome",
        "pot",
    )
    assert (anubias["price_cents"], anubias["cost_cents"], anubias["low_stock_bundles"]) == (
        900,
        250,
        3,
    )
    newest = client.get(f"/api/plants/{existing['id']}").json()["movements"][0]
    assert (newest["reason"], newest["delta_units"], newest["ref_type"], newest["ref_id"]) == (
        "import",
        20,
        "import",
        result["id"],
    )
    assert_stock_invariant(conn)


def test_stock_import_can_lower_stock_and_skips_plants_that_already_match(conn, clock, client):
    high = make_plant(conn, clock, "Rotala", stock_units=150)
    same = make_plant(conn, clock, "Anubias Nana Petite", stock_units=14)

    import_file(client, "stock", STOCK)

    assert stock_of(conn, high["id"]) == 120
    movements = client.get(f"/api/plants/{same['id']}").json()["movements"]
    assert [m["reason"] for m in movements] == ["opening"]
    assert_stock_invariant(conn)


def test_stock_import_reports_bad_rows_and_repeated_names(conn, clock, client):
    content = (
        "name,stock_units,category\n"
        "Rotala,12,stem\n"
        "Rotala,15,stem\n"
        "Anubias,-3,rhizome\n"
        "Crypt,many,rosette\n"
        "Sword,4,tree\n"
        ",4,stem\n"
    )

    body = preview(client, "stock", content).json()

    assert statuses(body) == ["ready"] + ["invalid"] * 5
    messages = [row["message"] for row in body["rows"][1:]]
    assert "more than once" in messages[0]
    assert "at least 0" in messages[1]
    assert "not a whole number" in messages[2]
    assert "category 'tree'" in messages[3]
    assert messages[4] == "name is missing"


# -------------------------------------------------------------------------- sales


def test_sales_import_applies_known_plants_and_queues_unknown_ones(conn, clock, client):
    rotala = make_plant(conn, clock, "Rotala", stock_units=100, bundle_size=5)

    body = preview(client, "sales", SALES).json()
    assert statuses(body) == ["ready", "ready", "unmatched"]
    assert "Unknown Fern" in body["rows"][2]["message"]
    result = client.post("/api/imports/commit", json={"token": body["token"]}).json()

    assert (result["rows_imported"], result["rows_unmatched"]) == (3, 1)
    sales = {s["sold_at"][:10]: s for s in client.get("/api/sales").json()["items"]}
    first, second, third = sales["2026-06-01"], sales["2026-06-02"], sales["2026-06-03"]
    assert (first["quantity"], first["units_per_bundle"], first["unit_price_cents"]) == (2, 5, 650)
    assert (first["channel"], first["source"], first["customer_name"]) == ("side", "import", "Sam")
    assert first["note"] == "Local pickup"
    assert (second["units_per_bundle"], second["unit_price_cents"]) == (10, 1100)
    assert (third["plant_id"], third["listing_title"], third["stock_applied"]) == (
        None,
        "Unknown Fern",
        False,
    )
    assert stock_of(conn, rotala["id"]) == 100 - 10 - 10
    assert_stock_invariant(conn)


def test_importing_the_same_sales_file_twice_imports_nothing_new(conn, clock, client):
    rotala = make_plant(conn, clock, "Rotala", stock_units=100)
    import_file(client, "sales", SALES)

    again = import_file(client, "sales", SALES)

    assert (again["rows_imported"], again["rows_duplicate"]) == (0, 3)
    assert client.get("/api/sales").json()["total"] == 3
    assert len(client.get("/api/customers").json()) == 1
    assert stock_of(conn, rotala["id"]) == 80
    assert_stock_invariant(conn)


def test_an_unmatched_sales_row_can_be_matched_later_and_remembered_by_name(conn, clock, client):
    make_plant(conn, clock, "Rotala")
    content = (
        "date,plant,quantity,price\n"
        "2026-06-01,Mystery Fern,1,8.00\n"
        "2026-06-02,mystery fern,2,8.00\n"
    )
    import_file(client, "sales", content)
    fern = make_plant(conn, clock, "Java Fern", stock_units=10, bundle_size=1)
    queued = client.get("/api/sales?unmatched=1").json()["items"]

    response = client.post(
        f"/api/sales/{queued[0]['id']}/match",
        json={"plant_id": fern["id"], "units_per_bundle": 1, "remember": True},
    )

    assert response.json()["also_matched"] == 1
    assert stock_of(conn, fern["id"]) == 7
    assert client.get("/api/listings").json() == []  # listings are an Etsy idea
    assert_stock_invariant(conn)


# ------------------------------------------------------------------ Google Trends


def trend_points(conn):
    rows = conn.execute("SELECT term, period_start, value FROM trend_points ORDER BY 1, 2")
    return [tuple(row) for row in rows]


def test_google_trends_import_skips_the_preamble_and_cleans_terms_and_values(conn, client):
    body = preview(client, "google_trends", TRENDS).json()
    assert body["columns_missing"] == []
    assert statuses(body) == ["ready", "ready", "ready"]
    assert [row["line"] for row in body["rows"]] == [4, 5, 6]
    assert body["rows"][0]["summary"] == "2026-05-24: java moss 57, pearl weed 31"

    client.post("/api/imports/commit", json={"token": body["token"]})

    assert trend_points(conn) == [
        ("java moss", "2026-05-24", 57),
        ("java moss", "2026-05-31", 61),
        ("java moss", "2026-06-07", 64),
        ("pearl weed", "2026-05-24", 31),
        ("pearl weed", "2026-05-31", 0),  # '<1' is stored as 0
        ("pearl weed", "2026-06-07", 35),
    ]


def test_google_trends_reimport_replaces_points_for_the_same_term_and_period(conn, client):
    import_file(client, "google_trends", TRENDS)
    newer = (
        "Category: All categories\n\nWeek,java moss: (Worldwide)\n2026-06-07,70\n2026-06-14,72\n"
    )

    import_file(client, "google_trends", newer)

    points = trend_points(conn)
    assert len(points) == 7
    assert ("java moss", "2026-06-07", 70) in points
    assert ("java moss", "2026-06-14", 72) in points
    assert ("java moss", "2026-05-24", 57) in points


def test_google_trends_monthly_files_are_stored_on_the_first_of_the_month(conn, client):
    monthly = "Category: Pets\r\n\r\nMonth,anubias: (United States)\r\n2026-04,40\r\n2026-05,44\r\n"

    import_file(client, "google_trends", monthly)

    assert trend_points(conn) == [("anubias", "2026-04-01", 40), ("anubias", "2026-05-01", 44)]


def test_google_trends_file_without_a_period_header_cannot_be_committed(client):
    body = preview(client, "google_trends", "name,value\njava moss,50\n").json()
    assert body["can_commit"] is False
    assert body["columns_missing"] != []


def test_google_trends_bad_values_are_reported_by_line(client):
    content = (
        "Category: All categories\n\n"
        "Week,java moss: (United States)\n"
        "2026-06-07,abc\n"
        "2026-06-14,50\n"
    )
    body = preview(client, "google_trends", content).json()
    assert statuses(body) == ["invalid", "ready"]
    assert body["rows"][0]["line"] == 4
    assert "not a number" in body["rows"][0]["message"]


# ---------------------------------------------------------------------- templates


def test_each_template_is_a_csv_that_its_own_import_accepts(conn, client):
    for kind in ("stock", "sales", "etsy_order_items", "google_trends"):
        response = client.get(f"/api/imports/templates/{kind}.csv")
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/csv")
        body = preview(client, kind, response.content).json()
        assert body["columns_missing"] == [], kind
        assert body["counts"]["total"] == 2, kind
        assert body["counts"]["invalid"] == 0, kind
    assert client.get("/api/imports/templates/nonsense.csv").status_code == 404
