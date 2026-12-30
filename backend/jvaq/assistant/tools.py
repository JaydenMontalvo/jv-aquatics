"""The assistant's tools: what it can look at, and the one thing it can ask for.

Every tool but `propose_change` reads through a connection that is opened read-only at
the SQLite level, so a reading tool cannot change the shop's records even by mistake.
`propose_change` writes exactly one row, to the proposals table.

Etsy visibility. Etsy's terms limit using data obtained from Etsy with AI systems, so
whether the assistant may see Etsy-sourced sales is the owner's setting, off by default.
When it is off, the read connection gets a temporary view named `sales` that hides
Etsy rows. SQLite resolves that name to the temporary view before the real table, so
every query a tool runs, now or in future, is filtered in one place. Each tool result
then says that the figures leave Etsy out.
"""

from __future__ import annotations

import math
import sqlite3
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from typing import Any

from jvaq import db
from jvaq.assistant import proposals
from jvaq.clock import Clock
from jvaq.errors import AppError, Invalid
from jvaq.services import batches, catalog, expenses, insights, plants, settings

HIDE_ETSY_SQL = "CREATE TEMP VIEW sales AS SELECT * FROM main.sales WHERE channel <> 'etsy'"
ETSY_HIDDEN_NOTE = (
    "Sales made through Etsy are hidden from the assistant by a setting, so sales "
    "figures here cover in-person sales only. Stock levels are complete."
)
PACE_HIDDEN_ADVICE = (
    "Selling pace is not shown: Etsy sales are hidden from the assistant, and pace from "
    "in-person sales alone would be misleading."
)
MAX_ROWS = 40


def open_read_connection(db_path: str | Path, *, sees_etsy: bool) -> sqlite3.Connection:
    """A connection that cannot write to the database file."""
    uri = f"{Path(db_path).resolve().as_uri()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 5000")
    if not sees_etsy:
        conn.execute(HIDE_ETSY_SQL)
    return conn


@dataclass
class ToolContext:
    db_path: Path
    clock: Clock
    conversation_id: int | None = None

    def sees_etsy(self) -> bool:
        conn = db.connect(self.db_path)
        try:
            return bool(settings.get_settings(conn)["assistant_can_see_etsy_records"])
        finally:
            conn.close()

    def read(self) -> tuple[sqlite3.Connection, bool]:
        sees = self.sees_etsy()
        return open_read_connection(self.db_path, sees_etsy=sees), sees


CHANNEL_WORDS = {"side": "in person", "etsy": "Etsy"}


def dollars(value: Any) -> Any:
    """Make a result readable: `*_cents` fields become `*_usd`, so the model never does
    the division, and the stored channel codes become the words the owner uses."""
    if isinstance(value, dict):
        out = {}
        for key, item in value.items():
            if key.endswith("_cents"):
                out[key[: -len("_cents")] + "_usd"] = None if item is None else round(item / 100, 2)
            elif key == "channel" and item in CHANNEL_WORDS:
                out[key] = CHANNEL_WORDS[item]
            else:
                out[key] = dollars(item)
        return out
    if isinstance(value, list):
        return [dollars(item) for item in value]
    return value


def _wrap(ctx: ToolContext, result: dict, sees_etsy: bool) -> dict:
    result = dollars(result)
    # Every result carries the date it describes, so the model never has to assume one.
    result["as_of"] = ctx.clock.today().isoformat()
    if not sees_etsy:
        result["visibility_note"] = ETSY_HIDDEN_NOTE
    return result


def _plant_row(conn: sqlite3.Connection, plant: str) -> dict:
    """Find one plant by exact name, or by a unique partial match."""
    row = plants.find_by_name(conn, plant)
    if row is None:
        like = conn.execute(
            "SELECT * FROM plants WHERE instr(lower(name), lower(?)) > 0 ORDER BY name",
            (plant.strip(),),
        ).fetchall()
        if len(like) == 1:
            row = like[0]
        elif len(like) > 1:
            names = ", ".join(r["name"] for r in like[:8])
            raise Invalid(f"'{plant}' matches several plants: {names}. Use the full name.")
    if row is None:
        raise Invalid(f"No plant called '{plant}'. Use find_plants to see the names.")
    return plants.to_plant(row)


def _brief(plant: dict) -> dict:
    return {
        key: plant[key]
        for key in (
            "id", "name", "category", "unit_name", "bundle_size", "stock_units",
            "stock_bundles", "low_stock_bundles", "is_low", "price_cents", "cost_cents", "active",
        )
    }  # fmt: skip


# --- reading tools ---------------------------------------------------------------------


def shop_overview(ctx: ToolContext, days: int = 90) -> dict:
    """Revenue, orders and bundles sold over the last `days` days, split by channel and
    by week, with the best-selling plants and total expenses."""
    conn, sees = ctx.read()
    try:
        return _wrap(ctx, insights.overview(conn, ctx.clock, days=_days(days)), sees)
    finally:
        conn.close()


