import type { ReactNode } from 'react'
import { LoadingScreen } from '../components/ui'
import { LoginScreen } from '../screens/LoginScreen'
import { useAuth } from './AuthProvider'

/** Muestra el login si no hay sesión; si la hay, el contenido de la app. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth()
  if (loading) return <LoadingScreen cards={3} />
  if (!session) return <LoginScreen />
  return <>{children}</>
}
