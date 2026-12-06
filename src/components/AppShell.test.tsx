import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { AppShell } from './AppShell'

describe('AppShell without account authentication', () => {
  afterEach(cleanup)
  it('does not present logout controls when the app has no login requirement', () => {
    render(<AppShell route={{ name: 'dashboard' }}><p>Contenido</p></AppShell>)
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).not.toBeInTheDocument()
  })

  it('links to the settings screen from the navigation', () => {
    render(<AppShell route={{ name: 'settings' }}><p>Contenido</p></AppShell>)
    expect(screen.getAllByRole('button', { name: 'Ajustes' }).length).toBeGreaterThan(0)
  })
})

describe('AppShell navigation with Entrenamiento and Comidas', () => {
  afterEach(() => { cleanup(); window.location.hash = '' })

  it('shows the six sections in the side rail', () => {
    render(<AppShell route={{ name: 'dashboard' }}><p>Contenido</p></AppShell>)
    const side = within(screen.getAllByRole('navigation', { name: 'Navegación principal' })[0])
    for (const label of ['Inicio', 'Entrenamiento', 'Comidas', 'Historial', 'Métricas', 'Ajustes']) {
      expect(side.getByRole('button', { name: label })).toBeInTheDocument()
    }
  })

  it('groups Historial, Métricas and Ajustes under "Más" in the bottom bar', async () => {
    const user = userEvent.setup()
    render(<AppShell route={{ name: 'dashboard' }}><p>Contenido</p></AppShell>)
    const bottom = within(screen.getAllByRole('navigation', { name: 'Navegación principal' })[1])
    expect(bottom.getAllByRole('button')).toHaveLength(4)
    expect(bottom.queryByRole('button', { name: 'Historial' })).not.toBeInTheDocument()

    await user.click(bottom.getByRole('button', { name: 'Más' }))
    expect(bottom.getByRole('button', { name: 'Más' })).toHaveAttribute('aria-expanded', 'true')
    await user.click(bottom.getByRole('menuitem', { name: 'Métricas' }))
    expect(window.location.hash).toBe('#/metrics')
    expect(bottom.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('closes the "Más" menu with Escape', async () => {
    const user = userEvent.setup()
    render(<AppShell route={{ name: 'dashboard' }}><p>Contenido</p></AppShell>)
    await user.click(screen.getByRole('button', { name: 'Más' }))
    expect(screen.getByRole('menu')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it.each([
    [{ name: 'training-log' } as const, 'Entrenamiento'],
    [{ name: 'meal-plan', weekStart: '2026-12-07' } as const, 'Comidas'],
  ])('marks the parent section active on %j', (route, label) => {
    render(<AppShell route={route}><p>Contenido</p></AppShell>)
    for (const button of screen.getAllByRole('button', { name: label })) expect(button).toHaveAttribute('aria-current', 'page')
  })

  it('highlights "Más" when a grouped section is open', () => {
    render(<AppShell route={{ name: 'settings' }}><p>Contenido</p></AppShell>)
    expect(screen.getByRole('button', { name: 'Más' }).className).toContain('is-active')
  })
})
