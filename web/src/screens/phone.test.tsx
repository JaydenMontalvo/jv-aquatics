import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Card, Row, Rows } from '../components/Card'
import { createDb } from '../api/mock/seed'
import { dashboard } from '../api/mock/insights'
import { needsYou } from './Home'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const NOW = new Date(2026, 11, 30, 14, 0, 0)

describe('lists on a phone', () => {
  it('no screen, dialog or shared component draws a table, except assistant Markdown', () => {
    const offenders: string[] = []
    for (const folder of ['./', '../dialogs/', '../components/']) {
      for (const file of readdirSync(here(folder))) {
        if (!file.endsWith('.tsx') || file.includes('.test.') || file === 'Markdown.tsx') continue
        if (/<table[\s>]/.test(readFileSync(here(folder + file), 'utf8'))) offenders.push(folder + file)
      }
    }
    expect(offenders).toEqual([])
  })

  it('a row is one tap target with a name line and a facts line', () => {
    const html = renderToStaticMarkup(
      <Card title="Plants">
        <Rows>
          <Row title="Rotala" sub="24 bundles · 120 stems" end="OK" to="/plants/5" />
          <Row title="Java Fern" sub="4 plants" />
        </Rows>
      </Card>,
    )
    expect(html).toContain('<a href="#/plants/5" class="row">')
    expect(html).toContain('<span class="row-title">Rotala</span><span class="row-sub">24 bundles · 120 stems</span>')
    expect(html).toContain('<div class="row">')
    expect(html).not.toContain('<table')
    expect((html.match(/class="chevron"/g) ?? []).length).toBe(1)
  })
})

describe('the "Needs you" card', () => {
  const db = createDb(NOW, 'default', () => NOW)

  it('lists only what is waiting, each with somewhere to go', () => {
    const rows = needsYou(dashboard(db))
    expect(rows.map((row) => row.key)).toEqual(['count', 'low', 'match', 'suggest', 'overdue'])
    expect(rows.find((row) => row.key === 'match')).toMatchObject({ title: '7 Etsy sales to match', to: '/sales' })
    expect(rows.find((row) => row.key === 'count')?.title).toBe('1 plant needs counting')
  })

  it('is empty when nothing is waiting', () => {
    const empty = createDb(NOW, 'empty', () => NOW)
    expect(needsYou(dashboard(empty))).toEqual([])
  })
})
