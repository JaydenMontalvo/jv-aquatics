"""Made-up demo data: a small aquarium plant shop over the last eight months.

Nothing here is real. The shop is simulated one day at a time through the same
services the app uses, with a clock that is moved along day by day, so the stock
history, stock-outs and propagation batches all hang together. The random seed is
fixed: for a given "today" the data is always the same.
"""

from __future__ import annotations

import math
import random
import sqlite3
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from jvaq.clock import UTC, Clock, FixedClock
from jvaq.db import transaction
from jvaq.errors import Conflict
from jvaq.services import batches, customers, expenses, listings, plants, sales

SEED = 20260412
HISTORY_DAYS = 243  # about eight months

# Sales per day drift up from the first figure to the second over the period.
SALES_PER_DAY_START = 1.5
SALES_PER_DAY_END = 2.6
ETSY_SHARE = 0.72

# Tables a forced rebuild empties, children before parents. The species catalog and
# the settings are kept.
_BUSINESS_TABLES = (
    "stock_movements",
    "sales",
    "listings",
    "propagation_batches",
    "proposals",
    "messages",
    "conversations",
    "trend_points",
    "imports",
    "expenses",
    "customers",
    "plants",
)


@dataclass(frozen=True)
class DemoPlant:
    name: str
    scientific_name: str
    category: str
    unit_name: str
    bundle_size: int
    price_cents: int
    cost_cents: int
    low_stock_bundles: int
    weight: int  # relative popularity
    opening_units: int
    batch_units: int  # what one propagation batch is expected to yield
    grow_days: int
    restock_at: int  # start a batch when stock falls to this many units
    listing: str  # Etsy listing title
    sku: str


# Restock points are deliberately too low for Java Moss, Anubias and Red Root
# Floater, so the history contains a few stock-outs.
PLANTS = (
    DemoPlant("Rotala Rotundifolia", "Rotala rotundifolia", "stem", "stem", 5, 650, 60, 4,
              20, 200, 180, 24, 130, "Rotala Rotundifolia, 5 Stems, Live Aquarium Plant", "ROT-5"),
    DemoPlant("Ludwigia Repens", "Ludwigia repens", "stem", "stem", 5, 600, 60, 3,
              9, 75, 65, 24, 45, "Ludwigia Repens, 5 Stems, Red Stem Plant", "LUD-5"),
    DemoPlant("Bacopa Caroliniana", "Bacopa caroliniana", "stem", "stem", 5, 600, 55, 3,
              7, 60, 55, 24, 38, "Bacopa Caroliniana, 5 Stems, Easy Background Plant", "BAC-5"),
    DemoPlant("Hornwort", "Ceratophyllum demersum", "stem", "stem", 3, 500, 30, 2,
              6, 36, 30, 14, 15, "Hornwort, 3 Stems, Fast Growing Oxygenator", "HOR-3"),
    DemoPlant("Water Wisteria", "Hygrophila difformis", "stem", "stem", 5, 650, 60, 2,
              6, 50, 45, 21, 30, "Water Wisteria, 5 Stems, Beginner Aquarium Plant", "WIS-5"),
    DemoPlant("Java Moss", "Taxiphyllum barbieri", "moss", "portion", 1, 700, 50, 4,
              10, 24, 22, 35, 7, "Java Moss, Golf Ball Portion", "JMOSS-1"),
    DemoPlant("Christmas Moss", "Vesicularia montagnei", "moss", "portion", 1, 850, 70, 2,
              5, 14, 10, 42, 9, "Christmas Moss Portion, Shrimp Tank Moss", "XMOSS-1"),
    DemoPlant("Anubias Nana Petite", "Anubias barteri var. nana 'Petite'", "rhizome", "pot",
              1, 1100, 250, 3, 8, 14, 12, 56, 5, "Anubias Nana Petite, Potted", "ANU-P"),
    DemoPlant("Java Fern", "Microsorum pteropus", "rhizome", "plant", 1, 800, 120, 3,
              7, 16, 14, 49, 13, "Java Fern, 1 Plant, Low Light", "JFERN-1"),
    DemoPlant("Cryptocoryne Wendtii Green", "Cryptocoryne wendtii", "rosette", "pot",
              1, 750, 150, 2, 6, 14, 9, 42, 9, "Cryptocoryne Wendtii Green, Potted", "CRY-P"),
    DemoPlant("Amazon Sword", "Echinodorus grisebachii", "rosette", "plant", 1, 900, 180, 2,
              4, 10, 6, 49, 7, "Amazon Sword, 1 Plant", "SWORD-1"),
    DemoPlant("Dwarf Sagittaria", "Sagittaria subulata", "carpet", "plant", 5, 700, 60, 2,
              5, 50, 40, 28, 32, "Dwarf Sagittaria, 5 Plants, Carpeting Plant", "DSAG-5"),
    DemoPlant("Monte Carlo", "Micranthemum tweediei", "carpet", "cup", 1, 1000, 200, 2,
              4, 10, 8, 35, 7, "Monte Carlo Carpet Plant, 1 Cup", "MC-CUP"),
    DemoPlant("Red Root Floater", "Phyllanthus fluitans", "floating", "plant", 10, 800, 40, 2,
              6, 90, 80, 21, 14, "Red Root Floater, 10 Plants", "RRF-10"),
)  # fmt: skip

