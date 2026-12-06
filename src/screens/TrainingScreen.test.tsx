import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TrainingScreen } from './TrainingScreen'
import type { TrainingPlan, TrainingPlanItem, WeeklyReview } from '../lib/types'
import { currentWeekStart, dayOfWeek, shiftWeek, todayKey } from '../lib/week'

const mocks = vi.hoisted(() => ({
  getTrainingWeek: vi.fn(),
  listWorkoutSessions: vi.fn(),
  getLatestReviews: vi.fn(),
  copyTrainingPlan: vi.fn(),
  deleteWorkoutSession: vi.fn(),
  deleteTrainingPlan: vi.fn(),
}))

vi.mock('../lib/training', async (original) => ({ ...(await original<typeof import('../lib/training')>()), ...mocks }))
vi.mock('../lib/reviews', async (original) => ({ ...(await original<typeof import('../lib/reviews')>()), getLatestReviews: mocks.getLatestReviews }))
vi.mock('../components/TrainingComplianceChart', () => ({ TrainingComplianceChart: () => <div data-testid="volume-chart" /> }))

const weekStart = currentWeekStart()
const plan: TrainingPlan = { id: 'p1', user_id: 'u', created_at: '', week_start: weekStart, status: 'active', title: 'Fuerza A', notes: 'Subir de a poco', created_by: 'agent' }
function item(day: 1 | 2 | 3 | 4 | 5 | 6 | 7, exercise: string): TrainingPlanItem {
  return { id: `${day}${exercise}`, user_id: 'u', created_at: '', plan_id: 'p1', day_of_week: day, exercise, sets: 4, reps: '6-8', target_weight_kg: 82.5, notes: null, sort: 0 }
}
const review: WeeklyReview = { id: 'r', user_id: 'u', created_at: '', week_start: '2026-11-30', kind: 'training', adherence: 0.75, summary: { planned_days: 4, completed_days: 3, next_plan_rule: 'copy' }, agent_notes: 'Buen ritmo, subí el peso en sentadilla.', next_plan_id: null, reviewed_by: 'agent' }

describe('TrainingScreen', () => {
  beforeEach(() => {
    window.location.hash = '#/training'
    mocks.listWorkoutSessions.mockResolvedValue([])
    mocks.getLatestReviews.mockResolvedValue(null)
  })
  afterEach(() => { cleanup(); vi.clearAllMocks() })

  it('offers to create or copy a plan when the week has none', async () => {
    mocks.getTrainingWeek.mockResolvedValue(null)
    render(<TrainingScreen />)
    expect(await screen.findByRole('heading', { name: 'Esta semana no tiene plan' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Crear plan/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Copiar semana anterior/ })).toBeInTheDocument()
    expect(screen.getByText('Todavía no registraste sesiones', { selector: 'h2' })).toBeInTheDocument()
    expect(screen.getByText(/Todavía no hay una revisión/)).toBeInTheDocument()
  })

  it('copies the previous week and reloads', async () => {
    mocks.getTrainingWeek.mockResolvedValue(null)
    mocks.copyTrainingPlan.mockResolvedValue('new')
    const user = userEvent.setup()
    render(<TrainingScreen />)
    await user.click(await screen.findByRole('button', { name: /Copiar semana anterior/ }))
    expect(mocks.copyTrainingPlan).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), weekStart)
    expect(await screen.findByText('Plan copiado de la semana anterior')).toBeInTheDocument()
  })

  it('shows the plan by day with its creator, compliance and the latest review', async () => {
    const today = todayKey()
    mocks.getTrainingWeek.mockResolvedValue({ plan, items: [item(1, 'Sentadilla'), item(3, 'Press banca'), item(dayOfWeek(today), 'Remo')] })
    mocks.listWorkoutSessions.mockResolvedValue([{ id: 's1', user_id: 'u', created_at: '', performed_on: today, plan_id: 'p1', day_of_week: dayOfWeek(today), notes: null, source: 'app', workout_sets: [{ id: 'x', user_id: 'u', created_at: '', session_id: 's1', exercise: 'Remo', set_number: 1, reps: 10, weight_kg: 50, rpe: null, notes: null }] }])
    mocks.getLatestReviews.mockResolvedValue({ weekStart: '2026-11-30', auto: null, agent: review })
    render(<TrainingScreen />)

    const planSection = await screen.findByRole('region', { name: 'Plan de la semana' })
    expect(within(planSection).getByText('Fuerza A')).toBeInTheDocument()
    expect(within(planSection).getAllByText('Agente').length).toBeGreaterThan(0)
    expect(within(planSection).getByText('Sentadilla')).toBeInTheDocument()
    expect(within(planSection).getAllByText('4 × 6-8 · 82,5 kg').length).toBeGreaterThan(0)
    expect(screen.getByRole('region', { name: 'Revisión semanal de entrenamiento' })).toHaveTextContent('Buen ritmo, subí el peso en sentadilla.')
    expect(screen.getByTestId('volume-chart')).toBeInTheDocument()
    expect(screen.getByRole('article', { name: /Sesión del/ })).toBeInTheDocument()
  })

  it('shows an error with retry when loading fails', async () => {
    mocks.getTrainingWeek.mockRejectedValueOnce(new Error('sin conexión'))
    mocks.getTrainingWeek.mockResolvedValue(null)
    const user = userEvent.setup()
    render(<TrainingScreen />)
    expect(await screen.findByRole('alert')).toHaveTextContent('sin conexión')
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('heading', { name: 'Esta semana no tiene plan' })).toBeInTheDocument()
  })

  it('navigates weeks through the route', async () => {
    mocks.getTrainingWeek.mockResolvedValue(null)
    const user = userEvent.setup()
    render(<TrainingScreen week={shiftWeek(weekStart, 2)} />)
    await screen.findByRole('heading', { name: 'Esta semana no tiene plan' })
    await user.click(screen.getByRole('button', { name: 'Semana anterior' }))
    expect(window.location.hash).toBe(`#/training/week/${shiftWeek(weekStart, 1)}`)
    await user.click(screen.getByRole('button', { name: 'Ir a esta semana' }))
    expect(window.location.hash).toBe('#/training')
  })
})
