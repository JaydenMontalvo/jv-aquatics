import { useCurrency } from '../hooks/useShop'
import { useTicker } from '../hooks/useTicker'
import { formatMoney } from '../lib/money'
import { formatNumber, formatStock } from '../lib/units'
import type { Plant } from '../types'

/** A count that ticks over when it changes in place. */
export function TickedNumber({ value }: { value: number }) {
  return <>{formatNumber(useTicker(value))}</>
}

/** An amount of money that ticks over when it changes in place. */
export function TickedMoney({ cents }: { cents: number }) {
  const currency = useCurrency()
  return <>{formatMoney(useTicker(cents), currency)}</>
}

/** A plant's stock in the owner's words, ticking over after a sale or an adjustment. */
export function StockAmount({ plant }: { plant: Pick<Plant, 'stock_units' | 'bundle_size' | 'unit_name'> }) {
  return <>{formatStock(useTicker(plant.stock_units), plant.bundle_size, plant.unit_name)}</>
}
