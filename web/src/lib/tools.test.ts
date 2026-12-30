import { describe, expect, it } from 'vitest'
import { describeToolInput, toolLabel } from './tools'

describe('toolLabel', () => {
  it('names the real tools in plain words', () => {
    expect(toolLabel('stock_report')).toBe('Checked stock levels')
    expect(toolLabel('propose_change')).toBe('Filed a suggestion')
    expect(toolLabel('growing_candidates')).toBe('Scored plants to grow next')
  })

  it('falls back to readable words for a tool it has not seen', () => {
    expect(toolLabel('count_fish')).toBe('Count fish')
  })
})

describe('describeToolInput', () => {
  it('says nothing for an empty input', () => {
    expect(describeToolInput({})).toBe('')
    expect(describeToolInput(null)).toBe('')
  })

  it('reads periods and plants as phrases', () => {
    expect(describeToolInput({ days: 60 })).toBe('last 60 days')
    expect(describeToolInput({ plant: 'Monte Carlo' })).toBe('plant: Monte Carlo')
    expect(describeToolInput({ days: 90, limit: 5, channel: 'side' })).toBe('last 90 days, top 5, in person')
  })

  it('looks up a plant by its number', () => {
    const names = (id: number) => (id === 13 ? 'Monte Carlo' : undefined)
    expect(describeToolInput({ plant_id: 13 }, names)).toBe('plant: Monte Carlo')
    expect(describeToolInput({ plant_id: 99 }, names)).toBe('plant: one of yours')
  })

  it('leaves out the text the assistant wrote for the owner', () => {
    const input = {
      kind: 'start_propagation',
      plant: 'Monte Carlo',
      expected_units: 8,
      summary: 'Start a batch.',
      rationale: 'Stock is low.',
    }
    expect(describeToolInput(input)).toBe('start a propagation batch, plant: Monte Carlo, expected units: 8')
  })

  it('never prints raw structures', () => {
    expect(describeToolInput({ filters: { a: 1 }, status: 'growing', include_inactive: true, hidden: false })).toBe(
      'status: growing, include inactive',
    )
  })
})
