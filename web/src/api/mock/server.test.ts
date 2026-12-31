import { beforeEach, describe, expect, it } from 'vitest'
import type {
  Batch,
  Dashboard,
  Expansion,
  ImportPreview,
  ImportResult,
  MatchSaleResult,
  MessageExchange,
  Overview,
  Plant,
  PlantDetail,
  Proposal,
  Sale,
  SalesPage,
  StockInsight,
} from '../../types'
import { ApiError } from '../errors'
import { changeText } from './assistant'
import { FIXTURE_PIN, createDb } from './seed'
import type { MockServer } from './server'
import { createMockServer } from './server'

const NOW = new Date(2026, 11, 30, 14, 0, 0)

let server: MockServer

function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  return server.handle(method, url, body) as Promise<T>
}

async function plantNamed(name: string): Promise<Plant> {
  const plants = await call<Plant[]>('GET', '/api/plants?include_inactive=1')
  const plant = plants.find((item) => item.name === name)
  if (!plant) throw new Error(`No fixture plant called ${name}`)
  return plant
}

function csvForm(kind: string, text: string, name = 'file.csv'): FormData {
  const form = new FormData()
  form.set('kind', kind)
  form.set('file', new File([text], name, { type: 'text/csv' }))
  return form
}

beforeEach(() => {
  server = createMockServer(createDb(NOW, 'default', () => NOW))
})

describe('fixture data', () => {
  it('is the same on every run', async () => {
    const other = createMockServer(createDb(NOW, 'default', () => NOW))
    expect(await other.handle('GET', '/api/dashboard')).toEqual(await call('GET', '/api/dashboard'))
  })

  it('keeps stock equal to the sum of its history', async () => {
    for (const plant of await call<Plant[]>('GET', '/api/plants?include_inactive=1')) {
      const detail = await call<PlantDetail>('GET', `/api/plants/${plant.id}`)
      if (detail.movements.length === 100) continue
      expect(detail.movements.reduce((sum, movement) => sum + movement.delta_units, 0)).toBe(plant.stock_units)
    }
  })

  it('derives bundles and totals', async () => {
    const plant = await plantNamed('Rotala rotundifolia')
    expect(plant.stock_bundles).toBe(Math.floor(plant.stock_units / plant.bundle_size))
    const { items } = await call<SalesPage>('GET', '/api/sales?limit=50')
    for (const sale of items) {
      expect(sale.units).toBe(sale.quantity * sale.units_per_bundle)
      expect(sale.total_cents).toBe(sale.quantity * sale.unit_price_cents)
    }
  })

  it('gives the dashboard something to say in every section', async () => {
    const dashboard = await call<Dashboard>('GET', '/api/dashboard')
    expect(dashboard.low_stock.length).toBeGreaterThan(0)
    expect(dashboard.negative_stock.map((plant) => plant.name)).toEqual(['Pearl weed'])
    expect(dashboard.unmatched_sales).toBe(7)
    expect(dashboard.overdue_batches).toHaveLength(1)
    expect(dashboard.ready_soon_batches.length).toBeGreaterThan(0)
    expect(dashboard.pending_proposals).toBeGreaterThan(0)
    expect(dashboard.recent_sales).toHaveLength(8)
  })
})

