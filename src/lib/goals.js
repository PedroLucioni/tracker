import { supabase } from '../supabaseClient.js'

export async function listGoals() {
  const { data, error } = await supabase
    .from('goals')
    .select('*')
    .eq('active', true)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data
}

export async function createGoal({ title, period, mode, targetCount }) {
  const { data, error } = await supabase
    .from('goals')
    .insert({
      title,
      period,
      mode,
      target_count: mode === 'counter' ? targetCount : 1,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deactivateGoal(goalId) {
  const { error } = await supabase
    .from('goals')
    .update({ active: false })
    .eq('id', goalId)
  if (error) throw error
}

export async function getGoal(goalId) {
  const { data, error } = await supabase
    .from('goals')
    .select('*')
    .eq('id', goalId)
    .single()
  if (error) throw error
  return data
}
