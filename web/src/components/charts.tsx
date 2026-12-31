import { useCurrency } from '../hooks/useShop'
import { formatDayMonth } from '../lib/dates'
import { formatMoney, formatMoneyRounded } from '../lib/money'
import { formatBundles } from '../lib/units'
import type { Overview, Trend } from '../types'
import './charts.css'

const HEIGHT = 170
const LEFT = 46
const BOTTOM = 24
const TOP = 10

/** Rounds a maximum up to a tidy axis value (1, 2 or 5 times a power of ten). */
export function niceCeiling(value: number): number {
  if (value <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const scaled = value / magnitude
  const step = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10
  return step * magnitude
}

/**
 * Takings per week as bars. It is drawn at a phone's width so the labels stay readable
 * there, and simply scales up on a wider screen. Each bar carries its figures as a tooltip.
 */
export function WeeklyRevenueChart({ weeks }: { weeks: Overview['by_week'] }) {
  const currency = useCurrency()
  const WIDTH = 360
  const top = niceCeiling(Math.max(...weeks.map((week) => week.revenue_cents), 100) / 100) * 100
  const plotWidth = WIDTH - LEFT
  const plotHeight = HEIGHT - TOP - BOTTOM
  const step = plotWidth / Math.max(weeks.length, 1)
  const barWidth = Math.max(2, Math.min(22, step * 0.64))
  const labelEvery = Math.ceil(weeks.length / 4)
  const total = weeks.reduce((sum, week) => sum + week.revenue_cents, 0)

  return (
    <svg
      className="chart"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={`Takings by week over ${weeks.length} weeks, ${formatMoney(total, currency)} in total.`}
    >
      {[0, 0.5, 1].map((fraction) => {
        const y = TOP + plotHeight * (1 - fraction)
        return (
          <g key={fraction}>
            <line className={fraction === 0 ? 'chart-axis' : 'chart-grid'} x1={LEFT} x2={WIDTH} y1={y} y2={y} />
            <text className="chart-label" x={LEFT - 8} y={y + 4} textAnchor="end">
              {formatMoneyRounded(top * fraction, currency)}
            </text>
          </g>
        )
      })}
      {weeks.map((week, index) => {
        const height = (week.revenue_cents / top) * plotHeight
        const x = LEFT + step * index + (step - barWidth) / 2
        return (
          <g key={week.week_start}>
            <rect
              className="chart-bar"
              style={{ animationDelay: `${index * 18}ms` }}
              x={x}
              y={TOP + plotHeight - height}
              width={barWidth}
              height={height}
            >
              <title>{`Week of ${formatDayMonth(week.week_start)}: ${formatMoney(week.revenue_cents, currency)}, ${formatBundles(week.bundles)}`}</title>
            </rect>
            {index % labelEvery === 0 && (
              <text className="chart-label" x={x + barWidth / 2} y={HEIGHT - 6} textAnchor="middle">
                {formatDayMonth(week.week_start)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

/** A small line showing how search interest has moved. */
export function Sparkline({ points, label }: { points: Trend['points']; label: string }) {
  const width = 160
  const height = 36
  const values = points.map((point) => point.value)
  const max = Math.max(...values)
  const min = Math.min(...values)
  const span = Math.max(max - min, 1)
  const path = values
    .map((value, index) => {
      const x = (index / Math.max(values.length - 1, 1)) * (width - 4) + 2
      const y = height - 3 - ((value - min) / span) * (height - 6)
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={label}
    >
      <path d={path} pathLength={1} />
    </svg>
  )
}

/** A thin horizontal bar for a share or a score out of `max`. */
export function Meter({ value, max = 100, label }: { value: number; max?: number; label: string }) {
  const percent = Math.max(0, Math.min(100, (value / max) * 100))
  return (
    <span className="meter" role="img" aria-label={label}>
      <span style={{ width: `${percent}%` }} />
    </span>
  )
}
