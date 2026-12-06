import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth/AuthProvider'
import { LoginScreen } from './LoginScreen'
import { createFakeAuthClient } from '../test/fakeAuthClient'

afterEach(cleanup)

vi.mock('../supabaseClient', () => ({ supabase: {}, supabaseConfigError: null }))

async function renderLogin(fake = createFakeAuthClient(null), configError: string | null = null) {
  render(<AuthProvider client={fake.client} configError={configError}><LoginScreen /></AuthProvider>)
  await screen.findByRole('heading', { name: 'Entrá a tu tracker' })
  return fake
}

describe('LoginScreen', () => {
  it('asks for both fields before calling Supabase', async () => {
    const fake = await renderLogin()
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Completá email y contraseña.')
    expect(fake.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  it('shows a Spanish error for wrong credentials', async () => {
    const fake = createFakeAuthClient(null)
    fake.auth.signInWithPassword.mockResolvedValueOnce({ data: { session: null, user: null } as never, error: { message: 'Invalid login credentials', code: 'invalid_credentials', status: 400 } })
    await renderLogin(fake)
    await userEvent.type(screen.getByLabelText('Email'), 'pedro@example.com')
    await userEvent.type(screen.getByLabelText('Contraseña'), 'incorrecta')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.')
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled()
  })

  it('signs in with the typed credentials', async () => {
    const fake = await renderLogin()
    await userEvent.type(screen.getByLabelText('Email'), 'pedro@example.com')
    await userEvent.type(screen.getByLabelText('Contraseña'), 'secreta')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(fake.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'pedro@example.com', password: 'secreta' })
  })

  it('toggles password visibility', async () => {
    await renderLogin()
    const password = screen.getByLabelText('Contraseña')
    expect(password).toHaveAttribute('type', 'password')
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar contraseña' }))
    expect(password).toHaveAttribute('type', 'text')
  })

  it('explains a missing Supabase configuration and disables the form', async () => {
    render(<AuthProvider client={createFakeAuthClient(null).client} configError="Faltan VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY."><LoginScreen /></AuthProvider>)
    expect(screen.getByRole('alert')).toHaveTextContent('Faltan VITE_SUPABASE_URL')
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeDisabled()
  })
})
