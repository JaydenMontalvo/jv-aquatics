import { addDays, formatDate } from '../../lib/dates'
import { formatMoney } from '../../lib/money'
import { formatBundles, formatUnits } from '../../lib/units'
import type { Proposal, ToolCall } from '../../types'
import type { Db, MessageRow } from './db'
import { findPlant, invalid, moveStock, nextId, nowIso, toPlant } from './db'
import { expansion, overview, stockInsight } from './insights'

export type ProposalDraft = Pick<Proposal, 'kind' | 'payload' | 'summary' | 'rationale'>
export type Reply = { content: string; trace: ToolCall[]; proposals: ProposalDraft[] }

function call(tool: string, input: unknown, output: unknown, duration_ms: number): ToolCall {
  return { tool, input, output_preview: JSON.stringify(output, null, 1).slice(0, 2000), is_error: false, duration_ms }
}

function unitName(db: Db, plantId: number): string {
  return findPlant(db, plantId).unit_name
}

function weeks(count: number | null): string {
  return count === 1 ? '1 week' : `${count ?? 0} weeks`
}

function runningOut(db: Db): Reply {
  const report = stockInsight(db, 60)
  const urgent = report.plants.filter((plant) => ['out', 'critical', 'low'].includes(plant.status))
  const trace = [call('stock_report', { days: 60 }, urgent.slice(0, 6), 41)]
  if (urgent.length === 0) {
    return {
      content: 'Nothing is close to running out. Every plant has at least four weeks of stock at the current pace.',
      trace,
      proposals: [],
    }
  }
  const lines = urgent.slice(0, 6).map((plant) => {
    const growing = plant.incoming_units > 0 ? `, ${plant.incoming_units} growing` : ''
    if (plant.status === 'out') return `- **${plant.name}**: out of stock${growing}`
    const stock = formatUnits(plant.stock_units, unitName(db, plant.plant_id))
    return `- **${plant.name}**: ${stock} in stock, about ${weeks(plant.weeks_of_cover)} left${growing}`
  })

  const proposals: ProposalDraft[] = []
  const target = urgent.find((plant) => plant.status !== 'out' && plant.incoming_units === 0)
  if (target) {
    const row = findPlant(db, target.plant_id)
    const perWeekBundles = target.units_per_week / row.bundle_size
    const level = Math.max(row.low_stock_bundles + 1, Math.ceil(perWeekBundles * 3))
    proposals.push({
      kind: 'set_low_stock',
      payload: { plant_id: row.id, low_stock_bundles: level },
      summary: `Raise the running-low level for ${row.name} from ${formatBundles(row.low_stock_bundles)} to ${formatBundles(level)}.`,
      rationale: `It sells about ${formatUnits(Math.round(target.units_per_week), row.unit_name)} a week, so the current level only gives a few days of warning. ${formatBundles(level)} is roughly three weeks of sales.`,
    })
    trace.push(call('propose_change', { kind: 'set_low_stock', plant: row.name }, { filed: true }, 6))
  }

  const closing = target
    ? `I have suggested raising the running-low level for ${target.name} so you get an earlier warning next time.`
    : 'Each of these already has a batch growing, so the main thing is to watch the ready dates.'
  return {
    content: `These are the plants closest to running out, based on the last 60 days of sales:\n\n${lines.join('\n')}\n\n${closing}`,
    trace,
    proposals,
  }
}

function propagate(db: Db): Reply {
  const report = stockInsight(db, 60)
  const candidates = report.plants.filter(
    (plant) =>
      ['out', 'critical', 'low'].includes(plant.status) && plant.incoming_units === 0 && plant.units_per_week > 0,
  )
  const covered = report.plants.filter(
    (plant) => ['out', 'critical', 'low'].includes(plant.status) && plant.incoming_units > 0,
  )
  const trace = [
    call('stock_report', { days: 60 }, report.plants.slice(0, 6), 38),
    call(
      'propagation_batches',
      { status: 'growing' },
      db.batches.filter((batch) => batch.status === 'growing'),
      12,
    ),
  ]
  const top = candidates[0]
  if (!top) {
    const names = covered.map((plant) => plant.name).join(', ')
    return {
      content: `Nothing new needs starting this week. ${names ? `The plants that are short (${names}) already have batches growing.` : 'Stock is comfortable across the board.'}`,
      trace,
      proposals: [],
    }
  }
  const row = findPlant(db, top.plant_id)
  const units = Math.max(row.bundle_size * 4, Math.ceil((top.units_per_week * 6) / row.bundle_size) * row.bundle_size)
  const ready = addDays(db.today, 28)
  const steps = candidates.slice(0, 3).map((plant, index) => {
    const pace = `sells about ${formatUnits(Math.round(plant.units_per_week), unitName(db, plant.plant_id))} a week`
    return `${index + 1}. **${plant.name}**: ${pace} and has about ${weeks(plant.weeks_of_cover)} left with nothing growing.`
  })
  trace.push(call('propose_change', { kind: 'start_propagation', plant: row.name }, { filed: true }, 7))
  const coveredLine =
    covered.length > 0
      ? `\n\nAlready covered by a growing batch: ${covered.map((plant) => plant.name).join(', ')}.`
      : ''
  return {
    content: `In order of urgency, I would start:\n\n${steps.join('\n')}${coveredLine}\n\nI have written up a batch for ${row.name} below. Approve it if you want it added to Propagation.`,
    trace,
    proposals: [
      {
        kind: 'start_propagation',
        payload: { plant_id: row.id, expected_units: units, expected_ready_on: ready, note: null },
        summary: `Start a batch of ${formatUnits(units, row.unit_name)} of ${row.name}, expected ready ${formatDate(ready)}.`,
        rationale: `${row.name} sells about ${formatUnits(Math.round(top.units_per_week), row.unit_name)} a week and has about ${weeks(top.weeks_of_cover)} of stock left with nothing growing. ${formatUnits(units, row.unit_name)} covers roughly six weeks.`,
      },
    ],
  }
}

