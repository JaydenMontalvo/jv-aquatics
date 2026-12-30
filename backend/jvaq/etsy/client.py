"""Etsy Open API v3: sign-in for the shop's own Seller App and reading its orders.

Scope of this module: build the authorisation URL, exchange and refresh tokens, and
fetch the shop's receipts as plain sale lines. It knows nothing about the database.

Status: written from Etsy's published documentation and OpenAPI description and tested
against recorded-shape responses. It has NOT been run against the live API, because that
needs the shop owner's own Seller App. Things to confirm on first real use are marked
"confirm on first use".

Privacy: receipts contain buyer names and addresses. `receipt_lines` deliberately drops
them. Nothing about a buyer is returned from this module.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode

import httpx

AUTHORIZE_URL = "https://www.etsy.com/oauth/connect"
TOKEN_URL = "https://api.etsy.com/v3/public/oauth/token"
API_BASE = "https://openapi.etsy.com/v3/application"
# Read-only scopes: the shop's sales, its own listings, and shop details.
SCOPES = ("transactions_r", "listings_r", "shops_r")
PAGE_SIZE = 100
MAX_PAGES = 200  # a hard stop so a paging bug can never loop forever


class EtsyError(RuntimeError):
    """Etsy refused a request or returned something unexpected."""


@dataclass(frozen=True)
class Credentials:
    keystring: str
    shared_secret: str
    redirect_uri: str

    @property
    def api_key_header(self) -> str:
        # Etsy asks for "keystring:shared_secret" in x-api-key. Confirm on first use.
        return f"{self.keystring}:{self.shared_secret}"


@dataclass(frozen=True)
class Token:
    access_token: str
    refresh_token: str
    expires_at: str  # ISO 8601 UTC

    @property
    def user_id(self) -> str:
        # Etsy access tokens are "<numeric user id>.<token>".
        return self.access_token.split(".", 1)[0]

    def expired(self, now: datetime, leeway_seconds: int = 120) -> bool:
        expires = datetime.fromisoformat(self.expires_at.replace("Z", "+00:00"))
        return now >= expires - timedelta(seconds=leeway_seconds)


def new_pkce_pair() -> tuple[str, str]:
    """Return (verifier, challenge) for OAuth PKCE with the S256 method."""
    verifier = secrets.token_urlsafe(64)[:96]
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def authorize_url(credentials: Credentials, state: str, challenge: str) -> str:
    query = {
        "response_type": "code",
        "client_id": credentials.keystring,
        "redirect_uri": credentials.redirect_uri,
        "scope": " ".join(SCOPES),
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    return f"{AUTHORIZE_URL}?{urlencode(query)}"


def _token_from_response(payload: dict[str, Any], now: datetime) -> Token:
    try:
        expires = now + timedelta(seconds=int(payload["expires_in"]))
        return Token(
            access_token=payload["access_token"],
            refresh_token=payload["refresh_token"],
            expires_at=expires.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        )
    except (KeyError, TypeError, ValueError):
        raise EtsyError("Etsy's token response was not in the expected form") from None


class EtsyClient:
    def __init__(
        self, credentials: Credentials, transport: httpx.BaseTransport | None = None
    ) -> None:
        self.credentials = credentials
        self._http = httpx.Client(transport=transport, timeout=30)

    def close(self) -> None:
        self._http.close()

    # sign-in

    def exchange_code(self, code: str, verifier: str, now: datetime) -> Token:
        return self._token_request(
            {
                "grant_type": "authorization_code",
                "client_id": self.credentials.keystring,
                "redirect_uri": self.credentials.redirect_uri,
                "code": code,
                "code_verifier": verifier,
            },
            now,
        )

    def refresh(self, token: Token, now: datetime) -> Token:
        """Trade the refresh token for a new pair. Etsy issues a new refresh token too."""
        return self._token_request(
            {
                "grant_type": "refresh_token",
                "client_id": self.credentials.keystring,
                "refresh_token": token.refresh_token,
            },
            now,
        )

    def _token_request(self, form: dict[str, str], now: datetime) -> Token:
        try:
            response = self._http.post(TOKEN_URL, data=form)
        except httpx.HTTPError as exc:
            raise EtsyError(f"could not reach Etsy: {exc}") from exc
        if response.status_code != 200:
            raise EtsyError(f"Etsy refused the sign-in ({response.status_code})")
        return _token_from_response(response.json(), now)

    # reading

    def _get(self, token: Token, path: str, params: dict[str, Any] | None = None) -> dict:
        headers = {
            "x-api-key": self.credentials.api_key_header,
            "Authorization": f"Bearer {token.access_token}",
        }
        try:
            response = self._http.get(f"{API_BASE}{path}", headers=headers, params=params)
        except httpx.HTTPError as exc:
            raise EtsyError(f"could not reach Etsy: {exc}") from exc
        if response.status_code == 429:
            wait = response.headers.get("retry-after", "a while")
            raise EtsyError(f"Etsy's rate limit was reached; try again in {wait} seconds")
        if response.status_code in (401, 403):
            raise EtsyError("Etsy no longer accepts the saved sign-in; connect again")
        if response.status_code != 200:
            raise EtsyError(f"Etsy returned an error ({response.status_code}) for {path}")
        try:
            return response.json()
        except ValueError:
            raise EtsyError(f"Etsy returned something that is not JSON for {path}") from None

    def shop(self, token: Token) -> dict[str, str]:
        """The shop that belongs to the signed-in user, as {shop_id, shop_name}."""
        data = self._get(token, f"/users/{token.user_id}/shops")
        # Etsy has returned both a single shop object and a list here over time.
        shop = data["results"][0] if isinstance(data.get("results"), list) else data
        try:
            return {"shop_id": str(shop["shop_id"]), "shop_name": str(shop["shop_name"])}
        except (KeyError, TypeError):
            raise EtsyError("could not find a shop for this Etsy account") from None

    def receipts(self, token: Token, shop_id: str, since_epoch: int | None = None) -> list[dict]:
        """Every receipt created since `since_epoch`, following pagination."""
        results: list[dict] = []
        params: dict[str, Any] = {"limit": PAGE_SIZE, "sort_on": "created", "sort_order": "asc"}
        if since_epoch is not None:
            params["min_created"] = since_epoch
        for page in range(MAX_PAGES):
            params["offset"] = page * PAGE_SIZE
            data = self._get(token, f"/shops/{shop_id}/receipts", params)
            batch = data.get("results") or []
            results.extend(batch)
            if len(batch) < PAGE_SIZE:
                break
        return results


def _money_to_cents(money: dict[str, Any] | None) -> int:
    """Etsy money is {amount, divisor, currency_code}; amount / divisor is the value."""
    if not money:
        return 0
    amount, divisor = int(money.get("amount", 0)), int(money.get("divisor", 100)) or 100
    return round(amount * 100 / divisor)


class BadReceipt(ValueError):
    """A receipt Etsy returned could not be read. The sync skips it and says so."""


def is_a_sale(receipt: dict[str, Any]) -> bool:
    """Count a receipt only once it is paid for and not cancelled."""
    if str(receipt.get("status", "")).lower() in ("canceled", "cancelled"):
        return False
    return receipt.get("is_paid", True) is not False


def receipt_lines(receipt: dict[str, Any]) -> list[dict[str, Any]]:
    """Flatten one receipt into sale lines, keeping no buyer information.

    Unpaid and cancelled receipts produce no lines. `quantity` is the number of the
    listing bought; how many units that is comes from the matched listing, not from
    Etsy. Raises BadReceipt for anything that is not in the documented shape, so one
    odd record cannot stop a whole sync or be stored half-understood.
    """
    try:
        if not is_a_sale(receipt):
            return []
        created = int(receipt.get("created_timestamp") or receipt.get("create_timestamp"))
        if not 946684800 <= created <= 4102444800:  # between the years 2000 and 2100
            raise BadReceipt("the order date is not a real date")
        sold_at = datetime.fromtimestamp(created, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        order_id = _text(receipt.get("receipt_id"))
        if order_id is None:
            raise BadReceipt("the order has no id")
        return [_line(order_id, sold_at, t) for t in receipt.get("transactions") or []]
    except BadReceipt:
        raise
    except (AttributeError, KeyError, TypeError, ValueError, OverflowError) as error:
        raise BadReceipt(f"not in the expected form ({type(error).__name__})") from None


def _line(order_id: str, sold_at: str, transaction: dict[str, Any]) -> dict[str, Any]:
    transaction_id = _text(transaction.get("transaction_id"))
    if transaction_id is None:
        raise BadReceipt("an order line has no id")
    price = _money_to_cents(transaction.get("price"))
    if price < 0:
        raise BadReceipt("an order line has a negative price")
    return {
        "external_order_id": order_id,
        "external_line_id": f"{order_id}-{transaction_id}",  # same form as the CSV importer
        "external_listing_id": _text(transaction.get("listing_id")),
        "sku": _text(transaction.get("sku")),
        "listing_title": str(transaction.get("title") or "").strip(),
        "quantity": max(1, int(transaction.get("quantity") or 1)),
        "unit_price_cents": price,
        "sold_at": sold_at,
    }


def _text(value: Any) -> str | None:
    text = "" if value is None else str(value).strip()
    return text or None
