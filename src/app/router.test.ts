import { describe, expect, it } from 'vitest'
import { parseHash } from './router'

describe('parseHash', () => {
  it.each([
    ['', { name: 'dashboard' }],
    ['#/', { name: 'dashboard' }],
    ['#/new', { name: 'new-goal' }],
    ['#/history', { name: 'history' }],
    ['#/history/2026-10-24', { name: 'history', date: '2026-10-24' }],
    ['#/metrics', { name: 'metrics' }],
    ['#/goal/abc-123', { name: 'goal-detail', goalId: 'abc-123' }],
    ['#/settings', { name: 'settings' }],
    ['#/assistant', { name: 'assistant' }],
  ])('maps %s to the existing route contract', (hash, expected) => {
    expect(parseHash(hash)).toEqual(expected)
  })

  it('falls back to the dashboard for unknown hashes', () => {
    expect(parseHash('#/unknown')).toEqual({ name: 'dashboard' })
  })
})

describe('parseHash: training and meals', () => {
  it.each([
    ['#/training', { name: 'training' }],
    ['#/training/week/2026-12-07', { name: 'training', week: '2026-12-07' }],
    ['#/training/log', { name: 'training-log' }],
    ['#/training/plan/2026-12-07', { name: 'training-plan', weekStart: '2026-12-07' }],
    ['#/meals', { name: 'meals' }],
    ['#/meals/day/2026-12-06', { name: 'meals', date: '2026-12-06' }],
    ['#/meals/log', { name: 'meal-log' }],
    ['#/meals/plan/2026-12-07', { name: 'meal-plan', weekStart: '2026-12-07' }],
  ])('maps %s', (hash, expected) => {
    expect(parseHash(hash)).toEqual(expected)
  })

  it('falls back to the section home for malformed or impossible dates', () => {
    expect(parseHash('#/training/week/hoy')).toEqual({ name: 'training' })
    expect(parseHash('#/training/week/2026-02-31')).toEqual({ name: 'training' })
    expect(parseHash('#/training/plan/2026-13-01')).toEqual({ name: 'training' })
    expect(parseHash('#/meals/day/2026-02-31')).toEqual({ name: 'meals' })
    expect(parseHash('#/meals/plan/abc')).toEqual({ name: 'meals' })
  })

  it('keeps unknown sub-routes on the dashboard', () => {
    expect(parseHash('#/training/otra')).toEqual({ name: 'dashboard' })
    expect(parseHash('#/meals/otra')).toEqual({ name: 'dashboard' })
  })

  it('does not break the goal detail route', () => {
    expect(parseHash('#/goal/training')).toEqual({ name: 'goal-detail', goalId: 'training' })
  })
})
