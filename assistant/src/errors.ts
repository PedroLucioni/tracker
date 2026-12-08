export type ErrorCode = 'not_connected' | 'plan_quota' | 'unauthorized' | 'upstream' | 'bad_request'

export class AssistantError extends Error {
  /** ISO 8601. Cuándo vuelve a haber uso disponible, si ChatGPT lo informó. */
  retryAt?: string

  constructor(readonly code: ErrorCode, message: string, readonly status = 502) {
    super(message)
  }
}

export class OAuthError extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}

export const invalid = (message: string) => new AssistantError('bad_request', message, 400)
export const notConnected = () =>
  new AssistantError('not_connected', 'Conectá tu cuenta de ChatGPT siguiendo la guía de Tracker.', 409)

/** Deja en los logs del servidor el motivo real de una falla, sin tokens ni datos del pedido. */
export function logFailure(error: unknown) {
  if (error instanceof AssistantError && error.code !== 'upstream') return
  const detail = error && typeof error === 'object'
    ? Object.fromEntries(['providerStatus', 'providerCode', 'providerParam', 'requestId']
      .map((key) => [key, (error as Record<string, unknown>)[key]]).filter(([, value]) => value != null))
    : {}
  const message = error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 300) : String(error).slice(0, 300)
  console.error('Falla del asistente', JSON.stringify({ message, ...detail }))
}

export function publicError(error: unknown) {
  logFailure(error)
  if (error instanceof AssistantError) return error
  return new AssistantError('upstream', 'El asistente no pudo completar el pedido. Probá de nuevo en un rato.')
}

export function errorBody({ code, message, retryAt }: AssistantError) {
  return retryAt ? { code, message, retry_at: retryAt } : { code, message }
}
