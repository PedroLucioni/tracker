import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { GoalCard } from './GoalCard'
import type { Goal, Progress } from '../lib/types'

const goal: Goal = { id: 'g1', title: 'Entrenar', period: 'daily', mode: 'boolean', target_count: 1, active: true, created_at: '2026-10-24T00:00:00Z', user_id: null }
const progress: Progress = { periodKey: '2026-10-24', count: 0, target: 1, done: false }

describe('GoalCard', () => {
  it('renders the boolean action using the existing semantic contract', () => {
    render(<GoalCard goal={goal} progress={progress} pending={false} celebrating={false} onAction={vi.fn()} />)
    expect(screen.getByRole('link', { name: /Entrenar/i })).toHaveAttribute('href', '#/goal/g1')
    expect(screen.getByRole('button', { name: 'Marcar como cumplido' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('renders counter controls and disables impossible actions', () => {
    render(<GoalCard goal={{ ...goal, mode: 'counter', target_count: 3 }} progress={{ ...progress, target: 3 }} pending={false} celebrating={false} onAction={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Restar uno' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Sumar uno' })).toBeEnabled()
  })
})
