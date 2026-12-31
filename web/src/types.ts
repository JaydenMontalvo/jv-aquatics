// The data contract, copied from docs/api.md. Money is integer cents, timestamps are
// ISO 8601 UTC strings and dates are YYYY-MM-DD.

export type Plant = {
  id: number
  name: string
  scientific_name: string | null
  category: 'stem' | 'rosette' | 'rhizome' | 'carpet' | 'moss' | 'floating' | 'bulb' | 'other'
  unit_name: string
  bundle_size: number
  stock_units: number
  stock_bundles: number
  low_stock_bundles: number
  is_low: boolean
  price_cents: number | null
  cost_cents: number | null
  catalog_id: number | null
  active: boolean
  notes: string | null
  created_at: string
  updated_at: string
}

export type PlantInput = Pick<
  Plant,
  | 'name'
  | 'scientific_name'
  | 'category'
  | 'unit_name'
  | 'bundle_size'
  | 'low_stock_bundles'
  | 'price_cents'
  | 'cost_cents'
  | 'catalog_id'
  | 'active'
  | 'notes'
>

export type MovementReason = 'opening' | 'propagation' | 'purchase' | 'loss' | 'count_correction'

export type StockMovement = {
  id: number
  plant_id: number
  delta_units: number
  reason: MovementReason | 'sale' | 'sale_reversal' | 'import'
  ref_type: string | null
  ref_id: number | null
  note: string | null
  created_at: string
}

export type PlantDetail = Plant & {
  movements: StockMovement[]
  listings: Listing[]
  batches: Batch[]
  sales_90d: { bundles: number; units: number; revenue_cents: number; orders: number }
}

export type Listing = {
  id: number
  plant_id: number
  plant_name: string
  channel: 'etsy'
  external_listing_id: string | null
  sku: string | null
  title: string
  units_per_sale: number
  price_cents: number | null
  active: boolean
  created_at: string
}

export type Sale = {
  id: number
  plant_id: number | null
  plant_name: string | null
  channel: 'side' | 'etsy'
  source: 'manual' | 'import' | 'etsy_csv' | 'etsy_api'
  quantity: number
  units_per_bundle: number
  units: number
  unit_price_cents: number
  total_cents: number
  sold_at: string
  customer_id: number | null
  customer_name: string | null
  external_order_id: string | null
  listing_title: string | null
  sku: string | null
  note: string | null
  stock_applied: boolean
}

export type Customer = {
  id: number
  name: string
  contact: string | null
  notes: string | null
  created_at: string
}

export type Batch = {
  id: number
  plant_id: number
  plant_name: string
  started_on: string
  expected_ready_on: string | null
  expected_units: number
  status: 'growing' | 'harvested' | 'failed'
  harvested_units: number | null
  finished_on: string | null
  note: string | null
  is_overdue: boolean
}

export type Expense = {
  id: number
  category: string
  amount_cents: number
  spent_on: string
  note: string | null
}

export type Totals = { revenue_cents: number; orders: number; bundles: number; expenses_cents: number }

export type Dashboard = {
  today: string
  totals_30d: Totals
  totals_prev_30d: Totals
  low_stock: Plant[]
  negative_stock: Plant[]
  unmatched_sales: number
  overdue_batches: Batch[]
  ready_soon_batches: Batch[]
  pending_proposals: number
  recent_sales: Sale[]
  etsy: EtsyStatus
}

export type ImportKind = 'stock' | 'sales' | 'etsy_order_items' | 'google_trends'

export type ImportRowStatus = 'ready' | 'duplicate' | 'unmatched' | 'invalid'

export type ImportPreview = {
  token: string
  kind: ImportKind
  filename: string
  columns_found: string[]
  columns_missing: string[]
  can_commit: boolean
  counts: { total: number; ready: number; duplicate: number; unmatched: number; invalid: number }
  rows: {
    line: number
    status: ImportRowStatus
    message: string | null
    summary: string
  }[]
}

export type ImportResult = {
  id: number
  kind: ImportKind | 'etsy_api'
  filename: string | null
  rows_total: number
  rows_imported: number
  rows_duplicate: number
  rows_unmatched: number
  rows_invalid: number
  created_at: string
}

export type EtsyStatus = {
  configured: boolean
  connected: boolean
  shop_id: string | null
  shop_name: string | null
  last_sync_at: string | null
  last_sync: ImportResult | null
  token_expires_at: string | null
}

