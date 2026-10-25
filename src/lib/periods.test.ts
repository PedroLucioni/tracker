import { describe, expect, it } from 'vitest'
import { dailyKeysInRange, parseDailyKey, periodDateRange, periodKey, recentPeriodKeys } from './periods'

describe('period helpers — characterization baseline', () => {
  it('keeps daily, weekly and monthly keys stable', () => {
    const date = new Date(2026, 9, 24)
    expect(periodKey('daily', date)).toBe('2026-10-24')
    expect(periodKey('weekly', date)).toBe('2026-W43')
    expect(periodKey('monthly', date)).toBe('2026-10')
  })

  it('uses the ISO week year across calendar-year boundaries', () => {
    expect(periodKey('weekly', new Date(2024, 11, 31))).toBe('2025-W01')
  })

  it('parses daily keys as local dates without UTC drift', () => {
    const parsed = parseDailyKey('2026-10-24')
    expect([parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), parsed.getHours()]).toEqual([2026, 9, 24, 0])
  })

  it('resolves inclusive weekly and monthly ranges', () => {
    const week = periodDateRange('weekly', '2026-W43')
    const month = periodDateRange('monthly', '2026-10')
    expect([periodKey('daily', week.start), periodKey('daily', week.end)]).toEqual(['2026-10-19', '2026-10-25'])
    expect([periodKey('daily', month.start), periodKey('daily', month.end)]).toEqual(['2026-10-01', '2026-10-31'])
  })

  it('returns inclusive daily keys and chronological recent periods', () => {
    expect(dailyKeysInRange(new Date(2026, 9, 19), new Date(2026, 9, 21))).toEqual([
      '2026-10-19', '2026-10-20', '2026-10-21',
    ])
    expect(recentPeriodKeys('weekly', 3, new Date(2026, 9, 24))).toEqual(['2026-W41', '2026-W42', '2026-W43'])
  })
})
