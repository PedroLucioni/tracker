interface AuthLikeError {
  message?: string
  code?: string
  status?: number
  name?: string
}

/** Traduce los errores de Supabase Auth a mensajes en español para la UI. */
export function translateAuthError(error: unknown): string {
  const err = (typeof error === 'object' && error !== null ? error : {}) as AuthLikeError
  const message = (err.message ?? (typeof error === 'string' ? error : '')).toLowerCase()
  const code = err.code ?? ''

  if (code === 'invalid_credentials' || message.includes('invalid login credentials')) {
    return 'Email o contraseña incorrectos.'
  }
  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
    return 'Tu email todavía no está confirmado. Confirmalo desde el dashboard de Supabase.'
  }
  if (code === 'user_banned') {
    return 'Este usuario está bloqueado.'
  }
  if (code.startsWith('over_') || err.status === 429 || message.includes('rate limit')) {
    return 'Demasiados intentos. Esperá un momento y probá de nuevo.'
  }
  if (err.name === 'AuthRetryableFetchError' || message.includes('failed to fetch') || message.includes('network')) {
    return 'No hay conexión con el servidor. Revisá tu internet y probá de nuevo.'
  }
  if (message.includes('faltan vite_supabase')) {
    return err.message ?? 'Falta la configuración de Supabase.'
  }
  return 'No se pudo iniciar sesión. Probá de nuevo.'
}
