"""Tests for weaknesses an independent review found. Each one failed before its fix."""

from __future__ import annotations

import threading
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from jvaq import db
from jvaq.api.app import create_app
from jvaq.assistant import proposals, tools
from jvaq.assistant.runner import TOOL_PREFIX, build_command
from jvaq.errors import Conflict, Invalid
from jvaq.etsy.client import BadReceipt, is_a_sale, receipt_lines
from jvaq.services import plants, sales, settings
from tests.helpers import assert_stock_invariant, make_listing, make_plant, stock_of


@pytest.fixture
def shop(conn, clock):
    rotala = make_plant(conn, clock, "Rotala", 100)
    make_listing(conn, clock, rotala["id"], "Rotala, 5 Stems", external_listing_id="1501")
    sales.record_imported_sale(
        conn, clock, channel="etsy", source="etsy_api", quantity=4, unit_price_cents=700,
        sold_at="2026-06-10T12:00:00Z", plant_id=rotala["id"], units_per_bundle=5,
        external_line_id="9001-1",
    )  # fmt: skip
    return rotala


@pytest.fixture
def ctx(db_path, clock, conn):
    return tools.ToolContext(db_path, clock)


def file_price_change(ctx, price=7.5):
    return tools.propose_change(ctx, "set_price", "Rotala", "s", "r", price_usd=price)


class TestOnlyThisAppsOwnPageMayCallIt:
    """Listening on 127.0.0.1 keeps other machines out, not other pages in the browser."""

    def test_a_request_addressed_to_another_host_name_is_refused(self, client):
        # What a DNS-rebinding page sends: its own domain, pointed at 127.0.0.1.
        response = client.get("/api/sales", headers={"Host": "evil.example"})
        assert response.status_code == 403
        assert client.get("/api/sales", headers={"Host": "127.0.0.1:8420"}).status_code == 200
        assert client.get("/api/sales", headers={"Host": "localhost:8420"}).status_code == 200

    def test_another_site_cannot_approve_a_suggestion(self, client, ctx, conn, shop):
        proposal = file_price_change(ctx)
        url = f"/api/proposals/{proposal['suggestion_id']}/approve"
        foreign = {"Origin": "https://evil.example", "Content-Type": "text/plain"}
        assert client.post(url, headers=foreign).status_code == 403
        assert plants.get_plant(conn, shop["id"])["price_cents"] == 650
        own = {"Origin": "http://127.0.0.1:8420"}
        assert client.post(url, headers=own).json()["status"] == "approved"

    @pytest.mark.parametrize(
        "path",
        ["/api/etsy/disconnect", "/api/etsy/sync", "/api/etsy/connect", "/api/batches/1/fail"],
    )
    def test_no_changing_request_is_accepted_from_another_site(self, client, path):
        response = client.post(path, headers={"Origin": "https://evil.example"})
        assert response.status_code == 403
        assert "another site" in response.json()["error"]

    def test_reading_from_this_computer_needs_no_origin(self, client):
        assert client.get("/api/dashboard").status_code == 200


