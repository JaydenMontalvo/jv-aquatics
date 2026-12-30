import { describe, expect, it } from 'vitest'
import type { ShopFacts } from './gettingStarted'
import { allDone, gettingStartedSteps, nextStep } from './gettingStarted'

const empty: ShopFacts = { plants: 0, sales: 0, etsyConnected: false, etsySales: 0, conversations: 0 }

describe('gettingStartedSteps', () => {
  it('starts a new shop with four steps to do, plants first', () => {
    const steps = gettingStartedSteps(empty)
    expect(steps.map((step) => step.id)).toEqual(['plants', 'sales', 'etsy', 'assistant'])
    expect(steps.some((step) => step.done)).toBe(false)
    expect(nextStep(steps)?.id).toBe('plants')
  })

  it('ticks each step from what the shop holds', () => {
    const steps = gettingStartedSteps({ ...empty, plants: 12, sales: 3 })
    expect(steps.map((step) => step.done)).toEqual([true, true, false, false])
    expect(nextStep(steps)?.id).toBe('etsy')
  })

  it('counts Etsy as done when connected or when Etsy sales exist', () => {
    const done = (facts: Partial<ShopFacts>) => gettingStartedSteps({ ...empty, ...facts })[2]?.done
    expect(done({ etsyConnected: true })).toBe(true)
    expect(done({ etsySales: 1 })).toBe(true)
    expect(done({ sales: 5 })).toBe(false)
  })

  it('knows when everything is done', () => {
    const steps = gettingStartedSteps({ plants: 1, sales: 1, etsyConnected: true, etsySales: 0, conversations: 1 })
    expect(allDone(steps)).toBe(true)
    expect(nextStep(steps)).toBeUndefined()
  })
})