describe('plants', () => {
  it('adds a plant with opening stock', async () => {
    const created = await call<Plant>('POST', '/api/plants', {
      name: 'Guppy grass',
      scientific_name: 'Najas guadalupensis',
      category: 'stem',
      unit_name: 'stem',
      bundle_size: 10,
      low_stock_bundles: 2,
      price_cents: 500,
      cost_cents: null,
      catalog_id: null,
      active: true,
      notes: null,
      opening_units: 45,
    })
    expect(created.stock_units).toBe(45)
    expect(created.stock_bundles).toBe(4)
    const detail = await call<PlantDetail>('GET', `/api/plants/${created.id}`)
    expect(detail.movements).toMatchObject([{ delta_units: 45, reason: 'opening' }])
    expect((await call<Plant[]>('GET', '/api/plants')).some((plant) => plant.id === created.id)).toBe(true)
  })

  it('refuses a duplicate name', async () => {
    const existing = await plantNamed('Java fern')
    await expect(call('POST', '/api/plants', { ...existing, name: 'java FERN' })).rejects.toMatchObject({ status: 409 })
  })

  it('adjusts stock and records why', async () => {
    const before = await plantNamed('Hornwort')
    const after = await call<Plant>('POST', `/api/plants/${before.id}/adjust`, {
      delta_units: -10,
      reason: 'loss',
      note: 'Melted',
    })
    expect(after.stock_units).toBe(before.stock_units - 10)
    const detail = await call<PlantDetail>('GET', `/api/plants/${before.id}`)
    expect(detail.movements[0]).toMatchObject({ delta_units: -10, reason: 'loss', note: 'Melted' })
  })

  it('will not adjust stock below zero', async () => {
    const plant = await plantNamed('Christmas moss')
    await expect(
      call('POST', `/api/plants/${plant.id}/adjust`, { delta_units: -(plant.stock_units + 1), reason: 'loss' }),
    ).rejects.toBeInstanceOf(ApiError)
  })
})

describe('sales', () => {
  it('logging a sale takes bundles times bundle size out of stock', async () => {
    const before = await plantNamed('Rotala rotundifolia')
    const sale = await call<Sale>('POST', '/api/sales', { plant_id: before.id, quantity: 3 })
    expect(sale).toMatchObject({
      channel: 'side',
      source: 'manual',
      units_per_bundle: 5,
      units: 15,
      unit_price_cents: before.price_cents,
    })
    expect((await plantNamed('Rotala rotundifolia')).stock_units).toBe(before.stock_units - 15)
    const page = await call<SalesPage>('GET', '/api/sales?limit=1')
    expect(page.items[0]?.id).toBe(sale.id)
  })

  it('uses the bundle size given for that sale', async () => {
    const before = await plantNamed('Rotala rotundifolia')
    await call<Sale>('POST', '/api/sales', { plant_id: before.id, quantity: 2, units_per_bundle: 10 })
    expect((await plantNamed('Rotala rotundifolia')).stock_units).toBe(before.stock_units - 20)
  })

  it('rejects a manual sale that would go below zero', async () => {
    const plant = await plantNamed('Italian val')
    await expect(call('POST', '/api/sales', { plant_id: plant.id, quantity: 1 })).rejects.toMatchObject({ status: 400 })
  })

  it('deleting a sale puts the units back', async () => {
    const before = await plantNamed('Java moss')
    const sale = await call<Sale>('POST', '/api/sales', { plant_id: before.id, quantity: 2 })
    await call('DELETE', `/api/sales/${sale.id}`)
    expect((await plantNamed('Java moss')).stock_units).toBe(before.stock_units)
  })

  it('filters by channel, plant and date', async () => {
    const plant = await plantNamed('Java moss')
    const page = await call<SalesPage>(
      'GET',
      `/api/sales?channel=etsy&plant_id=${plant.id}&from=2026-12-01&to=2026-12-30`,
    )
    expect(page.items.length).toBe(page.total)
    for (const sale of page.items) {
      expect(sale.channel).toBe('etsy')
      expect(sale.plant_id).toBe(plant.id)
    }
  })
})

