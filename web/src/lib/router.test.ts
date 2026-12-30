import { describe, expect, it } from 'vitest'
import { href, matchPath, parseHash, sectionOf } from './router'

describe('parseHash', () => {
  it('treats an empty hash as home', () => {
    expect(parseHash('')).toEqual({ path: '/', query: {} })
    expect(parseHash('#')).toEqual({ path: '/', query: {} })
    expect(parseHash('#/')).toEqual({ path: '/', query: {} })
  })

  it('splits path and query', () => {
    expect(parseHash('#/sales?view=unmatched&plant=4')).toEqual({
      path: '/sales',
      query: { view: 'unmatched', plant: '4' },
    })
  })

  it('ignores a trailing slash', () => {
    expect(parseHash('#/plants/').path).toBe('/plants')
  })
})

describe('matchPath', () => {
  it('matches fixed paths', () => {
    expect(matchPath('/', '/')).toEqual({})
    expect(matchPath('/plants', '/plants')).toEqual({})
    expect(matchPath('/plants', '/sales')).toBeNull()
  })

  it('captures named parts', () => {
    expect(matchPath('/plants/:id', '/plants/12')).toEqual({ id: '12' })
    expect(matchPath('/plants/:id', '/plants')).toBeNull()
    expect(matchPath('/plants/:id', '/plants/12/edit')).toBeNull()
  })
})

describe('href', () => {
  it('builds hash links and leaves out empty values', () => {
    expect(href('/plants/3')).toBe('#/plants/3')
    expect(href('/sales', { view: 'unmatched', plant: undefined, channel: '' })).toBe('#/sales?view=unmatched')
  })

  it('round-trips through parseHash', () => {
    expect(parseHash(href('/insights', { tab: 'grow' }))).toEqual({ path: '/insights', query: { tab: 'grow' } })
  })
})

describe('sectionOf', () => {
  it('names the navigation section for a path', () => {
    expect(sectionOf('/')).toBe('/')
    expect(sectionOf('/plants/12')).toBe('/plants')
  })
})
