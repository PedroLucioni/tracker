import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'

it('offers recovery when a child fails to render', () => {
  function BrokenView(): never {
    throw new Error('Falló la vista')
  }

  render(<ErrorBoundary><BrokenView /></ErrorBoundary>, { onCaughtError: () => {} })

  expect(screen.getByRole('heading', { name: 'No pudimos cargar Tracker' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Falló la vista')
  expect(screen.getByRole('button', { name: 'Reintentar' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Borrar caché y recargar' })).toBeEnabled()
})
