import base64
import hashlib
from datetime import datetime, timezone
from urllib.parse import parse_qs, urlparse

import httpx
import pytest

from jvaq.etsy.client import (
    Credentials,
    EtsyClient,
    EtsyError,
    Token,
    authorize_url,
    new_pkce_pair,
    receipt_lines,
)

CREDENTIALS = Credentials("key123", "secret456", "http://localhost:8420/api/etsy/callback")
NOW = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
TOKEN = Token("987654.abc", "refresh-1", "2026-12-30T13:00:00Z")


def client_for(handler):
    return EtsyClient(CREDENTIALS, transport=httpx.MockTransport(handler))


def test_pkce_challenge_is_the_s256_hash_of_the_verifier():
    verifier, challenge = new_pkce_pair()
    assert 43 <= len(verifier) <= 128
    expected = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=")
    assert challenge == expected.decode()
    assert new_pkce_pair()[0] != verifier


def test_authorize_url_asks_only_for_read_scopes():
    query = parse_qs(urlparse(authorize_url(CREDENTIALS, "state-1", "challenge-1")).query)
    assert query["client_id"] == ["key123"]
    assert query["redirect_uri"] == [CREDENTIALS.redirect_uri]
    assert query["scope"] == ["transactions_r listings_r shops_r"]
    assert query["code_challenge_method"] == ["S256"] and query["state"] == ["state-1"]
    assert all(scope.endswith("_r") for scope in query["scope"][0].split())


def test_token_knows_its_user_and_when_it_has_expired():
    assert TOKEN.user_id == "987654"
    assert not TOKEN.expired(NOW)
    assert TOKEN.expired(datetime(2026, 12, 30, 12, 59, tzinfo=timezone.utc))  # inside the leeway
    assert TOKEN.expired(datetime(2026, 12, 30, 14, 0, tzinfo=timezone.utc))


def test_exchange_code_sends_the_verifier_and_computes_expiry():
    seen = {}

    def handler(request):
        seen.update(parse_qs(request.content.decode()))
        return httpx.Response(
            200, json={"access_token": "1.a", "refresh_token": "r", "expires_in": 3600}
        )

    token = client_for(handler).exchange_code("the-code", "the-verifier", NOW)
    assert seen["grant_type"] == ["authorization_code"]
    assert seen["code"] == ["the-code"] and seen["code_verifier"] == ["the-verifier"]
    assert token == Token("1.a", "r", "2026-12-30T13:00:00Z")


def test_refresh_uses_the_refresh_token():
    def handler(request):
        form = parse_qs(request.content.decode())
        assert form["grant_type"] == ["refresh_token"] and form["refresh_token"] == ["refresh-1"]
        return httpx.Response(
            200, json={"access_token": "1.b", "refresh_token": "r2", "expires_in": 3600}
        )

    assert client_for(handler).refresh(TOKEN, NOW).refresh_token == "r2"


def test_a_refused_sign_in_is_an_etsy_error():
    with pytest.raises(EtsyError, match="refused the sign-in"):
        client_for(lambda request: httpx.Response(400, json={"error": "invalid_grant"})).refresh(
            TOKEN, NOW
        )


def test_requests_carry_the_api_key_and_the_bearer_token():
    def handler(request):
        assert request.headers["x-api-key"] == "key123:secret456"
        assert request.headers["authorization"] == "Bearer 987654.abc"
        assert request.url.path.endswith("/users/987654/shops")
        return httpx.Response(200, json={"shop_id": 42, "shop_name": "JVAquatics"})

    assert client_for(handler).shop(TOKEN) == {"shop_id": "42", "shop_name": "JVAquatics"}


def test_receipts_follow_pagination_until_a_short_page():
    offsets = []

    def handler(request):
        offset = int(request.url.params["offset"])
        offsets.append(offset)
        assert request.url.params["min_created"] == "1700000000"
        count = 100 if offset == 0 else 3
        return httpx.Response(
            200, json={"results": [{"receipt_id": offset + i} for i in range(count)]}
        )

    receipts = client_for(handler).receipts(TOKEN, "42", since_epoch=1700000000)
    assert offsets == [0, 100] and len(receipts) == 103


@pytest.mark.parametrize(
    ("status", "message"),
    [(429, "rate limit"), (401, "connect again"), (500, "returned an error")],
)
def test_api_failures_are_reported_in_plain_words(status, message):
    client = client_for(lambda request: httpx.Response(status, headers={"retry-after": "7"}))
    with pytest.raises(EtsyError, match=message):
        client.receipts(TOKEN, "42")


RECEIPT = {
    "receipt_id": 3001,
    "status": "Completed",
    "created_timestamp": 1767052800,  # 2025-12-30T00:00:00Z
    "name": "A Buyer",
    "buyer_email": "buyer@example.com",
    "first_line": "1 Example Street",
    "transactions": [
        {
            "transaction_id": 9001, "listing_id": 555, "sku": "ROT-5",
            "title": " Rotala rotundifolia, 5 stems ", "quantity": 2,
            "price": {"amount": 650, "divisor": 100, "currency_code": "USD"},
        },
        {
            "transaction_id": 9002, "listing_id": 556, "sku": "", "title": "Java moss portion",
            "quantity": 1, "price": {"amount": 4995, "divisor": 1000, "currency_code": "USD"},
        },
    ],
}  # fmt: skip


def test_receipt_lines_keep_what_was_sold_and_nothing_about_the_buyer():
    first, second = receipt_lines(RECEIPT)
    assert first == {
        "external_order_id": "3001",
        "external_line_id": "3001-9001",
        "external_listing_id": "555",
        "sku": "ROT-5",
        "listing_title": "Rotala rotundifolia, 5 stems",
        "quantity": 2,
        "unit_price_cents": 650,
        "sold_at": "2025-12-30T00:00:00Z",
    }
    assert second["sku"] is None and second["unit_price_cents"] == 500  # 4995 / 1000 = 4.995
    flat = repr(receipt_lines(RECEIPT))
    assert "Buyer" not in flat and "example.com" not in flat and "Street" not in flat


def test_cancelled_receipts_produce_no_sales():
    assert receipt_lines({**RECEIPT, "status": "Canceled"}) == []
