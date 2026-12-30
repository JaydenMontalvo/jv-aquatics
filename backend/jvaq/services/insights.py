"""Insights computed from the local database by fixed rules. No model is involved.

Stock insight
-------------
For each active plant over a window of days:

    units_per_week = units_sold / (days / 7)
    weeks_of_cover = stock_units / units_per_week        (null with no sales)

    status  out          stock is zero or negative
            no_sales     in stock, nothing sold in the window
            critical     weeks_of_cover < CRITICAL_WEEKS (2)
            low          weeks_of_cover < LOW_WEEKS (4)
            overstocked  weeks_of_cover > OVERSTOCK_WEEKS (26)
            ok           anything else

Expansion score
---------------
Each catalog species the shop does not stock (and may legally ship) gets a score
from 0 to 100, the weighted sum of four components that each run from 0 to 1:

    score = 35 * similarity + 25 * ease + 15 * growth + 25 * trend

    similarity  The share of recent sales that the candidate's category accounts
                for: take the shop's top 5 plants by bundles sold in the last 90
                days, and add up the share (of those bundles) of the ones in the
                same category. 0 with no sales. A shop that mostly sells stem
                plants has buyers for another stem plant.
    ease        0.6 * difficulty + 0.4 * co2
                difficulty: easy 1.0, medium 0.5, hard 0.0
                co2: 1.0 when no CO2 injection is needed, otherwise 0.0
                A one-person grower does best with plants that are hard to kill.
    growth      fast 1.0, medium 0.6, slow 0.2. Fast growers are easier to keep
                in stock once they sell.
    trend       Search interest, from imported Google Trends data for one of the
                species' search terms. change = the mean of the last 13 points
                against the mean of the 13 before, in percent, capped at +/-50:
                    trend = 0.5 + 0.5 * change / 50
                so +50% or more scores 1.0, flat 0.5, -50% or less 0.0. With no
                data, or fewer than 26 points, the component is a neutral 0.5:
                missing data neither helps nor hurts.

Every component also contributes one plain-English line to `reasons`.
"""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta
from statistics import fmean

from jvaq.clock import Clock
from jvaq.services import catalog
from jvaq.services._common import ORDER_KEY, day_range, plural

# Stock insight thresholds, in weeks of cover.
CRITICAL_WEEKS = 2
LOW_WEEKS = 4
OVERSTOCK_WEEKS = 26

# Expansion score weights. They add up to 100.
WEIGHT_SIMILARITY = 35
WEIGHT_EASE = 25
WEIGHT_GROWTH = 15
WEIGHT_TREND = 25

TOP_SELLER_DAYS = 90
TOP_SELLER_COUNT = 5
EASE_DIFFICULTY_SHARE = 0.6
EASE_CO2_SHARE = 0.4
DIFFICULTY_SCORE = {"easy": 1.0, "medium": 0.5, "hard": 0.0}
GROWTH_SCORE = {"fast": 1.0, "medium": 0.6, "slow": 0.2}
TREND_WINDOW = 13
TREND_CAP_PCT = 50.0
TREND_NEUTRAL = 0.5

MAX_CANDIDATES = 25
MAX_TREND_POINTS = 104
TOP_PLANTS = 10

NOXIOUS_REASON = "On the federal noxious weed list: illegal to ship between states"

_STATUS_ORDER = ("out", "critical", "low", "no_sales", "overstocked", "ok")


# --------------------------------------------------------------------------- overview


