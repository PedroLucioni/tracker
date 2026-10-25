import { supabase } from '../supabaseClient'
import { listGoals } from './goals'
import { dailyKeysInRange, parseDailyKey, periodDateRange, periodLabel, recentPeriodKeys } from './periods'
import type { AggregatedMetrics, AggregatedPoint, Goal, GoalLog, Period } from './types'

function startOfDay(dateLike: string | Date) {
  const date = new Date(dateLike)
  date.setHours(0, 0, 0, 0)
  return date
}

async function fetchLogsByGoal(goalIds: string[], periodKeys: string[]) {
  const byGoal = new Map<string, Map<string, number>>()
  if (goalIds.length === 0 || periodKeys.length === 0) return byGoal
  const { data, error } = await supabase
    .from('goal_logs')
    .select('goal_id, period_key, count')
    .in('goal_id', goalIds)
    .in('period_key', periodKeys)
  if (error) throw error
  for (const row of (data ?? []) as Pick<GoalLog, 'goal_id' | 'period_key' | 'count'>[]) {
    if (!byGoal.has(row.goal_id)) byGoal.set(row.goal_id, new Map())
    byGoal.get(row.goal_id)?.set(row.period_key, row.count)
  }
  return byGoal
}

function goalRate(goal: Goal, count: number) {
  const target = goal.mode === 'counter' ? goal.target_count : 1
  return Math.min(count / target, 1)
}

async function aggregateForPeriod(period: Exclude<Period, 'daily'>, count: number, goals: Goal[]): Promise<AggregatedPoint[]> {
  const keys = recentPeriodKeys(period, count)
  const ranges = new Map(keys.map((key) => [key, periodDateRange(period, key)]))
  const nativeGoals = goals.filter((goal) => goal.period === period)
  const dailyGoals = goals.filter((goal) => goal.period === 'daily')
  const allDailyKeys = new Set<string>()
  for (const range of ranges.values()) {
    for (const key of dailyKeysInRange(range.start, range.end)) allDailyKeys.add(key)
  }
  const [nativeLogs, dailyLogs] = await Promise.all([
    fetchLogsByGoal(nativeGoals.map((goal) => goal.id), keys),
    fetchLogsByGoal(dailyGoals.map((goal) => goal.id), [...allDailyKeys]),
  ])

  return keys.map((key) => {
    const range = ranges.get(key)
    if (!range) throw new Error(`Rango inexistente para ${key}`)
    const rates: number[] = []
    for (const goal of nativeGoals) {
      if (startOfDay(goal.created_at) > range.end) continue
      rates.push(goalRate(goal, nativeLogs.get(goal.id)?.get(key) ?? 0))
    }
    const dailyKeys = dailyKeysInRange(range.start, range.end)
    for (const goal of dailyGoals) {
      const createdDay = startOfDay(goal.created_at)
      if (createdDay > range.end) continue
      const applicable = dailyKeys.filter((dailyKey) => parseDailyKey(dailyKey) >= createdDay)
      if (applicable.length === 0) continue
      const logs = dailyLogs.get(goal.id)
      const done = applicable.filter((dailyKey) => (logs?.get(dailyKey) ?? 0) >= 1).length
      rates.push(done / applicable.length)
    }
    return {
      key,
      label: periodLabel(period, key),
      rate: rates.length ? rates.reduce((sum, value) => sum + value, 0) / rates.length : null,
      goalCount: rates.length,
    }
  })
}

export async function getAggregatedMetrics({ weeklyCount = 8, monthlyCount = 6 } = {}): Promise<AggregatedMetrics> {
  const goals = await listGoals()
  const [weekly, monthly] = await Promise.all([
    aggregateForPeriod('weekly', weeklyCount, goals),
    aggregateForPeriod('monthly', monthlyCount, goals),
  ])
  return { weekly, monthly }
}
