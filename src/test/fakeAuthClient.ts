import { vi } from 'vitest'
import type { Session } from '@supabase/supabase-js'
import type { AuthClient } from '../auth/AuthProvider'

type Listener = (event: string, session: Session | null) => void

export function fakeSession(email = 'pedro@example.com'): Session {
  return {
    access_token: 'access',
    refresh_token: 'refresh',
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'user-1', email, app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '2026-01-01T00:00:00Z' },
  } as Session
}

/** Cliente de auth falso para tests: controla getSession y emite eventos. */
export function createFakeAuthClient(initial: Session | null = null) {
  const listeners = new Set<Listener>()
  const auth = {
    getSession: vi.fn(async () => ({ data: { session: initial }, error: null })),
    onAuthStateChange: vi.fn((listener: Listener) => {
      listeners.add(listener)
      return { data: { subscription: { unsubscribe: vi.fn(() => listeners.delete(listener)) } } }
    }),
    signInWithPassword: vi.fn(async (_: { email: string; password: string }) => ({ data: { session: fakeSession(), user: fakeSession().user }, error: null as unknown })),
    signOut: vi.fn(async (_?: { scope?: string }) => ({ error: null as unknown })),
  }
  const emit = (event: string, session: Session | null) => listeners.forEach((listener) => listener(event, session))
  return { client: { auth } as unknown as AuthClient, auth, emit, listeners }
}
