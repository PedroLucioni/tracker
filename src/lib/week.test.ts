import { describe, expect, it } from 'vitest'
import {
  addDays, currentWeekStart, dateKeyInZone, dayBounds, dayOfWeek, elapsedDaysInWeek, formatWeekRange,
  fromDateTimeInput, isDateKey, isMonday, shiftWeek, toDateTimeInput, weekBounds, weekDates, weekStartOf,
} from './week'

describe('week helpers', () => {
  it('computes the Monday of any day of the week', () => {
    expect(weekStartOf('2026-12-07')).toBe('2026-12-07') // lunes
    expect(weekStartOf('2026-12-06')).toBe('2026-11-30') // domingo
    expect(weekStartOf('2026-12-09')).toBe('2026-12-07')
    expect(weekStartOf('2027-01-01')).toBe('2026-12-28') // cruza de año
  })

  it('maps days to 1 = Monday … 7 = Sunday', () => {
    expect(dayOfWeek('2026-12-07')).toBe(1)
    expect(dayOfWeek('2026-12-13')).toBe(7)
    expect(dayOfWeek('2026-12-06')).toBe(7)
  })

  it('does date arithmetic without drifting across month and DST boundaries', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftWeek('2026-12-07', -1)).toBe('2026-11-30')
    expect(shiftWeek('2026-12-07', 2)).toBe('2026-12-21')
  })

  it('lists the 7 dates of a week', () => {
    expect(weekDates('2026-11-30')).toEqual([
      '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06',
    ])
  })

  it('validates date keys and Mondays', () => {
    expect(isDateKey('2026-12-06')).toBe(true)
    expect(isDateKey('2026-02-31')).toBe(false)
    expect(isDateKey('2026-2-3')).toBe(false)
    expect(isMonday('2026-12-07')).toBe(true)
    expect(isMonday('2026-12-08')).toBe(false)
  })

  it('uses Buenos Aires time, not the device zone, to pick the day', () => {
    // 01:30 UTC del lunes 7 = 22:30 del domingo 6 en Buenos Aires.
    expect(dateKeyInZone('2026-12-07T01:30:00Z')).toBe('2026-12-06')
    expect(currentWeekStart(new Date('2026-12-07T01:30:00Z'))).toBe('2026-11-30')
    // 03:00 UTC = 00:00 ART: ya es lunes.
    expect(currentWeekStart(new Date('2026-12-07T03:00:00Z'))).toBe('2026-12-07')
  })

  it('counts elapsed days of a week', () => {
    expect(elapsedDaysInWeek('2026-12-07', '2026-12-07')).toBe(1)
    expect(elapsedDaysInWeek('2026-12-07', '2026-12-09')).toBe(3)
    expect(elapsedDaysInWeek('2026-12-07', '2026-12-20')).toBe(7)
    expect(elapsedDaysInWeek('2026-12-07', '2026-12-06')).toBe(0)
  })

  it('formats the week range', () => {
    expect(formatWeekRange('2026-12-07')).toBe('7 – 13 dic')
    expect(formatWeekRange('2026-11-30')).toBe('30 nov – 6 dic')
  })

  it('builds day and week bounds at ART midnight', () => {
    expect(dayBounds('2026-12-06')).toEqual({ from: '2026-12-06T03:00:00.000Z', to: '2026-12-07T03:00:00.000Z' })
    expect(weekBounds('2026-11-30')).toEqual({ from: '2026-11-30T03:00:00.000Z', to: '2026-12-07T03:00:00.000Z' })
  })

  it('round-trips datetime-local values in Buenos Aires time', () => {
    expect(fromDateTimeInput('2026-12-06T21:15')).toBe('2026-12-07T00:15:00.000Z')
    expect(toDateTimeInput('2026-12-07T00:15:00.000Z')).toBe('2026-12-06T21:15')
    expect(fromDateTimeInput('nope')).toBeNull()
    expect(fromDateTimeInput('2026-12-06T25:00')).toBeNull()
  })
})