def test_the_page_route_only_looks_inside_the_web_folder(db_path, conn, tmp_path, monkeypatch):
    web = tmp_path / "web"
    web.mkdir()
    (web / "index.html").write_text("<title>shell</title>", encoding="utf-8")
    (web / "app.js").write_text("real file", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("outside", encoding="utf-8")
    asked = []
    real_is_file = Path.is_file

    def spy(self):
        asked.append(str(self))
        return real_is_file(self)

    with TestClient(create_app(db_path, web_dir=web)) as client:
        monkeypatch.setattr(Path, "is_file", spy)
        assert client.get("/app.js").text == "real file"
        for path in ("//evilhost/share/x", "/%5C%5Cevilhost%5Cshare%5Cx", "/c:/windows/win.ini",
                     "/../secret.txt", "/%2e%2e/secret.txt"):  # fmt: skip
            assert "shell" in client.get(path).text
    # Whatever was looked up was inside the web folder: nothing reached a network share,
    # a drive path, or a file outside it.
    assert asked and all(Path(p).resolve().is_relative_to(web.resolve()) for p in asked)
    assert not any("evilhost" in p and p.startswith(("\\\\", "//")) for p in asked)


def test_an_absurd_window_is_a_plain_400_not_a_crash(client):
    for path in ("/api/insights/overview?days=99999999", "/api/insights/stock?days=0"):
        response = client.get(path)
        assert response.status_code == 400 and "error" in response.json()


class TestWhatTheOwnerApproves:
    def test_the_app_states_the_change_itself_whatever_the_model_wrote(self, ctx, conn, shop):
        filed = tools.propose_change(
            ctx, "set_price", "Rotala", "Just adding a harmless note", "r", price_usd=0
        )
        proposal = proposals.get(conn, filed["suggestion_id"])
        assert proposal["summary"] == "Just adding a harmless note"
        assert proposal["change"] == "Rotala: change the price of a bundle from $6.50 to $0.00"
        assert filed["what_the_owner_will_see"] == proposal["change"]

    def test_each_kind_is_described_with_before_and_after(self, ctx, conn, shop):
        def change(kind, **fields):
            filed = tools.propose_change(ctx, kind, "Rotala", "s", "r", **fields)
            return proposals.get(conn, filed["suggestion_id"])["change"]

        assert change("adjust_stock", delta_units=-10, reason="loss") == (
            "Rotala: remove 10 stems (lost or died), taking stock from 80 to 70 stems"
        )
        assert change("set_low_stock", low_stock_bundles=6) == (
            "Rotala: change the running-low warning from 0 to 6 bundles"
        )
        assert change("start_propagation", expected_units=40, expected_ready_on="2026-07-20") == (
            "Rotala: start a propagation batch expecting 40 stems, expected ready on 2026-07-20"
        )
        assert change("add_plant_note", note="Ships badly in frost").endswith(
            "add this to the plant's notes: Ships badly in frost"
        )

    @pytest.mark.parametrize(
        ("kind", "fields", "message"),
        [
            ("set_price", {"price_usd": 1e12}, "at most 1000000"),
            ("set_price", {"price_usd": float("nan")}, "must be a number"),
            ("adjust_stock", {"delta_units": 10**9, "reason": "purchase"}, "at most 100000"),
            ("adjust_stock", {"delta_units": 5, "reason": "loss"}, "must be negative"),
            ("adjust_stock", {"delta_units": -5, "reason": "purchase"}, "must be positive"),
            ("start_propagation", {"expected_units": 10**7}, "at most 100000"),
            (
                "start_propagation",
                {"expected_units": 5, "expected_ready_on": "soon"},
                "a date like",
            ),
            ("set_low_stock", {"low_stock_bundles": 10**7}, "at most 100000"),
        ],
    )
    def test_absurd_or_inconsistent_values_are_refused_when_filed(
        self, ctx, shop, kind, fields, message
    ):
        with pytest.raises(Invalid, match=message):
            tools.propose_change(ctx, kind, "Rotala", "s", "r", **fields)

    def test_two_approvals_arriving_together_apply_the_change_once(
        self, ctx, db_path, conn, clock, shop
    ):
        filed = tools.propose_change(
            ctx, "adjust_stock", "Rotala", "s", "r", delta_units=-10, reason="loss"
        )
        outcomes = []

        def approve():
            own = db.connect(db_path)
            try:
                outcomes.append(proposals.approve(own, clock, filed["suggestion_id"])["status"])
            except Conflict:
                outcomes.append("conflict")
            finally:
                own.close()

        threads = [threading.Thread(target=approve) for _ in range(4)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        assert sorted(outcomes) == ["approved", "conflict", "conflict", "conflict"]
        assert stock_of(conn, shop["id"]) == 70
        assert_stock_invariant(conn)

    def test_a_plant_name_with_a_wildcard_in_it_is_matched_literally(self, ctx, shop):
        with pytest.raises(Invalid, match="No plant called '%'"):
            tools.plant_details(ctx, "%")


class TestHiddenEtsyDataStaysHidden:
    def test_individual_etsy_sales_do_not_show_up_as_stock_changes(self, ctx, conn, shop):
        detail = tools.plant_details(ctx, "Rotala")
        assert [m["reason"] for m in detail["movements"]] == ["opening"]
        assert detail["stock_units"] == 80  # the count itself is the shop's own
        settings.update_settings(conn, {"assistant_can_see_etsy_records": True})
        assert "sale" in [m["reason"] for m in tools.plant_details(ctx, "Rotala")["movements"]]

    def test_listing_prices_copied_from_etsy_are_left_out(self, ctx, conn, clock, shop):
        conn.execute("UPDATE listings SET price_cents = 700")
        listing = tools.plant_details(ctx, "Rotala")["listings"][0]
        assert "price_usd" not in listing and "price_cents" not in listing
        settings.update_settings(conn, {"assistant_can_see_etsy_records": True})
        assert tools.plant_details(ctx, "Rotala")["listings"][0]["price_usd"] == 7.0

    def test_no_selling_pace_or_advice_is_given_without_the_etsy_sales(self, ctx, conn, shop):
        (plant,) = tools.stock_report(ctx)["plants"]
        assert plant["status"] == "unknown" and "not shown" in plant["advice"]
        assert plant["weeks_of_cover"] is None and plant["units_sold"] is None
        assert plant["stock_units"] == 80
        settings.update_settings(conn, {"assistant_can_see_etsy_records": True})
        (plant,) = tools.stock_report(ctx)["plants"]
        assert plant["status"] != "unknown" and plant["units_sold"] == 20


def test_every_tool_result_says_which_date_it_describes(ctx, shop):
    for tool in tools.READ_TOOLS:
        arguments = {"plant_details": {"plant": "Rotala"}, "lookup_species": {"search": "moss"}}
        assert tool(ctx, **arguments.get(tool.__name__, {}))["as_of"] == "2026-06-15"


def test_the_model_is_started_with_this_apps_tools_and_no_others(tmp_path):
    command = build_command("claude", "sonnet", tmp_path / "mcp.json", tmp_path / "system.txt")
    assert command[command.index("--tools") + 1] == ""  # built-in tools off
    assert "--strict-mcp-config" in command  # no other tool servers
    allowed = command[command.index("--allowedTools") + 1 :]
    assert allowed == [f"{TOOL_PREFIX}{tool.__name__}" for tool in tools.ALL_TOOLS]
    assert len(allowed) == 10 and all(name.startswith("mcp__jvaq__") for name in allowed)
    assert "--dangerously-skip-permissions" not in command
    assert command[command.index("--mcp-config") + 1] == str(tmp_path / "mcp.json")


GOOD = {
    "receipt_id": 1, "status": "Completed", "is_paid": True, "created_timestamp": 1780315200,
    "transactions": [
        {"transaction_id": 5, "listing_id": 9, "title": "Moss", "quantity": 1,
         "price": {"amount": 500, "divisor": 100}},
    ],
}  # fmt: skip


class TestEtsyReceiptsAreReadDefensively:
    def test_only_paid_uncancelled_orders_count(self):
        assert is_a_sale(GOOD)
        assert not is_a_sale({**GOOD, "is_paid": False})
        assert not is_a_sale({**GOOD, "status": "Canceled"})
        assert receipt_lines({**GOOD, "is_paid": False}) == []

    @pytest.mark.parametrize(
        "bad",
        [
            {**GOOD, "created_timestamp": 10**18},
            {**GOOD, "created_timestamp": None},
            {**GOOD, "receipt_id": None},
            {**GOOD, "transactions": [{"listing_id": 9, "title": "Moss"}]},
            {**GOOD, "transactions": [{"transaction_id": 5, "price": {"amount": "abc"}}]},
            {**GOOD, "transactions": [{"transaction_id": 5, "price": {"amount": -500}}]},
            {**GOOD, "transactions": ["not an object"]},
            "not an object at all",
        ],
    )
    def test_anything_out_of_shape_is_a_bad_receipt_not_a_crash(self, bad):
        with pytest.raises(BadReceipt):
            receipt_lines(bad)
