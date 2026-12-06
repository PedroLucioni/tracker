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
  ])('maps %s to the existing route contract', (hash, expected) => {
    expect(parseHash(hash)).toEqual(expected)
  })

  it('falls back to the dashboard for unknown hashes', () => {
    expect(parseHash('#/unknown')).toEqual({ name: 'dashboard' })
  })
})