describe('matching imported sales', () => {
  async function unmatched(): Promise<Sale[]> {
    return (await call<SalesPage>('GET', '/api/sales?unmatched=1')).items
  }

  it('with "remember" matches the other lines for the same listing', async () => {
    const floater = await plantNamed('Red root floater')
    const lines = (await unmatched()).filter((sale) => sale.listing_title?.startsWith('Red Root Floaters'))
    expect(lines).toHaveLength(3)
    const first = lines[0]
    if (!first) throw new Error('missing line')
    const unitsSold = lines.reduce((sum, sale) => sum + sale.quantity * 40, 0)

    const result = await call<MatchSaleResult>('POST', `/api/sales/${first.id}/match`, {
      plant_id: floater.id,
      units_per_bundle: 40,
      remember: true,
    })
    expect(result.also_matched).toBe(2)
    expect(result.sale).toMatchObject({ plant_id: floater.id, units_per_bundle: 40, stock_applied: true })
    expect(await unmatched()).toHaveLength(4)
    expect((await plantNamed('Red root floater')).stock_units).toBe(floater.stock_units - unitsSold)
    const detail = await call<PlantDetail>('GET', `/api/plants/${floater.id}`)
    expect(
      detail.listings.some((listing) => listing.title === first.listing_title && listing.units_per_sale === 40),
    ).toBe(true)
  })

  it('without "remember" matches only that line', async () => {
    const moss = await plantNamed('Java moss')
    const line = (await unmatched()).find((sale) => sale.listing_title?.startsWith('Java Moss'))
    if (!line) throw new Error('missing line')
    const result = await call<MatchSaleResult>('POST', `/api/sales/${line.id}/match`, {
      plant_id: moss.id,
      units_per_bundle: 1,
      remember: false,
    })
    expect(result.also_matched).toBe(0)
    expect(await unmatched()).toHaveLength(6)
  })

  it('lets imported sales take stock below zero', async () => {
    const moss = await plantNamed('Christmas moss')
    const line = (await unmatched())[0]
    if (!line) throw new Error('missing line')
    await call('POST', `/api/sales/${line.id}/match`, { plant_id: moss.id, units_per_bundle: 5, remember: false })
    expect((await plantNamed('Christmas moss')).stock_units).toBeLessThan(0)
    const dashboard = await call<Dashboard>('GET', '/api/dashboard')
    expect(dashboard.negative_stock.map((plant) => plant.name)).toContain('Christmas moss')
  })
})

describe('propagation', () => {
  it('harvesting a batch adds the units to stock', async () => {
    const batches = await call<Batch[]>('GET', '/api/batches?status=growing')
    const batch = batches.find((item) => item.plant_name === 'Italian val')
    if (!batch) throw new Error('missing batch')
    const harvested = await call<Batch>('POST', `/api/batches/${batch.id}/harvest`, { harvested_units: 35 })
    expect(harvested).toMatchObject({
      status: 'harvested',
      harvested_units: 35,
      finished_on: '2026-12-30',
      is_overdue: false,
    })
    expect((await plantNamed('Italian val')).stock_units).toBe(35)
    await expect(call('POST', `/api/batches/${batch.id}/harvest`, { harvested_units: 1 })).rejects.toMatchObject({
      status: 409,
    })
  })

  it('marks a batch as failed without touching stock', async () => {
    const batch = (await call<Batch[]>('GET', '/api/batches?status=growing')).find((item) => item.is_overdue)
    if (!batch) throw new Error('missing batch')
    const before = await plantNamed(batch.plant_name)
    const failed = await call<Batch>('POST', `/api/batches/${batch.id}/fail`, { note: 'Shrimp ate it' })
    expect(failed).toMatchObject({ status: 'failed', note: 'Shrimp ate it' })
    expect((await plantNamed(batch.plant_name)).stock_units).toBe(before.stock_units)
  })
})

