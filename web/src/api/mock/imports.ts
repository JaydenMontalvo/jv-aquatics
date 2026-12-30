import { dateOfTimestamp, formatDate, isValidDateString, parseDate } from '../../lib/dates'
import { CATEGORIES } from '../../lib/labels'
import { formatMoney, parseMoney } from '../../lib/money'
import { formatBundles, formatUnits } from '../../lib/units'
import type { ImportKind, ImportPreview, ImportResult, ImportRowStatus, Plant } from '../../types'
import type { Db, ListingRow, PlantRow, SaleRow } from './db'
import { invalid, moveStock, nextId, nowIso } from './db'

const PREVIEW_LIFETIME_MS = 30 * 60_000
const PREVIEW_ROW_LIMIT = 200

export const TEMPLATES: Partial<Record<ImportKind, string>> = {
  stock: [
    'name,stock_units,scientific_name,category,unit_name,bundle_size,low_stock_bundles,price,cost,notes',
    'Rotala rotundifolia,85,Rotala rotundifolia,stem,stem,5,6,6.50,0.90,Back left tank',
    'Java fern,14,Microsorum pteropus,rhizome,plant,1,4,8.00,2.20,',
  ].join('\n'),
  sales: [
    'date,plant,quantity,price,units_per_bundle,channel,customer,note',
    '2026-03-14,Rotala rotundifolia,2,6.50,5,side,Riverside Aquarium Club,Club meeting',
    '2026-03-15,Java fern,1,8.00,1,side,,',
  ].join('\n'),
}

/** Splits CSV text into rows of cells, handling quoted cells and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const source = text.replace(/^\uFEFF/, '')
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === ',') {
      row.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += char
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

type Parsed = {
  line: number
  status: ImportRowStatus
  message: string | null
  summary: string
  /** Writes the row. Only rows that are ready or unmatched are applied. */
  apply?: () => void
}

type Table = { columns: string[]; records: { line: number; get: (column: string) => string }[] }

function readTable(text: string, headerAt = 0): Table {
  const rows = parseCsv(text)
  const columns = (rows[headerAt] ?? []).map((column) => column.trim())
  const lookup = new Map(columns.map((column, index) => [column.toLowerCase(), index]))
  const records = rows
    .slice(headerAt + 1)
    .map((cells, index) => ({
      line: headerAt + index + 2,
      cells,
      get: (column: string) => (cells[lookup.get(column.toLowerCase()) ?? -1] ?? '').trim(),
    }))
    .filter((record) => record.cells.some((cell) => cell.trim() !== ''))
  return { columns, records }
}

function wholeNumber(text: string): number | null {
  return /^-?\d+$/.test(text) ? Number(text) : null
}

function bad(line: number, summary: string, message: string): Parsed {
  return { line, status: 'invalid', message, summary }
}

function plantByName(db: Db, name: string): PlantRow | undefined {
  return db.plants.find((plant) => plant.name.toLowerCase() === name.toLowerCase())
}

