import { deepStrictEqual, strictEqual } from 'node:assert'
import { localDate, periodKey, recentPeriods, startOfLocalDay, weekStart } from './periods.ts'

Deno.test('keys use Buenos Aires time, including the ISO week-year boundary', () => {
  const sunday = localDate(new Date('2021-01-04T02:59:59Z'))
  const monday = localDate(new Date('2021-01-04T03:00:00Z'))
  strictEqual(sunday, '2021-01-03')
  strictEqual(periodKey('daily', sunday), '2021-01-03')
  strictEqual(periodKey('weekly', sunday), '2020-W53')
  strictEqual(periodKey('weekly', monday), '2021-W01')
  strictEqual(periodKey('weekly', '2024-12-30'), '2025-W01')
  strictEqual(weekStart(sunday), '2020-12-28')
  strictEqual(weekStart(monday), '2021-01-04')
  strictEqual(periodKey('monthly', localDate(new Date('2024-03-01T02:59:59Z'))), '2024-02')
})

Deno.test('monthly history has each month once, including February in a leap year', () => {
  deepStrictEqual(recentPeriods('monthly', 2, '2024-03-31'), [
    { key: '2024-02', from: '2024-02-01', to: '2024-02-29' },
    { key: '2024-03', from: '2024-03-01', to: '2024-03-31' },
  ])
  strictEqual(startOfLocalDay('2024-03-01'), '2024-03-01T03:00:00.000Z')
})
