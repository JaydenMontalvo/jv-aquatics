"""Plants, listings and propagation batches."""

from __future__ import annotations

from fastapi import APIRouter, Response

from jvaq.api import schemas
from jvaq.api.deps import AppClock, Conn
from jvaq.services import batches, listings, plants

router = APIRouter(prefix="/api")


@router.get("/plants")
def list_plants(conn: Conn, include_inactive: bool = False) -> list[dict]:
    return plants.list_plants(conn, include_inactive=include_inactive)


@router.post("/plants", status_code=201)
def create_plant(body: schemas.PlantCreate, conn: Conn, clock: AppClock) -> dict:
    data = body.changes()
    opening_units = data.pop("opening_units", 0)
    return plants.create_plant(conn, clock, data, opening_units=opening_units)


@router.get("/plants/{plant_id}")
def plant_detail(plant_id: int, conn: Conn, clock: AppClock) -> dict:
    return plants.plant_detail(conn, clock, plant_id)


@router.patch("/plants/{plant_id}")
def update_plant(plant_id: int, body: schemas.PlantPatch, conn: Conn, clock: AppClock) -> dict:
    return plants.update_plant(conn, clock, plant_id, body.changes())


@router.post("/plants/{plant_id}/adjust")
def adjust_stock(plant_id: int, body: schemas.StockAdjust, conn: Conn, clock: AppClock) -> dict:
    return plants.adjust_stock(conn, clock, plant_id, body.delta_units, body.reason, body.note)


@router.get("/listings")
def list_listings(conn: Conn) -> list[dict]:
    return listings.list_listings(conn)


@router.post("/listings", status_code=201)
def create_listing(body: schemas.ListingCreate, conn: Conn, clock: AppClock) -> dict:
    return listings.create_listing(conn, clock, body.changes())


@router.patch("/listings/{listing_id}")
def update_listing(listing_id: int, body: schemas.ListingPatch, conn: Conn) -> dict:
    return listings.update_listing(conn, listing_id, body.changes())


@router.delete("/listings/{listing_id}", status_code=204)
def delete_listing(listing_id: int, conn: Conn) -> Response:
    listings.delete_listing(conn, listing_id)
    return Response(status_code=204)


@router.get("/batches")
def list_batches(conn: Conn, clock: AppClock, status: str | None = None) -> list[dict]:
    return batches.list_batches(conn, clock, status=status)


@router.post("/batches", status_code=201)
def create_batch(body: schemas.BatchCreate, conn: Conn, clock: AppClock) -> dict:
    return batches.create_batch(conn, clock, **body.model_dump())


@router.post("/batches/{batch_id}/harvest")
def harvest_batch(batch_id: int, body: schemas.BatchHarvest, conn: Conn, clock: AppClock) -> dict:
    return batches.harvest_batch(conn, clock, batch_id, body.harvested_units, body.finished_on)


@router.post("/batches/{batch_id}/fail")
def fail_batch(
    batch_id: int, conn: Conn, clock: AppClock, body: schemas.BatchFail | None = None
) -> dict:
    return batches.fail_batch(conn, clock, batch_id, body.note if body else None)
