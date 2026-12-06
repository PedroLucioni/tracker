import { z } from 'zod'
import { AssistantError, type ErrorCode } from './errors.js'
import { readJson, object } from './io.js'
import { resource } from './oauth.js'

type APIRecord = Record<string, unknown>

function planErrorDetails(status?: number, code?: string): [ErrorCode, string, number?] {
  if (code === 'subscription_sharing_usage_limit_exceeded') {
    return ['plan_quota', 'Alcanzaste un límite de uso de ChatGPT. Revisá tu plan o el límite de Tracker en https://chatgpt.com/settings/usage.', 429]
  }
  if (code === 'subscription_sharing_user_not_eligible') {
    return ['upstream', 'Tu cuenta o espacio de ChatGPT no está habilitado para usar el plan en Tracker.', 403]
  }
  if (code === 'subscription_sharing_usage_unavailable' || status === 503) {
    return ['upstream', 'ChatGPT no pudo verificar el uso de tu plan. Probá en un rato.', 503]
  }
  if (code === 'subscription_sharing_unsupported_capability') {
    return ['upstream', 'El modelo de ChatGPT no admite una función de este pedido. Probá con otro modelo disponible.', 400]
  }
  if (status === 401 || code === 'subscription_sharing_invalid_user' || code === 'chatpass_v2_scope_not_authorized' ||
      code === 'chatpass_v2_invalid_authorization_context') {
    return ['not_connected', 'ChatGPT rechazó la sesión. Revisá la conexión y el permiso de uso del plan.', 409]
  }
  if (status === 403) {
    return ['upstream', 'ChatGPT rechazó el acceso por una restricción de permisos o del servicio.', 403]
  }
  return ['upstream', 'ChatGPT no pudo completar el pedido. Si había una escritura, consultá Tracker antes de repetirla.']
}

export class PlanRequestError extends AssistantError {
  constructor(
    readonly providerStatus: number | undefined,
    readonly providerCode: string | undefined,
    readonly providerParam: string | undefined,
    readonly requestId: string | null,
  ) {
    super(...planErrorDetails(providerStatus, providerCode))
  }
}

function responseError(body: unknown, status: number | undefined, requestId: string | null) {
  const error = z.object({ code: z.string().optional(), param: z.string().nullish() }).safeParse(body)
  return new PlanRequestError(status, error.data?.code, error.data?.param ?? undefined, requestId)
}

export class Responses {
  private cache?: { accessToken: string; expiresAt: number; models: string[] }
  private quotaPause?: { until: number; error: PlanRequestError; accessToken: string }

  constructor(private readonly http: typeof fetch = fetch, private readonly now = Date.now) {}

  async models(accessToken: string) {
    if (this.cache?.accessToken === accessToken && this.cache.expiresAt > this.now()) return this.cache.models
    const response = await this.request('/models', accessToken, { signal: AbortSignal.timeout(10_000) })
    const catalog = z.object({
      models: z.array(z.object({ slug: z.string().min(1), visibility: z.string() })),
    }).parse(await readJson(response, 2_000_000))
    const models = [...new Set(catalog.models.filter((model) => model.visibility === 'list').map(({ slug }) => slug))]
    this.cache = { accessToken, models, expiresAt: this.now() + 60_000 }
    return models
  }

  assertAvailable(accessToken: string) {
    if (this.quotaPause?.accessToken === accessToken && this.quotaPause.until > this.now()) throw this.quotaPause.error
  }

  async *stream(accessToken: string, payload: unknown, signal: AbortSignal) {
    this.assertAvailable(accessToken)
    try {
      const response = await this.request('/responses', accessToken, {
        method: 'POST',
        body: JSON.stringify(payload),
        signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
      })
      const requestId = response.headers.get('x-request-id')
      for await (const event of parseSse(response)) {
        if (event.type === 'response.failed' || event.type === 'response.incomplete' || event.type === 'error') {
          const failure = event.response ? object(event.response).error : event.error ?? event
          throw responseError(failure, undefined, requestId)
        }
        yield event
        if (event.type === 'response.completed') return
      }
      throw new PlanRequestError(undefined, 'stream_interrupted', undefined, requestId)
    } catch (error) {
      if (error instanceof PlanRequestError && error.code === 'plan_quota') {
        // Brief retry suppression. ChatGPT determines when the actual limit resets.
        this.quotaPause = { until: this.now() + 60_000, error, accessToken }
      }
      throw error
    }
  }

  private async request(path: '/models' | '/responses', accessToken: string, init: RequestInit) {
    const response = await this.http(`${resource}${path}`, {
      ...init,
      redirect: 'error',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    })
    if (!response.ok) {
      const body = await readJson(response, 64_000).then(object).catch(() => ({} as APIRecord))
      throw responseError(body.error, response.status, response.headers.get('x-request-id'))
    }
    return response
  }
}

async function* parseSse(response: Response) {
  if (!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
    await response.body?.cancel()
    throw new PlanRequestError(response.status, 'expected_stream', undefined, response.headers.get('x-request-id'))
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let data: string[] = []
  let bytes = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) return
      bytes += value.byteLength
      if (bytes > 5_000_000) throw new AssistantError('upstream', 'La respuesta de ChatGPT superó el tamaño permitido.')
      buffer += decoder.decode(value, { stream: true })
      let index: number
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).replace(/\r$/, '')
        buffer = buffer.slice(index + 1)
        if (line === '' && data.length) {
          const json = data.join('\n')
          data = []
          if (json !== '[DONE]') yield object(JSON.parse(json))
        } else if (line.startsWith('data:')) {
          data.push(line.slice(5).replace(/^ /, ''))
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
