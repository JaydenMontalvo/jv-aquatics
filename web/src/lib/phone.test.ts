import { describe, expect, it } from 'vitest'
import type { Plant } from '../types'
import { batchProgress, countChange, orderForCounting, saleSum, searchPlants } from './flows'
import { backTarget, depthOf, tabFor } from './nav'
import { cleanPin, isCompletePin, pinBoxes } from './pin'

function plant(name: string, stock: number, extra: Partial<Plant> = {}): Plant {
  return {
    id: name.length,
    name,
    scientific_name: null,
    category: 'stem',
    unit_name: 'stem',
    bundle_size: 5,
    stock_units: stock,
    stock_bundles: Math.floor(stock / 5),
    low_stock_bundles: 3,
    is_low: Math.floor(stock / 5) <= 3,
    price_cents: 650,
    cost_cents: null,
    catalog_id: null,
    active: true,
    notes: null,
    created_at: '',
    updated_at: '',
    ...extra,
  }
}

describe('PIN entry', () => {
  it('keeps digits only, up to six', () => {
    expect(cleanPin('01 73-24')).toBe('017324')
    expect(cleanPin('12345678')).toBe('123456')
    expect(cleanPin('abc')).toBe('')
  })

  it('knows when the PIN is complete', () => {
    expect(isCompletePin('01732')).toBe(false)
    expect(isCompletePin('017324')).toBe(true)
  })

  it('lays the PIN out as six boxes', () => {
    expect(pinBoxes('01')).toEqual(['0', '1', '', '', '', ''])
  })
})

describe('tab bar', () => {
  it('lights the tab a screen belongs to', () => {
    expect(tabFor('/')).toBe('/')
    expect(tabFor('/plants/12')).toBe('/plants')
    expect(tabFor('/sales')).toBe('/sales')
    expect(tabFor('/growing')).toBe('/growing')
    for (const path of ['/more', '/assistant/3', '/insights', '/money', '/import', '/settings']) {
      expect(tabFor(path)).toBe('/more')
    }
  })

  it('gives detail screens a way back, and top-level screens none', () => {
    expect(backTarget('/')).toBeNull()
    expect(backTarget('/plants')).toBeNull()
    expect(backTarget('/more')).toBeNull()
    expect(backTarget('/plants/12')).toEqual({ to: '/plants', label: 'Plants' })
    expect(backTarget('/money')).toEqual({ to: '/more', label: 'More' })
    expect(backTarget('/assistant/3')).toEqual({ to: '/assistant', label: 'Assistant' })
  })

  it('orders screens by depth so travel has a direction', () => {
    expect(depthOf('/')).toBe(0)
    expect(depthOf('/plants')).toBe(0)
    expect(depthOf('/plants/12')).toBe(1)
    expect(depthOf('/more')).toBe(0)
    expect(depthOf('/settings')).toBe(1)
    expect(depthOf('/assistant/3')).toBe(2)
  })
})

describe('logging a sale', () => {
  it('works out units, total and what is left', () => {
    expect(saleSum(plant('Rotala', 120), 4, 5, 650)).toEqual({ units: 20, totalCents: 2600, left: 100, enough: true })
  })

  it('flags a sale bigger than the stock', () => {
    expect(saleSum(plant('Rotala', 12), 3, 5, 650)).toMatchObject({ units: 15, left: -3, enough: false })
  })
})

describe('counting stock', () => {
  it('says what was and what will be, and the difference to save', () => {
    expect(countChange(plant('Rotala', 120), 96)).toEqual({ delta: -24, summary: 'Was 120 stems, now 96 stems.' })
    expect(countChange(plant('Rotala', 5), 6)).toEqual({ delta: 1, summary: 'Was 5 stems, now 6 stems.' })
  })

  it('has nothing to change when the count matches', () => {
    expect(countChange(plant('Rotala', 120), 120)).toEqual({
      delta: 0,
      summary: 'Already 120 stems. Nothing to change.',
    })
  })

  it('corrects an oversold plant back up', () => {
    expect(countChange(plant('Moss', -2), 3).delta).toBe(5)
  })

  it('puts out-of-stock and running-low plants first', () => {
    const ordered = orderForCounting([
      plant('Wisteria', 100),
      plant('Bacopa', 12),
      plant('Anubias', 0),
      plant('Crypt', 90),
    ])
    expect(ordered.map((item) => item.name)).toEqual(['Anubias', 'Bacopa', 'Crypt', 'Wisteria'])
  })
})

describe('finding a plant', () => {
  const plants = [
    plant('Java Fern', 4, { scientific_name: 'Microsorum pteropus' }),
    plant('Java Moss', 20),
    plant('Rotala', 9),
  ]

  it('matches on name or scientific name, ignoring case', () => {
    expect(searchPlants(plants, 'java').map((item) => item.name)).toEqual(['Java Fern', 'Java Moss'])
    expect(searchPlants(plants, 'MICRO').map((item) => item.name)).toEqual(['Java Fern'])
    expect(searchPlants(plants, '  ')).toHaveLength(3)
    expect(searchPlants(plants, 'zzz')).toEqual([])
  })
})

describe('batch progress', () => {
  it('measures how far along a batch is', () => {
    expect(batchProgress({ started_on: '2026-12-01', expected_ready_on: '2026-12-21' }, '2026-12-11')).toEqual({
      fraction: 0.5,
      label: 'Ready in 10 days',
      overdue: false,
    })
  })

  it('handles ready today, overdue and no date', () => {
    expect(batchProgress({ started_on: '2026-12-01', expected_ready_on: '2026-12-21' }, '2026-12-21').label).toBe(
      'Ready today',
    )
    expect(batchProgress({ started_on: '2026-12-01', expected_ready_on: '2026-12-21' }, '2026-12-24')).toEqual({
      fraction: 1,
      label: '3 days overdue',
      overdue: true,
    })
    expect(batchProgress({ started_on: '2026-12-01', expected_ready_on: null }, '2026-12-24').label).toBe(
      'No ready date',
    )
  })
})
