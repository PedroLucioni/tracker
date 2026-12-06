import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session, SupabaseClient, User } from '@supabase/supabase-js'
import { supabase, supabaseConfigError } from '../supabaseClient'
import { translateAuthError } from './authErrors'

export type AuthClient = Pick<SupabaseClient, 'auth'>

export interface AuthContextValue {
  session: Session | null
  user: User | null
  /** true hasta saber si hay una sesión guardada. */
  loading: boolean
  /** Error de configuración de Supabase (faltan env vars), si lo hay. */
  configError: string | null
  /** Lanza un Error con mensaje en español si falla. */
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children, client = supabase, configError = supabaseConfigError }: { children: ReactNode; client?: AuthClient; configError?: string | null }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(configError === null)

  useEffect(() => {
    if (configError) return
    let active = true

    client.auth.getSession()
      .then(({ data }) => { if (active) setSession(data.session) })
      .catch(() => { if (active) setSession(null) })
      .finally(() => { if (active) setLoading(false) })

    // Mantiene la sesión sincronizada: login, logout, refresh de token y
    // cambios en otras pestañas.
    const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      setLoading(false)
    })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [client, configError])

  const signIn = useCallback(async (email: string, password: string) => {
    if (configError) throw new Error(configError)
    const cleanEmail = email.trim()
    if (!cleanEmail || !password) throw new Error('Completá email y contraseña.')
    let result: Awaited<ReturnType<AuthClient['auth']['signInWithPassword']>>
    try {
      result = await client.auth.signInWithPassword({ email: cleanEmail, password })
    } catch (cause) {
      throw new Error(translateAuthError(cause), { cause })
    }
    if (result.error) throw new Error(translateAuthError(result.error), { cause: result.error })
    setSession(result.data.session)
  }, [client, configError])

  const signOut = useCallback(async () => {
    if (configError) return
    // scope 'local': cierra la sesión solo en este dispositivo (el celular
    // sigue logueado si cerrás sesión en la compu). Limpia el storage aunque
    // falle la red.
    const { error } = await client.auth.signOut({ scope: 'local' })
    setSession(null)
    if (error) throw new Error('No se pudo cerrar la sesión en el servidor, pero se cerró en este dispositivo.', { cause: error })
  }, [client, configError])

  const value = useMemo<AuthContextValue>(() => ({
    session,
    user: session?.user ?? null,
    loading,
    configError,
    signIn,
    signOut,
  }), [session, loading, configError, signIn, signOut])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth tiene que usarse dentro de <AuthProvider>.')
  return value
}