function stockRows(db: Db, table: Table): Parsed[] {
  return table.records.map(({ line, get }) => {
    const name = get('name')
    const units = wholeNumber(get('stock_units'))
    if (name === '') return bad(line, 'Row with no plant name', 'The name is missing.')
    if (units === null || units < 0) return bad(line, name, 'The stock count must be a whole number, zero or more.')
    const bundleSize = get('bundle_size') === '' ? 1 : wholeNumber(get('bundle_size'))
    if (bundleSize === null || bundleSize < 1)
      return bad(line, name, 'The bundle size must be a whole number, one or more.')
    const price = get('price') === '' ? null : parseMoney(get('price'))
    const cost = get('cost') === '' ? null : parseMoney(get('cost'))
    if ((get('price') !== '' && price === null) || (get('cost') !== '' && cost === null)) {
      return bad(line, name, 'The price or cost is not an amount like 4.50.')
    }
    const unit = get('unit_name') || 'stem'
    const existing = plantByName(db, name)

    if (existing) {
      const difference = units - existing.stock_units
      if (difference === 0) {
        return {
          line,
          status: 'duplicate',
          message: 'The count already matches.',
          summary: `${name}: already ${formatUnits(units, existing.unit_name)}`,
        }
      }
      return {
        line,
        status: 'ready',
        message: null,
        summary: `Set ${name} to ${formatUnits(units, existing.unit_name)} (now ${formatUnits(existing.stock_units, existing.unit_name)})`,
        apply: () => moveStock(db, existing.id, units - existing.stock_units, 'import', { note: 'Stock file' }),
      }
    }

    const category = (CATEGORIES as string[]).includes(get('category'))
      ? (get('category') as Plant['category'])
      : 'other'
    return {
      line,
      status: 'ready',
      message: null,
      summary: `Add ${name} with ${formatUnits(units, unit)}`,
      apply: () => {
        const at = nowIso(db)
        const id = nextId(db)
        db.plants.push({
          id,
          name,
          scientific_name: get('scientific_name') || null,
          category,
          unit_name: unit,
          bundle_size: bundleSize,
          stock_units: 0,
          low_stock_bundles: wholeNumber(get('low_stock_bundles')) ?? 2,
          price_cents: price,
          cost_cents: cost,
          catalog_id: null,
          active: true,
          notes: get('notes') || null,
          created_at: at,
          updated_at: at,
        })
        if (units > 0) moveStock(db, id, units, 'import', { note: 'Stock file' })
      },
    }
  })
}

function baseSale(
  db: Db,
): Omit<SaleRow, 'channel' | 'source' | 'quantity' | 'units_per_bundle' | 'unit_price_cents' | 'sold_at' | 'plant_id'> {
  return {
    id: nextId(db),
    customer_id: null,
    external_order_id: null,
    external_listing_id: null,
    external_line_id: null,
    listing_title: null,
    sku: null,
    note: null,
    stock_applied: false,
  }
}

/** Imported sales always count against stock: the shop did sell them. */
function recordSale(db: Db, sale: SaleRow): void {
  db.sales.push(sale)
  if (sale.plant_id !== null) {
    moveStock(db, sale.plant_id, -sale.quantity * sale.units_per_bundle, 'sale', {
      ref_type: 'sale',
      ref_id: sale.id,
      created_at: sale.sold_at,
    })
    sale.stock_applied = true
  }
}

function salesRows(db: Db, table: Table): Parsed[] {
  const currency = db.settings.currency
  return table.records.map(({ line, get }) => {
    const date = get('date')
    const name = get('plant')
    const quantity = wholeNumber(get('quantity'))
    const price = parseMoney(get('price'))
    const label = `${name || 'Unknown plant'} on ${isValidDateString(date) ? formatDate(date) : date || 'no date'}`
    if (!isValidDateString(date)) return bad(line, label, 'The date must look like 2026-03-14.')
    if (name === '') return bad(line, label, 'The plant name is missing.')
    if (quantity === null || quantity < 1)
      return bad(line, label, 'The quantity must be a whole number of bundles, one or more.')
    if (price === null) return bad(line, label, 'The price is not an amount like 4.50.')
    const channel = get('channel').toLowerCase() === 'etsy' ? 'etsy' : 'side'
    const plant = plantByName(db, name)
    const perBundle = wholeNumber(get('units_per_bundle')) ?? plant?.bundle_size ?? 1
    const sold_at = parseDate(date).toISOString()
    const summary = `${formatBundles(quantity)} of ${name} at ${formatMoney(price, currency)} on ${formatDate(date)}`

    const repeat = db.sales.some(
      (sale) =>
        sale.source === 'import' &&
        dateOfTimestamp(sale.sold_at) === date &&
        sale.quantity === quantity &&
        sale.unit_price_cents === price &&
        (sale.plant_id === plant?.id || sale.listing_title === name),
    )
    if (repeat) return { line, status: 'duplicate', message: 'This sale was imported before.', summary }

    const apply = () => {
      const customerName = get('customer')
      let customer = db.customers.find((item) => item.name.toLowerCase() === customerName.toLowerCase())
      if (!customer && customerName !== '') {
        customer = { id: nextId(db), name: customerName, contact: null, notes: null, created_at: nowIso(db) }
        db.customers.push(customer)
      }
      recordSale(db, {
        ...baseSale(db),
        plant_id: plant?.id ?? null,
        channel,
        source: 'import',
        quantity,
        units_per_bundle: perBundle,
        unit_price_cents: price,
        sold_at,
        customer_id: customer?.id ?? null,
        listing_title: plant ? null : name,
        note: get('note') || null,
      })
    }
    if (!plant) {
      return {
        line,
        status: 'unmatched',
        message: `There is no plant called "${name}" yet. It will wait to be matched.`,
        summary,
        apply,
      }
    }
    return { line, status: 'ready', message: null, summary, apply }
  })
}

