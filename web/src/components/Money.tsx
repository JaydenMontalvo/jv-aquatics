import { useCurrency } from '../hooks/useShop'
import { formatMoney } from '../lib/money'

/** An amount in the shop's currency. A missing amount shows as "Not set". */
export function Money({ cents }: { cents: number | null }) {
  const currency = useCurrency()
  if (cents === null) return <span className="faint sans">Not set</span>
  return <>{formatMoney(cents, currency)}</>
}
