import { supabase } from '../supabaseClient.js'
import { periodKey, periodLabel, recentPeriodKeys } from './periods.js'

async function getCurrentLog(goal, date = new Date()) {
  const key = periodKey(goal.period, date)
  const { data, error } = await supabase
    .from('goal_logs')
    .select('*')
    .eq('goal_id', goal.id)
    .eq('period_key', key)
    .maybeSingle()
  if (error) throw error
  return { key, log: data }
}

export async function getProgress(goal, date = new Date()) {
  const { key, log } = await getCurrentLog(goal, date)
  const target = goal.mode === 'counter' ? goal.target_count : 1
  const count = log?.count ?? 0
  return { periodKey: key, count, target, done: count >= target }
}

// Objetivo boolean: tocar marca/desmarca el cumplimiento del período (hoy por defecto).
export async function toggleBoolean(goal, date = new Date()) {
  const { key, log } = await getCurrentLog(goal, date)
  if (log) {
    const { error } = await supabase.from('goal_logs').delete().eq('id', log.id)
    if (error) throw error
    return { periodKey: key, count: 0, target: 1, done: false }
  }
  const { error } = await supabase
    .from('goal_logs')
    .insert({ goal_id: goal.id, period_key: key, count: 1 })
  if (error) throw error
  return { periodKey: key, count: 1, target: 1, done: true }
}

// Objetivo counter: cada llamada suma una repetición al período (hoy por defecto).
export async function incrementCounter(goal, date = new Date()) {
  const { key, log } = await getCurrentLog(goal, date)
  const target = goal.target_count
  if (log) {
    const newCount = log.count + 1
    const { error } = await supabase
      .from('goal_logs')
      .update({ count: newCount })
      .eq('id', log.id)
    if (error) throw error
    return { periodKey: key, count: newCount, target, done: newCount >= target }
  }
  const { error } = await supabase
    .from('goal_logs')
    .insert({ goal_id: goal.id, period_key: key, count: 1 })
  if (error) throw error
  return { periodKey: key, count: 1, target, done: 1 >= target }
}

// Objetivo counter: resta una repetición (por si te equivocaste). Nunca baja de 0.
export async function decrementCounter(goal, date = new Date()) {
  const { key, log } = await getCurrentLog(goal, date)
  const target = goal.target_count
  if (!log || log.count <= 0) {
    return { periodKey: key, count: 0, target, done: false }
  }
  const newCount = log.count - 1
  if (newCount === 0) {
    const { error } = await supabase.from('goal_logs').delete().eq('id', log.id)
    if (error) throw error
    return { periodKey: key, count: 0, target, done: false }
  }
  const { error } = await supabase
    .from('goal_logs')
    .update({ count: newCount })
    .eq('id', log.id)
  if (error) throw error
  return { periodKey: key, count: newCount, target, done: newCount >= target }
}

// Historial de las últimas `count` claves de período para el gráfico de un objetivo.
export async function getHistory(goal, count = 8) {
  const keys = recentPeriodKeys(goal.period, count)
  const { data, error } = await supabase
    .from('goal_logs')
    .select('period_key, count')
    .eq('goal_id', goal.id)
    .in('period_key', keys)
  if (error) throw error

  const byKey = new Map(data.map((row) => [row.period_key, row.count]))
  const target = goal.mode === 'counter' ? goal.target_count : 1

  return keys.map((key) => ({
    key,
    label: periodLabel(goal.period, key),
    count: byKey.get(key) ?? 0,
    target,
  }))
}
