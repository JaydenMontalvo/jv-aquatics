import { addDays, dateOfTimestamp, daysBetween, parseDate, toDateString } from '../../lib/dates'
import { formatUnits } from '../../lib/units'
import type {
  Dashboard,
  Expansion,
  ExpansionCandidate,
  Overview,
  Sale,
  StockInsight,
  StockStatus,
  Totals,
} from '../../types'
import { CATALOG } from './catalog'
import type { Db, SaleRow } from './db'
import { toBatch, toPlant, toSale } from './db'

type Channel = Sale['channel']

function salesBetween(db: Db, from: string, to: string, channels?: Channel[]): SaleRow[] {
  return db.sales.filter((sale) => {
    const day = dateOfTimestamp(sale.sold_at)
    return day >= from && day <= to && (!channels || channels.includes(sale.channel))
  })
}

function revenueOf(sales: SaleRow[]): number {
  return sales.reduce((sum, sale) => sum + sale.quantity * sale.unit_price_cents, 0)
}

function bundlesOf(sales: SaleRow[]): number {
  return sales.reduce((sum, sale) => sum + sale.quantity, 0)
}

/** An Etsy order can hold several lines; every in-person sale is its own order. */
function ordersOf(sales: SaleRow[]): number {
  return new Set(sales.map((sale) => sale.external_order_id ?? `sale-${sale.id}`)).size
}

function expensesBetween(db: Db, from: string, to: string): number {
  return db.expenses
    .filter((expense) => expense.spent_on >= from && expense.spent_on <= to)
    .reduce((sum, expense) => sum + expense.amount_cents, 0)
}

function totals(db: Db, from: string, to: string): Totals {
  const sales = salesBetween(db, from, to)
  return {
    revenue_cents: revenueOf(sales),
    orders: ordersOf(sales),
    bundles: bundlesOf(sales),
    expenses_cents: expensesBetween(db, from, to),
  }
}

function mondayOf(day: string): string {
  const date = parseDate(day)
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  return toDateString(date)
}

export function overview(db: Db, days: number, channels?: Channel[]): Overview {
  const to = db.today
  const from = addDays(to, -(days - 1))
  const sales = salesBetween(db, from, to, channels)
  const revenue = revenueOf(sales)

  const weeks = new Map<string, { revenue_cents: number; bundles: number }>()
  for (let week = mondayOf(from); week <= to; week = addDays(week, 7)) {
    weeks.set(week, { revenue_cents: 0, bundles: 0 })
  }
  for (const sale of sales) {
    const week = weeks.get(mondayOf(dateOfTimestamp(sale.sold_at)))
    if (!week) continue
    week.revenue_cents += sale.quantity * sale.unit_price_cents
    week.bundles += sale.quantity
  }

  const byPlant = new Map<number, { bundles: number; revenue_cents: number }>()
  let knownCost = true
  let cost = 0
  for (const sale of sales) {
    if (sale.plant_id === null) continue
    const entry = byPlant.get(sale.plant_id) ?? { bundles: 0, revenue_cents: 0 }
    entry.bundles += sale.quantity
    entry.revenue_cents += sale.quantity * sale.unit_price_cents
    byPlant.set(sale.plant_id, entry)
    const plant = db.plants.find((row) => row.id === sale.plant_id)
    if (plant?.cost_cents == null) knownCost = false
    else cost += sale.quantity * plant.cost_cents
  }

  return {
    days,
    from,
    to,
    revenue_cents: revenue,
    cost_cents: knownCost && sales.length > 0 ? cost : null,
    expenses_cents: expensesBetween(db, from, to),
    orders: ordersOf(sales),
    bundles: bundlesOf(sales),
    by_channel: (['etsy', 'side'] as const)
      .filter((channel) => !channels || channels.includes(channel))
      .map((channel) => {
        const channelSales = sales.filter((sale) => sale.channel === channel)
        return {
          channel,
          revenue_cents: revenueOf(channelSales),
          bundles: bundlesOf(channelSales),
          orders: ordersOf(channelSales),
        }
      }),
    by_week: [...weeks].map(([week_start, week]) => ({ week_start, ...week })),
    top_plants: [...byPlant]
      .map(([plant_id, entry]) => ({
        plant_id,
        name: db.plants.find((plant) => plant.id === plant_id)?.name ?? '',
        ...entry,
        share_pct: revenue === 0 ? 0 : Math.round((entry.revenue_cents / revenue) * 1000) / 10,
      }))
      .sort((a, b) => b.revenue_cents - a.revenue_cents)
      .slice(0, 10),
  }
}

/** Replays a plant's stock history to count days in the window spent at zero or below. */
function daysOutOfStock(db: Db, plantId: number, from: string, to: string): number {
  const movements = db.movements.filter((movement) => movement.plant_id === plantId)
  const changeByDay = new Map<string, number>()
  let level = 0
  for (const movement of movements) {
    const day = dateOfTimestamp(movement.created_at)
    if (day < from) level += movement.delta_units
    else changeByDay.set(day, (changeByDay.get(day) ?? 0) + movement.delta_units)
  }
  let daysOut = 0
  for (let day = from; day <= to; day = addDays(day, 1)) {
    level += changeByDay.get(day) ?? 0
    if (level <= 0) daysOut += 1
  }
  return daysOut
}

