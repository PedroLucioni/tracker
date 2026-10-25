export type Period = 'daily' | 'weekly' | 'monthly'
export type GoalMode = 'boolean' | 'counter'

export interface Goal {
  id: string
  title: string
  period: Period
  mode: GoalMode
  target_count: number
  active: boolean
  created_at: string
  user_id: string | null
}

export interface GoalLog {
  id: string
  goal_id: string
  period_key: string
  count: number
  created_at?: string
}

export interface Progress {
  periodKey: string
  count: number
  target: number
  done: boolean
}

export interface HistoryPoint {
  key: string
  label: string
  count: number
  target: number
}

export interface AggregatedPoint {
  key: string
  label: string
  rate: number | null
  goalCount: number
}

export interface AggregatedMetrics {
  weekly: AggregatedPoint[]
  monthly: AggregatedPoint[]
}