function money(db: Db): Reply {
  const canSeeEtsy = db.settings.assistant_can_see_etsy_records
  const summary = overview(db, 90, canSeeEtsy ? undefined : ['side'])
  const currency = db.settings.currency
  const top = summary.top_plants.slice(0, 5)
  const trace = [
    call(
      'shop_overview',
      { days: 90 },
      { revenue_cents: summary.revenue_cents, bundles: summary.bundles, orders: summary.orders },
      29,
    ),
    call('sales_breakdown', { days: 90, limit: 5 }, top, 33),
  ]
  const scope = canSeeEtsy
    ? ''
    : ' I can only see in-person sales, because Etsy records are switched off for me in Settings.'
  if (top.length === 0) return { content: `I cannot see any sales in the last 90 days.${scope}`, trace, proposals: [] }
  const rows = top.map(
    (plant) =>
      `| ${plant.name} | ${plant.bundles} | ${formatMoney(plant.revenue_cents, currency)} | ${plant.share_pct}% |`,
  )
  const first = top[0]
  return {
    content: `Over the last 90 days you took **${formatMoney(summary.revenue_cents, currency)}** from ${formatBundles(summary.bundles)}.${scope}\n\n| Plant | Bundles | Revenue | Share |\n|---|---|---|---|\n${rows.join('\n')}\n\n${first ? `**${first.name}** is the biggest earner. ` : ''}This is revenue, not profit: it does not take off shipping or fees.`,
    trace,
    proposals: [],
  }
}

function growNext(db: Db): Reply {
  const result = expansion(db)
  const top = result.candidates.slice(0, 3)
  const trace = [
    call(
      'expansion_candidates',
      { limit: 3 },
      top.map(({ common_name, score, reasons }) => ({ common_name, score, reasons })),
      54,
    ),
  ]
  const items = top.map(
    (plant) => `- **${plant.common_name}** (score ${plant.score}): ${plant.reasons.slice(0, 2).join(' ')}`,
  )
  const caveat = result.has_trend_data
    ? 'The score uses your own sales, how easy each plant is to grow, and the search interest file you imported.'
    : 'No search interest file has been imported, so the score only uses your own sales and how easy each plant is to grow.'
  return {
    content: `The three plants that fit this shop best right now:\n\n${items.join('\n')}\n\n${caveat} I cannot see what other sellers are selling, so treat this as a shortlist to look into rather than a forecast.`,
    trace,
    proposals: [],
  }
}

function general(db: Db): Reply {
  const report = stockInsight(db, 60)
  const short = report.plants.filter((plant) => ['out', 'critical', 'low'].includes(plant.status)).length
  return {
    content: `I can answer questions about stock, sales, propagation and what to grow next. Right now ${short} ${short === 1 ? 'plant is' : 'plants are'} out of stock or running low. Try asking what you are about to run out of, or which plants are making the most money.`,
    trace: [call('stock_report', { days: 60 }, report.plants.slice(0, 4), 36)],
    proposals: [],
  }
}

/** The fixture assistant: picks a canned line of reasoning and fills it from the data. */
export function composeReply(db: Db, question: string): Reply {
  const text = question.toLowerCase()
  if (/propagat|batch|start growing/.test(text)) return propagate(db)
  if (/money|revenue|earn|profit|best.?sell|selling/.test(text)) return money(db)
  if (/grow(ing)? next|expand|new plant|trend|add to/.test(text)) return growNext(db)
  if (/run out|running low|low|out of stock|short/.test(text)) return runningOut(db)
  return general(db)
}

