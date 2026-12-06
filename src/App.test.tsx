import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'

vi.mock('./components/AppShell', () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock('./screens/DashboardScreen', () => ({ DashboardScreen: () => <h1>Panel de objetivos</h1> }))
vi.mock('./screens/GoalDetailScreen', () => ({ GoalDetailScreen: () => null }))
vi.mock('./screens/GoalFormScreen', () => ({ GoalFormScreen: () => null }))
vi.mock('./screens/HistoryScreen', () => ({ HistoryScreen: () => null }))
vi.mock('./screens/MetricsScreen', () => ({ MetricsScreen: () => null }))
vi.mock('./supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(() => new Promise(() => {})),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}))

describe('App access', () => {
  beforeEach(() => { window.location.hash = '#/' })

  it('opens the tracker directly without requiring a configured account', async () => {
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Panel de objetivos' })).toBeInTheDocument()
  })
})
