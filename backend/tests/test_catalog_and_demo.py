"""Loading the species catalog, the demo data builder and the command line."""

from __future__ import annotations

import pytest
from helpers import DATA, assert_stock_invariant, make_plant

from jvaq import cli, db, demo
from jvaq.clock import FixedClock
from jvaq.errors import Conflict, Invalid
from jvaq.services import catalog, dashboard, insights

CATALOG = DATA / "catalog_small.csv"


def test_catalog_loads_from_csv_with_flags_as_booleans(conn, client):
    assert catalog.load_catalog(conn, CATALOG) == 6

    listed = {item["scientific_name"]: item for item in client.get("/api/catalog").json()}

    assert len(listed) == 6
    salvinia = listed["Salvinia molesta"]
    assert (salvinia["federal_noxious"], salvinia["needs_co2"]) == (True, False)
    assert listed["Hemianthus callitrichoides"]["needs_co2"] is True
    assert listed["Pistia stratiotes"]["restriction_note"] == "Banned in several states"
    assert listed["Rotala rotundifolia"]["restriction_note"] is None
    assert listed["Rotala rotundifolia"]["stocked_plant_id"] is None


def test_loading_the_catalog_again_updates_species_by_scientific_name(conn, tmp_path):
    catalog.load_catalog(conn, CATALOG)
    ids_before = dict(conn.execute("SELECT scientific_name, id FROM catalog_plants").fetchall())
    edited = tmp_path / "catalog.csv"
    edited.write_text(
        CATALOG.read_text(encoding="utf-8").replace(
            "Pearl weed,Hemianthus micranthemoides,stem,easy",
            "Pearlweed,Hemianthus micranthemoides,stem,medium",
        ),
        encoding="utf-8",
    )

    assert catalog.load_catalog(conn, edited) == 6

    rows = conn.execute("SELECT * FROM catalog_plants").fetchall()
    assert len(rows) == 6
    pearl = next(row for row in rows if row["scientific_name"] == "Hemianthus micranthemoides")
    assert (pearl["common_name"], pearl["difficulty"]) == ("Pearlweed", "medium")
    assert pearl["id"] == ids_before["Hemianthus micranthemoides"]  # links to it survive


def test_a_missing_catalog_file_loads_nothing_and_does_not_fail(conn, tmp_path):
    assert catalog.load_catalog(conn, tmp_path / "absent.csv") == 0
    assert insights.expansion(conn, FixedClock("2026-06-15T12:00:00Z"))["candidates"] == []


def test_a_catalog_file_with_missing_columns_is_refused(conn, tmp_path):
    broken = tmp_path / "catalog.csv"
    broken.write_text("common_name,scientific_name\nPearl weed,Hemianthus\n", encoding="utf-8")
    with pytest.raises(Invalid, match="missing columns"):
        catalog.load_catalog(conn, broken)


# ------------------------------------------------------------------------------ demo


@pytest.fixture
def demo_shop(conn, clock):
    catalog.load_catalog(conn, CATALOG)
    counts = demo.build(conn, clock)
    return conn, counts


def test_demo_builds_a_believable_small_shop(demo_shop, clock):
    conn, counts = demo_shop

    assert counts["plants"] == 14
    assert counts["listings"] == 16  # two plants are listed in two bundle sizes
    assert 380 <= counts["sales"] <= 520
    assert counts["unmatched_sales"] == 3
    assert counts["expenses"] >= 24

    home = dashboard.get_dashboard(conn, clock)
    assert [plant["name"] for plant in home["negative_stock"]] == [demo.NEGATIVE_STOCK_PLANT]
    assert home["unmatched_sales"] == 3
    assert [batch["plant_name"] for batch in home["overdue_batches"]] == [demo.OVERDUE_BATCH_PLANT]

    channels = dict(conn.execute("SELECT channel, COUNT(*) FROM sales GROUP BY channel").fetchall())
    assert channels["etsy"] > channels["side"] > 50
    statuses = dict(
        conn.execute("SELECT status, COUNT(*) FROM propagation_batches GROUP BY status").fetchall()
    )
    assert statuses["harvested"] > 10 and statuses["growing"] >= 1 and statuses["failed"] == 1
    first_day = conn.execute("SELECT MIN(substr(sold_at, 1, 10)) FROM sales").fetchone()[0]
    assert "2025-10-01" <= first_day <= "2025-10-31"  # about eight months before the test clock
    assert_stock_invariant(conn)