def stock_report(ctx: ToolContext, days: int = 60) -> dict:
    """For every plant: stock, how fast it sells, weeks of stock left, units coming from
    propagation, days it was out of stock, and a status. Most urgent first."""
    conn, sees = ctx.read()
    try:
        report = insights.stock_insight(conn, ctx.clock, days=_days(days))
        if not sees:
            # How fast a plant sells cannot be known without the Etsy sales, and a pace
            # worked out from in-person sales alone gives confidently wrong advice.
            for plant in report["plants"]:
                plant.update(
                    units_sold=None, units_per_week=None, weeks_of_cover=None,
                    status="out" if plant["stock_units"] <= 0 else "unknown",
                    advice=PACE_HIDDEN_ADVICE,
                )  # fmt: skip
        return _wrap(ctx, report, sees)
    finally:
        conn.close()


def find_plants(ctx: ToolContext, search: str = "") -> dict:
    """List the shop's plants (name, stock, bundle size, price). `search` filters by name."""
    conn, sees = ctx.read()
    try:
        rows = plants.list_plants(conn, include_inactive=True)
        wanted = search.strip().casefold()
        if wanted:
            rows = [p for p in rows if wanted in p["name"].casefold()]
        return _wrap(
            ctx, {"count": len(rows), "plants": [_brief(p) for p in rows[:MAX_ROWS]]}, sees
        )
    finally:
        conn.close()


def plant_details(ctx: ToolContext, plant: str) -> dict:
    """Everything about one plant: stock, price, its listings and their bundle sizes, its
    propagation batches, sales over the last 90 days and its ten latest stock changes."""
    conn, sees = ctx.read()
    try:
        found = _plant_row(conn, plant)
        detail = plants.plant_detail(conn, ctx.clock, found["id"])
        if not sees:
            # Individual Etsy sales would show up here as stock changes and as the price
            # copied onto a listing, so both are left out.
            detail["movements"] = [
                m for m in detail["movements"] if m["reason"] not in ("sale", "sale_reversal")
            ]
            for listing in detail["listings"]:
                listing.pop("price_cents", None)
        detail["movements"] = detail["movements"][:10]
        return _wrap(ctx, detail, sees)
    finally:
        conn.close()


def sales_breakdown(ctx: ToolContext, days: int = 90, group_by: str = "plant") -> dict:
    """Sales over the last `days` days grouped by 'plant', 'week', 'month' or 'channel'."""
    groups = {
        "plant": "COALESCE(p.name, '(not matched to a plant)')",
        "week": "date(substr(s.sold_at, 1, 10), 'weekday 0', '-6 days')",
        "month": "substr(s.sold_at, 1, 7)",
        "channel": "s.channel",
    }
    if group_by not in groups:
        raise Invalid(f"group_by must be one of: {', '.join(groups)}")
    days = _days(days)
    since = (ctx.clock.today() - timedelta(days=days - 1)).isoformat()
    conn, sees = ctx.read()
    try:
        rows = conn.execute(
            f"SELECT {groups[group_by]} AS grp, "
            "       SUM(s.quantity) AS bundles, "
            "       SUM(s.quantity * s.units_per_bundle) AS units, "
            "       SUM(s.quantity * s.unit_price_cents) AS revenue_cents, "
            "       COUNT(*) AS sale_lines "
            "FROM sales AS s LEFT JOIN plants AS p ON p.id = s.plant_id "
            "WHERE substr(s.sold_at, 1, 10) >= ? "
            "GROUP BY grp ORDER BY "
            + ("grp" if group_by in ("week", "month") else "revenue_cents DESC"),
            (since,),
        ).fetchall()
        columns = ("bundles", "units", "revenue_cents", "sale_lines")
        items = [{group_by: r["grp"], **{k: r[k] for k in columns}} for r in rows]
        result = {"days": days, "from": since, "group_by": group_by, "rows": items[:MAX_ROWS]}
        return _wrap(ctx, result, sees)
    finally:
        conn.close()


def propagation_batches(ctx: ToolContext, status: str = "growing") -> dict:
    """Propagation batches with the given status: 'growing', 'harvested' or 'failed'."""
    if status not in ("growing", "harvested", "failed"):
        raise Invalid("status must be growing, harvested or failed")
    conn, sees = ctx.read()
    try:
        rows = batches.list_batches(conn, ctx.clock, status=status)
        return _wrap(ctx, {"status": status, "count": len(rows), "batches": rows[:MAX_ROWS]}, sees)
    finally:
        conn.close()


