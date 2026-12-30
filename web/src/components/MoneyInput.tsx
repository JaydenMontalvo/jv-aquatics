import type { ControlProps } from './Field'
import { useCurrency } from '../hooks/useShop'

type Props = ControlProps & { value: string; onChange: (value: string) => void }

function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat('en-US', { style: 'currency', currency }).formatToParts(0)
    return parts.find((part) => part.type === 'currency')?.value ?? '$'
  } catch {
    return '$'
  }
}

/** A price box with the currency sign shown in front, so "4.50" is all that is typed. */
export function MoneyInput({ value, onChange, ...control }: Props) {
  const currency = useCurrency()
  return (
    <span className="money-input">
      <span aria-hidden="true">{currencySymbol(currency)}</span>
      <input
        {...control}
        className="number"
        inputMode="decimal"
        placeholder="0.00"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </span>
  )
}
