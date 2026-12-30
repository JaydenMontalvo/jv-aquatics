// Colour maths for checking the design tokens: OKLCH to sRGB, then WCAG contrast.

export type Oklch = { l: number; c: number; h: number }

export function parseOklch(value: string): Oklch | null {
  const match = /oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)/.exec(value)
  if (!match) return null
  const lightness = Number(match[1])
  return { l: match[2] === '%' ? lightness / 100 : lightness, c: Number(match[3]), h: Number(match[4]) }
}

/** Linear-light sRGB channels, clipped to the displayable range. */
export function oklchToLinearSrgb({ l, c, h }: Oklch): [number, number, number] {
  const hue = (h * Math.PI) / 180
  const a = c * Math.cos(hue)
  const b = c * Math.sin(hue)
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const clip = (value: number) => Math.min(1, Math.max(0, value))
  return [
    clip(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
    clip(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
    clip(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
  ]
}

export function relativeLuminance(color: Oklch): number {
  const [r, g, b] = oklchToLinearSrgb(color)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(first: Oklch, second: Oklch): number {
  const a = relativeLuminance(first)
  const b = relativeLuminance(second)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** Reads the `--name: oklch(...)` declarations out of one CSS rule body. */
export function readTokens(css: string, selector: string): Record<string, Oklch> {
  const start = css.indexOf(`${selector} {`)
  if (start === -1) throw new Error(`No rule for ${selector}`)
  const body = css.slice(start, css.indexOf('}', start))
  const tokens: Record<string, Oklch> = {}
  for (const match of body.matchAll(/--([\w-]+):\s*(oklch\([^)]*\))/g)) {
    const color = parseOklch(match[2] ?? '')
    if (color && match[1]) tokens[match[1]] = color
  }
  return tokens
}
