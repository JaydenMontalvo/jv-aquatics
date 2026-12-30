"""Dashboard, insights, the species catalog and settings."""

from __future__ import annotations

from fastapi import APIRouter

from jvaq.api import schemas
from jvaq.api.deps import AppClock, Conn
from jvaq.services import catalog, dashboard, insights, settings

router = APIRouter(prefix="/api")


@router.get("/dashboard")
def get_dashboard(conn: Conn, clock: AppClock) -> dict:
    return dashboard.get_dashboard(conn, clock)


@router.get("/insights/overview")
def overview(conn: Conn, clock: AppClock, days: int = 90) -> dict:
    return insights.overview(conn, clock, days)


@router.get("/insights/stock")
def stock_insight(conn: Conn, clock: AppClock, days: int = 60) -> dict:
    return insights.stock_insight(conn, clock, days)


@router.get("/insights/expansion")
def expansion(conn: Conn, clock: AppClock) -> dict:
    return insights.expansion(conn, clock)


@router.get("/catalog")
def list_catalog(conn: Conn, search: str | None = None) -> list[dict]:
    return catalog.list_catalog(conn, search)


@router.get("/settings")
def get_settings(conn: Conn) -> dict:
    return settings.get_settings(conn)


@router.patch("/settings")
def update_settings(body: schemas.SettingsPatch, conn: Conn) -> dict:
    return settings.update_settings(conn, body.changes())
