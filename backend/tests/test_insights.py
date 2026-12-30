"""Stock insight, the expansion score and the overview."""

from __future__ import annotations

from datetime import date

import pytest
from helpers import DATA, assert_stock_invariant, make_plant

from jvaq.services import batches, catalog, insights, plants, sales

# ---------------------------------------------------------------------- stock insight


@pytest.mark.parametrize(
    ("stock_units", "units_sold", "expected_status", "expected_weeks"),
    [
        (0, 14, "out", 0.0),
        (-5, 14, "out", 0.0),
        (40, 0, "no_sales", None),
        (27, 140, "critical", 1.928),  # 14 a week: just under 2 weeks
        (28, 140, "low", 2.0),  # exactly 2 weeks is no longer critical
        (55, 140, "low", 3.928),
        (56, 140, "ok", 4.0),  # exactly 4 weeks is no longer low
        (364, 140, "ok", 26.0),  # exactly 26 weeks is not yet overstocked
        (365, 140, "overstocked", 26.07),
    ],
)
def test_stock_status_thresholds_are_2_4_and_26_weeks_of_cover(
    stock_units, units_sold, expected_status, expected_weeks
):
    status, per_week, weeks = insights.classify_stock(stock_units, units_sold, days=70)

    assert status == expected_status
    assert per_week == pytest.approx(units_sold / 10)
    assert weeks == (None if expected_weeks is None else pytest.approx(expected_weeks, abs=0.01))


def test_stock_advice_is_one_plain_sentence_chosen_by_rule():
    advice = insights.stock_advice
    assert (
        advice("critical", 1.6, 0, 60)
        == "About 2 weeks of stock left and nothing propagating: start a batch."
    )
    assert advice("critical", 0.4, 0, 60).startswith("Less than a week of stock left")
    assert "40 units propagating" in advice("critical", 1.0, 40, 60)
    assert advice("critical", 1.0, 40, 60).startswith("About 1 week of")
    assert advice("out", 0.0, 0, 60).startswith("Out of stock and nothing propagating")
    assert "No sales in the last 60 days" in advice("no_sales", None, 0, 60)
    assert "hold off propagating" in advice("overstocked", 40.0, 0, 60)
    assert advice("ok", 8.2, 0, 60) == "About 8 weeks of stock at the current pace: healthy."


def test_days_out_of_stock_replays_daily_stock_from_movements():
    today = date(2026, 6, 15)
    # 10 units arrived on the 5th, all sold on the 10th, 20 more harvested on the 13th.
    changes = {"2026-06-05": 10, "2026-06-10": -10, "2026-06-13": 20}

    def days_out(days):
        return insights.days_out_of_stock(20, changes, "2026-06-05", today, days)

    assert days_out(30) == 3  # the 10th, 11th and 12th
    assert days_out(4) == 1  # the window starts on the 12th
    assert days_out(2) == 0
    # Days before the first movement do not count: the plant was not stocked yet.
    assert insights.days_out_of_stock(0, {}, None, today, 30) == 0


def test_stock_insight_reports_rate_cover_incoming_and_days_out_per_plant(conn, clock, client):
    clock.set("2026-06-01T12:00:00Z")
    rotala = make_plant(conn, clock, "Rotala", stock_units=50, bundle_size=5)
    make_plant(conn, clock, "Quiet Plant", stock_units=10)
    make_plant(conn, clock, "Retired", stock_units=10, active=False)
    clock.set("2026-06-08T12:00:00Z")
    sales.create_manual_sale(conn, clock, plant_id=rotala["id"], quantity=10)  # sells out
    clock.set("2026-06-12T12:00:00Z")
    plants.adjust_stock(conn, clock, rotala["id"], 10, "purchase")
    batches.create_batch(conn, clock, rotala["id"], "2026-06-12", 60, "2026-07-10")
    clock.set("2026-06-15T12:00:00Z")

    body = client.get("/api/insights/stock?days=14").json()

    assert body["days"] == 14
    by_name = {plant["name"]: plant for plant in body["plants"]}
    assert set(by_name) == {"Rotala", "Quiet Plant"}
    row = by_name["Rotala"]
    assert (row["stock_units"], row["stock_bundles"], row["units_sold"]) == (10, 2, 50)
    assert row["units_per_week"] == 25.0
    assert row["weeks_of_cover"] == 0.4
    assert row["incoming_units"] == 60
    assert row["days_out_of_stock"] == 4  # the 8th to the 11th
    assert row["status"] == "critical"
    assert row["advice"].startswith("Less than a week of stock left, with 60 units propagating")
    quiet = by_name["Quiet Plant"]
    assert (quiet["status"], quiet["weeks_of_cover"], quiet["days_out_of_stock"]) == (
        "no_sales",
        None,
        0,
    )
    assert body["plants"][0]["name"] == "Rotala"  # most urgent first
    assert_stock_invariant(conn)


