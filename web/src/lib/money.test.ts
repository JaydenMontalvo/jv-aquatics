import { describe, expect, it } from 'vitest'
import { centsToInput, formatMoney, formatMoneyRounded, parseMoney } from './money'

describe('formatMoney', () => {
  it('shows cents as dollars', () => {
    expect(formatMoney(450)).toBe('$4.50')
    expect(formatMoney(0)).toBe('$0.00')
    expect(formatMoney(123456)).toBe('$1,234.56')
  })

  it('uses the shop currency and survives an unknown one', () => {
    expect(formatMoney(450, 'CAD')).toBe('CA$4.50')
    expect(formatMoney(450, 'not-a-code')).toBe('$4.50')
  })

  it('rounds to whole dollars for summaries', () => {
    expect(formatMoneyRounded(123456)).toBe('$1,235')
  })
})

describe('parseMoney', () => {
  it('reads the ways a person types a price', () => {
    expect(parseMoney('4.50')).toBe(450)
    expect(parseMoney('4.5')).toBe(450)
    expect(parseMoney('4')).toBe(400)
    expect(parseMoney(' $4.50 ')).toBe(450)
    expect(parseMoney('1,200.00')).toBe(120000)
    expect(parseMoney('.75')).toBe(75)
    expect(parseMoney('0')).toBe(0)
  })

  it('does not lose a cent to floating point', () => {
    expect(parseMoney('4.35')).toBe(435)
    expect(parseMoney('19.99')).toBe(1999)
  })

  it('rejects things that are not amounts', () => {
    for (const text of ['', ' ', '.', 'abc', '4.505', '-3', '4,50.1.2', '1e3']) {
      expect(parseMoney(text)).toBeNull()
    }
  })
})

describe('centsToInput', () => {
  it('round-trips with parseMoney', () => {
    expect(centsToInput(450)).toBe('4.50')
    expect(centsToInput(null)).toBe('')
    expect(parseMoney(centsToInput(1999))).toBe(1999)
  })
})
