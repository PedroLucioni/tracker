import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TrainingTodayCard } from './TrainingTodayCard'
import { MealTodayCard } from './MealTodayCard'
import { dayBounds, dayOfWeek, todayKey, weekStartOf } from '../lib/week'

const mocks = vi.hoisted(() => ({ getTrainingWeek: vi.fn(), listWorkoutSessions: vi.fn(), getMealWeek: vi.fn(), listMealLogsForDay: vi.fn() }))
vi.mock('../lib/training', async (original) => ({ ...(await original<typeof import('../lib/training')>()), getTrainingWeek: mocks.getTrainingWeek, listWorkoutSessions: mocks.listWorkoutSessions }))
vi.mock('../lib/meals', async (original) => ({ ...(await original<typeof import('../lib/meals')>()), getMealWeek: mocks.getMealWeek, listMealLogsForDay: mocks.listMealLogsForDay }))

const today = todayKey()
function trainingItem(exercise: string, sort: number) {
  return { id: exercise, user_id: 'u', created_at: '', plan_id: 'p', day_of_week: dayOfWeek(today), exercise, sets: 3, reps: '10', target_weight_kg: null, notes: null, sort }
}

describe('dashboard cards', () => {
  afterEach(() => { cleanup(); vi.clearAllMocks() })

  it('training card lists today exercises, flags a done session and links to #/training', async () => {
    mocks.getTrainingWeek.mockResolvedValue({ plan: { id: 'p' }, items: ['Sentadilla', 'Press', 'Remo', 'Plancha'].map(trainingItem) })
    mocks.listWorkoutSessions.mockResolvedValue([{ id: 's' }])
    render(<TrainingTodayCard />)
    expect(await screen.findByRole('heading', { name: /4 ejercicios/ })).toBeInTheDocument()
    expect(screen.getByText('Sentadilla · Press · Remo y 1 más')).toBeInTheDocument()
    expect(screen.getByText('Entrenado hoy')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Entrenamiento de hoy/ })).toHaveAttribute('href', '#/training')
    expect(mocks.getTrainingWeek).toHaveBeenCalledWith(weekStartOf(today))
  })

  it('training card handles missing plan and load errors', async () => {
    mocks.getTrainingWeek.mockResolvedValue(null)
    mocks.listWorkoutSessions.mockResolvedValue([])
    const { unmount } = render(<TrainingTodayCard />)
    expect(await screen.findByRole('heading', { name: 'Sin plan esta semana' })).toBeInTheDocument()
    unmount()
    mocks.getTrainingWeek.mockRejectedValue(new Error('x'))
    render(<TrainingTodayCard />)
    expect(await screen.findByText(/No pudimos cargar el entrenamiento/)).toBeInTheDocument()
  })

  it('meal card shows calories against the target and links to #/meals', async () => {
    mocks.getMealWeek.mockResolvedValue({ plan: { target_kcal: 2000, target_protein_g: null, target_carbs_g: null, target_fat_g: null }, items: [] })
    mocks.listMealLogsForDay.mockResolvedValue([{ eaten_at: dayBounds(today).from, kcal: 500, protein_g: null, carbs_g: null, fat_g: null }])
    render(<MealTodayCard />)
    expect(await screen.findByRole('heading', { name: '1 comida registrada' })).toBeInTheDocument()
    expect(screen.getByText('500 / 2.000 kcal')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Comidas de hoy/ })).toHaveAttribute('href', '#/meals')
  })

  it('meal card handles an empty day and load errors', async () => {
    mocks.getMealWeek.mockResolvedValue(null)
    mocks.listMealLogsForDay.mockResolvedValue([])
    const { unmount } = render(<MealTodayCard />)
    expect(await screen.findByRole('heading', { name: 'Todavía no registraste comidas' })).toBeInTheDocument()
    unmount()
    mocks.getMealWeek.mockRejectedValue(new Error('x'))
    render(<MealTodayCard />)
    expect(await screen.findByText(/No pudimos cargar las comidas/)).toBeInTheDocument()
  })
})
