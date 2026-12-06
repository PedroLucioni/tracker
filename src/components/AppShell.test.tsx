import { cleanup, render, screen } from '@testing-library/react'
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
