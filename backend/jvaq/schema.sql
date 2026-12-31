-- JV Aquatics database schema (SQLite).
--
-- Conventions
--   * Money is stored as integer cents. No floats for currency.
--   * Timestamps are ISO 8601 text in UTC ('2026-12-30T18:04:00Z'); dates are 'YYYY-MM-DD'.
--   * Stock is counted in UNITS, the smallest thing a plant is sold as (a stem, a pot,
--     a portion). Plants are SOLD in bundles: a sale records how many bundles and how
--     many units were in each, because the same plant can be listed in different bundle
--     sizes. plants.bundle_size is only the default used for display and manual sales.
--   * plants.stock_units is always the sum of stock_movements.delta_units for that
--     plant. Nothing changes stock without writing a movement, so every change to
--     stock has a reason and can be traced.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS plants (
    id                    INTEGER PRIMARY KEY,
    name                  TEXT    NOT NULL UNIQUE,      -- what the shop calls it
    scientific_name       TEXT,
    category              TEXT    NOT NULL DEFAULT 'other'
        CHECK (category IN ('stem', 'rosette', 'rhizome', 'carpet', 'moss',
                            'floating', 'bulb', 'other')),
    unit_name             TEXT    NOT NULL DEFAULT 'stem',   -- stem, pot, portion, cup ...
    bundle_size           INTEGER NOT NULL DEFAULT 1 CHECK (bundle_size >= 1),
    stock_units           INTEGER NOT NULL DEFAULT 0,
    low_stock_bundles     INTEGER NOT NULL DEFAULT 0 CHECK (low_stock_bundles >= 0),
    price_cents           INTEGER CHECK (price_cents IS NULL OR price_cents >= 0),  -- per bundle
    cost_cents            INTEGER CHECK (cost_cents IS NULL OR cost_cents >= 0),    -- per bundle
    catalog_id            INTEGER REFERENCES catalog_plants (id),
    active                INTEGER NOT NULL DEFAULT 1,
    notes                 TEXT,
    created_at            TEXT    NOT NULL,
    updated_at            TEXT    NOT NULL
);