def growing_candidates(ctx: ToolContext, limit: int = 8) -> dict:
    """Species the shop does not stock, scored as candidates to start growing, with the
    reasons behind each score. Also counts species left out because they are already
    stocked or are illegal or restricted to ship."""
    conn, sees = ctx.read()
    try:
        data = insights.expansion(conn, ctx.clock)
        limit = max(1, min(int(limit), 25))
        for candidate in data["candidates"]:
            if candidate.get("trend"):
                candidate["trend"].pop("points", None)  # the summary numbers are enough
        result = {
            "has_trend_data": data["has_trend_data"],
            "how_scores_work": (
                "0 to 100 from: how well the species' category already sells in this shop, "
                "how easy it is to grow, how fast it grows, and search interest when a "
                "Google Trends file has been imported. It cannot see other sellers' sales."
            ),
            "candidates": data["candidates"][:limit],
            "not_suggested_count": len(data["excluded"]),
            "not_suggested_for_legal_reasons": [
                item for item in data["excluded"] if "stocked" not in item["reason"].casefold()
            ],
        }
        return _wrap(ctx, result, sees)
    finally:
        conn.close()


def lookup_species(ctx: ToolContext, search: str) -> dict:
    """Look a species up in the reference list: care level, growth, propagation, and
    whether it is on the federal noxious weed list or restricted in some states."""
    conn, sees = ctx.read()
    try:
        rows = catalog.list_catalog(conn, search=search)
        return _wrap(ctx, {"count": len(rows), "species": rows[:15]}, sees)
    finally:
        conn.close()


def expenses_summary(ctx: ToolContext, days: int = 90) -> dict:
    """Expenses over the last `days` days, totalled by category."""
    days = _days(days)
    since = (ctx.clock.today() - timedelta(days=days - 1)).isoformat()
    conn, sees = ctx.read()
    try:
        rows = expenses.list_expenses(conn, date_from=since)
        totals: dict[str, int] = {}
        for row in rows:
            totals[row["category"]] = totals.get(row["category"], 0) + row["amount_cents"]
        by_category = [
            {"category": name, "amount_cents": amount}
            for name, amount in sorted(totals.items(), key=lambda item: -item[1])
        ]
        result = {
            "days": days,
            "from": since,
            "total_cents": sum(totals.values()),
            "by_category": by_category,
        }
        return _wrap(ctx, result, sees)
    finally:
        conn.close()


# --- the one writing tool ----------------------------------------------------------------


def propose_change(
    ctx: ToolContext,
    kind: str,
    plant: str,
    summary: str,
    rationale: str,
    delta_units: int | None = None,
    reason: str | None = None,
    price_usd: float | None = None,
    low_stock_bundles: int | None = None,
    expected_units: int | None = None,
    expected_ready_on: str | None = None,
    note: str | None = None,
) -> dict:
    """File a suggestion for the owner to approve or decline. Nothing changes until the
    owner approves it in the app.

    kind is one of:
      adjust_stock       needs delta_units (positive adds, negative removes) and reason
                         (count_correction, loss, purchase or propagation)
      set_price          needs price_usd, the new price for one bundle
      set_low_stock      needs low_stock_bundles, the level that triggers a warning
      start_propagation  needs expected_units; optional expected_ready_on (YYYY-MM-DD)
      add_plant_note     needs note
    summary is one plain sentence saying what would change. rationale says why, citing
    the numbers that support it.
    """
    payload: dict[str, Any] = {"note": note}
    if delta_units is not None:
        payload["delta_units"] = delta_units
    if reason is not None:
        payload["reason"] = reason
    if price_usd is not None:
        if isinstance(price_usd, bool) or not math.isfinite(float(price_usd)):
            raise Invalid("price_usd must be a number")
        payload["price_cents"] = round(float(price_usd) * 100)
    if low_stock_bundles is not None:
        payload["low_stock_bundles"] = low_stock_bundles
    if expected_units is not None:
        payload["expected_units"] = expected_units
    if expected_ready_on is not None:
        payload["expected_ready_on"] = expected_ready_on

    conn = db.connect(ctx.db_path)
    try:
        payload["plant_id"] = _plant_row(conn, plant)["id"]
        proposal = proposals.create(
            conn,
            ctx.clock,
            kind=kind,
            payload=payload,
            summary=summary,
            rationale=rationale,
            conversation_id=ctx.conversation_id,
        )
    finally:
        conn.close()
    return {
        "filed": True,
        "suggestion_id": proposal["id"],
        "status": "waiting for the owner to approve",
        "what_the_owner_will_see": proposal["change"],
    }


def _days(days: int) -> int:
    if isinstance(days, bool) or not isinstance(days, int) or not 1 <= days <= 730:
        raise Invalid("days must be a whole number between 1 and 730")
    return days


READ_TOOLS = (
    shop_overview, stock_report, find_plants, plant_details, sales_breakdown,
    propagation_batches, growing_candidates, lookup_species, expenses_summary,
)  # fmt: skip
ALL_TOOLS = (*READ_TOOLS, propose_change)


def call(ctx: ToolContext, name: str, arguments: dict) -> dict:
    """Run a tool by name. Problems come back as a result the model can read and fix."""
    tool = next((t for t in ALL_TOOLS if t.__name__ == name), None)
    if tool is None:
        return {"error": f"Unknown tool {name}"}
    try:
        return tool(ctx, **arguments)
    except AppError as error:
        return {"error": str(error)}
    except TypeError as error:
        return {"error": f"Wrong arguments for {name}: {error}"}
