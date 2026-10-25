import type { Period } from './types'

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function isoWeekInfo(date: Date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
  return { year: d.getUTCFullYear(), week }
}

function isoWeekMonday(year: number, week: number) {
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const jan4Day = jan4.getUTCDay() || 7
  const week1Monday = new Date(jan4)
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1))
  const monday = new Date(week1Monday)
  monday.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7)
  return new Date(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate())
}

export function periodKey(period: Period, date = new Date()) {
  if (period === 'daily') return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  if (period === 'weekly') {
    const { year, week } = isoWeekInfo(date)
    return `${year}-W${pad(week)}`
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
}

export function periodLabel(period: Period, key: string) {
  if (period === 'daily') return key
  if (period === 'weekly') return key.replace('-W', ' · semana ')
  const [year, month] = key.split('-')
  const names = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
  return `${names[Number(month) - 1]} ${year}`
}

export function parseDailyKey(key: string) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function formatDailyLabel(key: string) {
  const text = parseDailyKey(key).toLocaleDateString('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function periodDateRange(period: Exclude<Period, 'daily'>, key: string) {
  if (period === 'weekly') {
    const [year, week] = key.split('-W').map(Number)
    const start = isoWeekMonday(year, week)
    const end = new Date(start)
    end.setDate(end.getDate() + 6)
    return { start, end }
  }
  const [year, month] = key.split('-').map(Number)
  return { start: new Date(year, month - 1, 1), end: new Date(year, month, 0) }
}

export function dailyKeysInRange(start: Date, end: Date) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const effectiveEnd = end > today ? today : end
  const keys: string[] = []
  const cursor = new Date(start)
  cursor.setHours(0, 0, 0, 0)
  while (cursor <= effectiveEnd) {
    keys.push(periodKey('daily', cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return keys
}

export function recentPeriodKeys(period: Period, count: number, from = new Date()) {
  const keys: string[] = []
  for (let i = count - 1; i >= 0; i -= 1) {
    const cursor = new Date(from)
    if (period === 'daily') cursor.setDate(cursor.getDate() - i)
    else if (period === 'weekly') cursor.setDate(cursor.getDate() - i * 7)
    else cursor.setMonth(cursor.getMonth() - i)
    keys.push(periodKey(period, cursor))
  }
  return keys
}