/** Etsy writes sale dates as MM/DD/YY. */
function etsyDate(text: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(text)
  if (!match) return isValidDateString(text) ? text : null
  const year = (match[3] ?? '').length === 2 ? `20${match[3]}` : match[3]
  const date = `${year}-${(match[1] ?? '').padStart(2, '0')}-${(match[2] ?? '').padStart(2, '0')}`
  return isValidDateString(date) ? date : null
}

/** Listings are matched by Etsy listing number, then SKU, then exact title. */
export function findListing(
  db: Db,
  sale: { external_listing_id: string | null; sku: string | null; title: string | null },
): ListingRow | undefined {
  const active = db.listings.filter((listing) => listing.active)
  return (
    active.find(
      (listing) => sale.external_listing_id !== null && listing.external_listing_id === sale.external_listing_id,
    ) ??
    active.find((listing) => sale.sku !== null && sale.sku !== '' && listing.sku === sale.sku) ??
    active.find((listing) => sale.title !== null && listing.title === sale.title)
  )
}

function etsyRows(db: Db, table: Table): Parsed[] {
  const currency = db.settings.currency
  const seen = new Set<string>()
  return table.records.map(({ line, get }) => {
    const title = get('Item Name')
    const date = etsyDate(get('Sale Date'))
    const quantity = wholeNumber(get('Quantity'))
    const price = parseMoney(get('Price'))
    const lineId = get('Transaction ID')
    if (date === null) return bad(line, title || 'Row with no item', 'The sale date could not be read.')
    if (title === '' || quantity === null || quantity < 1 || price === null) {
      return bad(line, title || 'Row with no item', 'The item name, quantity or price is missing.')
    }
    const summary = `${quantity} x ${title} at ${formatMoney(price, currency)} on ${formatDate(date)}`
    if (lineId !== '' && (seen.has(lineId) || db.sales.some((sale) => sale.external_line_id === lineId))) {
      return { line, status: 'duplicate', message: 'This order line was imported before.', summary }
    }
    seen.add(lineId)

    const reference = { external_listing_id: get('Listing ID') || null, sku: get('SKU') || null, title }
    const listing = findListing(db, reference)
    const apply = () =>
      recordSale(db, {
        ...baseSale(db),
        plant_id: listing?.plant_id ?? null,
        channel: 'etsy',
        source: 'etsy_csv',
        quantity,
        units_per_bundle: listing?.units_per_sale ?? 1,
        unit_price_cents: price,
        sold_at: parseDate(date).toISOString(),
        external_order_id: get('Order ID') || null,
        external_listing_id: reference.external_listing_id,
        external_line_id: lineId || null,
        listing_title: title,
        sku: reference.sku,
      })
    if (!listing) {
      return {
        line,
        status: 'unmatched',
        message: 'No plant is linked to this Etsy listing yet. It will wait to be matched.',
        summary,
        apply,
      }
    }
    return { line, status: 'ready', message: null, summary, apply }
  })
}

