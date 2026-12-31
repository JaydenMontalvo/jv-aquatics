# HTTP API

The backend serves this JSON API on `http://127.0.0.1:8420` and the built web app from
the same origin. It binds to loopback only: the database holds business records.

Requests are only accepted when they are addressed to a local host name (`127.0.0.1` or
`localhost`), and a request that changes anything is refused if it carries an `Origin`
from another site. Both are answered with `403`. This stops other pages open in the same
browser from reading or changing the shop's records.

Types are written TypeScript-style. All money is integer **cents**. Timestamps are ISO
8601 UTC strings; dates are `YYYY-MM-DD`. Errors are `{ "error": string }` with a 4xx
status (`400` invalid input, `404` not found, `409` conflict such as a duplicate name).

## Units and bundles

Stock is counted in **units** (a stem, a pot, a portion). Plants are **sold in bundles**.
`bundle_size` on a plant is its default units per bundle. A sale records `quantity`
(bundles) and `units_per_bundle`, so `quantity * units_per_bundle` units leave stock.
A listing can use a different bundle size from the plant's default.

```ts
type Plant = {
  id: number
  name: string
  scientific_name: string | null
  category: 'stem' | 'rosette' | 'rhizome' | 'carpet' | 'moss' | 'floating' | 'bulb' | 'other'
  unit_name: string            // 'stem', 'pot', 'portion' ...
  bundle_size: number          // default units per bundle
  stock_units: number
  stock_bundles: number        // floor(stock_units / bundle_size)
  low_stock_bundles: number
  is_low: boolean              // stock_bundles <= low_stock_bundles, for active plants
  price_cents: number | null   // per bundle
  cost_cents: number | null    // per bundle
  catalog_id: number | null
  active: boolean
  notes: string | null
  created_at: string
  updated_at: string
}
```

## Plants

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/plants?include_inactive=0` | | `Plant[]`, by name |
| `POST /api/plants` | `PlantInput` plus optional `opening_units: number` | `Plant` (201) |
| `GET /api/plants/{id}` | | `PlantDetail` |
| `PATCH /api/plants/{id}` | partial `PlantInput` | `Plant` |
| `POST /api/plants/{id}/adjust` | `{ delta_units: number, reason: MovementReason, note?: string }` | `Plant` |

```ts
type PlantInput = Pick<Plant, 'name' | 'scientific_name' | 'category' | 'unit_name' | 'bundle_size'
  | 'low_stock_bundles' | 'price_cents' | 'cost_cents' | 'catalog_id' | 'active' | 'notes'>

type MovementReason = 'opening' | 'propagation' | 'purchase' | 'loss' | 'count_correction'
// 'sale', 'sale_reversal' and 'import' are written by the system, not sent by clients.

type StockMovement = {
  id: number; plant_id: number; delta_units: number
  reason: MovementReason | 'sale' | 'sale_reversal' | 'import'
  ref_type: string | null; ref_id: number | null; note: string | null; created_at: string
}

type PlantDetail = Plant & {
  movements: StockMovement[]          // newest first, at most 100
  listings: Listing[]
  batches: Batch[]
  sales_90d: { bundles: number; units: number; revenue_cents: number; orders: number }
}
```

Adjusting stock below zero is rejected with `400`.

## Listings

A listing maps something sold on a channel to a plant and a bundle size. Imported sales
are matched to listings by `external_listing_id`, then `sku`, then exact `title`.

```ts
type Listing = {
  id: number; plant_id: number; plant_name: string; channel: 'etsy'
  external_listing_id: string | null; sku: string | null; title: string
  units_per_sale: number; price_cents: number | null; active: boolean; created_at: string
}
```

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/listings` | | `Listing[]` |
| `POST /api/listings` | `{ plant_id, title, units_per_sale, external_listing_id?, sku?, price_cents? }` | `Listing` (201) |
| `PATCH /api/listings/{id}` | partial of the above, plus `active` | `Listing` |
| `DELETE /api/listings/{id}` | | `204` |

## Sales

