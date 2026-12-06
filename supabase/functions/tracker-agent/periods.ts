export type Period = 'daily' | 'weekly' | 'monthly'

export const timeZone = 'America/Argentina/Buenos_Aires'
const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const dayMs = 86_400_000

export function localDate(date = new Date()): string {
  const parts = Object.fromEntries(calendar.formatToParts(date).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function utcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`)
}

export function addDays(date: string, days: number): string {
  return dateKey(new Date(utcDate(date).getTime() + days * dayMs))
}

export function dayOfWeek(date: string): number {
  return utcDate(date).getUTCDay() || 7
}

export function weekStart(date: string): string {
  return addDays(date, 1 - dayOfWeek(date))
}

export function periodKey(period: Period, date = localDate()): string {
  if (period === 'daily') return date
  if (period === 'monthly') return date.slice(0, 7)
  const thursday = utcDate(addDays(date, 4 - dayOfWeek(date)))
  const year = thursday.getUTCFullYear()
  const yearStart = utcDate(`${String(year).padStart(4, '0')}-01-01`)
  const week = Math.ceil(((thursday.getTime() - yearStart.getTime()) / dayMs + 1) / 7)
  return `${year}-W${String(week).padStart(2, '0')}`
}

export function recentPeriods(period: Period, count: number, today: string) {
  return Array.from({ length: count }, (_, index) => {
    const ago = count - index - 1
    if (period === 'daily') {
      const date = addDays(today, -ago)
      return { key: date, from: date, to: date }
    }
    if (period === 'weekly') {
      const from = addDays(weekStart(today), -ago * 7)
      return { key: periodKey(period, from), from, to: addDays(from, 6) }
    }
    const month = utcDate(`${today.slice(0, 7)}-01`)
    month.setUTCMonth(month.getUTCMonth() - ago)
    const from = dateKey(month)
    month.setUTCMonth(month.getUTCMonth() + 1, 0)
    return { key: periodKey(period, from), from, to: dateKey(month) }
  })
}

// First instant of the local date. Uses the IANA zone even for historical DST changes.
export function startOfLocalDay(date: string): string {
  const utc = utcDate(date).getTime()
  let before = utc - dayMs
  let after = utc + dayMs
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2)
    if (localDate(new Date(middle)) < date) before = middle
    else after = middle
  }
  return new Date(after).toISOString()
}