def test_demo_has_one_clear_best_seller_an_upward_trend_and_a_few_stock_outs(demo_shop, clock):
    conn, _ = demo_shop

    overview = insights.overview(conn, clock, days=demo.HISTORY_DAYS)
    best, runner_up = overview["top_plants"][:2]
    assert best["name"] == "Rotala Rotundifolia"
    assert best["bundles"] > 1.5 * runner_up["bundles"]

    weekly = [week["bundles"] for week in overview["by_week"][1:-1]]  # whole weeks only
    half = len(weekly) // 2
    assert sum(weekly[half:]) > sum(weekly[:half])

    history = insights.stock_insight(conn, clock, days=demo.HISTORY_DAYS)["plants"]
    assert sum(1 for plant in history if plant["days_out_of_stock"] > 0) >= 3


def test_demo_customers_are_made_up_first_names_and_no_etsy_buyer_is_stored(demo_shop):
    conn, _ = demo_shop
    names = [row[0] for row in conn.execute("SELECT name FROM customers")]
    assert sorted(names) == sorted(demo.CUSTOMER_NAMES)
    assert all(" " not in name for name in names)
    etsy_with_customer = conn.execute(
        "SELECT COUNT(*) FROM sales WHERE channel = 'etsy' AND customer_id IS NOT NULL"
    ).fetchone()[0]
    assert etsy_with_customer == 0


def test_demo_is_the_same_every_time_for_the_same_day(demo_shop, clock, tmp_path):
    conn, counts = demo_shop
    other = db.connect(tmp_path / "other.db")
    db.init_schema(other)
    catalog.load_catalog(other, CATALOG)

    assert demo.build(other, clock) == counts

    def fingerprint(connection):
        return connection.execute(
            "SELECT SUM(quantity * unit_price_cents), SUM(quantity * units_per_bundle), "
            "MAX(sold_at) FROM sales"
        ).fetchone()[:]

    assert fingerprint(other) == fingerprint(conn)
    other.close()


def test_demo_refuses_a_database_with_data_unless_forced(conn, clock):
    make_plant(conn, clock, "My Real Plant")

    with pytest.raises(Conflict, match="already has data"):
        demo.build(conn, clock)
    assert conn.execute("SELECT COUNT(*) FROM plants").fetchone()[0] == 1

    counts = demo.build(conn, clock, force=True)
    assert counts["plants"] == 14
    names = [row[0] for row in conn.execute("SELECT name FROM plants")]
    assert "My Real Plant" not in names
    assert_stock_invariant(conn)


# ------------------------------------------------------------------------------- cli


def test_cli_init_creates_the_database_and_demo_fills_it_once(tmp_path, capsys):
    path = tmp_path / "nested" / "shop.db"

    assert cli.main(["init", "--db", str(path)]) == 0
    assert path.is_file()
    assert cli.main(["demo", "--db", str(path)]) == 0
    assert "14 plants" in capsys.readouterr().out

    assert cli.main(["demo", "--db", str(path)]) == 1
    assert "--force" in capsys.readouterr().err
    assert cli.main(["demo", "--db", str(path), "--force"]) == 0


def test_database_path_comes_from_the_environment_when_set(tmp_path, monkeypatch):
    from jvaq import paths

    monkeypatch.delenv(paths.DB_ENV_VAR, raising=False)
    assert paths.default_db_path() == paths.REPO_ROOT / "data" / "local" / "jvaq.db"
    monkeypatch.setenv(paths.DB_ENV_VAR, str(tmp_path / "elsewhere.db"))
    assert paths.default_db_path() == tmp_path / "elsewhere.db"
