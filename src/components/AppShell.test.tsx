import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AppShell } from './AppShell'

describe('AppShell without account authentication', () => {
  it('does not present logout controls when the app has no login requirement', () => {
    render(<AppShell route={{ name: 'dashboard' }}><p>Contenido</p></AppShell>)
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).not.toBeInTheDocument()
  })
})
