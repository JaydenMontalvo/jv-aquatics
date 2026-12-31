import { addDays, parseDate } from '../../lib/dates'
import { pluralize } from '../../lib/units'
import type { Plant } from '../../types'
import { fileProposals, composeReply } from './assistant'
import { CATALOG } from './catalog'
import type { Db, PlantRow } from './db'
import { moveStock, nextId } from './db'
import { createRng } from './rng'
import type { Rng } from './rng'

export type Scenario = 'default' | 'empty'

/** The PIN the fixture server accepts when it is started unpaired. */
export const FIXTURE_PIN = '246810'

const SEED = 20260412
const HISTORY_DAYS = 150

type PlantSeed = {
  name: string
  unit: string
  bundle: number
  /** Units on hand today. The opening stock is worked backwards from this. */
  stock: number
  low: number
  price: number
  cost: number
  /** Relative chance of appearing in an order. */
  demand: number
  /** Days since the last sale, for plants that have been sitting at zero. */
  quietDays?: number
  active?: boolean
}

const PLANTS: PlantSeed[] = [
  { name: 'Rotala rotundifolia', unit: 'stem', bundle: 5, stock: 85, low: 6, price: 650, cost: 90, demand: 10 },
  { name: 'Ludwigia repens', unit: 'stem', bundle: 5, stock: 42, low: 5, price: 600, cost: 90, demand: 7 },
  { name: 'Bacopa caroliniana', unit: 'stem', bundle: 5, stock: 18, low: 4, price: 550, cost: 80, demand: 5 },
  { name: 'Hornwort', unit: 'stem', bundle: 5, stock: 120, low: 6, price: 500, cost: 40, demand: 6 },
  { name: 'Water wisteria', unit: 'stem', bundle: 5, stock: 10, low: 4, price: 600, cost: 80, demand: 5 },
  { name: 'Pearl weed', unit: 'stem', bundle: 10, stock: -5, low: 3, price: 700, cost: 100, demand: 4 },
  { name: 'Java fern', unit: 'plant', bundle: 1, stock: 14, low: 4, price: 800, cost: 220, demand: 6 },
  { name: 'Anubias nana petite', unit: 'pot', bundle: 1, stock: 3, low: 3, price: 1200, cost: 380, demand: 5 },
  { name: 'Cryptocoryne wendtii', unit: 'pot', bundle: 1, stock: 11, low: 3, price: 900, cost: 260, demand: 4 },
  { name: 'Dwarf sagittaria', unit: 'plant', bundle: 10, stock: 140, low: 4, price: 750, cost: 110, demand: 6 },
  { name: 'Italian val', unit: 'plant', bundle: 5, stock: 0, low: 3, price: 650, cost: 100, demand: 5, quietDays: 6 },
  { name: 'Java moss', unit: 'portion', bundle: 1, stock: 4, low: 4, price: 700, cost: 120, demand: 8 },
  { name: 'Christmas moss', unit: 'portion', bundle: 1, stock: 2, low: 2, price: 950, cost: 200, demand: 3 },
  { name: 'Monte Carlo', unit: 'pot', bundle: 1, stock: 7, low: 2, price: 1100, cost: 320, demand: 4 },
  { name: 'Dwarf hairgrass', unit: 'pot', bundle: 1, stock: 16, low: 3, price: 1000, cost: 300, demand: 2 },
  { name: 'Amazon frogbit', unit: 'plant', bundle: 10, stock: 90, low: 4, price: 600, cost: 60, demand: 7 },
  { name: 'Red root floater', unit: 'plant', bundle: 20, stock: 160, low: 3, price: 850, cost: 90, demand: 9 },
  {
    name: 'Dwarf water lily',
    unit: 'bulb',
    bundle: 1,
    stock: 6,
    low: 2,
    price: 1400,
    cost: 450,
    demand: 0,
    quietDays: 70,
  },
  {
    name: 'Brazilian pennywort',
    unit: 'stem',
    bundle: 5,
    stock: 0,
    low: 3,
    price: 550,
    cost: 80,
    demand: 0,
    active: false,
  },
]

