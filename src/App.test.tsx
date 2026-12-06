import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'

vi.mock('./components/AppShell', () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock('./screens/DashboardScreen', () => ({ DashboardScreen: () => <h1>Panel de objetivos</h1> }))
vi.mock('./screens/GoalDetailScreen', () => ({ GoalDetailScreen: () => null }))
vi.mock('./screens/GoalFormScreen', () => ({ GoalFormScreen: () => null }))
vi.mock('./screens/HistoryScreen', () => ({ HistoryScreen: () => null }))
vi.mock('./screens/MetricsScreen', () => ({ MetricsScreen: () => null }))
vi.mock('./screens/SettingsScreen', () => ({ SettingsScreen: () => <h1>Ajustes</h1> }))
vi.mock('./screens/TrainingScreen', () => ({ TrainingScreen: ({ week }: { week?: string }) => <h1>Entrenamiento {week ?? 'actual'}</h1> }))
vi.mock('./screens/TrainingLogScreen', () => ({ TrainingLogScreen: () => <h1>Registrar sesión</h1> }))
vi.mock('./screens/TrainingPlanScreen', () => ({ TrainingPlanScreen: ({ weekStart }: { weekStart: string }) => <h1>Plan de entrenamiento {weekStart}</h1> }))
vi.mock('./screens/MealsScreen', () => ({ MealsScreen: ({ date }: { date?: string }) => <h1>Comidas {date ?? 'hoy'}</h1> }))
vi.mock('./screens/MealLogScreen', () => ({ MealLogScreen: () => <h1>Registrar comida</h1> }))
vi.mock('./screens/MealPlanScreen', () => ({ MealPlanScreen: ({ weekStart }: { weekStart: string }) => <h1>Plan de comidas {weekStart}</h1> }))

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: () => {} } } })),
}))
vi.mock('./supabaseClient', () => ({ supabase: { auth }, supabaseConfigError: null }))

describe('App access', () => {
  beforeEach(() => { window.location.hash = '#/' })
  afterEach(cleanup)

  it('asks for login when there is no session', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null })
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Entrá a tu tracker' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Panel de objetivos' })).not.toBeInTheDocument()
  })

  it('opens the tracker when a session is stored', async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1', email: 'pedro@example.com' } } }, error: null })
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Panel de objetivos' })).toBeInTheDocument()
  })

  it('routes #/settings to the settings screen', async () => {
    window.location.hash = '#/settings'
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1', email: 'pedro@example.com' } } }, error: null })
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Ajustes' })).toBeInTheDocument()
  })

  it.each([
    ['#/training', 'Entrenamiento actual'],
    ['#/training/week/2026-12-07', 'Entrenamiento 2026-12-07'],
    ['#/training/log', 'Registrar sesión'],
    ['#/training/plan/2026-12-07', 'Plan de entrenamiento 2026-12-07'],
    ['#/meals', 'Comidas hoy'],
    ['#/meals/day/2026-12-06', 'Comidas 2026-12-06'],
    ['#/meals/log', 'Registrar comida'],
    ['#/meals/plan/2026-12-07', 'Plan de comidas 2026-12-07'],
  ])('routes %s to its lazy screen', async (hash, heading) => {
    window.location.hash = hash
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1', email: 'pedro@example.com' } } }, error: null })
    render(<App />)
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument()
  })
})
