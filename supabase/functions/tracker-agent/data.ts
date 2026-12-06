import type { SupabaseClient } from '@supabase/supabase-js'
import { AgentError, checked } from './errors.ts'
import { addDays, localDate, type Period, periodKey, recentPeriods } from './periods.ts'

export type Context = {
  db: SupabaseClient
  userId: string
  now: Date
  fetchPhoto?: typeof fetch
}

export type Kind = 'training' | 'meals'
type Goal = {
  id: string
  title: string
  period: Period
  mode: 'boolean' | 'counter'
  target_count: number
  active: boolean
  created_at: string
}
type GoalLog = { goal_id: string; period_key: string; count: number }
export const goalFields = 'id,title,period,mode,target_count,active,created_at'
const planFields = 'id,week_start,title,notes,created_by,status'
export const reviewFields = 'id,week_start,kind,adherence,summary,agent_notes,next_plan_id,reviewed_by'
export const mealFields =
  'id,eaten_at,meal_slot,description,kcal,protein_g,carbs_g,fat_g,notes,photo_path,source'

const plans = {
  training: {
    table: 'training_plans',
    fields: planFields,
    items: 'training_plan_items',
    itemFields: 'day_of_week,exercise,sets,reps,target_weight_kg,notes,sort',
  },
  meals: {
    table: 'meal_plans',
    fields: `${planFields},target_kcal,target_protein_g,target_carbs_g,target_fat_g`,
    items: 'meal_plan_items',
    itemFields: 'day_of_week,meal_slot,description,kcal,protein_g,carbs_g,fat_g,sort',
  },
}

export function selectOwn(ctx: Context, table: string, fields: string) {
  return ctx.db.from(table).select(fields).eq('user_id', ctx.userId)
}

export function page<T>(rows: T[], offset: number, limit: number) {
  return { items: rows.slice(0, limit), next_offset: rows.length > limit ? offset + limit : null }
}

export async function ownedGoal(ctx: Context, input: { goal_id?: string; title?: string }): Promise<Goal> {
  const base = selectOwn(ctx, 'goals', goalFields)
  const query = input.goal_id
    ? base.eq('id', input.goal_id)
    : base.eq('active', true).eq('title', input.title!)
  const goals = checked(await query.limit(2)) as unknown as Goal[]
  if (goals.length === 0) throw new AgentError(404, 'not_found', 'No se encontró el objetivo.')
  if (goals.length > 1) {
    throw new AgentError(409, 'ambiguous_goal', 'Hay varios objetivos con ese título. Usá el ID.')
  }
  return goals[0]
}

export async function goalPage(ctx: Context, offset: number, limit: number, includeInactive = false) {
  const query = selectOwn(ctx, 'goals', goalFields)
  if (!includeInactive) query.eq('active', true)
  return checked(
    await query.order('created_at').order('id').range(offset, offset + limit),
  ) as unknown as Goal[]
}

async function goalLogs(ctx: Context, goals: Goal[], keys: string[], range?: { from: string; to: string }) {
  const counts = new Map<string, number>()
  // Limit the PostgREST URL length and paginate within each batch.
  for (let start = 0; start < goals.length; start += 20) {
    const ids = goals.slice(start, start + 20).map((goal) => goal.id)
    for (let offset = 0;; offset += 500) {
      const query = selectOwn(ctx, 'goal_logs', 'goal_id,period_key,count').in('goal_id', ids)
      if (range) query.gte('period_key', range.from).lte('period_key', range.to)
      else query.in('period_key', keys)
      const logs = checked(await query.order('id').range(offset, offset + 499)) as unknown as GoalLog[]
      for (const log of logs) counts.set(`${log.goal_id}/${log.period_key}`, log.count)
      if (logs.length < 500) break
    }
  }
  return counts
}

function target(goal: Goal) {
  return goal.mode === 'counter' ? goal.target_count : 1
}

export async function listGoals(ctx: Context, offset: number, limit: number, includeInactive = false) {
  const result = page(await goalPage(ctx, offset, limit, includeInactive), offset, limit)
  const today = localDate(ctx.now)
  const keys = (['daily', 'weekly', 'monthly'] as const).map((period) => periodKey(period, today))
  const counts = await goalLogs(ctx, result.items, keys)
  return {
    items: result.items.map((goal) => {
      const period_key = periodKey(goal.period, today)
      const count = counts.get(`${goal.id}/${period_key}`) ?? 0
      return { ...goal, title: goal.title.slice(0, 200), period_key, count, done: count >= target(goal) }
    }),
    next_offset: result.next_offset,
  }
}

export async function goalHistory(ctx: Context, goal: Goal, periods: number) {
  const entries = recentPeriods(goal.period, periods, localDate(ctx.now))
  const counts = await goalLogs(ctx, [goal], entries.map(({ key }) => key))
  return {
    goal_id: goal.id,
    period: goal.period,
    history: entries.map(({ key }) => ({
      key,
      count: counts.get(`${goal.id}/${key}`) ?? 0,
      target: target(goal),
    })),
  }
}

export async function metrics(ctx: Context, weeklyCount: number, monthlyCount: number) {
  const today = localDate(ctx.now)
  const goals: Goal[] = []
  for (let offset = 0;; offset += 200) {
    const result = page(await goalPage(ctx, offset, 200), offset, 200)
    goals.push(...result.items)
    if (result.next_offset === null) break
  }

  async function aggregate(period: 'weekly' | 'monthly', count: number) {
    const periods = recentPeriods(period, count, today)
    const dailyGoals = goals.filter((goal) => goal.period === 'daily')
    const nativeGoals = goals.filter((goal) => goal.period === period)
    const [native, daily] = await Promise.all([
      goalLogs(ctx, nativeGoals, periods.map(({ key }) => key)),
      goalLogs(ctx, dailyGoals, [], { from: periods[0].from, to: today }),
    ])
    return periods.map(({ key, from, to }) => {
      const rates: number[] = []
      for (const goal of nativeGoals) {
        if (localDate(new Date(goal.created_at)) > to) continue
        rates.push(Math.min((native.get(`${goal.id}/${key}`) ?? 0) / target(goal), 1))
      }
      for (const goal of dailyGoals) {
        const created = localDate(new Date(goal.created_at))
        let applicableDays = 0
        let done = 0
        for (let day = created > from ? created : from; day <= to && day <= today; day = addDays(day, 1)) {
          applicableDays++
          if ((daily.get(`${goal.id}/${day}`) ?? 0) >= 1) done++
        }
        if (applicableDays) rates.push(done / applicableDays)
      }
      const rate = rates.length ? rates.reduce((sum, value) => sum + value, 0) / rates.length : null
      return { key, rate, goal_count: rates.length }
    })
  }

  const [weekly, monthly] = await Promise.all([
    aggregate('weekly', weeklyCount),
    aggregate('monthly', monthlyCount),
  ])
  return { weekly, monthly }
}

export async function activePlan(ctx: Context, kind: Kind, week: string, offset: number, limit: number) {
  const config = plans[kind]
  const plan = checked(
    await selectOwn(ctx, config.table, config.fields)
      .eq('week_start', week).eq('status', 'active').maybeSingle(),
  ) as unknown as { id: string } | null
  if (!plan) return { plan: null, items: [], next_offset: null }
  const rows = checked(
    await selectOwn(ctx, config.items, config.itemFields).eq('plan_id', plan.id)
      .order('day_of_week', { nullsFirst: true }).order('sort').order('id').range(offset, offset + limit),
  )
  return { plan, ...page(rows ?? [], offset, limit) }
}
