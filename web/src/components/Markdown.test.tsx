import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { parseInline, parseMarkdown } from '../lib/markdown'
import { Markdown, isNumericColumn } from './Markdown'

const html = (source: string) => renderToStaticMarkup(<Markdown source={source} />)

describe('parseMarkdown', () => {
  it('splits paragraphs on blank lines and joins wrapped lines', () => {
    expect(parseMarkdown('One\ntwo\n\nThree')).toEqual([
      { kind: 'paragraph', content: [{ kind: 'text', text: 'One two' }] },
      { kind: 'paragraph', content: [{ kind: 'text', text: 'Three' }] },
    ])
  })

  it('reads bullet and numbered lists', () => {
    const [bullets, numbers] = parseMarkdown('- a\n- b\n\n1. c\n2. d')
    expect(bullets).toMatchObject({ kind: 'list', ordered: false })
    expect(numbers).toMatchObject({ kind: 'list', ordered: true })
    expect(bullets?.kind === 'list' && bullets.items).toHaveLength(2)
  })

  it('starts a list straight after a paragraph line', () => {
    expect(parseMarkdown('Start these:\n- Java moss').map((block) => block.kind)).toEqual(['paragraph', 'list'])
  })

  it('reads a simple table', () => {
    const [table] = parseMarkdown('| Plant | Bundles |\n|---|---|\n| Java moss | 21 |\n| Rotala | 9 |')
    expect(table?.kind).toBe('table')
    if (table?.kind !== 'table') return
    expect(table.header).toHaveLength(2)
    expect(table.rows).toHaveLength(2)
    expect(table.rows[0]?.[1]).toEqual([{ kind: 'text', text: '21' }])
  })

  it('keeps fenced code as written', () => {
    expect(parseMarkdown('```\n**not bold**\n```')).toEqual([{ kind: 'code', text: '**not bold**' }])
  })
})

describe('parseInline', () => {
  it('finds bold, emphasis and code', () => {
    expect(parseInline('Sell **Java moss** at `$7.00` *today*.')).toEqual([
      { kind: 'text', text: 'Sell ' },
      { kind: 'bold', text: 'Java moss' },
      { kind: 'text', text: ' at ' },
      { kind: 'code', text: '$7.00' },
      { kind: 'text', text: ' ' },
      { kind: 'em', text: 'today' },
      { kind: 'text', text: '.' },
    ])
  })

  it('leaves a lone asterisk alone', () => {
    expect(parseInline('5 * 4 stems')).toEqual([{ kind: 'text', text: '5 * 4 stems' }])
  })
})

describe('Markdown', () => {
  it('renders the supported elements', () => {
    const out = html('# Stock\n\nYou have **12 bundles**.\n\n- one\n- two\n\n| A | B |\n|---|---|\n| 1 | 2 |')
    expect(out).toContain('<h3>Stock</h3>')
    expect(out).toContain('<p>You have <strong>12 bundles</strong>.</p>')
    expect(out).toContain('<ul><li>one</li><li>two</li></ul>')
    expect(out).toContain('<th scope="col" class="num">A</th>')
    expect(out).toContain('<td class="num" data-label="B">2</td>')
  })

  it('never renders raw HTML', () => {
    const out = html(
      'Hello <img src=x onerror="alert(1)"> and <script>alert(2)</script>\n\n- <b>bold?</b>\n\n| <i>x</i> |\n|---|\n| <a href="javascript:alert(3)">y</a> |',
    )
    expect(out).not.toMatch(/<(img|script|b|i|a)[\s>]/)
    expect(out).toContain('&lt;script&gt;alert(2)&lt;/script&gt;')
    expect(out).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;')
  })

  it('does not turn links into anchors', () => {
    expect(html('[click](javascript:alert(1))')).not.toContain('<a')
  })
})

describe('isNumericColumn', () => {
  const rows = parseMarkdown(
    '| Plant | Bundles | Revenue | Time left |\n|---|---|---|---|\n| Rotala | 54 | $386.15 | About 2 weeks |\n| Moss | 9 | $63.00 | Out |',
  )[0]

  it('sets figures apart from words', () => {
    if (rows?.kind !== 'table') throw new Error('expected a table')
    expect([0, 1, 2, 3].map((column) => isNumericColumn(rows.rows, column))).toEqual([false, true, true, false])
  })
})