/** Etsy lines whose listing the shop has not matched to a plant yet. */
const UNMATCHED = [
  {
    title: 'Red Root Floaters 40+ Live Floating Plants Double Portion',
    listing: '1502398871',
    sku: 'RRF-40',
    price: 1500,
    lines: 3,
  },
  {
    title: 'Java Moss Golf Ball Portion Live Aquarium Moss',
    listing: '1488120034',
    sku: 'JM-GB',
    price: 800,
    lines: 2,
  },
  {
    title: 'Rotala Rotundifolia 10 Stems Fresh Trimmed Bunch',
    listing: '1519927345',
    sku: null,
    price: 1150,
    lines: 2,
  },
]

const CUSTOMERS = [
  { name: 'Riverside Aquarium Club', contact: 'Monthly meeting, first Saturday' },
  { name: 'Fin and Leaf Pet Shop', contact: 'Asks for Dana at the counter' },
  { name: 'Marco T.', contact: 'Local pickup' },
  { name: 'Priya S.', contact: null },
]

const EXPENSES: [daysAgo: number, category: string, cents: number, note: string | null][] = [
  [3, 'Shipping supplies', 3840, 'Insulated mailers and heat packs'],
  [9, 'Etsy fees', 4215, 'Listing and transaction fees'],
  [14, 'Fertiliser', 1899, 'All-in-one liquid, 500 ml'],
  [22, 'Electricity', 3100, 'Lights and heaters, estimated share'],
  [27, 'Shipping supplies', 2650, 'Poly bags and labels'],
  [38, 'Etsy fees', 3890, 'Listing and transaction fees'],
  [45, 'Equipment', 6499, 'Replacement LED bar for tank 3'],
  [52, 'Electricity', 3100, 'Lights and heaters, estimated share'],
  [61, 'Plants bought in', 4500, 'Anubias mother plants'],
  [70, 'Etsy fees', 3340, 'Listing and transaction fees'],
  [83, 'Shipping supplies', 2990, 'Insulated mailers'],
  [96, 'Fertiliser', 1250, 'Root tabs'],
  [110, 'Equipment', 2875, 'CO2 refill and tubing'],
  [124, 'Etsy fees', 2760, 'Listing and transaction fees'],
]

function emptyDb(today: string, clock: () => Date): Db {
  return {
    today,
    clock,
    lastId: 0,
    plants: [],
    movements: [],
    listings: [],
    sales: [],
    customers: [],
    batches: [],
    expenses: [],
    imports: [],
    pendingImports: new Map(),
    trends: [],
    conversations: [],
    messages: [],
    proposals: [],
    settings: {
      shop_name: 'JV Aquatics',
      currency: 'USD',
      assistant_can_see_etsy_records: false,
      assistant_model: 'sonnet',
    },
    etsy: {
      configured: true,
      connected: false,
      shop_id: null,
      shop_name: null,
      last_sync_at: null,
      last_sync: null,
      token_expires_at: null,
    },
    assistant: { available: true, reason: null },
    access: {
      phoneMode: true,
      thisComputer: true,
      paired: true,
      pin: FIXTURE_PIN,
      wrongPins: 0,
      lockedUntil: 0,
      pairedDevices: 1,
    },
  }
}

/** A timestamp on `day` at a shop-hours time, never later than the seeding moment. */
function stamp(day: string, rng: Rng, latest: Date): string {
  const date = parseDate(day)
  date.setHours(rng.int(8, 20), rng.int(0, 59), 0, 0)
  if (date > latest) return new Date(latest.getTime() - rng.int(5, 90) * 60_000).toISOString()
  return date.toISOString()
}

function sku(name: string, bundle: number): string {
  const letters = name
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase())
    .join('')
  return `${letters}-${bundle}`
}