def overview(conn: sqlite3.Connection, clock: Clock, days: int = 90) -> dict:
    """Revenue, orders and best sellers over the last `days` days."""
    days = max(1, days)
    first, last = day_range(clock.today(), days)
    span = (first, last)
    in_window = "substr(s.sold_at, 1, 10) BETWEEN ? AND ?"

    totals = conn.execute(
        "SELECT COALESCE(SUM(quantity * unit_price_cents), 0) AS revenue_cents, "
        f"      COUNT(DISTINCT {ORDER_KEY}) AS orders, "
        "       COALESCE(SUM(quantity), 0) AS bundles "
        f"FROM sales s WHERE {in_window}",
        span,
    ).fetchone()
    # Cost of goods for the sales whose plant has a cost on record; null when none
    # does. A plant's cost is per default bundle, so it is scaled to units sold.
    cost = conn.execute(
        "SELECT CAST(SUM(ROUND(s.quantity * s.units_per_bundle * p.cost_cents * 1.0 "
        "                      / p.bundle_size)) AS INTEGER) "
        f"FROM sales s JOIN plants p ON p.id = s.plant_id "
        f"WHERE p.cost_cents IS NOT NULL AND {in_window}",
        span,
    ).fetchone()[0]
    expenses = conn.execute(
        "SELECT COALESCE(SUM(amount_cents), 0) FROM expenses WHERE spent_on BETWEEN ? AND ?", span
    ).fetchone()[0]

    by_channel = conn.execute(
        "SELECT channel, SUM(quantity * unit_price_cents) AS revenue_cents, "
        f"      SUM(quantity) AS bundles, COUNT(DISTINCT {ORDER_KEY}) AS orders "
        f"FROM sales s WHERE {in_window} GROUP BY channel ORDER BY revenue_cents DESC",
        span,
    ).fetchall()

    daily = conn.execute(
        "SELECT substr(s.sold_at, 1, 10) AS day, SUM(quantity * unit_price_cents) AS revenue, "
        f"      SUM(quantity) AS bundles FROM sales s WHERE {in_window} GROUP BY day",
        span,
    ).fetchall()

    top = conn.execute(
        "SELECT p.id AS plant_id, p.name, SUM(s.quantity) AS bundles, "
        "       SUM(s.quantity * s.unit_price_cents) AS revenue_cents "
        f"FROM sales s JOIN plants p ON p.id = s.plant_id WHERE {in_window} "
        "GROUP BY p.id ORDER BY bundles DESC, revenue_cents DESC, p.name",
        span,
    ).fetchall()
    matched_bundles = sum(row["bundles"] for row in top)

    return {
        "days": days,
        "from": first,
        "to": last,
        "revenue_cents": totals["revenue_cents"],
        "cost_cents": cost,
        "expenses_cents": expenses,
        "orders": totals["orders"],
        "bundles": totals["bundles"],
        "by_channel": [dict(row) for row in by_channel],
        "by_week": _by_week(daily, date.fromisoformat(first), date.fromisoformat(last)),
        "top_plants": [
            {**dict(row), "share_pct": round(100 * row["bundles"] / matched_bundles, 1)}
            for row in top[:TOP_PLANTS]
        ],
    }


def _by_week(daily: list[sqlite3.Row], first: date, last: date) -> list[dict]:
    """Daily totals rolled up into Monday-start weeks, with empty weeks kept as zeros."""

    def monday(day: date) -> date:
        return day - timedelta(days=day.weekday())

    weeks: dict[date, dict] = {}
    week = monday(first)
    while week <= last:
        weeks[week] = {"week_start": week.isoformat(), "revenue_cents": 0, "bundles": 0}
        week += timedelta(days=7)
    for row in daily:
        bucket = weeks[monday(date.fromisoformat(row["day"]))]
        bucket["revenue_cents"] += row["revenue"]
        bucket["bundles"] += row["bundles"]
    return list(weeks.values())


# ---------------------------------------------------------------------- stock insight


def classify_stock(stock_units: int, units_sold: int, days: int) -> tuple[str, float, float | None]:
    """Status, units per week and weeks of cover for one plant. Pure."""
    units_per_week = units_sold / (days / 7)
    weeks = None if units_sold <= 0 else max(stock_units, 0) / units_per_week
    if stock_units <= 0:
        status = "out"
    elif weeks is None:
        status = "no_sales"
    elif weeks < CRITICAL_WEEKS:
        status = "critical"
    elif weeks < LOW_WEEKS:
        status = "low"
    elif weeks > OVERSTOCK_WEEKS:
        status = "overstocked"
    else:
        status = "ok"
    return status, units_per_week, weeks