# -------------------------------------------------------------------------- expansion


def test_expansion_weights_add_up_to_100():
    total = (
        insights.WEIGHT_SIMILARITY
        + insights.WEIGHT_EASE
        + insights.WEIGHT_GROWTH
        + insights.WEIGHT_TREND
    )
    assert total == 100


def test_score_for_an_easy_fast_plant_in_the_shops_best_category_with_rising_interest():
    score, reasons = insights.score_candidate(
        category="stem",
        difficulty="easy",
        growth_rate="fast",
        needs_co2=False,
        category_shares={"stem": 0.6, "moss": 0.4},
        trend_term="pearl weed",
        change_pct=20.0,
    )
    # similarity 35 * 0.6 = 21; ease 25 * 1.0 = 25; growth 15 * 1.0 = 15;
    # trend 25 * (0.5 + 0.5 * 20 / 50) = 17.5
    assert score == pytest.approx(78.5)
    assert reasons == [
        "Same category (stem) as top sellers making up 60% of recent sales",
        "Easy to grow, no CO2 needed",
        "Fast grower: quick to build up stock",
        "Search interest for 'pearl weed' is up 20% against the previous 13 data points",
    ]


def test_score_for_a_hard_co2_plant_outside_the_shops_categories_without_trend_data():
    score, reasons = insights.score_candidate(
        category="carpet",
        difficulty="hard",
        growth_rate="medium",
        needs_co2=True,
        category_shares={"stem": 1.0},
    )
    # similarity 0; ease 25 * 0 = 0; growth 15 * 0.6 = 9; trend neutral 25 * 0.5 = 12.5
    assert score == pytest.approx(21.5)
    assert reasons == [
        "A different category (carpet) from the shop's top sellers",
        "Hard to grow, needs CO2 injection",
        "Medium growth rate",
        "No search-trend data imported for this species",
    ]


def test_score_with_no_sales_history_and_a_trend_drop_capped_at_50_percent():
    score, reasons = insights.score_candidate(
        category="rhizome",
        difficulty="medium",
        growth_rate="slow",
        needs_co2=False,
        category_shares=None,
        trend_term="bucephalandra",
        change_pct=-80.0,
    )
    # similarity 0; ease 25 * (0.6 * 0.5 + 0.4) = 17.5; growth 15 * 0.2 = 3;
    # trend 25 * 0 = 0 (a fall of 80% counts as 50%)
    assert score == pytest.approx(20.5)
    assert reasons[0] == "No sales in the last 90 days to compare against"
    assert "down 80%" in reasons[3]


def test_score_runs_from_0_to_100():
    best, _ = insights.score_candidate(
        category="stem",
        difficulty="easy",
        growth_rate="fast",
        needs_co2=False,
        category_shares={"stem": 1.0},
        trend_term="x",
        change_pct=300.0,
    )
    assert best == 100.0
    # The floor is not zero: a slow grower still scores a little for growth.
    worst, _ = insights.score_candidate(
        category="bulb",
        difficulty="hard",
        growth_rate="slow",
        needs_co2=True,
        category_shares={"stem": 1.0},
        trend_term="x",
        change_pct=-300.0,
    )
    assert worst == pytest.approx(3.0)


def test_a_term_with_too_little_history_scores_neutral_and_says_so():
    with_short_history, reasons = insights.score_candidate(
        category="stem",
        difficulty="easy",
        growth_rate="fast",
        needs_co2=False,
        category_shares=None,
        trend_term="pearl weed",
        change_pct=None,
    )
    without_data, _ = insights.score_candidate(
        category="stem",
        difficulty="easy",
        growth_rate="fast",
        needs_co2=False,
        category_shares=None,
    )
    assert with_short_history == without_data
    assert reasons[3] == "Not enough search-trend history for 'pearl weed' to see a direction"


def test_trend_change_compares_the_last_13_points_with_the_13_before():
    assert insights.trend_change_pct([20] * 13 + [30] * 13) == 50.0
    assert insights.trend_change_pct([99] * 10 + [40] * 13 + [30] * 13) == -25.0
    assert insights.trend_change_pct([20] * 12 + [30] * 13) is None  # under 26 points
    assert insights.trend_change_pct([0] * 13 + [30] * 13) is None  # nothing to compare with


def seed_trend(conn, term, values):
    for week, value in enumerate(values):
        conn.execute(
            "INSERT INTO trend_points (term, period_start, value) VALUES (?, date(?, ?), ?)",
            (term, "2025-12-07", f"+{7 * week} days", value),
        )


