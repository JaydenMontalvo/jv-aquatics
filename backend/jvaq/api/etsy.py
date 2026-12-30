"""Etsy connection endpoints. See docs/api.md."""

from __future__ import annotations

import secrets

from fastapi import APIRouter, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict

from jvaq.api.deps import AppClock, Conn
from jvaq.errors import Invalid
from jvaq.etsy import store
from jvaq.etsy import sync as etsy_sync
from jvaq.etsy.client import EtsyClient, EtsyError, authorize_url, new_pkce_pair
from jvaq.etsy_status import get_etsy_status

router = APIRouter(prefix="/api/etsy")
NOT_CONFIGURED = (
    "Etsy is not set up on this computer yet. Register a Seller App on Etsy and add "
    "its keys; the README explains how."
)


class SyncBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    since: str | None = None


def _client(request: Request, conn) -> EtsyClient:
    credentials = store.load_credentials(store.folder_of(conn))
    if credentials is None:
        raise Invalid(NOT_CONFIGURED)
    # Tests put a transport on app.state so no request leaves the machine.
    return EtsyClient(credentials, transport=getattr(request.app.state, "etsy_transport", None))


@router.get("/status")
def status(conn: Conn) -> dict:
    return get_etsy_status(conn)


@router.post("/connect")
def connect(request: Request, conn: Conn) -> dict:
    client = _client(request, conn)
    verifier, challenge = new_pkce_pair()
    state = secrets.token_urlsafe(24)
    # One sign-in at a time: a new attempt replaces any unfinished one.
    request.app.state.etsy_pending = {state: verifier}
    return {"authorize_url": authorize_url(client.credentials, state, challenge)}


@router.get("/callback")
def callback(
    request: Request, conn: Conn, clock: AppClock, code: str = "", state: str = ""
) -> RedirectResponse:
    pending = getattr(request.app.state, "etsy_pending", {})
    verifier = pending.pop(state, None)
    if not verifier or not code:
        raise Invalid("That Etsy sign-in link is no longer valid. Start again from Settings.")
    client = _client(request, conn)
    try:
        token = client.exchange_code(code, verifier, clock.now())
        shop = client.shop(token)
    except EtsyError as error:
        raise Invalid(str(error)) from error
    finally:
        client.close()
    store.save_token(store.folder_of(conn), token, shop)
    return RedirectResponse("/#/settings", status_code=303)


@router.post("/sync")
def sync(request: Request, conn: Conn, clock: AppClock, body: SyncBody | None = None) -> dict:
    client = _client(request, conn)
    try:
        return etsy_sync.sync(conn, clock, client, body.since if body else None)
    finally:
        client.close()


@router.post("/disconnect")
def disconnect(conn: Conn) -> dict:
    store.forget_token(store.folder_of(conn))
    return get_etsy_status(conn)