export type Overview = {
  days: number
  from: string
  to: string
  revenue_cents: number
  cost_cents: number | null
  expenses_cents: number
  orders: number
  bundles: number
  by_channel: { channel: 'side' | 'etsy'; revenue_cents: number; bundles: number; orders: number }[]
  by_week: { week_start: string; revenue_cents: number; bundles: number }[]
  top_plants: { plant_id: number; name: string; bundles: number; revenue_cents: number; share_pct: number }[]
}

export type StockStatus = 'out' | 'critical' | 'low' | 'ok' | 'overstocked' | 'no_sales'

export type StockInsight = {
  days: number
  plants: {
    plant_id: number
    name: string
    stock_bundles: number
    stock_units: number
    units_sold: number
    units_per_week: number
    weeks_of_cover: number | null
    incoming_units: number
    days_out_of_stock: number
    status: StockStatus
    advice: string
  }[]
}

export type Trend = {
  term: string
  latest: number
  change_pct: number | null
  points: { period_start: string; value: number }[]
}

export type ExpansionCandidate = {
  catalog_id: number
  common_name: string
  scientific_name: string
  category: string
  difficulty: 'easy' | 'medium' | 'hard'
  growth_rate: 'slow' | 'medium' | 'fast'
  needs_co2: boolean
  propagation: string | null
  score: number
  reasons: string[]
  trend: Trend | null
  similar_to: { plant_id: number; name: string; bundles_90d: number }[]
}

export type Expansion = {
  generated_at: string
  has_trend_data: boolean
  candidates: ExpansionCandidate[]
  excluded: { catalog_id: number; common_name: string; scientific_name: string; reason: string }[]
}

export type CatalogPlant = {
  id: number
  common_name: string
  scientific_name: string
  category: string
  difficulty: string
  growth_rate: string
  needs_co2: boolean
  propagation: string | null
  federal_noxious: boolean
  restriction_note: string | null
  stocked_plant_id: number | null
}

export type Conversation = { id: number; title: string; created_at: string; message_count: number }

export type ToolCall = {
  tool: string
  input: unknown
  output_preview: string
  is_error: boolean
  duration_ms: number | null
}

export type Message = {
  id: number
  conversation_id: number
  role: 'user' | 'assistant'
  content: string
  trace: ToolCall[] | null
  error: string | null
  proposals: Proposal[]
  created_at: string
}

export type Proposal = {
  id: number
  conversation_id: number | null
  message_id: number | null
  kind: 'adjust_stock' | 'set_price' | 'set_low_stock' | 'start_propagation' | 'add_plant_note'
  payload: Record<string, unknown>
  /** What approving would do, written by the app from the payload with before and after values. */
  change: string
  summary: string
  rationale: string
  status: 'pending' | 'approved' | 'rejected' | 'failed'
  result: string | null
  created_at: string
  decided_at: string | null
}

export type Settings = {
  shop_name: string
  currency: string
  assistant_can_see_etsy_records: boolean
  assistant_model: string
}

// Request and response shapes that the contract gives inline in its endpoint tables.

export type NewPlantBody = PlantInput & { opening_units?: number }
export type AdjustStockBody = { delta_units: number; reason: MovementReason; note?: string }
export type NewListingBody = {
  plant_id: number
  title: string
  units_per_sale: number
  external_listing_id?: string
  sku?: string
  price_cents?: number
}
export type ListingPatch = Partial<NewListingBody> & { active?: boolean }
export type SalesQuery = {
  from?: string
  to?: string
  channel?: 'side' | 'etsy'
  plant_id?: number
  unmatched?: boolean
  limit?: number
  offset?: number
}
export type SalesPage = { items: Sale[]; total: number; unmatched_total: number }
export type NewSaleBody = {
  plant_id: number
  quantity: number
  units_per_bundle?: number
  unit_price_cents?: number
  sold_at?: string
  customer_id?: number
  note?: string
}
export type MatchSaleBody = { plant_id: number; units_per_bundle: number; remember: boolean }
export type MatchSaleResult = { sale: Sale; also_matched: number }
export type NewBatchBody = {
  plant_id: number
  started_on: string
  expected_ready_on?: string
  expected_units: number
  note?: string
}
export type HarvestBody = { harvested_units: number; finished_on?: string }
export type NewExpenseBody = { category: string; amount_cents: number; spent_on: string; note?: string }
export type AssistantStatus = { available: boolean; reason: string | null; model: string }
export type ConversationDetail = { conversation: Conversation; messages: Message[] }
export type MessageExchange = { user: Message; assistant: Message }

/** Who is asking, and whether they may use the app. See "Using it from a phone". */
export type Access = {
  phone_mode: boolean
  this_computer: boolean
  paired: boolean
  phone_url: string | null
  pin: string | null
  paired_devices: number
}