def _about_weeks(weeks: float) -> str:
    if weeks < 1:
        return "Less than a week"
    return f"About {plural(round(weeks), 'week')}"


def stock_advice(
    status: str, weeks: float | None, incoming_units: int, days: int, sold: bool = True
) -> str:
    """One plain sentence on what to do about a plant's stock. Pure."""
    growing = f"{plural(incoming_units, 'unit')} propagating"
    if status == "out":
        if not sold:
            return f"Out of stock, with no sales in the last {days} days: restock only if wanted."
        if incoming_units:
            return f"Out of stock with {growing}: harvest as soon as they are ready."
        return "Out of stock and nothing propagating: start a batch or pause the listing."
    if status == "no_sales":
        return f"No sales in the last {days} days: check the listing, price or photos."
    if status == "critical":
        if incoming_units:
            return (
                f"{_about_weeks(weeks)} of stock left, with {growing}: check it is ready in time."
            )
        return f"{_about_weeks(weeks)} of stock left and nothing propagating: start a batch."
    if status == "low":
        if incoming_units:
            return f"{_about_weeks(weeks)} of stock left, with {growing}: on track."
        return f"{_about_weeks(weeks)} of stock left: plan the next batch soon."
    if status == "overstocked":
        return (
            f"{_about_weeks(weeks)} of stock at the current pace: hold off propagating, "
            "or try a bigger bundle or a lower price."
        )
    return f"{_about_weeks(weeks)} of stock at the current pace: healthy."


def days_out_of_stock(
    stock_units: int, daily_change: dict[str, int], first_day: str | None, today: date, days: int
) -> int:
    """Days in the window that ended with zero or negative stock. Pure.

    Walks back from today's stock, undoing each day's movements, to get the stock at
    the end of every day. Days before the plant's first movement are not counted:
    it was not out of stock, it was not stocked yet.
    """
    if first_day is None:
        return 0
    out = 0
    level = stock_units
    for offset in range(days):
        day = (today - timedelta(days=offset)).isoformat()
        if day < first_day:
            break
        if level <= 0:
            out += 1
        level -= daily_change.get(day, 0)
    return out


def stock_insight(conn: sqlite3.Connection, clock: Clock, days: int = 60) -> dict:
    """How fast each active plant sells against how much is on hand."""
    days = max(1, days)
    today = clock.today()
    first, last = day_range(today, days)

    sold = dict(
        conn.execute(
            "SELECT plant_id, SUM(quantity * units_per_bundle) FROM sales "
            "WHERE plant_id IS NOT NULL AND substr(sold_at, 1, 10) BETWEEN ? AND ? "
            "GROUP BY plant_id",
            (first, last),
        ).fetchall()
    )
    incoming = dict(
        conn.execute(
            "SELECT plant_id, SUM(expected_units) FROM propagation_batches "
            "WHERE status = 'growing' GROUP BY plant_id"
        ).fetchall()
    )
    changes: dict[int, dict[str, int]] = {}
    first_days: dict[int, str] = {}
    for row in conn.execute(
        "SELECT plant_id, substr(created_at, 1, 10) AS day, SUM(delta_units) AS change "
        "FROM stock_movements GROUP BY plant_id, day ORDER BY day"
    ):
        changes.setdefault(row["plant_id"], {})[row["day"]] = row["change"]
        first_days.setdefault(row["plant_id"], row["day"])

    plants = []
    for plant in conn.execute("SELECT * FROM plants WHERE active = 1 ORDER BY name COLLATE NOCASE"):
        units_sold = sold.get(plant["id"], 0)
        incoming_units = incoming.get(plant["id"], 0)
        status, per_week, weeks = classify_stock(plant["stock_units"], units_sold, days)
        plants.append(
            {
                "plant_id": plant["id"],
                "name": plant["name"],
                "stock_bundles": plant["stock_units"] // plant["bundle_size"],
                "stock_units": plant["stock_units"],
                "units_sold": units_sold,
                "units_per_week": round(per_week, 2),
                "weeks_of_cover": None if weeks is None else round(weeks, 1),
                "incoming_units": incoming_units,
                "days_out_of_stock": days_out_of_stock(
                    plant["stock_units"],
                    changes.get(plant["id"], {}),
                    first_days.get(plant["id"]),
                    today,
                    days,
                ),
                "status": status,
                "advice": stock_advice(status, weeks, incoming_units, days, sold=units_sold > 0),
            }
        )
    plants.sort(key=lambda item: _STATUS_ORDER.index(item["status"]))
    return {"days": days, "plants": plants}


