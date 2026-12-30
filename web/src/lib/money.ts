/** Formats integer cents as currency, for example 450 becomes "$4.50". */
export function formatMoney(cents: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100)
  } catch {
    // An unknown currency code in settings should not break every screen.
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100)
  }
}

/** Whole-dollar format for chart axes and summaries where cents are noise. */
export function formatMoneyRounded(cents: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(
      Math.round(cents / 100),
    )
  } catch {
    return `$${Math.round(cents / 100)}`
  }
}

/**
 * Reads what a person types into a price box ("4.50", "$4.5", "1,200", " 4 ") and returns
 * cents, or null when it is not a usable amount. Works on the digits rather than on
 * floats so 4.35 never becomes 434.
 */
export function parseMoney(text: string): number | null {
  const cleaned = text.trim().replace(/^\$/, '').replace(/,/g, '').trim()
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(cleaned)
  if (!match || cleaned === '' || cleaned === '.') return null
  const dollars = match[1] === '' ? 0 : Number(match[1])
  const cents = Number((match[2] ?? '').padEnd(2, '0'))
  const total = dollars * 100 + cents
  return Number.isSafeInteger(total) ? total : null
}

/** The value to put back into a price box: 450 becomes "4.50". */
export function centsToInput(cents: number | null): string {
  return cents === null ? '' : (cents / 100).toFixed(2)
}
