// Métricas agregadas: % de cumplimiento combinando TODOS los objetivos de
// un tipo de período, en las últimas N semanas/meses. Los objetivos
// diarios se "enrollan" a semana/mes (ver aggregateForPeriod) y entran al
// mismo promedio que los objetivos nativos de ese período.
import { supabase } from '../supabaseClient.js'
import { listGoals } from './goals.js'
import { recentPeriodKeys, periodLabel, periodDateRange, dailyKeysInRange, parseDailyKey } from './periods.js'

function startOfDay(dateLike) {
  const d = new Date(dateLike)
  d.setHours(0, 0, 0, 0)
  return d
}

// Trae en una sola query todos los goal_logs de varios objetivos a la vez,
// para los period_key pedidos — evita N+1 (una query por objetivo).
async function fetchLogsByGoal(goalIds, periodKeys) {
  const byGoal = new Map()
  if (goalIds.length === 0 || periodKeys.length === 0) return byGoal

  const { data, error } = await supabase
    .from('goal_logs')
    .select('goal_id, period_key, count')
    .in('goal_id', goalIds)
    .in('period_key', periodKeys)
  if (error) throw error

  for (const row of data) {
    if (!byGoal.has(row.goal_id)) byGoal.set(row.goal_id, new Map())
    byGoal.get(row.goal_id).set(row.period_key, row.count)
  }
  return byGoal
}

function goalRate(goal, count) {
  const target = goal.mode === 'counter' ? goal.target_count : 1
  return Math.min(count / target, 1)
}

async function aggregateForPeriod(period, count, goals) {
  const keys = recentPeriodKeys(period, count)
  const ranges = new Map(keys.map((key) => [key, periodDateRange(period, key)]))

  const nativeGoals = goals.filter((g) => g.period === period)
  const dailyGoals = goals.filter((g) => g.period === 'daily')

  const allDailyKeys = new Set()
  for (const { start, end } of ranges.values()) {
    for (const dKey of dailyKeysInRange(start, end)) allDailyKeys.add(dKey)
  }

  const [nativeLogs, dailyLogs] = await Promise.all([
    fetchLogsByGoal(nativeGoals.map((g) => g.id), keys),
    fetchLogsByGoal(dailyGoals.map((g) => g.id), [...allDailyKeys]),
  ])

  return keys.map((key) => {
    const { start, end } = ranges.get(key)
    const rates = []

    for (const goal of nativeGoals) {
      if (startOfDay(goal.created_at) > end) continue
      const logged = nativeLogs.get(goal.id)?.get(key) ?? 0
      rates.push(goalRate(goal, logged))
    }

    const dKeysForThisPeriod = dailyKeysInRange(start, end)
    for (const goal of dailyGoals) {
      const createdDay = startOfDay(goal.created_at)
      if (createdDay > end) continue

      // Solo cuentan los días del período en los que el objetivo ya existía.
      const applicableDays = dKeysForThisPeriod.filter((dKey) => parseDailyKey(dKey) >= createdDay)
      if (applicableDays.length === 0) continue

      const goalLogs = dailyLogs.get(goal.id)
      const doneDays = applicableDays.filter((dKey) => (goalLogs?.get(dKey) ?? 0) >= 1).length
      rates.push(doneDays / applicableDays.length)
    }

    return {
      key,
      label: periodLabel(period, key),
      rate: rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null,
      goalCount: rates.length,
    }
  })
}

export async function getAggregatedMetrics({ weeklyCount = 8, monthlyCount = 6 } = {}) {
  const goals = await listGoals()
  const [weekly, monthly] = await Promise.all([
    aggregateForPeriod('weekly', weeklyCount, goals),
    aggregateForPeriod('monthly', monthlyCount, goals),
  ])
  return { weekly, monthly }
}