# -------------------------------------------------------------------------- expansion


def trend_change_pct(values: list[int]) -> float | None:
    """Percent change of the mean of the last 13 points against the 13 before. Pure.

    None when there are fewer than 26 points, or the earlier mean is zero.
    """
    if len(values) < 2 * TREND_WINDOW:
        return None
    recent = fmean(values[-TREND_WINDOW:])
    earlier = fmean(values[-2 * TREND_WINDOW : -TREND_WINDOW])
    if earlier == 0:
        return None
    return round(100 * (recent - earlier) / earlier, 1)


def score_candidate(
    *,
    category: str,
    difficulty: str,
    growth_rate: str,
    needs_co2: bool,
    category_shares: dict[str, float] | None,
    trend_term: str | None = None,
    change_pct: float | None = None,
) -> tuple[float, list[str]]:
    """Score one catalog species from 0 to 100 and say why. Pure.

    `category_shares` maps a category to its share (0 to 1) of the bundles sold by
    the shop's top sellers; None when the shop has no recent sales. `trend_term` is
    the search term trend data was found under, and `change_pct` its recent change.
    The formula and weights are in the module docstring.
    """
    reasons = []

    if category_shares is None:
        similarity = 0.0
        reasons.append(f"No sales in the last {TOP_SELLER_DAYS} days to compare against")
    else:
        similarity = category_shares.get(category, 0.0)
        if similarity > 0:
            reasons.append(
                f"Same category ({category}) as top sellers making up "
                f"{round(100 * similarity)}% of recent sales"
            )
        else:
            reasons.append(f"A different category ({category}) from the shop's top sellers")

    co2 = 0.0 if needs_co2 else 1.0
    ease = EASE_DIFFICULTY_SHARE * DIFFICULTY_SCORE[difficulty] + EASE_CO2_SHARE * co2
    level = {"easy": "Easy to grow", "medium": "Medium difficulty", "hard": "Hard to grow"}
    reasons.append(
        f"{level[difficulty]}, {'needs CO2 injection' if needs_co2 else 'no CO2 needed'}"
    )

    growth = GROWTH_SCORE[growth_rate]
    reasons.append(
        {
            "fast": "Fast grower: quick to build up stock",
            "medium": "Medium growth rate",
            "slow": "Slow grower: takes longer to build up stock",
        }[growth_rate]
    )

    if trend_term is None:
        trend = TREND_NEUTRAL
        reasons.append("No search-trend data imported for this species")
    elif change_pct is None:
        trend = TREND_NEUTRAL
        reasons.append(f"Not enough search-trend history for '{trend_term}' to see a direction")
    else:
        capped = max(-TREND_CAP_PCT, min(TREND_CAP_PCT, change_pct))
        trend = TREND_NEUTRAL + (1 - TREND_NEUTRAL) * capped / TREND_CAP_PCT
        if abs(change_pct) < 1:
            direction = "flat"
        else:
            direction = f"{'up' if change_pct > 0 else 'down'} {abs(round(change_pct))}%"
        reasons.append(
            f"Search interest for '{trend_term}' is {direction} "
            f"against the previous {TREND_WINDOW} data points"
        )

    score = (
        WEIGHT_SIMILARITY * similarity
        + WEIGHT_EASE * ease
        + WEIGHT_GROWTH * growth
        + WEIGHT_TREND * trend
    )
    return round(score, 1), reasons