def test_expansion_suggests_unstocked_species_and_excludes_stocked_and_illegal_ones(
    conn, clock, client
):
    assert catalog.load_catalog(conn, DATA / "catalog_small.csv") == 6
    # Stocked by scientific name, in different case, with no catalog link.
    rotala = make_plant(conn, clock, "Rotala", 100, scientific_name="ROTALA ROTUNDIFOLIA")
    moss = make_plant(conn, clock, "Java Moss", 100, category="moss", bundle_size=1)
    sales.create_manual_sale(conn, clock, plant_id=rotala["id"], quantity=6)
    sales.create_manual_sale(conn, clock, plant_id=moss["id"], quantity=4)
    seed_trend(conn, "pearl weed", [20] * 13 + [24] * 13)  # up 20%

    body = client.get("/api/insights/expansion").json()

    assert body["generated_at"] == "2026-06-15T12:00:00Z"
    assert body["has_trend_data"] is True
    assert [c["common_name"] for c in body["candidates"]] == [
        "Pearl weed",
        "Bucephalandra",
        "Dwarf baby tears",
    ]
    pearl = body["candidates"][0]
    assert pearl["score"] == pytest.approx(78.5)  # the first hand-worked example above
    assert (pearl["needs_co2"], pearl["propagation"]) == (False, "Stem cuttings")
    assert pearl["similar_to"] == [{"plant_id": rotala["id"], "name": "Rotala", "bundles_90d": 6}]
    assert pearl["trend"]["term"] == "pearl weed"
    assert (pearl["trend"]["latest"], pearl["trend"]["change_pct"]) == (24, 20.0)
    assert len(pearl["trend"]["points"]) == 26
    buce = body["candidates"][1]
    assert buce["trend"] is None
    assert "No search-trend data imported for this species" in buce["reasons"]

    excluded = {item["scientific_name"]: item["reason"] for item in body["excluded"]}
    assert excluded == {
        "Rotala rotundifolia": "Already stocked as Rotala",
        "Salvinia molesta": "On the federal noxious weed list: illegal to ship between states",
        "Pistia stratiotes": "Restricted: Banned in several states",
    }
    assert_stock_invariant(conn)


def test_a_species_linked_by_catalog_id_counts_as_stocked(conn, clock, client):
    catalog.load_catalog(conn, DATA / "catalog_small.csv")
    buce_id = conn.execute(
        "SELECT id FROM catalog_plants WHERE common_name = 'Bucephalandra'"
    ).fetchone()[0]
    plant = make_plant(conn, clock, "Buce Green Wavy", catalog_id=buce_id)

    body = client.get("/api/insights/expansion").json()

    assert "Bucephalandra" not in [c["common_name"] for c in body["candidates"]]
    assert body["has_trend_data"] is False
    listed = client.get("/api/catalog?search=buce").json()
    assert [(item["common_name"], item["stocked_plant_id"]) for item in listed] == [
        ("Bucephalandra", plant["id"])
    ]


# --------------------------------------------------------------------------- overview


def test_overview_totals_channels_weeks_and_top_plants(conn, clock, client):
    rotala = make_plant(conn, clock, "Rotala", 100, bundle_size=5, price_cents=600, cost_cents=100)
    moss = make_plant(conn, clock, "Java Moss", 20, bundle_size=1, price_cents=700)
    client.post(
        "/api/sales", json={"plant_id": rotala["id"], "quantity": 3, "sold_at": "2026-06-09"}
    )
    client.post("/api/sales", json={"plant_id": moss["id"], "quantity": 1, "sold_at": "2026-06-15"})
    client.post("/api/sales", json={"plant_id": moss["id"], "quantity": 1, "sold_at": "2026-01-01"})
    client.post(
        "/api/expenses",
        json={"category": "Shipping", "amount_cents": 500, "spent_on": "2026-06-10"},
    )

    body = client.get("/api/insights/overview?days=14").json()

    assert (body["days"], body["from"], body["to"]) == (14, "2026-06-02", "2026-06-15")
    assert (body["revenue_cents"], body["orders"], body["bundles"]) == (2500, 2, 4)
    assert body["cost_cents"] == 300  # only Rotala has a cost on record
    assert body["expenses_cents"] == 500
    assert body["by_channel"] == [
        {"channel": "side", "revenue_cents": 2500, "bundles": 4, "orders": 2}
    ]
    assert body["by_week"] == [
        {"week_start": "2026-06-01", "revenue_cents": 0, "bundles": 0},
        {"week_start": "2026-06-08", "revenue_cents": 1800, "bundles": 3},
        {"week_start": "2026-06-15", "revenue_cents": 700, "bundles": 1},
    ]
    assert [(p["name"], p["bundles"], p["share_pct"]) for p in body["top_plants"]] == [
        ("Rotala", 3, 75.0),
        ("Java Moss", 1, 25.0),
    ]
