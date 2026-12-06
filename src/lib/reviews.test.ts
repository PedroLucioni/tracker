import { describe, expect, it } from 'vitest'
import { describeReviewSummary, pickLatestReviews } from './reviews'
import type { WeeklyReview } from './types'

function review(week: string, by: 'auto' | 'agent', extra: Partial<WeeklyReview> = {}): WeeklyReview {
  return { id: `${week}${by}`, user_id: 'u', created_at: '', week_start: week, kind: 'training', adherence: null, summary: {}, agent_notes: null, next_plan_id: null, reviewed_by: by, ...extra }
}

describe('pickLatestReviews', () => {
  it('returns null without rows', () => expect(pickLatestReviews([])).toBeNull())
  it('keeps the newest week with its auto and agent reviews', () => {
    const picked = pickLatestReviews([review('2026-11-23', 'auto'), review('2026-11-30', 'auto'), review('2026-11-30', 'agent')])
    expect(picked?.weekStart).toBe('2026-11-30')
    expect(picked?.auto?.reviewed_by).toBe('auto')
    expect(picked?.agent?.reviewed_by).toBe('agent')
  })
})

describe('describeReviewSummary', () => {
  it('translates the training summary written by the weekly job', () => {
    expect(describeReviewSummary('training', { planned_days: 4, completed_days: 3, all_sets_completed: false, next_plan_rule: 'copy' })).toEqual([
      { label: 'Días entrenados', value: '3 de 4' },
      { label: 'Series completas', value: 'No' },
      { label: 'Plan siguiente', value: 'Repetir la semana tal cual' },
    ])
  })
  it('translates the meals summary', () => {
    expect(describeReviewSummary('meals', { target_kcal: 2200, total_days: 7, logged_days: 6, days_within_target: 4 })).toEqual([
      { label: 'Objetivo diario', value: '2200 kcal' },
      { label: 'Días con registro', value: '6 de 7' },
      { label: 'Días dentro del objetivo', value: '4 de 7' },
    ])
  })
  it('ignores unknown keys and wrong types instead of crashing', () => {
    expect(describeReviewSummary('training', { planned_days: 'x', foo: {}, next_plan_rule: 'invented' })).toEqual([])
    expect(describeReviewSummary('meals', null)).toEqual([])
  })
})