def _top_sellers(conn: sqlite3.Connection, today: date) -> list[sqlite3.Row]:
    first, last = day_range(today, TOP_SELLER_DAYS)
    return conn.execute(
        "SELECT p.id AS plant_id, p.name, p.category, SUM(s.quantity) AS bundles_90d "
        "FROM sales s JOIN plants p ON p.id = s.plant_id "
        "WHERE substr(s.sold_at, 1, 10) BETWEEN ? AND ? "
        "GROUP BY p.id ORDER BY bundles_90d DESC, p.name LIMIT ?",
        (first, last, TOP_SELLER_COUNT),
    ).fetchall()


def _trend_series(conn: sqlite3.Connection) -> dict[str, list[sqlite3.Row]]:
    series: dict[str, list[sqlite3.Row]] = {}
    for row in conn.execute(
        "SELECT term, period_start, value FROM trend_points ORDER BY term, period_start"
    ):
        series.setdefault(row["term"].lower(), []).append(row)
    return series


def _trend_for(species: sqlite3.Row, series: dict[str, list[sqlite3.Row]]) -> dict | None:
    """Trend data for a species: its search term with the longest imported history."""
    terms = [term.strip().lower() for term in (species["search_terms"] or "").split("|")]
    known = [term for term in terms if term in series]
    if not known:
        return None
    term = max(known, key=lambda name: len(series[name]))
    points = series[term]
    return {
        "term": term,
        "latest": points[-1]["value"],
        "change_pct": trend_change_pct([point["value"] for point in points]),
        "points": [
            {"period_start": point["period_start"], "value": point["value"]}
            for point in points[-MAX_TREND_POINTS:]
        ],
    }


def expansion(conn: sqlite3.Connection, clock: Clock) -> dict:
    """Catalog species the shop does not stock, ranked by how well they would fit."""
    top = _top_sellers(conn, clock.today())
    total = sum(row["bundles_90d"] for row in top)
    shares: dict[str, float] | None = None
    if total:
        shares = {}
        for row in top:
            shares[row["category"]] = shares.get(row["category"], 0.0) + row["bundles_90d"] / total

    series = _trend_series(conn)
    stocked = catalog.stocked_plant_ids(conn)
    candidates, excluded = [], []
    for species in conn.execute("SELECT * FROM catalog_plants ORDER BY common_name COLLATE NOCASE"):
        reason = None
        if species["federal_noxious"]:
            reason = NOXIOUS_REASON
        elif (species["restriction_note"] or "").strip():
            reason = f"Restricted: {species['restriction_note'].strip()}"
        elif species["id"] in stocked:
            plant = stocked[species["id"]]
            reason = (
                f"Already stocked as {plant['name']}"
                if plant["active"]
                else f"Stocked before as {plant['name']} (now inactive)"
            )
        if reason is not None:
            excluded.append(
                {
                    "catalog_id": species["id"],
                    "common_name": species["common_name"],
                    "scientific_name": species["scientific_name"],
                    "reason": reason,
                }
            )
            continue

        trend = _trend_for(species, series)
        score, reasons = score_candidate(
            category=species["category"],
            difficulty=species["difficulty"],
            growth_rate=species["growth_rate"],
            needs_co2=bool(species["needs_co2"]),
            category_shares=shares,
            trend_term=trend["term"] if trend else None,
            change_pct=trend["change_pct"] if trend else None,
        )
        candidates.append(
            {
                "catalog_id": species["id"],
                "common_name": species["common_name"],
                "scientific_name": species["scientific_name"],
                "category": species["category"],
                "difficulty": species["difficulty"],
                "growth_rate": species["growth_rate"],
                "needs_co2": bool(species["needs_co2"]),
                "propagation": species["propagation"],
                "score": score,
                "reasons": reasons,
                "trend": trend,
                "similar_to": [
                    {
                        "plant_id": row["plant_id"],
                        "name": row["name"],
                        "bundles_90d": row["bundles_90d"],
                    }
                    for row in top
                    if row["category"] == species["category"]
                ],
            }
        )

    candidates.sort(key=lambda item: (-item["score"], item["common_name"].lower()))
    return {
        "generated_at": clock.timestamp(),
        "has_trend_data": bool(series),
        "candidates": candidates[:MAX_CANDIDATES],
        "excluded": excluded,
    }
