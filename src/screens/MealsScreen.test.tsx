import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MealsScreen } from './MealsScreen'
import type { MealLog, MealPlan, MealPlanItem } from '../lib/types'
import { currentWeekStart, dayBounds, todayKey } from '../lib/week'

const mocks = vi.hoisted(() => ({
  getMealWeek: vi.fn(),
  listMealLogsForWeek: vi.fn(),
  getMealPhotoUrls: vi.fn(),
  getLatestReviews: vi.fn(),
  deleteMealLog: vi.fn(),
  copyMealPlan: vi.fn(),
  deleteMealPlan: vi.fn(),
}))
vi.mock('../lib/meals', async (original) => ({ ...(await original<typeof import('../lib/meals')>()), ...mocks }))
vi.mock('../lib/reviews', async (original) => ({ ...(await original<typeof import('../lib/reviews')>()), getLatestReviews: mocks.getLatestReviews }))
vi.mock('../components/MealWeekChart', () => ({ MealWeekChart: () => <div data-testid="kcal-chart" /> }))

const today = todayKey()
const noon = new Date(new Date(dayBounds(today).from).getTime() + 15 * 3600_000).toISOString() // 12:00 ART
const plan: MealPlan = { id: 'mp', user_id: 'u', created_at: '', week_start: currentWeekStart(), status: 'active', title: 'Déficit suave', notes: null, created_by: 'auto', target_kcal: 2000, target_protein_g: 150, target_carbs_g: null, target_fat_g: null }
const planItem: MealPlanItem = { id: 'pi', user_id: 'u', created_at: '', plan_id: 'mp', day_of_week: null, meal_slot: 'desayuno', description: 'Avena con frutas', kcal: 400, protein_g: null, carbs_g: null, fat_g: null, sort: 0 }
function log(id: string, description: string, kcal: number | null, extra: Partial<MealLog> = {}): MealLog {
  return { id, user_id: 'u', created_at: '', eaten_at: noon, meal_slot: 'almuerzo', description, kcal, protein_g: 30, carbs_g: null, fat_g: null, photo_path: null, source: 'app', notes: null, ...extra }
}

describe('MealsScreen', () => {
  beforeEach(() => {
    window.location.hash = '#/meals'
    mocks.getMealPhotoUrls.mockResolvedValue({})
    mocks.getLatestReviews.mockResolvedValue(null)
    mocks.listMealLogsForWeek.mockResolvedValue([])
  })
  afterEach(() => { cleanup(); vi.clearAllMocks() })

  it('shows empty states without logs or plan', async () => {
    mocks.getMealWeek.mockResolvedValue(null)
    render(<MealsScreen />)
    expect(await screen.findByRole('heading', { name: 'Nada registrado este día' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Esta semana no tiene plan' })).toBeInTheDocument()
    expect(screen.getByText(/Todavía no hay una revisión de comidas/)).toBeInTheDocument()
  })

  it('totals the day against targets and lists entries from app and agent with signed photos', async () => {
    mocks.getMealWeek.mockResolvedValue({ plan, items: [planItem] })
    mocks.listMealLogsForWeek.mockResolvedValue([
      log('a', 'Milanesa con ensalada', 700, { photo_path: 'u/1.jpg' }),
      log('b', 'Yogur', 300, { meal_slot: 'merienda', source: 'agent' }),
      log('c', 'Sin calorías', null, { meal_slot: 'snack' }),
    ])
    mocks.getMealPhotoUrls.mockResolvedValue({ 'u/1.jpg': 'https://signed.example/1.jpg' })
    render(<MealsScreen />)

    const bars = await screen.findByRole('group', { name: 'Totales del día contra el objetivo' })
    expect(within(bars).getByText('1.000 / 2.000 kcal')).toBeInTheDocument()
    expect(within(bars).getByText('90 / 150 g')).toBeInTheDocument()
    expect(screen.getByText(/Una comida no tiene calorías cargadas/)).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'Foto de Milanesa con ensalada' })).toHaveAttribute('src', 'https://signed.example/1.jpg')
    expect(screen.getByRole('article', { name: /^Yogur/ })).toHaveTextContent('Agente')
    expect(mocks.getMealPhotoUrls).toHaveBeenCalledWith(['u/1.jpg'])
    // El ítem de todos los días aparece en el plan semanal y en "Plan para este día".
    expect(screen.getAllByText('Avena con frutas', { selector: 'strong' })).toHaveLength(2)
  })

  it('deletes a log after confirmation', async () => {
    mocks.getMealWeek.mockResolvedValue(null)
    mocks.listMealLogsForWeek.mockResolvedValue([log('a', 'Tostadas', 200)])
    mocks.deleteMealLog.mockResolvedValue(undefined)
    const user = userEvent.setup()
    render(<MealsScreen />)
    await user.click(await screen.findByRole('button', { name: 'Borrar Tostadas' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Eliminar' }))
    expect(mocks.deleteMealLog).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }))
    expect(await screen.findByText('Comida eliminada')).toBeInTheDocument()
  })

  it('navigates days through the route', async () => {
    mocks.getMealWeek.mockResolvedValue(null)
    const user = userEvent.setup()
    render(<MealsScreen date="2026-12-02" />)
    await screen.findByRole('heading', { name: 'Nada registrado este día' })
    await user.click(screen.getByRole('button', { name: 'Día anterior' }))
    expect(window.location.hash).toBe('#/meals/day/2026-12-01')
  })

  it('shows an error state with retry', async () => {
    mocks.getMealWeek.mockRejectedValueOnce({ message: 'permission denied' })
    mocks.getMealWeek.mockResolvedValue(null)
    const user = userEvent.setup()
    render(<MealsScreen />)
    expect(await screen.findByRole('alert')).toHaveTextContent('permission denied')
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('heading', { name: 'Nada registrado este día' })).toBeInTheDocument()
  })
})