```ts
type Sale = {
  id: number
  plant_id: number | null       // null = not matched to a plant yet
  plant_name: string | null
  channel: 'side' | 'etsy'
  source: 'manual' | 'import' | 'etsy_csv' | 'etsy_api'
  quantity: number              // bundles
  units_per_bundle: number
  units: number                 // quantity * units_per_bundle
  unit_price_cents: number      // per bundle
  total_cents: number           // quantity * unit_price_cents
  sold_at: string
  customer_id: number | null; customer_name: string | null
  external_order_id: string | null; listing_title: string | null; sku: string | null
  note: string | null
  stock_applied: boolean
}
```

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/sales?from=&to=&channel=&plant_id=&unmatched=1&limit=200&offset=0` | | `{ items: Sale[], total: number, unmatched_total: number }`, newest first |
| `POST /api/sales` | `{ plant_id, quantity, units_per_bundle?, unit_price_cents?, sold_at?, customer_id?, note? }` | `Sale` (201). Channel `side`, source `manual`. Defaults come from the plant. |
| `DELETE /api/sales/{id}` | | `204`. Puts the units back in stock if they had been taken. |
| `POST /api/sales/{id}/match` | `{ plant_id, units_per_bundle, remember: boolean }` | `{ sale: Sale, also_matched: number }` |

A manual sale that would take stock below zero is rejected with `400`. Imported sales
are never rejected for stock: the shop did sell them, so stock may go negative and the
plant is flagged on the dashboard as needing a count.

An imported sale dated before the plant's stock was last counted (opening stock, a
stock-list import, or a count correction) is stored with `stock_applied: false` and does
not change stock: the count already reflects it. This is what lets a shop enter its
current stock and then import years of past sales.

Matching with `remember: true` creates a listing from the sale's title, SKU and listing
id, then matches every other unmatched sale that fits it (`also_matched`).

## Customers, propagation, expenses

```ts
type Customer = { id: number; name: string; contact: string | null; notes: string | null; created_at: string }

type Batch = {
  id: number; plant_id: number; plant_name: string
  started_on: string; expected_ready_on: string | null; expected_units: number
  status: 'growing' | 'harvested' | 'failed'
  harvested_units: number | null; finished_on: string | null; note: string | null
  is_overdue: boolean            // growing and expected_ready_on is in the past
}

type Expense = { id: number; category: string; amount_cents: number; spent_on: string; note: string | null }
```

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/customers` · `POST /api/customers` · `PATCH /api/customers/{id}` | `{ name, contact?, notes? }` | `Customer[]` / `Customer` |
| `GET /api/batches?status=` | | `Batch[]` |
| `POST /api/batches` | `{ plant_id, started_on, expected_ready_on?, expected_units, note? }` | `Batch` (201) |
| `POST /api/batches/{id}/harvest` | `{ harvested_units, finished_on? }` | `Batch`. Adds the units to stock. |
| `POST /api/batches/{id}/fail` | `{ note? }` | `Batch` |
| `GET /api/expenses?from=&to=` · `POST /api/expenses` · `DELETE /api/expenses/{id}` | `{ category, amount_cents, spent_on, note? }` | `Expense[]` / `Expense` |

## Dashboard

`GET /api/dashboard` returns everything the home screen shows.

```ts
type Dashboard = {
  today: string
  totals_30d: { revenue_cents: number; orders: number; bundles: number; expenses_cents: number }
  totals_prev_30d: { revenue_cents: number; orders: number; bundles: number; expenses_cents: number }
  low_stock: Plant[]
  negative_stock: Plant[]               // sold more than was recorded; needs a count
  unmatched_sales: number
  overdue_batches: Batch[]
  ready_soon_batches: Batch[]           // growing, expected within 14 days
  pending_proposals: number
  recent_sales: Sale[]                  // last 8
  etsy: EtsyStatus
}
```

## Imports

Every import is two steps so nothing is written before a person has seen what the file
contains.

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/imports/templates/{kind}.csv` | | a CSV template with a header row and two example rows |
| `POST /api/imports/preview` | multipart: `kind`, `file` | `ImportPreview` |
| `POST /api/imports/commit` | `{ token: string }` | `ImportResult` |
| `GET /api/imports` | | `ImportResult[]`, newest first |

```ts
type ImportKind = 'stock' | 'sales' | 'etsy_order_items' | 'google_trends'

type ImportPreview = {
  token: string                     // pass to commit; expires after 30 minutes
  kind: ImportKind
  filename: string
  columns_found: string[]
  columns_missing: string[]         // required columns absent; if any, can_commit is false
  can_commit: boolean
  counts: { total: number; ready: number; duplicate: number; unmatched: number; invalid: number }
  rows: {
    line: number
    status: 'ready' | 'duplicate' | 'unmatched' | 'invalid'
    message: string | null          // why, for anything not ready
    summary: string                 // one line describing what the row will do
  }[]                               // first 200
}

