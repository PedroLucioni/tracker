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