function seedPlants(db: Db, openedAt: string): Map<number, PlantSeed> {
  const seeds = new Map<number, PlantSeed>()
  for (const seed of PLANTS) {
    const entry = CATALOG.find((item) => item.common_name === seed.name)
    const row: PlantRow = {
      id: nextId(db),
      name: seed.name,
      scientific_name: entry?.scientific_name ?? null,
      category: (entry?.category ?? 'other') as Plant['category'],
      unit_name: seed.unit,
      bundle_size: seed.bundle,
      stock_units: 0,
      low_stock_bundles: seed.low,
      price_cents: seed.price,
      cost_cents: seed.cost,
      catalog_id: entry?.id ?? null,
      active: seed.active ?? true,
      notes: null,
      created_at: openedAt,
      updated_at: openedAt,
    }
    db.plants.push(row)
    seeds.set(row.id, seed)
    if (row.active) {
      const size = seed.bundle > 1 ? ` ${seed.bundle} ${pluralize(seed.unit, seed.bundle)}` : ''
      db.listings.push({
        id: nextId(db),
        plant_id: row.id,
        channel: 'etsy',
        external_listing_id: String(1400000000 + row.id * 7919),
        sku: sku(seed.name, seed.bundle),
        title: `${seed.name}${size} Live Aquarium Plant`,
        units_per_sale: seed.bundle,
        price_cents: Math.round((seed.price * 1.15) / 5) * 5,
        active: true,
        created_at: openedAt,
      })
    }
  }
  return seeds
}

function seedSales(db: Db, seeds: Map<number, PlantSeed>, rng: Rng, now: Date): void {
  let orderNumber = 3712004410
  let lineNumber = 4480012200
  for (let daysAgo = HISTORY_DAYS; daysAgo >= 0; daysAgo -= 1) {
    const day = addDays(db.today, -daysAgo)
    // Trade picks up gently towards today so the two 30-day windows differ.
    const busy = 0.9 + ((HISTORY_DAYS - daysAgo) / HISTORY_DAYS) * 0.9
    const orders = Math.floor(rng.next() * busy * 3.3)
    for (let order = 0; order < orders; order += 1) {
      const etsy = rng.chance(0.62)
      const sold_at = stamp(day, rng, now)
      orderNumber += rng.int(3, 900)
      const customer = !etsy && rng.chance(0.45) ? rng.pick(db.customers) : null
      const lines = rng.chance(0.3) ? 2 : 1
      const available = db.plants.filter((plant) => {
        const seed = seeds.get(plant.id)
        return plant.active && seed !== undefined && seed.demand > 0 && daysAgo >= (seed.quietDays ?? 0)
      })
      const chosen = new Set<number>()
      for (let line = 0; line < lines; line += 1) {
        const plant = rng.weighted(available, (item) => seeds.get(item.id)?.demand ?? 0)
        if (chosen.has(plant.id)) continue
        chosen.add(plant.id)
        const listing = db.listings.find((item) => item.plant_id === plant.id)
        const quantity = rng.weighted([1, 2, 3, 4], (count) => [10, 6, 2, 1][count - 1] ?? 1)
        const id = nextId(db)
        lineNumber += rng.int(2, 400)
        db.sales.push({
          id,
          plant_id: plant.id,
          channel: etsy ? 'etsy' : 'side',
          source: etsy ? 'etsy_csv' : 'manual',
          quantity,
          units_per_bundle: plant.bundle_size,
          unit_price_cents: etsy ? (listing?.price_cents ?? plant.price_cents ?? 0) : (plant.price_cents ?? 0),
          sold_at,
          customer_id: customer?.id ?? null,
          external_order_id: etsy ? String(orderNumber) : null,
          external_listing_id: etsy ? (listing?.external_listing_id ?? null) : null,
          external_line_id: etsy ? String(lineNumber) : null,
          listing_title: etsy ? (listing?.title ?? null) : null,
          sku: etsy ? (listing?.sku ?? null) : null,
          note: null,
          stock_applied: true,
        })
        moveStock(db, plant.id, -quantity * plant.bundle_size, 'sale', {
          ref_type: 'sale',
          ref_id: id,
          created_at: sold_at,
        })
      }
    }
  }

  for (const [index, item] of UNMATCHED.entries()) {
    for (let line = 0; line < item.lines; line += 1) {
      orderNumber += rng.int(3, 900)
      lineNumber += rng.int(2, 400)
      db.sales.push({
        id: nextId(db),
        plant_id: null,
        channel: 'etsy',
        source: 'etsy_csv',
        quantity: line === 0 ? 2 : 1,
        units_per_bundle: 1,
        unit_price_cents: item.price,
        sold_at: stamp(addDays(db.today, -(1 + index * 2 + line * 3)), rng, now),
        customer_id: null,
        external_order_id: String(orderNumber),
        external_listing_id: item.listing,
        external_line_id: String(lineNumber),
        listing_title: item.title,
        sku: item.sku,
        note: null,
        stock_applied: false,
      })
    }
  }
}