# Plants also listed in a second, larger bundle: name, units per sale, price, title, SKU.
SECOND_LISTINGS = (
    ("Rotala Rotundifolia", 10, 1150, "Rotala Rotundifolia, 10 Stems, Value Bundle", "ROT-10"),
    ("Java Moss", 3, 1800, "Java Moss, 3 Portions", "JMOSS-3"),
)

# Etsy items the shop never set up a listing for. They wait in the matching queue.
UNMATCHED_ITEMS = (
    ("Assorted Stem Plant Bundle, 15 Stems", "ASSORT-15", 1600),
    ("Pearl Weed, 5 Stems, Live Plant", "PEARL-5", 650),
    ("Guppy Grass, Generous Handful", None, 600),
)

CUSTOMER_NAMES = ("Sam", "Riley", "Jordan", "Casey", "Morgan", "Avery", "Quinn", "Devon")

NEGATIVE_STOCK_PLANT = "Monte Carlo"
OVERDUE_BATCH_PLANT = "Java Fern"
OVERDUE_BATCH_STARTED_DAYS_AGO = 52
FAILED_BATCH_PLANT = "Christmas Moss"


def is_empty(conn: sqlite3.Connection) -> bool:
    """True when the database holds no business records yet."""
    return not any(
        conn.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone()
        for table in ("plants", "sales", "customers", "expenses", "imports")
    )


def build(conn: sqlite3.Connection, clock: Clock, *, force: bool = False) -> dict:
    """Fill the database with demo data ending today. Returns what was created.

    Refuses to touch a database that already has records, unless `force`, which
    deletes them first.
    """
    if not is_empty(conn):
        if not force:
            raise Conflict(
                "This database already has data. Use --force to replace it with demo data."
            )
        with transaction(conn):
            for table in _BUSINESS_TABLES:
                conn.execute(f"DELETE FROM {table}")

    with transaction(conn):
        _Simulation(conn, clock.today()).run()

    counts = {
        table: conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
        for table in ("plants", "listings", "sales", "propagation_batches", "expenses", "customers")
    }
    counts["unmatched_sales"] = sales.count_unmatched(conn)
    return counts


