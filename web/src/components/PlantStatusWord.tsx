import type { PlantStatus } from '../lib/units'
import { plantStatus } from '../lib/units'
import type { Plant, StockStatus } from '../types'
import { STOCK_STATUS_WORDS } from '../lib/labels'
import type { Tone } from './StatusWord'
import { StatusWord } from './StatusWord'

const PLANT_STATUS: Record<PlantStatus, [Tone, string]> = {
  inactive: ['neutral', 'Not for sale'],
  out: ['problem', 'Out of stock'],
  low: ['warn', 'Running low'],
  ok: ['ok', 'OK'],
}

export function PlantStatusWord({ plant }: { plant: Plant }) {
  const [tone, word] = PLANT_STATUS[plantStatus(plant)]
  return <StatusWord tone={tone}>{word}</StatusWord>
}

const STOCK_TONES: Record<StockStatus, Tone> = {
  out: 'problem',
  critical: 'problem',
  low: 'warn',
  ok: 'ok',
  overstocked: 'neutral',
  no_sales: 'neutral',
}

export function StockStatusWord({ status }: { status: StockStatus }) {
  return <StatusWord tone={STOCK_TONES[status]}>{STOCK_STATUS_WORDS[status]}</StatusWord>
}
