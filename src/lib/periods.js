// Cálculo de la clave de período (period_key) usada para agrupar logs.
// daily: YYYY-MM-DD · weekly: YYYY-Www (semana ISO) · monthly: YYYY-MM

function pad(n) {
  return String(n).padStart(2, '0')
}

function isoWeekInfo(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7)
  return { year: d.getUTCFullYear(), week }
}

// Inversa de isoWeekInfo: dado año + número de semana ISO, el lunes de esa
// semana (como fecha local, sin componente horario).
function isoWeekMonday(year, week) {
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const jan4Day = jan4.getUTCDay() || 7
  const week1Monday = new Date(jan4)
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1))
  const monday = new Date(week1Monday)
  monday.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7)
  return new Date(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate())
}

export function periodKey(period, date = new Date()) {
  if (period === 'daily') {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  }
  if (period === 'weekly') {
    const { year, week } = isoWeekInfo(date)
    return `${year}-W${pad(week)}`
  }
  if (period === 'monthly') {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`
  }
  throw new Error(`Período desconocido: ${period}`)
}

export function periodLabel(period, key) {
  if (period === 'daily') return key
  if (period === 'weekly') return key.replace('-W', ' · semana ')
  if (period === 'monthly') {
    const [year, month] = key.split('-')
    const nombres = [
      'ene', 'feb', 'mar', 'abr', 'may', 'jun',
      'jul', 'ago', 'sep', 'oct', 'nov', 'dic',
    ]
    return `${nombres[Number(month) - 1]} ${year}`
  }
  return key
}

// Parsea una clave diaria (YYYY-MM-DD) a Date local, evitando el corrimiento
// de huso horario que da `new Date('YYYY-MM-DD')` (la interpreta como UTC).
export function parseDailyKey(key) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

// Etiqueta legible para el header de la vista de historial, ej. "lunes 29 de septiembre".
export function formatDailyLabel(key) {
  const date = parseDailyKey(key)
  const texto = date.toLocaleDateString('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

// Rango de fechas (local, inclusive) que cubre una period_key semanal o
// mensual — para saber qué días diarios "caen dentro" de esa semana/mes.
export function periodDateRange(period, key) {
  if (period === 'weekly') {
    const [yearStr, weekStr] = key.split('-W')
    const start = isoWeekMonday(Number(yearStr), Number(weekStr))
    const end = new Date(start)
    end.setDate(end.getDate() + 6)
    return { start, end }
  }
  if (period === 'monthly') {
    const [yearStr, monthStr] = key.split('-')
    const year = Number(yearStr)
    const month = Number(monthStr)
    const start = new Date(year, month - 1, 1)
    const end = new Date(year, month, 0) // día 0 del mes siguiente = último día de este mes
    return { start, end }
  }
  throw new Error(`periodDateRange no soporta period="${period}"`)
}

// Claves diarias (YYYY-MM-DD) dentro de un rango, recortadas a "hoy" si el
// rango se extiende al futuro (período semanal/mensual todavía en curso).
export function dailyKeysInRange(start, end) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const effectiveEnd = end > today ? today : end

  const keys = []
  const cursor = new Date(start)
  cursor.setHours(0, 0, 0, 0)
  while (cursor <= effectiveEnd) {
    keys.push(periodKey('daily', cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return keys
}

// Devuelve las últimas `count` claves de período, terminando en la actual,
// en orden cronológico ascendente — para armar el eje X de un gráfico.
export function recentPeriodKeys(period, count, from = new Date()) {
  const keys = []
  const d = new Date(from)
  for (let i = count - 1; i >= 0; i--) {
    const cursor = new Date(d)
    if (period === 'daily') cursor.setDate(cursor.getDate() - i)
    else if (period === 'weekly') cursor.setDate(cursor.getDate() - i * 7)
    else if (period === 'monthly') cursor.setMonth(cursor.getMonth() - i)
    keys.push(periodKey(period, cursor))
  }
  return keys
}
