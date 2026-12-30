// The plain-English wording for values the API sends as codes.

import type {
  ImportKind,
  ImportResult,
  MovementReason,
  Plant,
  Proposal,
  Sale,
  StockMovement,
  StockStatus,
} from '../types'

export const CATEGORY_LABELS: Record<Plant['category'], string> = {
  stem: 'Stem plant',
  rosette: 'Rosette',
  rhizome: 'Rhizome',
  carpet: 'Carpeting',
  moss: 'Moss',
  floating: 'Floating',
  bulb: 'Bulb',
  other: 'Other',
}

export const CATEGORIES = Object.keys(CATEGORY_LABELS) as Plant['category'][]

export function categoryLabel(category: string): string {
  return (CATEGORY_LABELS as Record<string, string>)[category] ?? sentenceCase(category)
}

/** The reasons the owner can pick when adjusting stock, in the order they are offered. */
export const ADJUST_REASONS: { value: MovementReason; label: string; direction: 'add' | 'remove' | 'either' }[] = [
  { value: 'count_correction', label: 'Counted the tank', direction: 'either' },
  { value: 'loss', label: 'Lost or died', direction: 'remove' },
  { value: 'purchase', label: 'Bought in', direction: 'add' },
  { value: 'propagation', label: 'Propagated', direction: 'add' },
  { value: 'opening', label: 'Opening stock', direction: 'add' },
]

const MOVEMENT_LABELS: Record<StockMovement['reason'], string> = {
  opening: 'Opening stock',
  propagation: 'Propagated',
  purchase: 'Bought in',
  loss: 'Lost or died',
  count_correction: 'Counted the tank',
  sale: 'Sold',
  sale_reversal: 'Sale removed',
  import: 'Set by an import',
}

export function movementLabel(reason: StockMovement['reason']): string {
  return MOVEMENT_LABELS[reason]
}

export function channelLabel(channel: Sale['channel']): string {
  return channel === 'etsy' ? 'Etsy' : 'In person'
}

export const IMPORT_KIND_LABELS: Record<ImportKind | 'etsy_api', string> = {
  stock: 'Current stock',
  sales: 'Past sales',
  etsy_order_items: 'Etsy order file',
  google_trends: 'Google Trends file',
  etsy_api: 'Etsy sync',
}

export function importKindLabel(kind: ImportResult['kind']): string {
  return IMPORT_KIND_LABELS[kind]
}

export const STOCK_STATUS_WORDS: Record<StockStatus, string> = {
  out: 'Out of stock',
  critical: 'Nearly out',
  low: 'Running low',
  ok: 'OK',
  overstocked: 'More than needed',
  no_sales: 'Not selling',
}

export const PROPOSAL_KIND_LABELS: Record<Proposal['kind'], string> = {
  adjust_stock: 'Change a stock count',
  set_price: 'Change a price',
  set_low_stock: 'Change a running-low level',
  start_propagation: 'Start a propagation batch',
  add_plant_note: 'Add a note to a plant',
}

const TOOL_LABELS: Record<string, string> = {
  stock_report: 'Looked at current stock',
  sales_summary: 'Added up recent sales',
  top_plants: 'Ranked plants by sales',
  propagation_batches: 'Checked propagation batches',
  expansion_candidates: 'Scored plants to grow next',
  plant_lookup: 'Looked up a plant',
  expense_summary: 'Added up expenses',
  file_proposal: 'Wrote a suggestion for you to approve',
}

/** "stock_report" becomes "Looked at current stock"; unknown tools become "Stock report". */
export function toolLabel(tool: string): string {
  return TOOL_LABELS[tool] ?? sentenceCase(tool)
}

/** "units_per_week" becomes "Units per week". */
export function sentenceCase(code: string): string {
  const words = code.replace(/[_-]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