function seedBatches(db: Db, rng: Rng, now: Date): void {
  const plantId = (name: string) => db.plants.find((plant) => plant.name === name)?.id ?? 0
  const growing: [string, number, number, number, string | null][] = [
    ['Italian val', -30, 4, 40, 'Runners in the back tub'],
    ['Bacopa caroliniana', -21, 9, 30, null],
    ['Anubias nana petite', -60, 20, 8, 'Split from the two mother plants'],
    ['Christmas moss', -50, -3, 6, 'On mesh in the shrimp tank'],
    ['Pearl weed', -10, 18, 60, null],
  ]
  for (const [name, started, ready, units, note] of growing) {
    db.batches.push({
      id: nextId(db),
      plant_id: plantId(name),
      started_on: addDays(db.today, started),
      expected_ready_on: addDays(db.today, ready),
      expected_units: units,
      status: 'growing',
      harvested_units: null,
      finished_on: null,
      note,
    })
  }
  const harvested: [string, number, number, number, number][] = [
    ['Rotala rotundifolia', -70, -42, 50, 55],
    ['Red root floater', -55, -34, 120, 140],
    ['Java moss', -90, -50, 10, 8],
    ['Amazon frogbit', -40, -20, 60, 70],
  ]
  for (const [name, started, finished, expected, got] of harvested) {
    const id = nextId(db)
    const finished_on = addDays(db.today, finished)
    db.batches.push({
      id,
      plant_id: plantId(name),
      started_on: addDays(db.today, started),
      expected_ready_on: addDays(db.today, finished - 2),
      expected_units: expected,
      status: 'harvested',
      harvested_units: got,
      finished_on,
      note: null,
    })
    moveStock(db, plantId(name), got, 'propagation', {
      ref_type: 'batch',
      ref_id: id,
      created_at: stamp(finished_on, rng, now),
    })
  }
  db.batches.push({
    id: nextId(db),
    plant_id: plantId('Monte Carlo'),
    started_on: addDays(db.today, -80),
    expected_ready_on: addDays(db.today, -50),
    expected_units: 6,
    status: 'failed',
    harvested_units: null,
    finished_on: addDays(db.today, -45),
    note: 'Algae took over the tray',
  })
  moveStock(db, plantId('Hornwort'), -15, 'loss', {
    note: 'Shed needles after the heater failed',
    created_at: stamp(addDays(db.today, -37), rng, now),
  })
  moveStock(db, plantId('Java fern'), 2, 'count_correction', {
    note: 'Found two more behind the driftwood',
    created_at: stamp(addDays(db.today, -12), rng, now),
  })
}

/** Works the opening stock backwards so each plant ends on its intended count. */
function setOpeningStock(db: Db, seeds: Map<number, PlantSeed>, openedAt: string): void {
  for (const plant of db.plants) {
    const target = seeds.get(plant.id)?.stock ?? 0
    const opening = Math.max(0, target - plant.stock_units)
    if (opening > 0)
      moveStock(db, plant.id, opening, 'opening', { created_at: openedAt, note: 'Imported from the old records' })
  }
}

