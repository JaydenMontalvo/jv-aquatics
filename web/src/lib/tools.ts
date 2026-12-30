// Plain words for the steps the assistant took, shown under "How it got this".

import { PROPOSAL_KIND_LABELS, channelLabel, sentenceCase } from './labels'

const TOOL_LABELS: Record<string, string> = {
  shop_overview: 'Looked at overall sales',
  stock_report: 'Checked stock levels',
  find_plants: 'Looked up your plants',
  plant_details: 'Looked at one plant',
  sales_breakdown: 'Broke sales down',
  propagation_batches: 'Checked propagation batches',
  growing_candidates: 'Scored plants to grow next',
  lookup_species: 'Looked up a species',
  expenses_summary: 'Added up expenses',
  propose_change: 'Filed a suggestion',
}

/** "stock_report" becomes "Checked stock levels"; an unknown tool becomes "Stock report". */
export function toolLabel(tool: string): string {
  return TOOL_LABELS[tool] ?? sentenceCase(tool)
}

// Text the assistant wrote for the owner, already shown elsewhere in the message.
const SKIPPED_KEYS = new Set(['summary', 'rationale', 'note', 'reason'])
const NAME_KEYS = new Set(['plant', 'name', 'query', 'search', 'species', 'term'])

function phraseFor(key: string, value: unknown, plantName: (id: number) => string | undefined): string | null {
  if (value === null || value === undefined || value === '' || SKIPPED_KEYS.has(key)) return null
  if (typeof value === 'object') return null
  if (key === 'days') return `last ${value} days`
  if (key === 'weeks') return `last ${value} weeks`
  if (key === 'limit' || key === 'top') return `top ${value}`
  if (key === 'plant_id' && typeof value === 'number') return `plant: ${plantName(value) ?? 'one of yours'}`
  if (NAME_KEYS.has(key))
    return `${key === 'species' ? 'species' : key === 'plant' || key === 'name' ? 'plant' : 'search'}: ${value}`
  if (key === 'channel') return value === 'etsy' || value === 'side' ? channelLabel(value).toLowerCase() : String(value)
  if (key === 'kind' && typeof value === 'string' && value in PROPOSAL_KIND_LABELS) {
    return PROPOSAL_KIND_LABELS[value as keyof typeof PROPOSAL_KIND_LABELS].toLowerCase()
  }
  if (key === 'from' || key === 'since') return `from ${value}`
  if (key === 'to' || key === 'until') return `to ${value}`
  if (typeof value === 'boolean') return value ? sentenceCase(key).toLowerCase() : null
  return `${sentenceCase(key).toLowerCase()}: ${value}`
}

/**
 * Turns what a tool was asked into a short phrase, such as "last 60 days, plant: Rotala".
 * Returns an empty string when there is nothing worth saying.
 */
export function describeToolInput(
  input: unknown,
  plantName: (id: number) => string | undefined = () => undefined,
): string {
  if (input === null || input === undefined) return ''
  if (typeof input !== 'object') return String(input)
  return Object.entries(input as Record<string, unknown>)
    .map(([key, value]) => phraseFor(key, value, plantName))
    .filter((phrase): phrase is string => phrase !== null)
    .join(', ')
}
