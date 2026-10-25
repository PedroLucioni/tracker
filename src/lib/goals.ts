import { supabase } from '../supabaseClient'
import type { Goal, GoalMode, Period } from './types'

export interface CreateGoalInput {
  title: string
  period: Period
  mode: GoalMode
  targetCount: number
}

export async function listGoals(): Promise<Goal[]> {
  const { data, error } = await supabase
    .from('goals')
    .select('*')
    .eq('active', true)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as Goal[]
}

export async function createGoal({ title, period, mode, targetCount }: CreateGoalInput): Promise<Goal> {
  const { data, error } = await supabase
    .from('goals')
    .insert({ title, period, mode, target_count: mode === 'counter' ? targetCount : 1 })
    .select()
    .single()
  if (error) throw error
  return data as Goal
}

export async function deactivateGoal(goalId: string): Promise<void> {
  const { error } = await supabase.from('goals').update({ active: false }).eq('id', goalId)
  if (error) throw error
}

export async function getGoal(goalId: string): Promise<Goal> {
  const { data, error } = await supabase.from('goals').select('*').eq('id', goalId).single()
  if (error) throw error
  return data as Goal
}