type ImportResult = {
  id: number; kind: ImportKind | 'etsy_api'; filename: string | null
  rows_total: number; rows_imported: number; rows_duplicate: number
  rows_unmatched: number; rows_invalid: number; created_at: string
}
```

What each kind does:

- **`stock`** (columns `name`, `stock_units`; optional `scientific_name`, `category`,
  `unit_name`, `bundle_size`, `low_stock_bundles`, `price`, `cost`, `notes`): creates
  plants that do not exist and sets stock for those that do, by writing an `import`
  movement for the difference.
- **`sales`** (columns `date`, `plant`, `quantity`, `price`; optional `units_per_bundle`,
  `channel`, `customer`, `note`): past sales from the shop's own records. `price` is per
  bundle. A row whose plant name is unknown is `unmatched`.
- **`etsy_order_items`**: the "Order Items" CSV from Etsy Shop Manager, unchanged. Each
  row becomes an Etsy sale. The file must have a `Transaction ID` column, which is what
  identifies a line across a file import and an Etsy sync. Rows are matched to listings; unmatched rows are imported
  with no plant and wait in the matching queue. Re-importing a file creates nothing new.
- **`google_trends`**: a Google Trends "Interest over time" CSV. Stores the series for
  each search term in the file.

Prices in CSV files are decimal currency (`4.50`), converted to cents on import.

## Etsy

```ts
type EtsyStatus = {
  configured: boolean         // API key and secret are present in the local config
  connected: boolean          // a valid token exists
  shop_id: string | null; shop_name: string | null
  last_sync_at: string | null
  last_sync: ImportResult | null
  token_expires_at: string | null
}
```

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/etsy/status` | | `EtsyStatus` |
| `POST /api/etsy/connect` | | `{ authorize_url: string }` (open it in the browser) |
| `GET /api/etsy/callback?code=&state=` | | redirects to `/#/settings` |
| `POST /api/etsy/sync` | `{ since?: string }` | `ImportResult` |
| `POST /api/etsy/disconnect` | | `EtsyStatus` |

## Insights

Computed in SQL from the local database. No model is involved.

```ts
// GET /api/insights/overview?days=90
type Overview = {
  days: number; from: string; to: string
  revenue_cents: number; cost_cents: number | null; expenses_cents: number
  orders: number; bundles: number
  by_channel: { channel: 'side' | 'etsy'; revenue_cents: number; bundles: number; orders: number }[]
  by_week: { week_start: string; revenue_cents: number; bundles: number }[]
  top_plants: { plant_id: number; name: string; bundles: number; revenue_cents: number; share_pct: number }[]
}

// GET /api/insights/stock?days=60
type StockInsight = {
  days: number
  plants: {
    plant_id: number; name: string
    stock_bundles: number; stock_units: number
    units_sold: number; units_per_week: number
    weeks_of_cover: number | null      // null when nothing sold in the window
    incoming_units: number             // from growing propagation batches
    days_out_of_stock: number          // days in the window with zero or negative stock
    status: 'out' | 'critical' | 'low' | 'ok' | 'overstocked' | 'no_sales'
    advice: string                     // one plain sentence, generated by rule
  }[]
}

// GET /api/insights/expansion
type Expansion = {
  generated_at: string
  has_trend_data: boolean
  candidates: {
    catalog_id: number; common_name: string; scientific_name: string
    category: string; difficulty: 'easy' | 'medium' | 'hard'; growth_rate: 'slow' | 'medium' | 'fast'
    needs_co2: boolean; propagation: string | null
    score: number                      // 0 to 100
    reasons: string[]                  // what raised or lowered the score, in plain words
    trend: { term: string; latest: number; change_pct: number | null; points: { period_start: string; value: number }[] } | null
    similar_to: { plant_id: number; name: string; bundles_90d: number }[]
  }[]                                  // best first, at most 25
  excluded: { catalog_id: number; common_name: string; scientific_name: string; reason: string }[]
  // species already stocked, and species that are illegal to ship
}

// GET /api/catalog?search=
type CatalogPlant = {
  id: number; common_name: string; scientific_name: string; category: string
  difficulty: string; growth_rate: string; needs_co2: boolean; propagation: string | null
  federal_noxious: boolean; restriction_note: string | null; stocked_plant_id: number | null
}
```

