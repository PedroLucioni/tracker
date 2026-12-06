export class AgentError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
  }
}

export function checked<T>(result: { data: T; error: object | null }): T {
  const code = result.error && 'code' in result.error ? result.error.code : null
  if (code === 'P0002') throw new AgentError(404, 'not_found', 'No se encontró el registro.')
  if (code === '23505' || code === '40001') {
    throw new AgentError(409, 'conflict', 'El registro cambió. Volvé a consultar antes de guardar.')
  }
  if (result.error) throw new AgentError(500, 'storage_error', 'Tracker no pudo completar la operación.')
  return result.data
}

export function reportedError(error: unknown): AgentError {
  if (error instanceof AgentError) return error
  console.error(
    'Tracker agent encountered an unexpected error',
    error instanceof Error ? error.name : typeof error,
  )
  return new AgentError(500, 'internal_error', 'Tracker no pudo completar la operación.')
}
