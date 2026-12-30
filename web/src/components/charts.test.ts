import { describe, expect, it } from 'vitest'
import { niceCeiling } from './charts'

describe('niceCeiling', () => {
  it('rounds up to a tidy axis maximum', () => {
    expect(niceCeiling(0)).toBe(1)
    expect(niceCeiling(7)).toBe(10)
    expect(niceCeiling(10)).toBe(10)
    expect(niceCeiling(13)).toBe(20)
    expect(niceCeiling(320)).toBe(500)
    expect(niceCeiling(501)).toBe(1000)
  })
})
