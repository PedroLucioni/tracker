import { screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

vi.mock('./App', () => { throw new Error('Falló la descarga de la aplicación') })
vi.mock('./supabaseClient', () => ({}))
vi.mock('./components/UpdatePrompt', () => ({ UpdatePrompt: () => null }))

it('shows recovery actions when the app cannot be imported', async () => {
  const container = document.createElement('div')
  container.id = 'app'
  document.body.append(container)

  await import('./main')

  expect(await screen.findByRole('heading', { name: 'No pudimos cargar Tracker' })).toBeInTheDocument()
  expect(screen.getByRole('alert').textContent).toMatch(/Falló la descarga|mocking a module/)
  expect(screen.getByRole('button', { name: 'Borrar caché y recargar' })).toBeEnabled()
})
