import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TrainingLogScreen } from './TrainingLogScreen'
import type { TrainingPlanItem } from '../lib/types'
import { currentWeekStart, dayOfWeek, todayKey } from '../lib/week'

const mocks = vi.hoisted(() => ({ getTrainingWeek: vi.fn(), createWorkoutSession: vi.fn() }))
vi.mock('../lib/training', async (original) => ({ ...(await original<typeof import('../lib/training')>()), ...mocks }))

const today = todayKey()
function planItem(exercise: string, sort: number): TrainingPlanItem {
  return { id: exercise, user_id: 'u', created_at: '', plan_id: 'p1', day_of_week: dayOfWeek(today), exercise, sets: 2, reps: '8-10', target_weight_kg: 60, notes: null, sort }
}

describe('TrainingLogScreen', () => {
  beforeEach(() => {
    window.location.hash = '#/training/log'
    mocks.getTrainingWeek.mockResolvedValue({
      plan: { id: 'p1', user_id: 'u', created_at: '', week_start: currentWeekStart(), status: 'active', title: 'Plan', notes: null, created_by: 'user' },
      items: [planItem('Sentadilla', 0), planItem('Peso muerto', 1)],
    })
    mocks.createWorkoutSession.mockResolvedValue('s1')
  })
  afterEach(() => { cleanup(); vi.clearAllMocks() })

  it("prefills the day's exercises from the plan and saves the session", async () => {
    const user = userEvent.setup()
    render(<TrainingLogScreen />)
    const first = await screen.findByDisplayValue('Sentadilla')
    expect(first).toBeInTheDocument()
    expect(screen.getByDisplayValue('Peso muerto')).toBeInTheDocument()
    expect(screen.getAllByLabelText('Repeticiones')[0]).toHaveValue('8')
    expect(screen.getAllByLabelText('Peso en kilos')[0]).toHaveValue('60')

    await user.type(screen.getAllByLabelText('RPE')[0], '8')
    await user.click(screen.getByRole('button', { name: /Guardar sesión/ }))

    await waitFor(() => expect(mocks.createWorkoutSession).toHaveBeenCalledTimes(1))
    const input = mocks.createWorkoutSession.mock.calls[0][0]
    expect(input).toMatchObject({ performedOn: today, planId: 'p1', dayOfWeek: dayOfWeek(today), notes: null })
    expect(input.sets).toHaveLength(4)
    expect(input.sets[0]).toEqual({ exercise: 'Sentadilla', set_number: 1, reps: 8, weight_kg: 60, rpe: 8 })
    expect(input.sets[2]).toMatchObject({ exercise: 'Peso muerto', set_number: 1 })
    expect(window.location.hash).toBe(`#/training/week/${currentWeekStart()}`)
  })

  it('keeps manual edits and offers to reload the plan exercises', async () => {
    const user = userEvent.setup()
    render(<TrainingLogScreen />)
    const name = await screen.findByDisplayValue('Sentadilla')
    await user.clear(name)
    await user.type(name, 'Prensa')
    await user.click(screen.getByRole('button', { name: 'Precargar ejercicios del día' }))
    expect(await screen.findByDisplayValue('Sentadilla')).toBeInTheDocument()
  })

  it('shows validation and save errors without leaving the screen', async () => {
    const user = userEvent.setup()
    render(<TrainingLogScreen />)
    await screen.findByDisplayValue('Sentadilla')
    await user.clear(screen.getAllByLabelText('Repeticiones')[0])
    await user.clear(screen.getAllByLabelText('Peso en kilos')[0])
    await user.clear(screen.getAllByLabelText('Repeticiones')[1])
    await user.clear(screen.getAllByLabelText('Peso en kilos')[1])
    await user.clear(screen.getAllByLabelText('Repeticiones')[2])
    await user.clear(screen.getAllByLabelText('Peso en kilos')[2])
    await user.clear(screen.getAllByLabelText('Repeticiones')[3])
    await user.clear(screen.getAllByLabelText('Peso en kilos')[3])
    await user.click(screen.getByRole('button', { name: /Guardar sesión/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cargá al menos una serie')
    expect(mocks.createWorkoutSession).not.toHaveBeenCalled()

    await user.type(screen.getAllByLabelText('Repeticiones')[0], '5')
    mocks.createWorkoutSession.mockRejectedValueOnce({ message: 'new row violates row-level security policy' })
    await user.click(screen.getByRole('button', { name: /Guardar sesión/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('row-level security')
    expect(window.location.hash).toBe('#/training/log')
  })
})