const URGENCY: StockStatus[] = ['out', 'critical', 'low', 'ok', 'overstocked', 'no_sales']

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function adviceFor(
  status: StockStatus,
  cover: number | null,
  incoming: number,
  unitName: string,
  days: number,
): string {
  const weeks = cover === null ? '' : `${cover} ${cover === 1 ? 'week' : 'weeks'}`
  switch (status) {
    case 'out':
      return incoming > 0
        ? `Out of stock. ${formatUnits(incoming, unitName)} are growing, so hold the listing until they are ready.`
        : 'Out of stock and nothing is growing. Start a batch or buy some in.'
    case 'critical':
      return incoming > 0
        ? `About ${weeks} left at this pace. A batch is on the way, so watch the date.`
        : `About ${weeks} left at this pace. Start a batch now.`
    case 'low':
      return incoming > 0
        ? `About ${weeks} left. The growing batch should cover it.`
        : `About ${weeks} left. Plan a batch soon.`
    case 'ok':
      return `About ${weeks} of stock. Nothing to do.`
    case 'overstocked':
      return `More than ${Math.floor(cover ?? 0)} weeks of stock. Hold off propagating more.`
    case 'no_sales':
      return `Nothing sold in the last ${days} days. Check the listing or the price.`
  }
}

export function stockInsight(db: Db, days: number): StockInsight {
  const to = db.today
  const from = addDays(to, -(days - 1))
  const sales = salesBetween(db, from, to)

  const plants = db.plants
    .filter((plant) => plant.active)
    .map((row) => {
      const plant = toPlant(row)
      const units_sold = sales
        .filter((sale) => sale.plant_id === plant.id)
        .reduce((sum, sale) => sum + sale.quantity * sale.units_per_bundle, 0)
      const units_per_week = round1(units_sold / (days / 7))
      const weeks_of_cover =
        units_sold === 0 ? null : round1(Math.max(plant.stock_units, 0) / (units_sold / (days / 7)))
      const incoming_units = db.batches
        .filter((batch) => batch.plant_id === plant.id && batch.status === 'growing')
        .reduce((sum, batch) => sum + batch.expected_units, 0)

      let status: StockStatus = 'ok'
      if (plant.stock_bundles <= 0) status = 'out'
      else if (weeks_of_cover === null) status = 'no_sales'
      else if (weeks_of_cover < 2) status = 'critical'
      else if (weeks_of_cover < 4) status = 'low'
      else if (weeks_of_cover > 16) status = 'overstocked'

      return {
        plant_id: plant.id,
        name: plant.name,
        stock_bundles: plant.stock_bundles,
        stock_units: plant.stock_units,
        units_sold,
        units_per_week,
        weeks_of_cover,
        incoming_units,
        days_out_of_stock: daysOutOfStock(db, plant.id, from, to),
        status,
        advice: adviceFor(status, weeks_of_cover, incoming_units, plant.unit_name, days),
      }
    })
    .sort(
      (a, b) =>
        URGENCY.indexOf(a.status) - URGENCY.indexOf(b.status) ||
        (a.weeks_of_cover ?? Infinity) - (b.weeks_of_cover ?? Infinity) ||
        a.name.localeCompare(b.name),
    )

  return { days, plants }
}

const EASE_POINTS = { easy: 22, medium: 13, hard: 4 }
const GROWTH_POINTS = { fast: 12, medium: 8, slow: 4 }
const CATEGORY_WORDS: Record<string, string> = {
  stem: 'Stem plants',
  rosette: 'Rosette plants',
  rhizome: 'Rhizome plants',
  carpet: 'Carpeting plants',
  moss: 'Mosses',
  floating: 'Floating plants',
  bulb: 'Bulb plants',
}