/** A Trends export has a few lines of preamble before the real header row. */
function trendsHeaderIndex(text: string): number {
  return parseCsv(text).findIndex((row) => /^(week|month|day|time)$/i.test((row[0] ?? '').trim()) && row.length > 1)
}

function trendsRows(db: Db, table: Table): Parsed[] {
  return table.columns.slice(1).map((column, index) => {
    const term = (column.split(':')[0] ?? column).trim().toLowerCase()
    const points = table.records
      .map(({ get }) => ({ period_start: get(table.columns[0] ?? ''), value: Number(get(column).replace('<1', '0')) }))
      .filter((point) => isValidDateString(point.period_start) && Number.isFinite(point.value))
    if (term === '' || points.length === 0)
      return bad(index + 1, column, 'No readings could be found for this search term.')
    return {
      line: index + 1,
      status: 'ready' as const,
      message: null,
      summary: `Search interest for "${term}": ${points.length} readings from ${formatDate(points[0]?.period_start ?? '')}`,
      apply: () => {
        db.trends = db.trends.filter((series) => series.term !== term)
        db.trends.push({ term, points })
      },
    }
  })
}

const REQUIRED: Record<ImportKind, string[]> = {
  stock: ['name', 'stock_units'],
  sales: ['date', 'plant', 'quantity', 'price'],
  etsy_order_items: ['Sale Date', 'Item Name', 'Quantity', 'Price', 'Transaction ID'],
  google_trends: [],
}

export function previewImport(db: Db, kind: ImportKind, filename: string, text: string): ImportPreview {
  const headerAt = kind === 'google_trends' ? trendsHeaderIndex(text) : 0
  const table = headerAt === -1 ? { columns: [], records: [] } : readTable(text, headerAt)
  const have = new Set(table.columns.map((column) => column.toLowerCase()))
  const columns_missing =
    kind === 'google_trends' && headerAt === -1
      ? ['Week']
      : REQUIRED[kind].filter((column) => !have.has(column.toLowerCase()))

  let rows: Parsed[] = []
  if (columns_missing.length === 0) {
    if (kind === 'stock') rows = stockRows(db, table)
    else if (kind === 'sales') rows = salesRows(db, table)
    else if (kind === 'etsy_order_items') rows = etsyRows(db, table)
    else rows = trendsRows(db, table)
  }

  const count = (status: ImportRowStatus) => rows.filter((row) => row.status === status).length
  const counts = {
    total: rows.length,
    ready: count('ready'),
    duplicate: count('duplicate'),
    unmatched: count('unmatched'),
    invalid: count('invalid'),
  }
  const preview: ImportPreview = {
    token: `preview-${nextId(db)}`,
    kind,
    filename,
    columns_found: table.columns,
    columns_missing,
    can_commit: columns_missing.length === 0 && counts.ready + counts.unmatched > 0,
    counts,
    rows: rows
      .slice(0, PREVIEW_ROW_LIMIT)
      .map(({ line, status, message, summary }) => ({ line, status, message, summary })),
  }
  db.pendingImports.set(preview.token, {
    preview,
    expires_at: db.clock().getTime() + PREVIEW_LIFETIME_MS,
    commit: () => {
      for (const row of rows) row.apply?.()
      return { imported: counts.ready + counts.unmatched, unmatched: counts.unmatched }
    },
  })
  return preview
}

export function commitImport(db: Db, token: string): ImportResult {
  const pending = db.pendingImports.get(token)
  if (!pending || pending.expires_at < db.clock().getTime() || !pending.preview.can_commit) {
    throw invalid('This preview has expired. Choose the file again.')
  }
  db.pendingImports.delete(token)
  const { imported, unmatched } = pending.commit()
  const { counts, kind, filename } = pending.preview
  const result: ImportResult = {
    id: nextId(db),
    kind,
    filename,
    rows_total: counts.total,
    rows_imported: imported,
    rows_duplicate: counts.duplicate,
    rows_unmatched: unmatched,
    rows_invalid: counts.invalid,
    created_at: nowIso(db),
  }
  db.imports.push(result)
  return result
}
