"""Request bodies. Shapes follow docs/api.md.

These check types and reject unknown fields. Business rules (does the plant exist,
is there enough stock) live in the services.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict

Category = Literal["stem", "rosette", "rhizome", "carpet", "moss", "floating", "bulb", "other"]
MovementReason = Literal["opening", "propagation", "purchase", "loss", "count_correction"]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")

    def changes(self) -> dict:
        """Only the fields the client actually sent, for partial updates."""
        return self.model_dump(exclude_unset=True)


class PlantCreate(Body):
    name: str
    scientific_name: str | None = None
    category: Category = "other"
    unit_name: str = "stem"
    bundle_size: int = 1
    low_stock_bundles: int = 0
    price_cents: int | None = None
    cost_cents: int | None = None
    catalog_id: int | None = None
    active: bool = True
    notes: str | None = None
    opening_units: int = 0


class PlantPatch(Body):
    name: str | None = None
    scientific_name: str | None = None
    category: Category | None = None
    unit_name: str | None = None
    bundle_size: int | None = None
    low_stock_bundles: int | None = None
    price_cents: int | None = None
    cost_cents: int | None = None
    catalog_id: int | None = None
    active: bool | None = None
    notes: str | None = None


class StockAdjust(Body):
    delta_units: int
    reason: MovementReason
    note: str | None = None


class ListingCreate(Body):
    plant_id: int
    title: str
    units_per_sale: int
    external_listing_id: str | None = None
    sku: str | None = None
    price_cents: int | None = None


class ListingPatch(Body):
    plant_id: int | None = None
    title: str | None = None
    units_per_sale: int | None = None
    external_listing_id: str | None = None
    sku: str | None = None
    price_cents: int | None = None
    active: bool | None = None


class SaleCreate(Body):
    plant_id: int
    quantity: int
    units_per_bundle: int | None = None
    unit_price_cents: int | None = None
    sold_at: str | None = None
    customer_id: int | None = None
    note: str | None = None


class SaleMatch(Body):
    plant_id: int
    units_per_bundle: int
    remember: bool = False


class CustomerCreate(Body):
    name: str
    contact: str | None = None
    notes: str | None = None


class CustomerPatch(Body):
    name: str | None = None
    contact: str | None = None
    notes: str | None = None


class BatchCreate(Body):
    plant_id: int
    started_on: str
    expected_units: int
    expected_ready_on: str | None = None
    note: str | None = None


class BatchHarvest(Body):
    harvested_units: int
    finished_on: str | None = None


class BatchFail(Body):
    note: str | None = None


class ExpenseCreate(Body):
    category: str
    amount_cents: int
    spent_on: str
    note: str | None = None


class ImportCommit(Body):
    token: str


class SettingsPatch(Body):
    shop_name: str | None = None
    currency: str | None = None
    assistant_can_see_etsy_records: bool | None = None
    assistant_model: str | None = None
