import { cleanup, act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from './AuthProvider'
import { AuthGate } from './AuthGate'
import { translateAuthError } from './authErrors'
import { createFakeAuthClient, fakeSession } from '../test/fakeAuthClient'

afterEach(cleanup)

vi.mock('../supabaseClient', () => ({ supabase: {}, supabaseConfigError: null }))

function Probe() {
  const { session, loading, user } = useAuth()
  return <p>{loading ? 'cargando' : session ? `sesión ${user?.email}` : 'sin sesión'}</p>
}

describe('AuthProvider', () => {
  it('starts loading and then exposes the stored session', async () => {
    const { client } = createFakeAuthClient(fakeSession('yo@example.com'))
    render(<AuthProvider client={client}><Probe /></AuthProvider>)
    expect(screen.getByText('cargando')).toBeInTheDocument()
    expect(await screen.findByText('sesión yo@example.com')).toBeInTheDocument()
  })

  it('follows onAuthStateChange events and unsubscribes on unmount', async () => {
    const fake = createFakeAuthClient(null)
    const { unmount } = render(<AuthProvider client={fake.client}><Probe /></AuthProvider>)
    expect(await screen.findByText('sin sesión')).toBeInTheDocument()
    act(() => fake.emit('SIGNED_IN', fakeSession('nuevo@example.com')))
    expect(screen.getByText('sesión nuevo@example.com')).toBeInTheDocument()
    act(() => fake.emit('SIGNED_OUT', null))
    expect(screen.getByText('sin sesión')).toBeInTheDocument()
    unmount()
    expect(fake.listeners.size).toBe(0)
  })

  it('signs in with a trimmed email and signs out only locally', async () => {
    const fake = createFakeAuthClient(null)
    let api: ReturnType<typeof useAuth> | null = null
    function Capture() { api = useAuth(); return null }
    render(<AuthProvider client={fake.client}><Capture /><Probe /></AuthProvider>)
    await screen.findByText('sin sesión')

    await act(async () => { await api!.signIn('  pedro@example.com ', 'secreta') })
    expect(fake.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'pedro@example.com', password: 'secreta' })
    expect(screen.getByText('sesión pedro@example.com')).toBeInTheDocument()

    await act(async () => { await api!.signOut() })
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(screen.getByText('sin sesión')).toBeInTheDocument()
  })

  it('rejects sign in with a Spanish message', async () => {
    const fake = createFakeAuthClient(null)
    fake.auth.signInWithPassword.mockResolvedValueOnce({ data: { session: null, user: null } as never, error: { message: 'Invalid login credentials', code: 'invalid_credentials', status: 400 } })
    let api: ReturnType<typeof useAuth> | null = null
    function Capture() { api = useAuth(); return null }
    render(<AuthProvider client={fake.client}><Capture /></AuthProvider>)
    await waitFor(() => expect(api?.loading).toBe(false))
    await expect(api!.signIn('a@b.com', 'mal')).rejects.toThrow('Email o contraseña incorrectos.')
  })

  it('does not touch the client when Supabase is not configured', () => {
    const fake = createFakeAuthClient(null)
    render(<AuthProvider client={fake.client} configError="Faltan VITE_SUPABASE_URL"><Probe /></AuthProvider>)
    expect(screen.getByText('sin sesión')).toBeInTheDocument()
    expect(fake.auth.getSession).not.toHaveBeenCalled()
  })
})

describe('AuthGate', () => {
  it('shows the login screen without a session', async () => {
    const { client } = createFakeAuthClient(null)
    render(<AuthProvider client={client}><AuthGate><h1>App privada</h1></AuthGate></AuthProvider>)
    expect(await screen.findByRole('heading', { name: 'Entrá a tu tracker' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'App privada' })).not.toBeInTheDocument()
  })

  it('shows the app with a session', async () => {
    const { client } = createFakeAuthClient(fakeSession())
    render(<AuthProvider client={client}><AuthGate><h1>App privada</h1></AuthGate></AuthProvider>)
    expect(await screen.findByRole('heading', { name: 'App privada' })).toBeInTheDocument()
  })
})

describe('translateAuthError', () => {
  it.each([
    [{ message: 'Invalid login credentials', code: 'invalid_credentials' }, 'Email o contraseña incorrectos.'],
    [{ message: 'Email not confirmed' }, 'Tu email todavía no está confirmado. Confirmalo desde el dashboard de Supabase.'],
    [{ message: 'Request rate limit reached', status: 429 }, 'Demasiados intentos. Esperá un momento y probá de nuevo.'],
    [{ name: 'AuthRetryableFetchError', message: 'Failed to fetch' }, 'No hay conexión con el servidor. Revisá tu internet y probá de nuevo.'],
    [{ message: 'boom' }, 'No se pudo iniciar sesión. Probá de nuevo.'],
  ])('translates %o', (error, expected) => {
    expect(translateAuthError(error)).toBe(expected)
  })
})