export function expansion(db: Db): Expansion {
  const from = addDays(db.today, -89)
  const recent = salesBetween(db, from, db.today)
  const bundles90 = new Map<number, number>()
  for (const sale of recent) {
    if (sale.plant_id !== null) bundles90.set(sale.plant_id, (bundles90.get(sale.plant_id) ?? 0) + sale.quantity)
  }
  const stocked = new Map(
    db.plants.filter((plant) => plant.catalog_id !== null).map((plant) => [plant.catalog_id, plant]),
  )
  const busiestCategory = Math.max(
    1,
    ...Object.keys(CATEGORY_WORDS).map((category) =>
      db.plants
        .filter((plant) => plant.category === category)
        .reduce((sum, plant) => sum + (bundles90.get(plant.id) ?? 0), 0),
    ),
  )

  const candidates: ExpansionCandidate[] = []
  const excluded: Expansion['excluded'] = []

  for (const entry of CATALOG) {
    const base = { catalog_id: entry.id, common_name: entry.common_name, scientific_name: entry.scientific_name }
    if (entry.federal_noxious) {
      excluded.push({ ...base, reason: 'Illegal to ship: it is on the federal noxious weed list.' })
      continue
    }
    if (stocked.has(entry.id)) {
      excluded.push({ ...base, reason: 'You already stock this.' })
      continue
    }

    const reasons: string[] = []
    const similar = db.plants
      .filter((plant) => plant.category === entry.category && plant.active)
      .map((plant) => ({ plant_id: plant.id, name: plant.name, bundles_90d: bundles90.get(plant.id) ?? 0 }))
      .sort((a, b) => b.bundles_90d - a.bundles_90d)
    const categoryBundles = similar.reduce((sum, plant) => sum + plant.bundles_90d, 0)
    const categoryWord = CATEGORY_WORDS[entry.category] ?? 'Similar plants'

    let score = Math.round((categoryBundles / busiestCategory) * 30)
    if (categoryBundles > 0) reasons.push(`${categoryWord} sold ${categoryBundles} bundles here in the last 90 days.`)
    else reasons.push(`${categoryWord} have not sold here in the last 90 days.`)

    score += EASE_POINTS[entry.difficulty]
    if (entry.difficulty === 'easy') reasons.push('Easy to grow.')
    if (entry.difficulty === 'hard') reasons.push('Hard to grow, which lowers the score.')

    score += GROWTH_POINTS[entry.growth_rate]
    if (entry.growth_rate === 'fast') reasons.push('Grows fast, so batches turn around quickly.')
    if (entry.growth_rate === 'slow') reasons.push('Slow growing, so stock takes a while to build.')

    if (entry.needs_co2) reasons.push('Needs added CO2, which lowers the score.')
    else score += 6

    const series = db.trends.find((trend) => trend.term === entry.trend_term)
    let trend: ExpansionCandidate['trend'] = null
    if (series && series.points.length > 0) {
      const values = series.points.map((point) => point.value)
      const quarter = Math.max(1, Math.floor(values.length / 4))
      const average = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length
      const early = average(values.slice(0, quarter))
      const late = average(values.slice(-quarter))
      const change_pct = early === 0 ? null : Math.round(((late - early) / early) * 100)
      trend = { term: series.term, latest: values[values.length - 1] ?? 0, change_pct, points: series.points }
      if (change_pct !== null && change_pct >= 5) {
        score += Math.min(14, 5 + Math.round(change_pct / 5))
        reasons.push(`Search interest is up ${change_pct}% over the period in your Trends file.`)
      } else if (change_pct !== null && change_pct <= -5) {
        score -= 6
        reasons.push(`Search interest is down ${-change_pct}% over the period in your Trends file.`)
      } else {
        score += 4
        reasons.push('Search interest is steady.')
      }
    }

    if (entry.restriction_note) {
      score -= 12
      reasons.push(entry.restriction_note)
    }

    candidates.push({
      ...base,
      category: entry.category,
      difficulty: entry.difficulty,
      growth_rate: entry.growth_rate,
      needs_co2: entry.needs_co2,
      propagation: entry.propagation,
      score: Math.max(0, Math.min(100, score)),
      reasons,
      trend,
      similar_to: similar.slice(0, 3),
    })
  }

  candidates.sort((a, b) => b.score - a.score || a.common_name.localeCompare(b.common_name))
  return {
    generated_at: db.clock().toISOString(),
    has_trend_data: db.trends.length > 0,
    candidates: candidates.slice(0, 25),
    excluded,
  }
}

export function dashboard(db: Db): Dashboard {
  const today = db.today
  const plants = db.plants.filter((plant) => plant.active).map(toPlant)
  const growing = db.batches.filter((batch) => batch.status === 'growing').map((batch) => toBatch(db, batch))
  const newestFirst = [...db.sales].sort((a, b) => b.sold_at.localeCompare(a.sold_at))

  return {
    today,
    totals_30d: totals(db, addDays(today, -29), today),
    totals_prev_30d: totals(db, addDays(today, -59), addDays(today, -30)),
    low_stock: plants.filter((plant) => plant.is_low && plant.stock_units >= 0),
    negative_stock: plants.filter((plant) => plant.stock_units < 0),
    unmatched_sales: db.sales.filter((sale) => sale.plant_id === null).length,
    overdue_batches: growing.filter((batch) => batch.is_overdue),
    ready_soon_batches: growing.filter(
      (batch) =>
        !batch.is_overdue && batch.expected_ready_on !== null && daysBetween(today, batch.expected_ready_on) <= 14,
    ),
    pending_proposals: db.proposals.filter((proposal) => proposal.status === 'pending').length,
    recent_sales: newestFirst.slice(0, 8).map((sale) => toSale(db, sale)),
    etsy: db.etsy,
  }
}