const REASON_WORDS: Record<string, string> = {
  count_correction: 'after a count',
  loss: 'lost or died',
  purchase: 'bought in',
  propagation: 'propagated',
}

/**
 * States what approving a proposal would do, from its payload and the plant as it stands,
 * the way the real backend does. This is the fact; the summary is the assistant's wording.
 */
export function changeText(db: Db, draft: ProposalDraft): string {
  const { payload } = draft
  const plant = db.plants.find((row) => row.id === payload.plant_id)
  if (!plant) return 'This plant is no longer in the shop, so nothing can change.'
  const currency = db.settings.currency
  const amount = (key: string) => (typeof payload[key] === 'number' ? (payload[key] as number) : 0)
  switch (draft.kind) {
    case 'adjust_stock': {
      const reason = REASON_WORDS[String(payload.reason)]
      const after = formatUnits(plant.stock_units + amount('delta_units'), plant.unit_name)
      return `${plant.name}: change stock from ${formatUnits(plant.stock_units, plant.unit_name)} to ${after}${reason ? ` (${reason})` : ''}`
    }
    case 'set_price': {
      const before = plant.price_cents === null ? 'not set' : formatMoney(plant.price_cents, currency)
      return `${plant.name}: change the price of a bundle from ${before} to ${formatMoney(amount('price_cents'), currency)}`
    }
    case 'set_low_stock':
      return `${plant.name}: mark as running low at ${formatBundles(amount('low_stock_bundles'))} instead of ${formatBundles(plant.low_stock_bundles)}`
    case 'start_propagation': {
      const ready =
        typeof payload.expected_ready_on === 'string' ? `, expected ready ${formatDate(payload.expected_ready_on)}` : ''
      return `${plant.name}: start a propagation batch expecting ${formatUnits(amount('expected_units'), plant.unit_name)}${ready}`
    }
    case 'add_plant_note':
      return `${plant.name}: add the note "${String(payload.note ?? '')}"`
  }
}

export function fileProposals(db: Db, message: MessageRow, drafts: ProposalDraft[], at: string): void {
  for (const draft of drafts) {
    db.proposals.push({
      ...draft,
      change: changeText(db, draft),
      id: nextId(db),
      conversation_id: message.conversation_id,
      message_id: message.id,
      status: 'pending',
      result: null,
      created_at: at,
      decided_at: null,
    })
  }
}

function numberField(payload: Record<string, unknown>, key: string): number {
  const value = payload[key]
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw invalid('The suggestion is missing a number it needs.')
  return value
}

/** Carries out an approved proposal and returns a sentence saying what changed. */
export function applyProposal(db: Db, proposal: Proposal): string {
  const plant = findPlant(db, numberField(proposal.payload, 'plant_id'))
  switch (proposal.kind) {
    case 'adjust_stock': {
      const delta = numberField(proposal.payload, 'delta_units')
      if (plant.stock_units + delta < 0) throw invalid('That would take stock below zero.')
      moveStock(db, plant.id, delta, 'count_correction', {
        ref_type: 'proposal',
        ref_id: proposal.id,
        note: proposal.summary,
      })
      return `${plant.name} now has ${formatUnits(plant.stock_units, plant.unit_name)} in stock.`
    }
    case 'set_price': {
      plant.price_cents = numberField(proposal.payload, 'price_cents')
      plant.updated_at = nowIso(db)
      return `${plant.name} is now ${formatMoney(plant.price_cents, db.settings.currency)} per bundle.`
    }
    case 'set_low_stock': {
      plant.low_stock_bundles = numberField(proposal.payload, 'low_stock_bundles')
      plant.updated_at = nowIso(db)
      const status = toPlant(plant).is_low ? ' It is now marked as running low.' : ''
      return `${plant.name} will be marked as running low at ${formatBundles(plant.low_stock_bundles)}.${status}`
    }
    case 'start_propagation': {
      const expected_units = numberField(proposal.payload, 'expected_units')
      const ready = proposal.payload.expected_ready_on
      db.batches.push({
        id: nextId(db),
        plant_id: plant.id,
        started_on: db.today,
        expected_ready_on: typeof ready === 'string' ? ready : null,
        expected_units,
        status: 'growing',
        harvested_units: null,
        finished_on: null,
        note: 'Suggested by the assistant',
      })
      return `A batch of ${formatUnits(expected_units, plant.unit_name)} of ${plant.name} was added to Propagation.`
    }
    case 'add_plant_note': {
      const note = proposal.payload.note
      if (typeof note !== 'string' || note.trim() === '') throw invalid('The suggestion has no note text.')
      plant.notes = plant.notes ? `${plant.notes}\n${note}` : note
      plant.updated_at = nowIso(db)
      return `The note was added to ${plant.name}.`
    }
  }
}
