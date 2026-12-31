"""Pairing a phone with the PIN. See "Using it from a phone" in docs/api.md."""

from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.exceptions import HTTPException

from jvaq.access import COOKIE, REMEMBER_DAYS, AccessControl, PairingLocked, WrongPin
from jvaq.api.deps import AppClock, Conn

router = APIRouter(prefix="/api/access")


class PairBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pin: str = Field(min_length=1, max_length=12)


def describe(request: Request, conn, clock, *, paired: bool | None = None) -> dict:
    access: AccessControl = request.app.state.access
    here = access.is_this_computer(request.client.host if request.client else None)
    if paired is None:
        paired = here or access.is_paired(conn, clock, request.cookies.get(COOKIE))
    return {
        "phone_mode": access.phone_mode,
        "this_computer": here,
        "paired": paired,
        "phone_url": access.phone_url,
        # The PIN leaves only towards the computer running the app.
        "pin": access.pin if here else None,
        "paired_devices": access.paired_devices(conn, clock),
    }


@router.get("")
def status(request: Request, conn: Conn, clock: AppClock) -> dict:
    return describe(request, conn, clock)


@router.post("/pair")
def pair(body: PairBody, request: Request, conn: Conn, clock: AppClock) -> JSONResponse:
    access: AccessControl = request.app.state.access
    if not access.phone_mode:
        raise HTTPException(400, "Phone access is switched off. Start the app with --phone.")
    try:
        token = access.pair(conn, clock, body.pin.strip())
    except PairingLocked as locked:
        raise HTTPException(429, str(locked)) from None
    except WrongPin:
        raise HTTPException(400, "That PIN is not right. Check it on the computer.") from None
    response = JSONResponse(describe(request, conn, clock, paired=True))
    response.set_cookie(
        COOKIE,
        token,
        max_age=REMEMBER_DAYS * 24 * 3600,
        httponly=True,
        samesite="strict",
        path="/",
    )
    return response


@router.post("/forget")
def forget(request: Request, conn: Conn, clock: AppClock) -> dict:
    # The guard in app.py only lets this computer reach this route.
    request.app.state.access.forget_all(conn)
    return describe(request, conn, clock)
