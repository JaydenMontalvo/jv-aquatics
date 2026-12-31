import type {
  Batch,
  Conversation,
  Customer,
  EtsyStatus,
  Expense,
  ImportPreview,
  ImportResult,
  Listing,
  Message,
  Plant,
  Proposal,
  Sale,
  Settings,
  StockMovement,
} from '../../types'
import { ApiError } from '../errors'

// Rows as a database would hold them: derived fields are added when a row is read.
export type PlantRow = Omit<Plant, 'stock_bundles' | 'is_low'>
export type ListingRow = Omit<Listing, 'plant_name'>
export type BatchRow = Omit<Batch, 'plant_name' | 'is_overdue'>
export type SaleRow = Omit<Sale, 'plant_name' | 'customer_name' | 'units' | 'total_cents'> & {
  external_listing_id: string | null
  /** Etsy's id for one order line; importing the same line twice creates nothing. */
  external_line_id: string | null
}
export type MessageRow = Omit<Message, 'proposals'>
export type ConversationRow = Omit<Conversation, 'message_count'>
export type TrendSeries = { term: string; points: { period_start: string; value: number }[] }
export type PendingImport = {
  preview: ImportPreview
  expires_at: number
  commit: () => { imported: number; unmatched: number }
}

export type Db = {
  /** Fixed "now" for seeding; later writes use the real clock. */
  today: string
  clock: () => Date
  lastId: number
  plants: PlantRow[]
  movements: StockMovement[]
  listings: ListingRow[]
  sales: SaleRow[]
  customers: Customer[]
  batches: BatchRow[]
  expenses: Expense[]
  imports: ImportResult[]
  pendingImports: Map<string, PendingImport>
  trends: TrendSeries[]
  conversations: ConversationRow[]
  messages: MessageRow[]
  proposals: Proposal[]
  settings: Settings
  etsy: EtsyStatus
  assistant: { available: boolean; reason: string | null }
  /** Phone pairing, as the real server keeps it. */
  access: {
    phoneMode: boolean
    thisComputer: boolean
    paired: boolean
    pin: string
    wrongPins: number
    lockedUntil: number
    pairedDevices: number
  }
}

export function nextId(db: Db): number {
  db.lastId += 1
  return db.lastId
}

export function nowIso(db: Db): string {
  return db.clock().toISOString()
}

export function notFound(what: string): ApiError {
  return new ApiError(`That ${what} could not be found.`, 404)
}

export function invalid(message: string): ApiError {
  return new ApiError(message, 400)
}

export function findPlant(db: Db, id: number): PlantRow {
  const plant = db.plants.find((row) => row.id === id)
  if (!plant) throw notFound('plant')
  return plant
}

export function toPlant(row: PlantRow): Plant {
  const stock_bundles = Math.floor(row.stock_units / row.bundle_size)
  return { ...row, stock_bundles, is_low: row.active && stock_bundles <= row.low_stock_bundles }
}

export function toSale(db: Db, row: SaleRow): Sale {
  const { external_listing_id: _listing, external_line_id: _line, ...sale } = row
  return {
    ...sale,
    plant_name: db.plants.find((plant) => plant.id === row.plant_id)?.name ?? null,
    customer_name: db.customers.find((customer) => customer.id === row.customer_id)?.name ?? null,
    units: row.quantity * row.units_per_bundle,
    total_cents: row.quantity * row.unit_price_cents,
  }
}

export function toListing(db: Db, row: ListingRow): Listing {
  return { ...row, plant_name: findPlant(db, row.plant_id).name }
}

export function toBatch(db: Db, row: BatchRow): Batch {
  return {
    ...row,
    plant_name: findPlant(db, row.plant_id).name,
    is_overdue: row.status === 'growing' && row.expected_ready_on !== null && row.expected_ready_on < db.today,
  }
}

export function toMessage(db: Db, row: MessageRow): Message {
  return { ...row, proposals: db.proposals.filter((proposal) => proposal.message_id === row.id) }
}

/** Changes a plant's stock and records why, the only way stock ever changes. */
export function moveStock(
  db: Db,
  plantId: number,
  deltaUnits: number,
  reason: StockMovement['reason'],
  details: { ref_type?: string; ref_id?: number; note?: string | null; created_at?: string } = {},
): void {
  const plant = findPlant(db, plantId)
  const created_at = details.created_at ?? nowIso(db)
  plant.stock_units += deltaUnits
  plant.updated_at = created_at
  db.movements.push({
    id: nextId(db),
    plant_id: plantId,
    delta_units: deltaUnits,
    reason,
    ref_type: details.ref_type ?? null,
    ref_id: details.ref_id ?? null,
    note: details.note ?? null,
    created_at,
  })
}
