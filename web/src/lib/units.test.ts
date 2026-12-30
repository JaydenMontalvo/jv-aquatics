import { describe, expect, it } from 'vitest'
import {
  describeChange,
  formatBundleSize,
  formatSold,
  formatStock,
  formatUnits,
  percentChange,
  plantStatus,
  pluralize,
} from './units'

describe('pluralize', () => {
  it('handles one, many and awkward endings', () => {
    expect(pluralize('stem', 1)).toBe('stem')
    expect(pluralize('stem', 2)).toBe('stems')
    expect(pluralize('stem', 0)).toBe('stems')
    expect(pluralize('bunch', 3)).toBe('bunches')
    expect(pluralize('moss', 2)).toBe('mosses')
  })
})

describe('formatStock', () => {
  it('shows bundles with the units beside them', () => {
    expect(formatStock(60, 5, 'stem')).toBe('12 bundles · 60 stems')
    expect(formatStock(5, 5, 'stem')).toBe('1 bundle · 5 stems')
  })

  it('counts only whole bundles', () => {
    expect(formatStock(62, 5, 'stem')).toBe('12 bundles · 62 stems')
    expect(formatStock(3, 5, 'stem')).toBe('0 bundles · 3 stems')
  })

  it('drops the bundle count when a bundle is a single unit', () => {
    expect(formatStock(8, 1, 'pot')).toBe('8 pots')
    expect(formatStock(1, 1, 'pot')).toBe('1 pot')
  })

  it('explains empty and negative stock in words', () => {
    expect(formatStock(0, 5, 'stem')).toBe('None')
    expect(formatStock(-5, 10, 'stem')).toBe('Oversold by 5 stems')
  })
})

describe('formatSold and formatBundleSize', () => {
  it('describes a sale', () => {
    expect(formatSold(2, 5, 'stem')).toBe('2 bundles · 10 stems')
    expect(formatSold(3, 1, 'pot')).toBe('3 pots')
    expect(formatUnits(1200, 'stem')).toBe('1,200 stems')
  })

  it('describes a bundle size', () => {
    expect(formatBundleSize(5, 'stem')).toBe('5 stems per bundle')
    expect(formatBundleSize(1, 'pot')).toBe('Sold singly')
  })
})

describe('plantStatus', () => {
  it('puts inactive before out, and out before low', () => {
    expect(plantStatus({ active: false, stock_bundles: 0, is_low: false })).toBe('inactive')
    expect(plantStatus({ active: true, stock_bundles: 0, is_low: true })).toBe('out')
    expect(plantStatus({ active: true, stock_bundles: -1, is_low: true })).toBe('out')
    expect(plantStatus({ active: true, stock_bundles: 2, is_low: true })).toBe('low')
    expect(plantStatus({ active: true, stock_bundles: 9, is_low: false })).toBe('ok')
  })
})

describe('change between periods', () => {
  it('gives a percentage, or null with no baseline', () => {
    expect(percentChange(120, 100)).toBe(20)
    expect(percentChange(75, 100)).toBe(-25)
    expect(percentChange(10, 0)).toBeNull()
  })

  it('puts it in words', () => {
    expect(describeChange(120, 100)).toBe('up 20%')
    expect(describeChange(75, 100)).toBe('down 25%')
    expect(describeChange(100, 100)).toBe('no change')
    expect(describeChange(10, 0)).toBe('up from nothing')
    expect(describeChange(0, 0)).toBe('no change')
  })
})
