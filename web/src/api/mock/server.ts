import { dateOfTimestamp } from '../../lib/dates'
import type {
  Access,
  AdjustStockBody,
  CatalogPlant,
  HarvestBody,
  ImportKind,
  ImportResult,
  ListingPatch,
  MatchSaleBody,
  NewBatchBody,
  NewExpenseBody,
  NewListingBody,
  NewPlantBody,
  NewSaleBody,
  PlantDetail,
  PlantInput,
  Settings,
} from '../../types'
import { ApiError } from '../errors'
import { applyProposal, composeReply, fileProposals } from './assistant'
import { CATALOG } from './catalog'
import type { Db, PlantRow, SaleRow } from './db'
import {
  findPlant,
  invalid,
  moveStock,
  nextId,
  notFound,
  nowIso,
  toBatch,
  toListing,
  toMessage,
  toPlant,
  toSale,
} from './db'
import { commitImport, findListing, previewImport, TEMPLATES } from './imports'
import { dashboard, expansion, overview, stockInsight } from './insights'

type Request = { params: string[]; query: URLSearchParams; body: unknown }
type Handler = (request: Request) => unknown | Promise<unknown>
type Route = [method: string, pattern: RegExp, handler: Handler]

export type MockServer = { handle: (method: string, url: string, body?: unknown) => Promise<unknown> }

function id(request: Request): number {
  return Number(request.params[0])
}

function body<T>(request: Request): T {
  return (request.body ?? {}) as T
}

function requirePositiveInteger(value: unknown, message: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) throw invalid(message)
  return value
}

function checkPlantInput(db: Db, input: Partial<PlantInput>, self?: PlantRow): void {
  if (input.name !== undefined) {
    const name = input.name.trim()
    if (name === '') throw invalid('Give the plant a name.')
    const clash = db.plants.find((plant) => plant.name.toLowerCase() === name.toLowerCase() && plant !== self)
    if (clash) throw new ApiError(`There is already a plant called ${clash.name}.`, 409)
  }
  if (input.bundle_size !== undefined) requirePositiveInteger(input.bundle_size, 'A bundle must hold at least one.')
}

function newestSales(db: Db): SaleRow[] {
  return [...db.sales].sort((a, b) => b.sold_at.localeCompare(a.sold_at) || b.id - a.id)
}

