import { describe, expect, it } from 'vitest'
import { emptyToNull, parseWhole } from './forms'

describe('parseWhole', () => {
  it('reads whole numbers and nothing else', () => {
    expect(parseWhole('12')).toBe(12)
    expect(parseWhole(' 1,200 ')).toBe(1200)
    expect(parseWhole('0')).toBe(0)
    for (const text of ['', '4.5', '-3', 'five', '1e3']) expect(parseWhole(text)).toBeNull()
  })
})

describe('emptyToNull', () => {
  it('trims, and turns blank into null', () => {
    expect(emptyToNull('  Back tank ')).toBe('Back tank')
    expect(emptyToNull('   ')).toBeNull()
  })
})
