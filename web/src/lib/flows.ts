// The sums and orderings behind the three everyday jobs: logging a sale, counting stock
// and starting a batch.

import type { Batch, Plant } from '../types'
import { daysBetween } from './dates'
import { formatUnits, plantStatus } from './units'

/** Plants matching what was typed, by name or scientific name. */
export function searchPlants<T extends Pick<Plant, 'name' | 'scientific_name'>>(plants: T[], search: string): T[] {
  const text = search.trim().toLowerCase()
  if (text === '') return plants
  return plants.filter(
    (plant) => plant.name.toLowerCase().includes(text) || (plant.scientific_name ?? '').toLowerCase().includes(text),
  )
}

const COUNT_ORDER = { out: 0, low: 1, ok: 2, inactive: 3 }

/** For counting: the plants most likely to be wrong or urgent first, then by name. */
export function orderForCounting(plants: Plant[]): Plant[] {
  return [...plants].sort(
    (a, b) => COUNT_ORDER[plantStatus(a)] - COUNT_ORDER[plantStatus(b)] || a.name.localeCompare(b.name),
  )
}

export type CountChange = { delta: number; summary: string }

/** What saving a count will do: "Was 120 stems, now 96 stems." and the difference to send. */
export function countChange(plant: Pick<Plant, 'stock_units' | 'unit_name'>, counted: number): CountChange {
  const delta = counted - plant.stock_units
  if (delta === 0) return { delta, summary: `Already ${formatUnits(counted, plant.unit_name)}. Nothing to change.` }
  return {
    delta,
    summary: `Was ${formatUnits(plant.stock_units, plant.unit_name)}, now ${formatUnits(counted, plant.unit_name)}.`,
  }
}

export type SaleSum = { units: number; totalCents: number; left: number; enough: boolean }

/** The running sum for a sale: what leaves stock, what it comes to, and what is left. */
export function saleSum(
  plant: Pick<Plant, 'stock_units'>,
  bundles: number,
  unitsPerBundle: number,
  priceCents: number,
): SaleSum {
  const units = bundles * unitsPerBundle
  return {
    units,
    totalCents: bundles * priceCents,
    left: plant.stock_units - units,
    enough: units <= plant.stock_units,
  }
}

export type BatchProgress = { fraction: number; label: string; overdue: boolean }

/** How far a growing batch is towards its expected date, and words for it. */
export function batchProgress(batch: Pick<Batch, 'started_on' | 'expected_ready_on'>, today: string): BatchProgress {
  if (batch.expected_ready_on === null) return { fraction: 0, label: 'No ready date', overdue: false }
  const total = Math.max(1, daysBetween(batch.started_on, batch.expected_ready_on))
  const left = daysBetween(today, batch.expected_ready_on)
  const fraction = Math.min(1, Math.max(0, (total - left) / total))
  if (left < 0) return { fraction: 1, label: `${-left} ${left === -1 ? 'day' : 'days'} overdue`, overdue: true }
  if (left === 0) return { fraction: 1, label: 'Ready today', overdue: false }
  return { fraction, label: `Ready in ${left} ${left === 1 ? 'day' : 'days'}`, overdue: false }
}
