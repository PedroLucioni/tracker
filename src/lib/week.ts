import type { DayOfWeek } from './types'
import { formatDailyLabel, parseDailyKey, periodKey, periodLabel } from './periods'

/**
 * Semana = lunes a domingo en America/Argentina/Buenos_Aires.
 * Todo se maneja con claves de fecha 'YYYY-MM-DD' (como `periodKey('daily')`)
 * y aritmética en UTC, así el resultado no depende de la zona del dispositivo.
 */
export const APP_TIME_ZONE = 'America/Argentina/Buenos_Aires'
/** Argentina no tiene horario de verano: el offset es fijo. */
const ART_OFFSET = '-03:00'
const DAY_MS = 86_400_000

export const DAYS: readonly DayOfWeek[] = [1, 2, 3, 4, 5, 6, 7]
export const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] as const
export const DAY_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const
const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function keyToUtc(key: string) {
  const [year, month, day] = key.split('-').map(Number)
  return Date.UTC(year, month - 1, day)
}

function utcToKey(ms: number) {
  const date = new Date(ms)
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

/** `true` si es una fecha 'YYYY-MM-DD' real (no 2026-02-31). */
export function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  return utcToKey(keyToUtc(value)) === value
}

function zoneParts(date: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date)
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  return { year: read('year'), month: read('month'), day: read('day'), hour: read('hour'), minute: read('minute') }
}

/** Fecha 'YYYY-MM-DD' de un instante, vista desde Buenos Aires. */
export function dateKeyInZone(value: Date | string): string {
  const { year, month, day } = zoneParts(typeof value === 'string' ? new Date(value) : value)
  return `${year}-${month}-${day}`
}

export function todayKey(now = new Date()): string {
  return dateKeyInZone(now)
}

export function addDays(key: string, days: number): string {
  return utcToKey(keyToUtc(key) + days * DAY_MS)
}

/** 1 = lunes … 7 = domingo. */
export function dayOfWeek(key: string): DayOfWeek {
  const day = new Date(keyToUtc(key)).getUTCDay()
  return (day === 0 ? 7 : day) as DayOfWeek
}

/** Lunes de la semana que contiene `key`. Es el `week_start` que exige la base. */
export function weekStartOf(key: string): string {
  return addDays(key, -(dayOfWeek(key) - 1))
}

export function currentWeekStart(now = new Date()): string {
  return weekStartOf(todayKey(now))
}

export function isMonday(key: string): boolean {
  return isDateKey(key) && dayOfWeek(key) === 1
}

export function shiftWeek(weekStart: string, weeks: number): string {
  return addDays(weekStart, weeks * 7)
}

/** Las 7 fechas (lunes → domingo) de la semana. */
export function weekDates(weekStart: string): string[] {
  return DAYS.map((_, index) => addDays(weekStart, index))
}

export function dateForDay(weekStart: string, day: DayOfWeek): string {
  return addDays(weekStart, day - 1)
}

/** Días ya transcurridos de la semana (hoy incluido): 0 si es futura, 7 si ya terminó. */
export function elapsedDaysInWeek(weekStart: string, today: string): number {
  const diff = Math.round((keyToUtc(today) - keyToUtc(weekStart)) / DAY_MS) + 1
  return Math.min(7, Math.max(0, diff))
}

export function formatDayMonth(key: string): string {
  const [, month, day] = key.split('-').map(Number)
  return `${day} ${MONTH_SHORT[month - 1]}`
}

/** "7 – 13 dic" o "28 nov – 4 dic". */
export function formatWeekRange(weekStart: string): string {
  const end = addDays(weekStart, 6)
  const [, startMonth, startDay] = weekStart.split('-').map(Number)
  const [, endMonth] = end.split('-').map(Number)
  return startMonth === endMonth
    ? `${startDay} – ${formatDayMonth(end)}`
    : `${formatDayMonth(weekStart)} – ${formatDayMonth(end)}`
}

/** "2026 · semana 50" a partir del lunes (reusa periods.ts). */
export function formatWeekLabel(weekStart: string): string {
  return periodLabel('weekly', periodKey('weekly', parseDailyKey(weekStart)))
}

/** "Domingo, 6 de diciembre" (reusa periods.ts). */
export function formatDayLong(key: string): string {
  return formatDailyLabel(key)
}

/** Rango [from, to) en ISO UTC del día calendario de Buenos Aires. */
export function dayBounds(key: string): { from: string; to: string } {
  return {
    from: new Date(`${key}T00:00:00${ART_OFFSET}`).toISOString(),
    to: new Date(`${addDays(key, 1)}T00:00:00${ART_OFFSET}`).toISOString(),
  }
}

/** Rango [from, to) en ISO UTC de la semana completa. */
export function weekBounds(weekStart: string): { from: string; to: string } {
  return { from: dayBounds(weekStart).from, to: dayBounds(addDays(weekStart, 6)).to }
}

/** Valor para `<input type="datetime-local">` (hora de Buenos Aires). */
export function toDateTimeInput(value: Date | string): string {
  const { year, month, day, hour, minute } = zoneParts(typeof value === 'string' ? new Date(value) : value)
  return `${year}-${month}-${day}T${hour}:${minute}`
}

/** Inverso de `toDateTimeInput`; `null` si el valor no es válido. */
export function fromDateTimeInput(value: string): string | null {
  const match = value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/)
  if (!match || !isDateKey(match[1])) return null
  const hour = Number(match[2])
  const minute = Number(match[3])
  if (hour > 23 || minute > 59) return null
  return new Date(`${match[1]}T${match[2]}:${match[3]}:00${ART_OFFSET}`).toISOString()
}