describe('imports', () => {
  it('writes nothing until the preview is confirmed', async () => {
    const fern = await plantNamed('Java fern')
    const csv = `name,stock_units,unit_name,bundle_size,price\nJava fern,20,,,\nWater sprite,30,stem,5,5.50\nBroken,many,,,\nJava moss,${(await plantNamed('Java moss')).stock_units},,,`
    const preview = await call<ImportPreview>('POST', '/api/imports/preview', csvForm('stock', csv, 'stock.csv'))
    expect(preview.counts).toEqual({ total: 4, ready: 2, duplicate: 1, unmatched: 0, invalid: 1 })
    expect(preview.rows.map((row) => row.line)).toEqual([2, 3, 4, 5])
    expect((await plantNamed('Java fern')).stock_units).toBe(fern.stock_units)

    const result = await call<ImportResult>('POST', '/api/imports/commit', { token: preview.token })
    expect(result).toMatchObject({
      kind: 'stock',
      filename: 'stock.csv',
      rows_imported: 2,
      rows_duplicate: 1,
      rows_invalid: 1,
    })
    expect((await plantNamed('Java fern')).stock_units).toBe(20)
    expect(await plantNamed('Water sprite')).toMatchObject({ stock_units: 30, bundle_size: 5, price_cents: 550 })
    expect((await call<ImportResult[]>('GET', '/api/imports'))[0]?.id).toBe(result.id)
    await expect(call('POST', '/api/imports/commit', { token: preview.token })).rejects.toMatchObject({ status: 400 })
  })

  it('reports missing columns and refuses to commit', async () => {
    const preview = await call<ImportPreview>(
      'POST',
      '/api/imports/preview',
      csvForm('sales', 'date,plant\n2026-12-01,Java fern'),
    )
    expect(preview.columns_missing).toEqual(['quantity', 'price'])
    expect(preview.can_commit).toBe(false)
  })

  it('imports an Etsy order file once, matching known listings', async () => {
    const rotala = await plantNamed('Rotala rotundifolia')
    const listing = (await call<PlantDetail>('GET', `/api/plants/${rotala.id}`)).listings[0]
    if (!listing) throw new Error('missing listing')
    const csv = [
      'Sale Date,Item Name,Buyer,Quantity,Price,Transaction ID,Listing ID,Order ID,SKU',
      `12/29/26,"${listing.title}",buyer1,2,7.50,900001,${listing.external_listing_id},800001,${listing.sku}`,
      '12/29/26,"Mystery Plant, Rare",buyer2,1,12.00,900002,555,800002,',
    ].join('\n')
    const preview = await call<ImportPreview>('POST', '/api/imports/preview', csvForm('etsy_order_items', csv))
    expect(preview.counts).toMatchObject({ ready: 1, unmatched: 1, invalid: 0 })
    const result = await call<ImportResult>('POST', '/api/imports/commit', { token: preview.token })
    expect(result).toMatchObject({ rows_imported: 2, rows_unmatched: 1 })
    expect((await plantNamed('Rotala rotundifolia')).stock_units).toBe(rotala.stock_units - 10)
    expect((await call<SalesPage>('GET', '/api/sales?unmatched=1')).total).toBe(8)

    const again = await call<ImportPreview>('POST', '/api/imports/preview', csvForm('etsy_order_items', csv))
    expect(again.counts).toMatchObject({ ready: 0, unmatched: 0, duplicate: 2 })
    expect(again.can_commit).toBe(false)
  })

  it('stores a Google Trends file for the expansion scores', async () => {
    const csv =
      'Category: All categories\n\nWeek,water sprite: (United States)\n2026-12-06,40\n2026-12-13,55\n2026-12-20,70\n2026-12-27,90'
    const preview = await call<ImportPreview>('POST', '/api/imports/preview', csvForm('google_trends', csv))
    expect(preview.counts.ready).toBe(1)
    await call('POST', '/api/imports/commit', { token: preview.token })
    const expansion = await call<Expansion>('GET', '/api/insights/expansion')
    const sprite = expansion.candidates.find((candidate) => candidate.common_name === 'Water sprite')
    expect(sprite?.trend).toMatchObject({ term: 'water sprite', latest: 90 })
  })
})

