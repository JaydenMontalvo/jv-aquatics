const DAY_MS = 86_400_000

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** The local calendar date as YYYY-MM-DD. */
export function toDateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function todayString(now: Date = new Date()): string {
  return toDateString(now)
}

/** Parses YYYY-MM-DD as a local date at midday, which keeps day arithmetic clear of DST. */
export function parseDate(value: string): Date {
  const [year = 1970, month = 1, day = 1] = value.slice(0, 10).split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  return toDateString(parseDate(value)) === value
}

export function addDays(value: string, days: number): string {
  const date = parseDate(value)
  date.setDate(date.getDate() + days)
  return toDateString(date)
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / DAY_MS)
}

/** The local date a timestamp falls on. Plain dates pass through unchanged. */
export function dateOfTimestamp(value: string): string {
  if (value.length === 10) return value
  return toDateString(new Date(value))
}

/** A date picked in a form, sent as a timestamp: now for today, midday for other days. */
export function dateToTimestamp(value: string, now: Date = new Date()): string {
  if (value === toDateString(now)) return now.toISOString()
  return parseDate(value).toISOString()
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Dec 30, 2026" from a date or a timestamp. */
export function formatDate(value: string): string {
  const date = parseDate(dateOfTimestamp(value))
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`
}

/** "Dec 30", for dense tables and chart axes. */
export function formatDayMonth(value: string): string {
  const date = parseDate(dateOfTimestamp(value))
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`
}

/** "Dec 30, 2026, 3:05 PM" in local time. */
export function formatDateTime(value: string): string {
  const date = new Date(value)
  const hours = date.getHours()
  const clock = `${hours % 12 === 0 ? 12 : hours % 12}:${pad(date.getMinutes())} ${hours < 12 ? 'AM' : 'PM'}`
  return `${formatDate(toDateString(date))}, ${clock}`
}

/** "today", "tomorrow", "in 5 days", "yesterday", "3 days ago". */
export function relativeDay(value: string, today: string): string {
  const days = daysBetween(today, dateOfTimestamp(value))
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday'
  return days > 0 ? `in ${days} days` : `${-days} days ago`
}
