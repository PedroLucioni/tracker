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
})
