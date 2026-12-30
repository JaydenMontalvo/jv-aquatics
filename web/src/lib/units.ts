import type { Plant } from '../types'

const numberFormat = new Intl.NumberFormat('en-US')

export function formatNumber(value: number): string {
  return numberFormat.format(value)
}

export function pluralize(word: string, count: number): string {
  if (Math.abs(count) === 1) return word
  if (/(s|x|ch|sh)$/.test(word)) return `${word}es`
  return `${word}s`
}

/** "60 stems", "1 pot". */
export function formatUnits(count: number, unitName: string): string {
  return `${formatNumber(count)} ${pluralize(unitName, count)}`
}

export function formatBundles(count: number): string {
  return `${formatNumber(count)} ${pluralize('bundle', count)}`
}

/**
 * How much of a plant is on hand, the way the owner counts it: "12 bundles · 60 stems".
 * When a bundle is a single unit the bundle count adds nothing, so only "8 pots" is shown.
 * Negative stock means more was sold than was ever recorded.
 */
export function formatStock(stockUnits: number, bundleSize: number, unitName: string): string {
  if (stockUnits < 0) return `Oversold by ${formatUnits(-stockUnits, unitName)}`
  if (stockUnits === 0) return 'None'
  if (bundleSize <= 1) return formatUnits(stockUnits, unitName)
  return `${formatBundles(Math.floor(stockUnits / bundleSize))} · ${formatUnits(stockUnits, unitName)}`
}

/** A sold quantity: "2 bundles · 10 stems", or "3 pots" when a bundle is one unit. */
export function formatSold(bundles: number, unitsPerBundle: number, unitName: string): string {
  if (unitsPerBundle <= 1) return formatUnits(bundles, unitName)
  return `${formatBundles(bundles)} · ${formatUnits(bundles * unitsPerBundle, unitName)}`
}

/** "5 stems per bundle", or "Sold singly" when a bundle is one unit. */
export function formatBundleSize(bundleSize: number, unitName: string): string {
  if (bundleSize <= 1) return 'Sold singly'
  return `${formatUnits(bundleSize, unitName)} per bundle`
}

export type PlantStatus = 'inactive' | 'out' | 'low' | 'ok'

export function plantStatus(plant: Pick<Plant, 'active' | 'stock_bundles' | 'is_low'>): PlantStatus {
  if (!plant.active) return 'inactive'
  if (plant.stock_bundles <= 0) return 'out'
  if (plant.is_low) return 'low'
  return 'ok'
}

/** Percentage change from one period to the next, or null when there is no baseline. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

/** "up 12%", "down 4%", "the same as", for the Home summary sentence. */
export function describeChange(current: number, previous: number): string {
  const change = percentChange(current, previous)
  if (change === null) return current === 0 ? 'no change' : 'up from nothing'
  if (change === 0) return 'no change'
  return change > 0 ? `up ${change}%` : `down ${-change}%`
}