-- A way the shop sells a plant on a channel. Maps an external listing (by listing
-- id, SKU or exact title) to a plant and says how many units one sale contains.
CREATE TABLE IF NOT EXISTS listings (
    id                    INTEGER PRIMARY KEY,
    plant_id              INTEGER NOT NULL REFERENCES plants (id) ON DELETE CASCADE,
    channel               TEXT    NOT NULL DEFAULT 'etsy' CHECK (channel IN ('etsy')),
    external_listing_id   TEXT,
    sku                   TEXT,
    title                 TEXT    NOT NULL,
    units_per_sale        INTEGER NOT NULL CHECK (units_per_sale >= 1),
    price_cents           INTEGER,
    active                INTEGER NOT NULL DEFAULT 1,
    created_at            TEXT    NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_listings_external
    ON listings (channel, external_listing_id) WHERE external_listing_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_listings_title ON listings (channel, title);

CREATE TABLE IF NOT EXISTS customers (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    contact     TEXT,
    notes       TEXT,
    created_at  TEXT NOT NULL
);

-- One line of one sale. plant_id is NULL while an imported line has not been
-- matched to a plant yet; such lines do not affect stock until they are matched.
CREATE TABLE IF NOT EXISTS sales (
    id                  INTEGER PRIMARY KEY,
    plant_id            INTEGER REFERENCES plants (id) ON DELETE SET NULL,
    channel             TEXT    NOT NULL CHECK (channel IN ('side', 'etsy')),
    source              TEXT    NOT NULL
        CHECK (source IN ('manual', 'import', 'etsy_csv', 'etsy_api')),
    quantity            INTEGER NOT NULL CHECK (quantity >= 1),          -- bundles sold
    units_per_bundle    INTEGER NOT NULL CHECK (units_per_bundle >= 1),
    unit_price_cents    INTEGER NOT NULL CHECK (unit_price_cents >= 0),  -- per bundle
    sold_at             TEXT    NOT NULL,
    customer_id         INTEGER REFERENCES customers (id) ON DELETE SET NULL,
    external_order_id   TEXT,
    external_line_id    TEXT,        -- unique per channel; makes re-imports idempotent
    external_listing_id TEXT,
    sku                 TEXT,
    listing_title       TEXT,        -- the title as it came from the channel
    note                TEXT,
    stock_applied       INTEGER NOT NULL DEFAULT 0,
    import_id           INTEGER REFERENCES imports (id) ON DELETE SET NULL,
    created_at          TEXT    NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_external_line
    ON sales (channel, external_line_id) WHERE external_line_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sales_plant_time ON sales (plant_id, sold_at);
CREATE INDEX IF NOT EXISTS idx_sales_time ON sales (sold_at);

CREATE TABLE IF NOT EXISTS stock_movements (
    id          INTEGER PRIMARY KEY,
    plant_id    INTEGER NOT NULL REFERENCES plants (id) ON DELETE CASCADE,
    delta_units INTEGER NOT NULL CHECK (delta_units <> 0),
    reason      TEXT    NOT NULL
        CHECK (reason IN ('opening', 'sale', 'sale_reversal', 'propagation', 'purchase',
                          'loss', 'count_correction', 'import')),
    ref_type    TEXT,                -- 'sale', 'batch', 'import', 'proposal'
    ref_id      INTEGER,
    note        TEXT,
    created_at  TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_movements_plant ON stock_movements (plant_id, created_at);

CREATE TABLE IF NOT EXISTS propagation_batches (
    id                INTEGER PRIMARY KEY,
    plant_id          INTEGER NOT NULL REFERENCES plants (id) ON DELETE CASCADE,
    started_on        TEXT    NOT NULL,
    expected_ready_on TEXT,
    expected_units    INTEGER NOT NULL CHECK (expected_units >= 1),
    status            TEXT    NOT NULL DEFAULT 'growing'
        CHECK (status IN ('growing', 'harvested', 'failed')),
    harvested_units   INTEGER,
    finished_on       TEXT,
    note              TEXT,
    created_at        TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS expenses (
    id           INTEGER PRIMARY KEY,
    category     TEXT    NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
    spent_on     TEXT    NOT NULL,
    note         TEXT,
    created_at   TEXT    NOT NULL
);

-- Every file brought into the app, so an import can be reviewed or explained later.
CREATE TABLE IF NOT EXISTS imports (
    id             INTEGER PRIMARY KEY,
    kind           TEXT    NOT NULL
        CHECK (kind IN ('stock', 'sales', 'etsy_order_items', 'google_trends', 'etsy_api')),
    filename       TEXT,
    rows_total     INTEGER NOT NULL DEFAULT 0,
    rows_imported  INTEGER NOT NULL DEFAULT 0,
    rows_duplicate INTEGER NOT NULL DEFAULT 0,
    rows_unmatched INTEGER NOT NULL DEFAULT 0,
    rows_invalid   INTEGER NOT NULL DEFAULT 0,
    detail         TEXT,             -- JSON: per-row problems
    created_at     TEXT    NOT NULL
);

-- Reference list of aquarium plant species, loaded from data/reference. Used to
-- suggest species the shop does not stock and to block ones that are illegal to ship.
CREATE TABLE IF NOT EXISTS catalog_plants (
    id               INTEGER PRIMARY KEY,
    common_name      TEXT    NOT NULL,
    scientific_name  TEXT    NOT NULL UNIQUE,
    category         TEXT    NOT NULL,
    difficulty       TEXT    NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
    growth_rate      TEXT    NOT NULL CHECK (growth_rate IN ('slow', 'medium', 'fast')),
    needs_co2        INTEGER NOT NULL DEFAULT 0,
    propagation      TEXT,
    search_terms     TEXT,           -- '|'-separated names used to match trend data
    federal_noxious  INTEGER NOT NULL DEFAULT 0,
    restriction_note TEXT
);

-- Search-interest history imported from Google Trends CSV exports.
CREATE TABLE IF NOT EXISTS trend_points (
    id           INTEGER PRIMARY KEY,
    term         TEXT    NOT NULL,
    period_start TEXT    NOT NULL,   -- first day of the week or month
    value        INTEGER NOT NULL,   -- Google's 0 to 100 index, relative within one export
    import_id    INTEGER REFERENCES imports (id) ON DELETE CASCADE,
    UNIQUE (term, period_start)
);

-- The assistant.
CREATE TABLE IF NOT EXISTS conversations (
    id         INTEGER PRIMARY KEY,
    title      TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
    id              INTEGER PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    role            TEXT    NOT NULL CHECK (role IN ('user', 'assistant')),
    content         TEXT    NOT NULL,
    trace           TEXT,            -- JSON: the tool calls behind an assistant message
    error           TEXT,
    created_at      TEXT    NOT NULL
);

-- The assistant never changes data. It files a proposal, and a person approves or
-- rejects it. Approval is what applies the change.
CREATE TABLE IF NOT EXISTS proposals (
    id              INTEGER PRIMARY KEY,
    conversation_id INTEGER REFERENCES conversations (id) ON DELETE SET NULL,
    message_id      INTEGER REFERENCES messages (id) ON DELETE SET NULL,
    kind            TEXT    NOT NULL
        CHECK (kind IN ('adjust_stock', 'set_price', 'set_low_stock',
                        'start_propagation', 'add_plant_note')),
    payload         TEXT    NOT NULL,     -- JSON, validated per kind
    summary         TEXT    NOT NULL,     -- the assistant's one-line description
    change          TEXT    NOT NULL DEFAULT '',  -- what would change, written by the app
                                          -- from the payload, never by the model
    rationale       TEXT    NOT NULL,
    status          TEXT    NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected', 'failed')),
    result          TEXT,
    created_at      TEXT    NOT NULL,
    decided_at      TEXT
);

-- Phones allowed to use the app over the home network. Only the SHA-256 of each
-- device's token is kept, so this table cannot be used to pose as a paired phone.
CREATE TABLE IF NOT EXISTS paired_devices (
    token_hash TEXT PRIMARY KEY,
    paired_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