class _Simulation:
    def __init__(self, conn: sqlite3.Connection, today: date) -> None:
        self.conn = conn
        self.today = today
        self.start = today - timedelta(days=HISTORY_DAYS)
        self.rng = random.Random(SEED)
        self.clock = FixedClock(self._at(self.start, 9))
        self.plant_ids: dict[str, int] = {}
        self.listings: dict[str, list[dict]] = {}
        self.customer_ids: list[int] = []
        self.order_number = 3_100_000_000
        self.transaction_number = 4_100_000_000
        self.failed_one = False

    @staticmethod
    def _at(day: date, hour: int, minute: int = 0) -> datetime:
        return datetime.combine(day, time(hour, minute), tzinfo=UTC)

    def run(self) -> None:
        self._open_shop()
        for offset in range(HISTORY_DAYS + 1):
            day = self.start + timedelta(days=offset)
            self.clock.set(self._at(day, 9))
            self._tend_batches(day)
            self._record_expenses(day)
            self._sell(day, progress=offset / HISTORY_DAYS)
        self.clock.set(self._at(self.today, 10))
        self._add_unmatched_sales()
        self._oversell()
        self._add_trend_data()

    # ----------------------------------------------------------------- setup

    def _open_shop(self) -> None:
        for number, spec in enumerate(PLANTS):
            species = self.conn.execute(
                "SELECT id FROM catalog_plants WHERE lower(scientific_name) = lower(?)",
                (spec.scientific_name,),
            ).fetchone()
            plant = plants.create_plant(
                self.conn,
                self.clock,
                {
                    "name": spec.name,
                    "scientific_name": spec.scientific_name,
                    "category": spec.category,
                    "unit_name": spec.unit_name,
                    "bundle_size": spec.bundle_size,
                    "price_cents": spec.price_cents,
                    "cost_cents": spec.cost_cents,
                    "low_stock_bundles": spec.low_stock_bundles,
                    "catalog_id": species["id"] if species else None,
                },
                opening_units=spec.opening_units,
            )
            self.plant_ids[spec.name] = plant["id"]
            self._list_on_etsy(
                spec.name, spec.listing, spec.sku, spec.bundle_size, spec.price_cents, number
            )
        for number, (name, units, price, title, sku) in enumerate(SECOND_LISTINGS, len(PLANTS)):
            self._list_on_etsy(name, title, sku, units, price, number)
        for name in CUSTOMER_NAMES:
            customer = customers.create_customer(
                self.conn, self.clock, name, notes="Made-up demo customer"
            )
            self.customer_ids.append(customer["id"])

    def _list_on_etsy(
        self, plant: str, title: str, sku: str, units: int, price: int, number: int
    ) -> None:
        listing = listings.create_listing(
            self.conn,
            self.clock,
            {
                "plant_id": self.plant_ids[plant],
                "title": title,
                "sku": sku,
                "units_per_sale": units,
                "price_cents": price,
                "external_listing_id": str(1_500_000_001 + number * 7919),
            },
        )
        self.listings.setdefault(plant, []).append(listing)

    # ------------------------------------------------------------- each day

    def _stock(self, name: str) -> int:
        return self.conn.execute(
            "SELECT stock_units FROM plants WHERE id = ?", (self.plant_ids[name],)
        ).fetchone()[0]

    def _tend_batches(self, day: date) -> None:
        """Harvest what is ready, and start a batch for anything running low."""
        today = day.isoformat()
        growing = self.conn.execute(
            "SELECT b.*, p.name AS plant_name FROM propagation_batches b "
            "JOIN plants p ON p.id = b.plant_id WHERE b.status = 'growing'"
        ).fetchall()
        for batch in growing:
            if batch["expected_ready_on"] > today:
                continue
            # Left unharvested on purpose near the end, so the demo shows an overdue batch.
            recent = (self.today - day).days <= 6
            if batch["plant_name"] == OVERDUE_BATCH_PLANT and recent:
                continue
            if batch["plant_name"] == FAILED_BATCH_PLANT and not self.failed_one:
                batches.fail_batch(self.conn, self.clock, batch["id"], "Algae took over the tray")
                self.failed_one = True
                continue
            harvested = round(batch["expected_units"] * self.rng.uniform(0.85, 1.1))
            batches.harvest_batch(self.conn, self.clock, batch["id"], harvested)

        busy = {
            row["plant_id"]
            for row in self.conn.execute(
                "SELECT plant_id FROM propagation_batches WHERE status = 'growing'"
            )
        }
        days_left = (self.today - day).days
        for spec in PLANTS:
            plant_id = self.plant_ids[spec.name]
            if spec.name == OVERDUE_BATCH_PLANT and days_left <= OVERDUE_BATCH_STARTED_DAYS_AGO + 8:
                # This plant's last batch is scripted: started on a fixed day and due
                # three days ago, so the demo always ends with one overdue batch.
                if days_left == OVERDUE_BATCH_STARTED_DAYS_AGO:
                    due = self.today - timedelta(days=3)
                    batches.create_batch(
                        self.conn,
                        self.clock,
                        plant_id,
                        today,
                        spec.batch_units,
                        expected_ready_on=due.isoformat(),
                    )
                continue
            if plant_id in busy or self._stock(spec.name) > spec.restock_at:
                continue
            ready = day + timedelta(days=spec.grow_days + self.rng.randint(-2, 3))
            batches.create_batch(
                self.conn,
                self.clock,
                plant_id,
                today,
                spec.batch_units,
                expected_ready_on=ready.isoformat(),
            )

    def _record_expenses(self, day: date) -> None:
        if day.day == 1:
            for category, low, high in (
                ("Etsy fees", 1800, 3600),
                ("Shipping supplies", 2400, 4600),
                ("Fertiliser and CO2", 1200, 2200),
            ):
                amount = self.rng.randrange(low, high, 25)
                expenses.create_expense(self.conn, self.clock, category, amount, day.isoformat())
        if day.day == 15:
            expenses.create_expense(
                self.conn,
                self.clock,
                "Electricity",
                self.rng.randrange(2000, 2700, 25),
                day.isoformat(),
                "Grow lights and heaters",
            )

    def _poisson(self, mean: float) -> int:
        limit, count, product = math.exp(-mean), 0, self.rng.random()
        while product > limit:
            count += 1
            product *= self.rng.random()
        return count

    def _sell(self, day: date, progress: float) -> None:
        mean = SALES_PER_DAY_START + (SALES_PER_DAY_END - SALES_PER_DAY_START) * progress
        if day.weekday() >= 5:
            mean *= 1.25
        weights = [spec.weight for spec in PLANTS]
        new_order = True
        for _ in range(self._poisson(mean)):
            spec = self.rng.choices(PLANTS, weights)[0]
            quantity = self.rng.choices((1, 2, 3), (65, 25, 10))[0]
            self.clock.set(self._at(day, self.rng.randint(13, 23), self.rng.randint(0, 59)))
            if self.rng.random() < ETSY_SHARE:
                # Now and then a buyer adds a second item to the same order.
                new_order = new_order or self.rng.random() > 0.2
                if self._sell_on_etsy(spec, quantity, new_order):
                    new_order = False
            else:
                self._sell_in_person(spec, quantity)

    def _sell_on_etsy(self, spec: DemoPlant, quantity: int, new_order: bool) -> bool:
        options = self.listings[spec.name]
        listing = options[0] if len(options) == 1 or self.rng.random() < 0.7 else options[1]
        if self._stock(spec.name) < quantity * listing["units_per_sale"]:
            return False  # sold out: the listing would have been unavailable
        if new_order:
            self.order_number += self.rng.randint(1, 40)
        self._record_etsy_line(
            listing["title"],
            listing["sku"],
            listing["external_listing_id"],
            quantity,
            listing["price_cents"],
        )
        return True

    def _record_etsy_line(
        self, title: str, sku: str | None, listing_id: str, quantity: int, price: int
    ) -> None:
        self.transaction_number += self.rng.randint(1, 60)
        sales.record_imported_sale(
            self.conn,
            self.clock,
            channel="etsy",
            source="etsy_csv",
            quantity=quantity,
            unit_price_cents=price,
            sold_at=self.clock.timestamp(),
            external_order_id=str(self.order_number),
            external_line_id=f"{self.order_number}-{self.transaction_number}",
            external_listing_id=listing_id,
            sku=sku,
            listing_title=title,
        )

    def _sell_in_person(self, spec: DemoPlant, quantity: int) -> None:
        if self._stock(spec.name) < quantity * spec.bundle_size:
            return
        sales.create_manual_sale(
            self.conn,
            self.clock,
            plant_id=self.plant_ids[spec.name],
            quantity=quantity,
            # In-person buyers skip the Etsy fee, so they get a little off.
            unit_price_cents=spec.price_cents - 50,
            sold_at=self.clock.timestamp(),
            customer_id=self.rng.choice(self.customer_ids) if self.rng.random() < 0.6 else None,
        )

    # ------------------------------------------------------------ last touches

    def _add_unmatched_sales(self) -> None:
        for days_ago, (title, sku, price) in zip((9, 5, 2), UNMATCHED_ITEMS, strict=True):
            self.clock.set(self._at(self.today - timedelta(days=days_ago), 16, 20))
            self.order_number += 17
            self._record_etsy_line(title, sku, str(1_600_000_000 + days_ago), 1, price)

    def _oversell(self) -> None:
        """One Etsy order for more than the books say is there: stock goes negative."""
        self.clock.set(self._at(self.today - timedelta(days=1), 19, 5))
        listing = self.listings[NEGATIVE_STOCK_PLANT][0]
        in_stock = max(self._stock(NEGATIVE_STOCK_PLANT), 0) // listing["units_per_sale"]
        self.order_number += 23
        self._record_etsy_line(
            listing["title"],
            listing["sku"],
            listing["external_listing_id"],
            in_stock + 2,
            listing["price_cents"],
        )

    def _add_trend_data(self) -> None:
        """A year of made-up weekly search interest for a few species the shop lacks."""
        species = self.conn.execute(
            "SELECT c.search_terms FROM catalog_plants c "
            "WHERE c.search_terms IS NOT NULL AND c.federal_noxious = 0 "
            "  AND COALESCE(c.restriction_note, '') = '' "
            "  AND NOT EXISTS (SELECT 1 FROM plants p WHERE p.catalog_id = c.id) "
            "ORDER BY c.scientific_name"
        ).fetchall()
        terms = [row["search_terms"].split("|")[0].strip().lower() for row in species]
        terms = [term for term in dict.fromkeys(terms) if term][:8]
        if not terms:
            return
        self.clock.set(self._at(self.today, 10))
        import_id = self.conn.execute(
            "INSERT INTO imports (kind, filename, rows_total, rows_imported, created_at) "
            "VALUES ('google_trends', 'demo-trends.csv', 52, 52, ?)",
            (self.clock.timestamp(),),
        ).lastrowid
        last_sunday = self.today - timedelta(days=(self.today.weekday() + 1) % 7)
        for term in terms:
            level = self.rng.uniform(25, 60)
            drift = self.rng.uniform(-0.35, 0.6)
            for week in range(52):
                value = level + drift * week + self.rng.uniform(-5, 5)
                self.conn.execute(
                    "INSERT INTO trend_points (term, period_start, value, import_id) "
                    "VALUES (?, ?, ?, ?)",
                    (
                        term,
                        (last_sunday - timedelta(weeks=51 - week)).isoformat(),
                        max(0, min(100, round(value))),
                        import_id,
                    ),
                )