describe('insights', () => {
  it('adds up the overview from the same sales the list shows', async () => {
    const overview = await call<Overview>('GET', '/api/insights/overview?days=30')
    const page = await call<SalesPage>('GET', `/api/sales?from=${overview.from}&to=${overview.to}&limit=1000`)
    expect(overview.revenue_cents).toBe(page.items.reduce((sum, sale) => sum + sale.total_cents, 0))
    expect(overview.by_channel.reduce((sum, channel) => sum + channel.revenue_cents, 0)).toBe(overview.revenue_cents)
    expect(overview.by_week.reduce((sum, week) => sum + week.revenue_cents, 0)).toBe(overview.revenue_cents)
  })

  it('sorts stock by urgency', async () => {
    const { plants } = await call<StockInsight>('GET', '/api/insights/stock?days=60')
    const order = ['out', 'critical', 'low', 'ok', 'overstocked', 'no_sales']
    const ranks = plants.map((plant) => order.indexOf(plant.status))
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
    expect(plants.find((plant) => plant.name === 'Italian val')).toMatchObject({ status: 'out', incoming_units: 40 })
  })

  it('never suggests a stocked or illegal plant', async () => {
    const expansion = await call<Expansion>('GET', '/api/insights/expansion')
    const names = expansion.candidates.map((candidate) => candidate.common_name)
    expect(names).not.toContain('Java fern')
    expect(names).not.toContain('Hydrilla')
    expect(expansion.excluded.find((item) => item.common_name === 'Hydrilla')?.reason).toMatch(/illegal to ship/i)
    const scores = expansion.candidates.map((candidate) => candidate.score)
    expect(scores).toEqual([...scores].sort((a, b) => b - a))
    expect(Math.max(...scores)).toBeLessThanOrEqual(100)
  })
})

describe('assistant and proposals', () => {
  it('answers a message and files a proposal that does nothing until approved', async () => {
    const conversation = await call<{ id: number }>('POST', '/api/assistant/conversations', {})
    const exchange = await call<MessageExchange>('POST', `/api/assistant/conversations/${conversation.id}/messages`, {
      content: 'What should I propagate this week?',
    })
    expect(exchange.user.role).toBe('user')
    expect(exchange.assistant.trace?.length).toBeGreaterThan(0)
    const proposal = exchange.assistant.proposals[0]
    if (!proposal) throw new Error('expected a proposal')
    expect(proposal).toMatchObject({ kind: 'start_propagation', status: 'pending' })
    expect(proposal.change).toMatch(/^[A-Z].*: start a propagation batch expecting \d+ \w+, expected ready /)

    const before = await call<Batch[]>('GET', '/api/batches?status=growing')
    const approved = await call<Proposal>('POST', `/api/proposals/${proposal.id}/approve`)
    expect(approved.status).toBe('approved')
    expect(approved.result).toMatch(/added to Propagation/)
    expect(await call<Batch[]>('GET', '/api/batches?status=growing')).toHaveLength(before.length + 1)
    await expect(call('POST', `/api/proposals/${proposal.id}/approve`)).rejects.toMatchObject({ status: 409 })
  })

  it('rejecting a proposal changes nothing', async () => {
    const pending = await call<Proposal[]>('GET', '/api/proposals?status=pending')
    const proposal = pending[0]
    if (!proposal) throw new Error('expected a pending proposal')
    const plants = await call<Plant[]>('GET', '/api/plants')
    expect(await call<Proposal>('POST', `/api/proposals/${proposal.id}/reject`, {})).toMatchObject({
      status: 'rejected',
    })
    expect(await call<Plant[]>('GET', '/api/plants')).toEqual(plants)
    expect(await call<Proposal[]>('GET', '/api/proposals?status=pending')).toHaveLength(pending.length - 1)
  })

  it('only talks about in-person sales while Etsy records are switched off', async () => {
    const conversation = await call<{ id: number }>('POST', '/api/assistant/conversations', {})
    const ask = () =>
      call<MessageExchange>('POST', `/api/assistant/conversations/${conversation.id}/messages`, {
        content: 'Which plants are making me the most money?',
      })
    expect((await ask()).assistant.content).toMatch(/only see in-person sales/)
    await call('PATCH', '/api/settings', { assistant_can_see_etsy_records: true })
    expect((await ask()).assistant.content).not.toMatch(/only see in-person sales/)
  })
})