function plantDetail(db: Db, plantId: number): PlantDetail {
  const plant = findPlant(db, plantId)
  const since = new Date(db.clock().getTime() - 90 * 86_400_000).toISOString()
  const recent = db.sales.filter((sale) => sale.plant_id === plantId && sale.sold_at >= since)
  return {
    ...toPlant(plant),
    movements: db.movements
      .filter((movement) => movement.plant_id === plantId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
      .slice(0, 100),
    listings: db.listings.filter((listing) => listing.plant_id === plantId).map((listing) => toListing(db, listing)),
    batches: db.batches
      .filter((batch) => batch.plant_id === plantId)
      .sort((a, b) => b.started_on.localeCompare(a.started_on))
      .map((batch) => toBatch(db, batch)),
    sales_90d: {
      bundles: recent.reduce((sum, sale) => sum + sale.quantity, 0),
      units: recent.reduce((sum, sale) => sum + sale.quantity * sale.units_per_bundle, 0),
      revenue_cents: recent.reduce((sum, sale) => sum + sale.quantity * sale.unit_price_cents, 0),
      orders: new Set(recent.map((sale) => sale.external_order_id ?? `sale-${sale.id}`)).size,
    },
  }
}

/** Links an imported sale to a plant and takes its units out of stock. */
function matchSale(db: Db, sale: SaleRow, plantId: number, unitsPerBundle: number): void {
  sale.plant_id = plantId
  sale.units_per_bundle = unitsPerBundle
  moveStock(db, plantId, -sale.quantity * unitsPerBundle, 'sale', {
    ref_type: 'sale',
    ref_id: sale.id,
    created_at: sale.sold_at,
  })
  sale.stock_applied = true
}

function findBatch(db: Db, batchId: number) {
  const batch = db.batches.find((row) => row.id === batchId)
  if (!batch) throw notFound('batch')
  if (batch.status !== 'growing') throw new ApiError('This batch has already been finished.', 409)
  return batch
}

function findProposal(db: Db, proposalId: number) {
  const proposal = db.proposals.find((row) => row.id === proposalId)
  if (!proposal) throw notFound('suggestion')
  if (proposal.status !== 'pending') throw new ApiError('This suggestion has already been decided.', 409)
  return proposal
}

function routes(db: Db, assistantDelayMs: number): Route[] {
  const access = (): Access => ({
    phone_mode: db.access.phoneMode,
    this_computer: db.access.thisComputer,
    paired: db.access.paired,
    phone_url: db.access.phoneMode ? 'http://192.168.1.20:8420' : null,
    pin: db.access.thisComputer && db.access.phoneMode ? db.access.pin : null,
    paired_devices: db.access.pairedDevices,
  })

  return [
    ['GET', /^\/access$/, access],
    [
      'POST',
      /^\/access\/pair$/,
      (request) => {
        const now = db.clock().getTime()
        if (db.access.lockedUntil > now) {
          throw new ApiError('Too many wrong PINs. Wait five minutes, then try again.', 429)
        }
        if (body<{ pin: string }>(request).pin !== db.access.pin) {
          db.access.wrongPins += 1
          if (db.access.wrongPins >= 5) {
            db.access.wrongPins = 0
            db.access.lockedUntil = now + 5 * 60_000
          }
          throw invalid('That PIN is not right.')
        }
        db.access.wrongPins = 0
        if (!db.access.paired) db.access.pairedDevices += 1
        db.access.paired = true
        return access()
      },
    ],
    [
      'POST',
      /^\/access\/forget$/,
      () => {
        if (!db.access.thisComputer) throw new ApiError('Only the computer running the app can do this.', 403)
        db.access.pairedDevices = 0
        return access()
      },
    ],
    [
      'GET',
      /^\/plants$/,
      ({ query }) =>
        db.plants
          .filter((plant) => plant.active || query.get('include_inactive') === '1')
          .sort((a, b) => a.name.localeCompare(b.name))
          .map(toPlant),
    ],
    [
      'POST',
      /^\/plants$/,
      (request) => {
        const { opening_units, ...input } = body<NewPlantBody>(request)
        checkPlantInput(db, input)
        if (opening_units !== undefined && (!Number.isInteger(opening_units) || opening_units < 0)) {
          throw invalid('Opening stock must be a whole number, zero or more.')
        }
        const at = nowIso(db)
        const plant: PlantRow = {
          ...input,
          name: input.name.trim(),
          id: nextId(db),
          stock_units: 0,
          created_at: at,
          updated_at: at,
        }
        db.plants.push(plant)
        if (opening_units) moveStock(db, plant.id, opening_units, 'opening')
        return toPlant(plant)
      },
    ],
    ['GET', /^\/plants\/(\d+)$/, (request) => plantDetail(db, id(request))],
    [
      'PATCH',
      /^\/plants\/(\d+)$/,
      (request) => {
        const plant = findPlant(db, id(request))
        const input = body<Partial<PlantInput>>(request)
        checkPlantInput(db, input, plant)
        Object.assign(plant, input, { updated_at: nowIso(db) })
        return toPlant(plant)
      },
    ],
    [
      'POST',
      /^\/plants\/(\d+)\/adjust$/,
      (request) => {
        const plant = findPlant(db, id(request))
        const { delta_units, reason, note } = body<AdjustStockBody>(request)
        if (!Number.isInteger(delta_units) || delta_units === 0) throw invalid('Enter how many to add or remove.')
        if (plant.stock_units + delta_units < 0) throw invalid('That would take stock below zero.')
        moveStock(db, plant.id, delta_units, reason, { note: note ?? null })
        return toPlant(plant)
      },
    ],

    ['GET', /^\/listings$/, () => db.listings.map((listing) => toListing(db, listing))],
    [
      'POST',
      /^\/listings$/,
      (request) => {
        const input = body<NewListingBody>(request)
        findPlant(db, input.plant_id)
        if (input.title.trim() === '') throw invalid('Give the listing a title.')
        requirePositiveInteger(input.units_per_sale, 'A sale must contain at least one.')
        const listing = {
          id: nextId(db),
          plant_id: input.plant_id,
          channel: 'etsy' as const,
          external_listing_id: input.external_listing_id ?? null,
          sku: input.sku ?? null,
          title: input.title.trim(),
          units_per_sale: input.units_per_sale,
          price_cents: input.price_cents ?? null,
          active: true,
          created_at: nowIso(db),
        }
        db.listings.push(listing)
        return toListing(db, listing)
      },
    ],
    [
      'PATCH',
      /^\/listings\/(\d+)$/,
      (request) => {
        const listing = db.listings.find((row) => row.id === id(request))
        if (!listing) throw notFound('listing')
        const patch = body<ListingPatch>(request)
        if (patch.units_per_sale !== undefined)
          requirePositiveInteger(patch.units_per_sale, 'A sale must contain at least one.')
        Object.assign(listing, patch)
        return toListing(db, listing)
      },
    ],
    [
      'DELETE',
      /^\/listings\/(\d+)$/,
      (request) => {
        db.listings = db.listings.filter((row) => row.id !== id(request))
        return null
      },
    ],

    [
      'GET',
      /^\/sales$/,
      ({ query }) => {
        const from = query.get('from')
        const to = query.get('to')
        const channel = query.get('channel')
        const plantId = query.get('plant_id')
        const unmatched = query.get('unmatched') === '1'
        const matching = newestSales(db).filter((sale) => {
          const day = dateOfTimestamp(sale.sold_at)
          if (unmatched && sale.plant_id !== null) return false
          if (from && day < from) return false
          if (to && day > to) return false
          if (channel && sale.channel !== channel) return false
          if (plantId && sale.plant_id !== Number(plantId)) return false
          return true
        })
        const offset = Number(query.get('offset') ?? 0)
        const limit = Number(query.get('limit') ?? 200)
        return {
          items: matching.slice(offset, offset + limit).map((sale) => toSale(db, sale)),
          total: matching.length,
          unmatched_total: db.sales.filter((sale) => sale.plant_id === null).length,
        }
      },
    ],
    [
      'POST',
      /^\/sales$/,
      (request) => {
        const input = body<NewSaleBody>(request)
        const plant = findPlant(db, input.plant_id)
        const quantity = requirePositiveInteger(input.quantity, 'Enter how many bundles were sold.')
        const unitsPerBundle = requirePositiveInteger(
          input.units_per_bundle ?? plant.bundle_size,
          'A bundle must hold at least one.',
        )
        if (plant.stock_units - quantity * unitsPerBundle < 0) {
          throw invalid(
            `There are only ${Math.max(plant.stock_units, 0)} in stock, so this sale cannot be logged. Adjust the stock first if the count is wrong.`,
          )
        }
        const sale: SaleRow = {
          id: nextId(db),
          plant_id: plant.id,
          channel: 'side',
          source: 'manual',
          quantity,
          units_per_bundle: unitsPerBundle,
          unit_price_cents: input.unit_price_cents ?? plant.price_cents ?? 0,
          sold_at: input.sold_at ?? nowIso(db),
          customer_id: input.customer_id ?? null,
          external_order_id: null,
          external_listing_id: null,
          external_line_id: null,
          listing_title: null,
          sku: null,
          note: input.note ?? null,
          stock_applied: true,
        }
        db.sales.push(sale)
        moveStock(db, plant.id, -quantity * unitsPerBundle, 'sale', { ref_type: 'sale', ref_id: sale.id })
        return toSale(db, sale)
      },
    ],
    [
      'DELETE',
      /^\/sales\/(\d+)$/,
      (request) => {
        const sale = db.sales.find((row) => row.id === id(request))
        if (!sale) throw notFound('sale')
        if (sale.stock_applied && sale.plant_id !== null) {
          moveStock(db, sale.plant_id, sale.quantity * sale.units_per_bundle, 'sale_reversal', {
            ref_type: 'sale',
            ref_id: sale.id,
          })
        }
        db.sales = db.sales.filter((row) => row !== sale)
        return null
      },
    ],
    [
      'POST',
      /^\/sales\/(\d+)\/match$/,
      (request) => {
        const sale = db.sales.find((row) => row.id === id(request))
        if (!sale) throw notFound('sale')
        if (sale.plant_id !== null) throw new ApiError('This sale is already matched to a plant.', 409)
        const { plant_id, units_per_bundle, remember } = body<MatchSaleBody>(request)
        findPlant(db, plant_id)
        requirePositiveInteger(units_per_bundle, 'One sale must contain at least one.')
        matchSale(db, sale, plant_id, units_per_bundle)

        let also_matched = 0
        if (remember) {
          db.listings.push({
            id: nextId(db),
            plant_id,
            channel: 'etsy',
            external_listing_id: sale.external_listing_id,
            sku: sale.sku,
            title: sale.listing_title ?? '',
            units_per_sale: units_per_bundle,
            price_cents: sale.unit_price_cents,
            active: true,
            created_at: nowIso(db),
          })
          for (const other of db.sales) {
            if (other.plant_id !== null) continue
            const listing = findListing(db, {
              external_listing_id: other.external_listing_id,
              sku: other.sku,
              title: other.listing_title,
            })
            if (!listing) continue
            matchSale(db, other, listing.plant_id, listing.units_per_sale)
            also_matched += 1
          }
        }
        return { sale: toSale(db, sale), also_matched }
      },
    ],

    ['GET', /^\/customers$/, () => [...db.customers].sort((a, b) => a.name.localeCompare(b.name))],
    [
      'POST',
      /^\/customers$/,
      (request) => {
        const input = body<{ name: string; contact?: string; notes?: string }>(request)
        if (input.name.trim() === '') throw invalid('Give the customer a name.')
        const customer = {
          id: nextId(db),
          name: input.name.trim(),
          contact: input.contact ?? null,
          notes: input.notes ?? null,
          created_at: nowIso(db),
        }
        db.customers.push(customer)
        return customer
      },
    ],
    [
      'PATCH',
      /^\/customers\/(\d+)$/,
      (request) => {
        const customer = db.customers.find((row) => row.id === id(request))
        if (!customer) throw notFound('customer')
        Object.assign(customer, body<{ name?: string; contact?: string; notes?: string }>(request))
        return customer
      },
    ],

    [
      'GET',
      /^\/batches$/,
      ({ query }) =>
        db.batches
          .filter((batch) => !query.get('status') || batch.status === query.get('status'))
          .sort((a, b) => (a.expected_ready_on ?? a.started_on).localeCompare(b.expected_ready_on ?? b.started_on))
          .map((batch) => toBatch(db, batch)),
    ],
    [
      'POST',
      /^\/batches$/,
      (request) => {
        const input = body<NewBatchBody>(request)
        findPlant(db, input.plant_id)
        requirePositiveInteger(input.expected_units, 'Enter how many you expect to get.')
        const batch = {
          id: nextId(db),
          plant_id: input.plant_id,
          started_on: input.started_on,
          expected_ready_on: input.expected_ready_on ?? null,
          expected_units: input.expected_units,
          status: 'growing' as const,
          harvested_units: null,
          finished_on: null,
          note: input.note ?? null,
        }
        db.batches.push(batch)
        return toBatch(db, batch)
      },
    ],
    [
      'POST',
      /^\/batches\/(\d+)\/harvest$/,
      (request) => {
        const batch = findBatch(db, id(request))
        const { harvested_units, finished_on } = body<HarvestBody>(request)
        if (!Number.isInteger(harvested_units) || harvested_units < 0)
          throw invalid('Enter how many came out, zero or more.')
        batch.status = 'harvested'
        batch.harvested_units = harvested_units
        batch.finished_on = finished_on ?? db.today
        if (harvested_units > 0)
          moveStock(db, batch.plant_id, harvested_units, 'propagation', { ref_type: 'batch', ref_id: batch.id })
        return toBatch(db, batch)
      },
    ],
    [
      'POST',
      /^\/batches\/(\d+)\/fail$/,
      (request) => {
        const batch = findBatch(db, id(request))
        const { note } = body<{ note?: string }>(request)
        batch.status = 'failed'
        batch.finished_on = db.today
        if (note) batch.note = note
        return toBatch(db, batch)
      },
    ],

    [
      'GET',
      /^\/expenses$/,
      ({ query }) => {
        const from = query.get('from')
        const to = query.get('to')
        return db.expenses
          .filter((expense) => (!from || expense.spent_on >= from) && (!to || expense.spent_on <= to))
          .sort((a, b) => b.spent_on.localeCompare(a.spent_on) || b.id - a.id)
      },
    ],
    [
      'POST',
      /^\/expenses$/,
      (request) => {
        const input = body<NewExpenseBody>(request)
        if (input.category.trim() === '') throw invalid('Say what the expense was for.')
        requirePositiveInteger(input.amount_cents, 'Enter an amount above zero.')
        const expense = {
          id: nextId(db),
          category: input.category.trim(),
          amount_cents: input.amount_cents,
          spent_on: input.spent_on,
          note: input.note ?? null,
        }
        db.expenses.push(expense)
        return expense
      },
    ],
    [
      'DELETE',
      /^\/expenses\/(\d+)$/,
      (request) => {
        db.expenses = db.expenses.filter((row) => row.id !== id(request))
        return null
      },
    ],

    ['GET', /^\/dashboard$/, () => dashboard(db)],

    [
      'GET',
      /^\/imports\/templates\/(\w+)\.csv$/,
      (request) => {
        const template = TEMPLATES[request.params[0] as ImportKind]
        if (!template) throw notFound('template')
        return template
      },
    ],
    [
      'POST',
      /^\/imports\/preview$/,
      async (request) => {
        if (!(request.body instanceof FormData)) throw invalid('Choose a file to import.')
        const kind = request.body.get('kind') as ImportKind
        const file = request.body.get('file')
        if (!(file instanceof Blob)) throw invalid('Choose a file to import.')
        return previewImport(db, kind, file instanceof File ? file.name : 'file.csv', await file.text())
      },
    ],
    ['POST', /^\/imports\/commit$/, (request) => commitImport(db, body<{ token: string }>(request).token)],
    [
      'GET',
      /^\/imports$/,
      () => [...db.imports].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id),
    ],

    ['GET', /^\/etsy\/status$/, () => db.etsy],
    [
      'POST',
      /^\/etsy\/connect$/,
      () => {
        if (!db.etsy.configured) throw invalid('Etsy is not set up yet.')
        // The real flow leaves for Etsy and comes back to Settings; the fixture skips the trip.
        db.etsy = {
          ...db.etsy,
          connected: true,
          shop_id: '48213377',
          shop_name: 'JVAquatics',
          token_expires_at: new Date(db.clock().getTime() + 3_600_000).toISOString(),
        }
        return { authorize_url: '#/settings' }
      },
    ],
    [
      'POST',
      /^\/etsy\/sync$/,
      () => {
        if (!db.etsy.connected) throw invalid('Connect to Etsy first.')
        const result: ImportResult = {
          id: nextId(db),
          kind: 'etsy_api',
          filename: null,
          rows_total: 0,
          rows_imported: 0,
          rows_duplicate: 0,
          rows_unmatched: 0,
          rows_invalid: 0,
          created_at: nowIso(db),
        }
        db.imports.push(result)
        db.etsy = { ...db.etsy, last_sync_at: result.created_at, last_sync: result }
        return result
      },
    ],
    [
      'POST',
      /^\/etsy\/disconnect$/,
      () => {
        db.etsy = { ...db.etsy, connected: false, shop_id: null, shop_name: null, token_expires_at: null }
        return db.etsy
      },
    ],

    ['GET', /^\/insights\/overview$/, ({ query }) => overview(db, Number(query.get('days') ?? 90))],
    ['GET', /^\/insights\/stock$/, ({ query }) => stockInsight(db, Number(query.get('days') ?? 60))],
    ['GET', /^\/insights\/expansion$/, () => expansion(db)],
    [
      'GET',
      /^\/catalog$/,
      ({ query }): CatalogPlant[] => {
        const search = (query.get('search') ?? '').toLowerCase()
        return CATALOG.filter(
          (entry) =>
            entry.common_name.toLowerCase().includes(search) || entry.scientific_name.toLowerCase().includes(search),
        ).map(({ trend_term: _term, ...entry }) => ({
          ...entry,
          stocked_plant_id: db.plants.find((plant) => plant.catalog_id === entry.id)?.id ?? null,
        }))
      },
    ],

    ['GET', /^\/assistant\/status$/, () => ({ ...db.assistant, model: db.settings.assistant_model })],
    [
      'GET',
      /^\/assistant\/conversations$/,
      () =>
        [...db.conversations]
          .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
          .map((conversation) => ({
            ...conversation,
            message_count: db.messages.filter((message) => message.conversation_id === conversation.id).length,
          })),
    ],
    [
      'POST',
      /^\/assistant\/conversations$/,
      (request) => {
        const conversation = {
          id: nextId(db),
          title: body<{ title?: string }>(request).title ?? 'New conversation',
          created_at: nowIso(db),
        }
        db.conversations.push(conversation)
        return { ...conversation, message_count: 0 }
      },
    ],
    [
      'GET',
      /^\/assistant\/conversations\/(\d+)$/,
      (request) => {
        const conversation = db.conversations.find((row) => row.id === id(request))
        if (!conversation) throw notFound('conversation')
        const messages = db.messages.filter((message) => message.conversation_id === conversation.id)
        return {
          conversation: { ...conversation, message_count: messages.length },
          messages: messages.map((message) => toMessage(db, message)),
        }
      },
    ],
    [
      'DELETE',
      /^\/assistant\/conversations\/(\d+)$/,
      (request) => {
        db.conversations = db.conversations.filter((row) => row.id !== id(request))
        db.messages = db.messages.filter((row) => row.conversation_id !== id(request))
        return null
      },
    ],
    [
      'POST',
      /^\/assistant\/conversations\/(\d+)\/messages$/,
      async (request) => {
        const conversation = db.conversations.find((row) => row.id === id(request))
        if (!conversation) throw notFound('conversation')
        if (!db.assistant.available) throw invalid(db.assistant.reason ?? 'The assistant is not available.')
        const content = body<{ content: string }>(request).content.trim()
        if (content === '') throw invalid('Type a question first.')
        const isFirst = !db.messages.some((message) => message.conversation_id === conversation.id)
        if (isFirst) conversation.title = content.length > 60 ? `${content.slice(0, 57)}...` : content
        const user = {
          id: nextId(db),
          conversation_id: conversation.id,
          role: 'user' as const,
          content,
          trace: null,
          error: null,
          created_at: nowIso(db),
        }
        db.messages.push(user)
        await new Promise((resolve) => setTimeout(resolve, assistantDelayMs))
        const reply = composeReply(db, content)
        const assistant = {
          id: nextId(db),
          conversation_id: conversation.id,
          role: 'assistant' as const,
          content: reply.content,
          trace: reply.trace,
          error: null,
          created_at: nowIso(db),
        }
        db.messages.push(assistant)
        fileProposals(db, assistant, reply.proposals, assistant.created_at)
        return { user: toMessage(db, user), assistant: toMessage(db, assistant) }
      },
    ],

    [
      'GET',
      /^\/proposals$/,
      ({ query }) =>
        db.proposals
          .filter((proposal) => !query.get('status') || proposal.status === query.get('status'))
          .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id),
    ],
    [
      'POST',
      /^\/proposals\/(\d+)\/approve$/,
      (request) => {
        const proposal = findProposal(db, id(request))
        try {
          proposal.result = applyProposal(db, proposal)
          proposal.status = 'approved'
        } catch (error) {
          proposal.result = error instanceof Error ? error.message : 'The change could not be applied.'
          proposal.status = 'failed'
        }
        proposal.decided_at = nowIso(db)
        return proposal
      },
    ],
    [
      'POST',
      /^\/proposals\/(\d+)\/reject$/,
      (request) => {
        const proposal = findProposal(db, id(request))
        proposal.status = 'rejected'
        proposal.decided_at = nowIso(db)
        return proposal
      },
    ],

    ['GET', /^\/settings$/, () => db.settings],
    [
      'PATCH',
      /^\/settings$/,
      (request) => {
        const patch = body<Partial<Settings>>(request)
        if (patch.shop_name !== undefined && patch.shop_name.trim() === '') throw invalid('Give the shop a name.')
        db.settings = { ...db.settings, ...patch }
        return db.settings
      },
    ],
  ]
}

/**
 * An in-memory stand-in for the backend. It answers every endpoint in docs/api.md,
 * including the writes, so the whole interface can be used with no server running.
 */
export function createMockServer(db: Db, options: { assistantDelayMs?: number } = {}): MockServer {
  const table = routes(db, options.assistantDelayMs ?? 0)
  return {
    async handle(method, url, requestBody) {
      const [path = '', search = ''] = url.replace(/^\/api/, '').split('?')
      if (!db.access.paired && !path.startsWith('/access')) {
        throw new ApiError('This device is not paired yet', 401, true)
      }
      if (!db.access.thisComputer && path === '/etsy/connect') {
        throw new ApiError('Connect Etsy on the computer running the app.', 403)
      }
      for (const [routeMethod, pattern, handler] of table) {
        if (routeMethod !== method) continue
        const match = pattern.exec(path)
        if (!match) continue
        const result = await handler({ params: match.slice(1), query: new URLSearchParams(search), body: requestBody })
        // Results are copied so the interface can never mutate the fixture's own rows.
        return result === null || result === undefined ? null : structuredClone(result)
      }
      throw new ApiError('That page of the shop database does not exist.', 404)
    },
  }
}