function seedTrends(db: Db, rng: Rng): void {
  const series: [term: string, start: number, slope: number][] = [
    ['bucephalandra kedagang', 38, 0.55],
    ['ludwigia super red', 44, 0.35],
    ['pogostemon octopus', 30, 0.2],
    ['staurogyne repens', 52, -0.25],
    ['tiger lotus', 47, 0.05],
    ['guppy grass', 41, 0.3],
    ['weeping moss', 28, 0.42],
    ['amazon sword', 70, -0.1],
  ]
  for (const [term, start, slope] of series) {
    db.trends.push({
      term,
      points: Array.from({ length: 52 }, (_, week) => ({
        period_start: addDays(db.today, -(51 - week) * 7),
        value: Math.max(0, Math.min(100, Math.round(start + slope * week + (rng.next() - 0.5) * 12))),
      })),
    })
  }
}

function seedImports(db: Db, openedAt: string, now: Date): void {
  const month = (daysAgo: number) => addDays(db.today, -daysAgo).slice(0, 7)
  const at = (daysAgo: number) => {
    const date = parseDate(addDays(db.today, -daysAgo))
    date.setHours(19, 12, 0, 0)
    return (date > now ? now : date).toISOString()
  }
  db.imports.push(
    {
      id: nextId(db),
      kind: 'stock',
      filename: 'opening-stock.csv',
      rows_total: db.plants.length,
      rows_imported: db.plants.length,
      rows_duplicate: 0,
      rows_unmatched: 0,
      rows_invalid: 0,
      created_at: openedAt,
    },
    {
      id: nextId(db),
      kind: 'etsy_order_items',
      filename: `EtsySoldOrderItems${month(31)}.csv`,
      rows_total: 61,
      rows_imported: 58,
      rows_duplicate: 3,
      rows_unmatched: 0,
      rows_invalid: 0,
      created_at: at(31),
    },
    {
      id: nextId(db),
      kind: 'etsy_order_items',
      filename: `EtsySoldOrderItems${month(1)}.csv`,
      rows_total: 47,
      rows_imported: 47,
      rows_duplicate: 0,
      rows_unmatched: 7,
      rows_invalid: 0,
      created_at: at(1),
    },
  )
}

function seedConversations(db: Db, now: Date): void {
  const ask = (question: string, hoursAgo: number) => {
    const asked = new Date(now.getTime() - hoursAgo * 3_600_000)
    const conversation = { id: nextId(db), title: question, created_at: asked.toISOString() }
    db.conversations.push(conversation)
    db.messages.push({
      id: nextId(db),
      conversation_id: conversation.id,
      role: 'user',
      content: question,
      trace: null,
      error: null,
      created_at: asked.toISOString(),
    })
    const reply = composeReply(db, question)
    const answered = new Date(asked.getTime() + 9_000).toISOString()
    const message = {
      id: nextId(db),
      conversation_id: conversation.id,
      role: 'assistant' as const,
      content: reply.content,
      trace: reply.trace,
      error: null,
      created_at: answered,
    }
    db.messages.push(message)
    fileProposals(db, message, reply.proposals, answered)
  }
  ask('What am I about to run out of?', 52)
  ask('What should I propagate this week?', 20)
}

/**
 * Builds the fixture shop: about five months of trading for a one-person business,
 * generated from a fixed seed and dated relative to `now` so the screens always look
 * current.
 */
export function createDb(now: Date, scenario: Scenario = 'default', clock: () => Date = () => new Date()): Db {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const db = emptyDb(today, clock)
  if (scenario === 'empty') return db

  const rng = createRng(SEED)
  const opened = parseDate(addDays(today, -HISTORY_DAYS))
  opened.setHours(7, 30, 0, 0)
  const openedAt = opened.toISOString()

  for (const customer of CUSTOMERS) {
    db.customers.push({
      id: nextId(db),
      name: customer.name,
      contact: customer.contact,
      notes: null,
      created_at: openedAt,
    })
  }
  const seeds = seedPlants(db, openedAt)
  seedSales(db, seeds, rng, now)
  seedBatches(db, rng, now)
  setOpeningStock(db, seeds, openedAt)
  for (const [daysAgo, category, amount_cents, note] of EXPENSES) {
    db.expenses.push({ id: nextId(db), category, amount_cents, spent_on: addDays(today, -daysAgo), note })
  }
  seedTrends(db, rng)
  seedImports(db, openedAt, now)
  seedConversations(db, now)
  return db
}