## Assistant

The assistant answers questions using read-only tools over the local database. It cannot
change anything. When it thinks something should change, it files a **proposal**, which
does nothing until a person approves it.

```ts
type Conversation = { id: number; title: string; created_at: string; message_count: number }

type ToolCall = {
  tool: string                 // e.g. 'stock_report'
  input: unknown
  output_preview: string       // first 2,000 characters of what the tool returned
  is_error: boolean
  duration_ms: number | null
}

type Message = {
  id: number; conversation_id: number; role: 'user' | 'assistant'
  content: string              // Markdown
  trace: ToolCall[] | null     // the tool calls behind an assistant message
  error: string | null
  proposals: Proposal[]        // proposals filed while writing this message
  created_at: string
}

type Proposal = {
  id: number; conversation_id: number | null; message_id: number | null
  kind: 'adjust_stock' | 'set_price' | 'set_low_stock' | 'start_propagation' | 'add_plant_note'
  payload: Record<string, unknown>
  summary: string              // the assistant's own one-line description
  change: string               // what approving would do, written by the app from the
                               // payload with before and after values. Show this one
                               // as the statement of fact; `summary` is the model's words.
  rationale: string
  status: 'pending' | 'approved' | 'rejected' | 'failed'
  result: string | null; created_at: string; decided_at: string | null
}
```

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/assistant/status` | | `{ available: boolean, reason: string | null, model: string }` |
| `GET /api/assistant/conversations` | | `Conversation[]` |
| `POST /api/assistant/conversations` | `{ title?: string }` | `Conversation` (201) |
| `GET /api/assistant/conversations/{id}` | | `{ conversation: Conversation, messages: Message[] }` |
| `DELETE /api/assistant/conversations/{id}` | | `204` |
| `POST /api/assistant/conversations/{id}/messages` | `{ content: string }` | `{ user: Message, assistant: Message }`. Takes several seconds. |
| `GET /api/proposals?status=pending` | | `Proposal[]` |
| `POST /api/proposals/{id}/approve` | | `Proposal`. Applies the change; status becomes `approved` or `failed`. |
| `POST /api/proposals/{id}/reject` | `{ note?: string }` | `Proposal` |

## Using it from a phone

By default the app answers only on the computer it runs on. Started with
`jvaq serve --phone`, it also answers on the home network, so a phone on the same Wi-Fi
can use it. In that mode every request from another device must come from a device that
has been paired with a PIN.

- When the server starts it makes a new six-digit PIN and prints it, with the address to
  open, in the terminal. The PIN is also shown in Settings **on the computer itself**.
- A phone opens the address, is asked for the PIN once, and is then remembered (a cookie
  that lasts 180 days and survives restarts). A new PIN each start only matters for
  pairing a new device.
- Five wrong PINs lock pairing for five minutes.

```ts
type Access = {
  phone_mode: boolean          // the server was started with --phone
  this_computer: boolean       // this request came from the computer running the app
  paired: boolean              // this device may use the API (always true on this computer)
  phone_url: string | null     // address to open on the phone, e.g. http://192.168.1.20:8420
  pin: string | null           // only ever sent to this computer, never to a phone
  paired_devices: number
}
```

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/access` | | `Access`. Always allowed, paired or not. |
| `POST /api/access/pair` | `{ pin: string }` | `Access` and sets the device cookie. `400` for a wrong PIN, `429` when locked. |
| `POST /api/access/forget` | | `Access`. Only from this computer: un-pairs every device. |

Every other `/api/*` request from an unpaired device gets `401 { "error": "This device
is not paired yet", "pair": true }`. The interface should then show the PIN screen.

Connecting to Etsy can only be started on the computer itself, because Etsy sends the
browser back to a `localhost` address.

## Settings

```ts
type Settings = {
  shop_name: string
  currency: string                         // ISO code, display only
  assistant_can_see_etsy_records: boolean  // default false
  assistant_model: string                  // default 'sonnet'
}
```

`GET /api/settings` returns `Settings`; `PATCH /api/settings` takes a partial one.

`assistant_can_see_etsy_records` controls whether sales that came from Etsy are visible
to the assistant's tools. It is off by default because Etsy's terms place limits on using
data obtained from Etsy with AI systems; the shop owner should read those terms and
decide. With it off, the assistant sees inventory and side sales only, and says so.
