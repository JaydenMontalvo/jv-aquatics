import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { contrastRatio, parseOklch, readTokens, relativeLuminance } from '../lib/contrast'

const css = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8')
const themes = { light: readTokens(css, ':root'), dark: readTokens(css, "[data-theme='dark']") }

const TEXT = ['text', 'text-muted', 'text-faint', 'accent-text', 'warn', 'problem']
const SURFACES = ['bg', 'surface', 'sunken']
const PAIRS: [foreground: string, background: string][] = [
  ...TEXT.flatMap((foreground) => SURFACES.map((background): [string, string] => [foreground, background])),
  ['on-accent', 'accent'],
  ['on-accent', 'accent-hover'],
  ['text', 'accent-wash'],
  ['accent-text', 'accent-wash'],
  ['text', 'warn-wash'],
  ['warn', 'warn-wash'],
  ['text', 'problem-wash'],
  ['problem', 'problem-wash'],
]

describe('colour maths', () => {
  it('matches known values', () => {
    const white = parseOklch('oklch(1 0 0)')
    const black = parseOklch('oklch(0 0 0)')
    if (!white || !black) throw new Error('could not parse')
    expect(relativeLuminance(white)).toBeCloseTo(1, 3)
    expect(contrastRatio(white, black)).toBeCloseTo(21, 1)
    // #777777 is oklch(0.5693 0 0) and has a 4.48:1 ratio on white.
    expect(contrastRatio({ l: 0.5693, c: 0, h: 0 }, white)).toBeCloseTo(4.48, 1)
  })

  it('reads percentages and decimals', () => {
    expect(parseOklch('oklch(45% 0.08 190)')).toEqual({ l: 0.45, c: 0.08, h: 190 })
    expect(parseOklch('#fff')).toBeNull()
  })
})

describe.each(Object.entries(themes))('%s theme', (_name, tokens) => {
  it.each(PAIRS)('%s on %s is at least 4.5:1', (foreground, background) => {
    const front = tokens[foreground]
    const back = tokens[background]
    if (!front || !back) throw new Error(`Missing token ${foreground} or ${background}`)
    expect(contrastRatio(front, back)).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps the focus ring visible against every surface (3:1)', () => {
    for (const surface of SURFACES) {
      const ring = tokens.focus
      const back = tokens[surface]
      if (!ring || !back) throw new Error('Missing token')
      expect(contrastRatio(ring, back)).toBeGreaterThanOrEqual(3)
    }
  })
})
