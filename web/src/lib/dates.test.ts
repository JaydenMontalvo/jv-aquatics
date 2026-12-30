import { describe, expect, it } from 'vitest'
import {
  addDays,
  dateOfTimestamp,
  dateToTimestamp,
  daysBetween,
  formatDate,
  formatDayMonth,
  formatDateTime,
  isValidDateString,
  relativeDay,
  toDateString,
  todayString,
} from './dates'

describe('date strings', () => {
  it('formats a local date', () => {
    expect(toDateString(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(todayString(new Date(2026, 11, 30, 0, 1))).toBe('2026-12-30')
  })

  it('validates', () => {
    expect(isValidDateString('2026-02-28')).toBe(true)
    expect(isValidDateString('2026-02-30')).toBe(false)
    expect(isValidDateString('2026-2-3')).toBe(false)
    expect(isValidDateString('yesterday')).toBe(false)
  })
})

describe('day arithmetic', () => {
  it('crosses months, years and leap days', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
  })

  it('counts days between dates in either direction', () => {
    expect(daysBetween('2026-12-01', '2026-12-30')).toBe(29)
    expect(daysBetween('2026-12-30', '2026-12-01')).toBe(-29)
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2)
  })
})

describe('display', () => {
  it('formats dates', () => {
    expect(formatDate('2026-12-30')).toBe('Dec 30, 2026')
    expect(formatDayMonth('2026-01-05')).toBe('Jan 5')
  })

  it('formats a timestamp in local time', () => {
    const local = new Date(2026, 5, 4, 15, 5)
    expect(formatDateTime(local.toISOString())).toBe('Jun 4, 2026, 3:05 PM')
    expect(dateOfTimestamp(local.toISOString())).toBe('2026-06-04')
    expect(dateOfTimestamp('2026-06-04')).toBe('2026-06-04')
  })

  it('describes a day relative to today', () => {
    expect(relativeDay('2026-12-30', '2026-12-30')).toBe('today')
    expect(relativeDay('2026-12-31', '2026-12-30')).toBe('tomorrow')
    expect(relativeDay('2026-12-29', '2026-12-30')).toBe('yesterday')
    expect(relativeDay('2027-01-04', '2026-12-30')).toBe('in 5 days')
    expect(relativeDay('2026-12-27', '2026-12-30')).toBe('3 days ago')
  })
})

describe('dateToTimestamp', () => {
  it('uses the current moment for today and midday for other days', () => {
    const now = new Date(2026, 11, 30, 9, 41, 7)
    expect(dateToTimestamp('2026-12-30', now)).toBe(now.toISOString())
    expect(dateOfTimestamp(dateToTimestamp('2026-12-24', now))).toBe('2026-12-24')
  })
})
