"""Connecting to Etsy and syncing orders, with Etsy itself replaced by a fake."""

from __future__ import annotations

import json
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from fastapi.testclient import TestClient

from jvaq.api.app import create_app
from jvaq.etsy import store
from tests.helpers import all_text, assert_stock_invariant, make_shop, stock_of


def receipt(receipt_id, created, *lines, status="Completed"):
    return {
        "receipt_id": receipt_id,
        "status": status,
        "created_timestamp": created,
        "name": "Private Buyer",
        "buyer_email": "private@example.com",
        "transactions": [
            {
                "transaction_id": receipt_id * 10 + i,
                "listing_id": listing,
                "sku": sku,
                "title": title,
                "quantity": quantity,
                "price": {"amount": cents, "divisor": 100, "currency_code": "USD"},
            }
            for i, (listing, sku, title, quantity, cents) in enumerate(lines)
        ],
    }


JUNE_1, JUNE_10 = 1780315200, 1781092800  # 2026-06-01 and 2026-06-10, 12:00 UTC
RECEIPTS = [
    receipt(5001, JUNE_1, (1501, "ROT-5", "Rotala Rotundifolia, 5 Stems", 3, 650)),
    receipt(
        5002, JUNE_10,
        (1502, "JMOSS-1", "Java Moss Portion", 2, 500),
        (7777, "", "Mystery Plant Bundle", 1, 900),
    ),
    receipt(5003, JUNE_10, (1501, "ROT-5", "Rotala Rotundifolia, 5 Stems", 9, 650),
            status="Canceled"),
]  # fmt: skip


class FakeEtsy:
    """Answers the handful of Etsy endpoints the app calls, and records what it was sent."""

    def __init__(self):
        self.requests = []
        self.refreshes = 0

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        path = request.url.path
        if path.endswith("/oauth/token"):
            form = parse_qs(request.content.decode())
            if form["grant_type"] == ["refresh_token"]:
                self.refreshes += 1
            return httpx.Response(
                200, json={"access_token": "42.fresh", "refresh_token": "r2", "expires_in": 3600}
            )
        if path.endswith("/users/42/shops"):
            return httpx.Response(200, json={"shop_id": 900, "shop_name": "JVAquatics"})
        if path.endswith("/shops/900/receipts"):
            since = int(request.url.params.get("min_created", 0))
            kept = [r for r in RECEIPTS if r["created_timestamp"] >= since]
            return httpx.Response(200, json={"results": kept})
        return httpx.Response(404)


@pytest.fixture
def etsy(db_path, conn, clock, tmp_path):
    (db_path.parent / store.APP_FILE).write_text(
        json.dumps({"keystring": "key", "shared_secret": "secret"}), encoding="utf-8"
    )
    fake = FakeEtsy()
    app = create_app(db_path, web_dir=tmp_path / "none", clock=clock)
    app.state.etsy_transport = httpx.MockTransport(fake)
    with TestClient(app, follow_redirects=False) as client:
        client.fake = fake
        yield client


def connect(client):
    url = client.post("/api/etsy/connect").json()["authorize_url"]
    state = parse_qs(urlparse(url).query)["state"][0]
    return client.get(f"/api/etsy/callback?code=abc&state={state}")


def test_without_keys_the_shop_is_reported_as_not_set_up(client):
    assert client.get("/api/etsy/status").json()["configured"] is False
    response = client.post("/api/etsy/connect")
    assert response.status_code == 400 and "not set up" in response.json()["error"]


def test_connecting_saves_the_sign_in_outside_the_database(etsy, db_path, conn):
    assert etsy.get("/api/etsy/status").json() == {
        "configured": True, "connected": False, "shop_id": None, "shop_name": None,
        "last_sync_at": None, "last_sync": None, "token_expires_at": None,
    }  # fmt: skip
    response = connect(etsy)
    assert response.status_code == 303 and response.headers["location"] == "/#/settings"
    status = etsy.get("/api/etsy/status").json()
    assert (
        status["connected"] and status["shop_name"] == "JVAquatics" and status["shop_id"] == "900"
    )
    assert status["token_expires_at"] == "2026-06-15T13:00:00Z"
    assert (db_path.parent / store.TOKEN_FILE).is_file()
    assert "42.fresh" not in all_text(conn) and "secret" not in all_text(conn)


def test_a_callback_with_an_unknown_state_is_refused(etsy):
    etsy.post("/api/etsy/connect")
    response = etsy.get("/api/etsy/callback?code=abc&state=forged")
    assert response.status_code == 400 and "no longer valid" in response.json()["error"]
    assert etsy.get("/api/etsy/status").json()["connected"] is False


def test_sync_stores_matched_lines_queues_unknown_ones_and_skips_cancelled(etsy, conn, clock):
    shop = make_shop(conn, clock)
    connect(etsy)
    result = etsy.post("/api/etsy/sync").json()
    assert result["kind"] == "etsy_api"
    assert (result["rows_total"], result["rows_imported"], result["rows_unmatched"]) == (3, 3, 1)
    assert stock_of(conn, shop["rotala"]["id"]) == 100 - 3 * 5  # cancelled order ignored
    assert stock_of(conn, shop["moss"]["id"]) == 10 - 2 * 1
    unmatched = etsy.get("/api/sales?unmatched=1").json()
    assert [s["listing_title"] for s in unmatched["items"]] == ["Mystery Plant Bundle"]
    assert etsy.get("/api/etsy/status").json()["last_sync"]["rows_imported"] == 3
    assert_stock_invariant(conn)


def test_syncing_twice_adds_nothing_and_only_asks_for_recent_orders(etsy, conn, clock):
    shop = make_shop(conn, clock)
    connect(etsy)
    etsy.post("/api/etsy/sync")
    again = etsy.post("/api/etsy/sync").json()
    assert (again["rows_imported"], again["rows_duplicate"]) == (0, 2)
    assert stock_of(conn, shop["rotala"]["id"]) == 85
    last = [r for r in etsy.fake.requests if r.url.path.endswith("/receipts")][-1]
    # Newest stored sale is 10 June; the second sync starts three days before it.
    assert int(last.url.params["min_created"]) == JUNE_10 - 3 * 86400
    assert_stock_invariant(conn)


def test_no_buyer_details_reach_the_database(etsy, conn, clock):
    make_shop(conn, clock)
    connect(etsy)
    etsy.post("/api/etsy/sync")
    text = all_text(conn)
    assert "Private Buyer" not in text and "private@example.com" not in text


def test_an_expired_sign_in_is_refreshed_before_syncing(etsy, conn, clock):
    make_shop(conn, clock)
    connect(etsy)
    clock.advance(hours=2)
    assert etsy.post("/api/etsy/sync").status_code == 200
    assert etsy.fake.refreshes == 1
    assert etsy.get("/api/etsy/status").json()["token_expires_at"] == "2026-06-15T15:00:00Z"


def test_disconnecting_forgets_the_sign_in_and_sync_then_says_so(etsy, db_path):
    connect(etsy)
    assert etsy.post("/api/etsy/disconnect").json()["connected"] is False
    assert not (db_path.parent / store.TOKEN_FILE).exists()
    response = etsy.post("/api/etsy/sync")
    assert response.status_code == 400 and response.json() == {"error": "Etsy is not connected yet"}