describe('an empty shop', () => {
  it('serves every list empty rather than failing', async () => {
    server = createMockServer(createDb(NOW, 'empty', () => NOW))
    expect(await call<Plant[]>('GET', '/api/plants')).toEqual([])
    expect((await call<SalesPage>('GET', '/api/sales')).total).toBe(0)
    expect((await call<Dashboard>('GET', '/api/dashboard')).totals_30d.revenue_cents).toBe(0)
    expect((await call<Overview>('GET', '/api/insights/overview?days=30')).top_plants).toEqual([])
  })
})

describe('what a proposal will change', () => {
  it('is stated from the payload with before and after values', async () => {
    const db = createDb(NOW, 'default', () => NOW)
    const rotala = db.plants.find((plant) => plant.name === 'Rotala rotundifolia')
    if (!rotala) throw new Error('missing plant')
    const draft = { summary: '', rationale: '' }
    expect(changeText(db, { ...draft, kind: 'set_price', payload: { plant_id: rotala.id, price_cents: 750 } })).toBe(
      'Rotala rotundifolia: change the price of a bundle from $6.50 to $7.50',
    )
    expect(
      changeText(db, {
        ...draft,
        kind: 'adjust_stock',
        payload: { plant_id: rotala.id, delta_units: -10, reason: 'loss' },
      }),
    ).toBe('Rotala rotundifolia: change stock from 85 stems to 75 stems (lost or died)')
    expect(changeText(db, { ...draft, kind: 'set_price', payload: { plant_id: 0, price_cents: 1 } })).toMatch(
      /no longer/,
    )
  })
})

describe('pairing a phone', () => {
  function phoneServer() {
    const db = createDb(NOW, 'default', () => NOW)
    db.access.thisComputer = false
    db.access.paired = false
    return { db, phone: createMockServer(db) }
  }

  it('refuses everything except the access endpoints until the PIN is entered', async () => {
    const { phone } = phoneServer()
    await expect(phone.handle('GET', '/api/plants')).rejects.toMatchObject({ status: 401, needsPairing: true })
    await expect(phone.handle('POST', '/api/sales', { plant_id: 1, quantity: 1 })).rejects.toMatchObject({
      status: 401,
    })
    expect(await phone.handle('GET', '/api/access')).toMatchObject({ paired: false, this_computer: false, pin: null })
  })

  it('pairs with the right PIN and then answers normally', async () => {
    const { phone } = phoneServer()
    expect(await phone.handle('POST', '/api/access/pair', { pin: FIXTURE_PIN })).toMatchObject({
      paired: true,
      pin: null,
    })
    expect(Array.isArray(await phone.handle('GET', '/api/plants'))).toBe(true)
  })

  it('rejects a wrong PIN, and locks after five', async () => {
    const { phone } = phoneServer()
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(phone.handle('POST', '/api/access/pair', { pin: '000000' })).rejects.toMatchObject({ status: 400 })
    }
    await expect(phone.handle('POST', '/api/access/pair', { pin: FIXTURE_PIN })).rejects.toMatchObject({ status: 429 })
  })

  it('shows the PIN only to the computer, and only the computer can forget phones', async () => {
    const { phone } = phoneServer()
    await expect(phone.handle('POST', '/api/access/forget')).rejects.toMatchObject({ status: 403 })
    expect(await call('GET', '/api/access')).toMatchObject({ this_computer: true, pin: FIXTURE_PIN, paired_devices: 1 })
    expect(await call('POST', '/api/access/forget')).toMatchObject({ paired_devices: 0 })
  })

  it('will not start an Etsy connection from a phone', async () => {
    const { phone } = phoneServer()
    await phone.handle('POST', '/api/access/pair', { pin: FIXTURE_PIN })
    await expect(phone.handle('POST', '/api/etsy/connect')).rejects.toMatchObject({ status: 403 })
  })
})
