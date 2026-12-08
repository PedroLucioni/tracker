import { z } from 'zod'
import { AssistantError, type ErrorCode } from './errors.js'
import { readJson, object } from './io.js'
import { resource } from './oauth.js'

type APIRecord = Record<string, unknown>

// Códigos con los que ChatGPT avisa que se terminó el uso disponible del plan.
const quotaCodes = new Set([
  'subscription_sharing_usage_limit_exceeded', 'usage_limit_reached', 'usage_limit_exceeded',
  'rate_limit_exceeded', 'insufficient_quota',
])
export const quotaMessage = 'Se terminó el uso de ChatGPT disponible en tu plan por ahora. Podés ver cuándo se renueva en https://chatgpt.com/settings/usage.'

function planErrorDetails(status?: number, code?: string): [ErrorCode, string, number?] {
  if (status === 429 || (code && quotaCodes.has(code))) return ['plan_quota', quotaMessage, 429]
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
    retryAt?: string,
  ) {
    super(...planErrorDetails(providerStatus, providerCode))
    if (this.code === 'upstream' && (providerStatus || providerCode)) {
      // El detalle técnico ayuda a saber qué rechazó ChatGPT sin abrir los logs del servidor.
      const detail = [providerStatus, providerCode, providerParam && `campo ${providerParam}`].filter(Boolean).join(', ')
      this.message += ` (detalle: ${detail})`
    }
    if (this.code === 'plan_quota' && retryAt) this.retryAt = retryAt
  }
}

const maxPause = 7 * 24 * 60 * 60_000

/** Cuándo se renueva el uso, según el cuerpo del error (`resets_at`, `resets_in_seconds`) o `Retry-After`. */
export function resetTime(body: unknown, retryAfter: string | null, now: number): string | undefined {
  const error = (body && typeof body === 'object' && !Array.isArray(body) ? body : {}) as APIRecord
  const at = Number(error.resets_at)
  const seconds = Number(error.resets_in_seconds ?? (retryAfter && /^\d+$/.test(retryAfter.trim()) ? retryAfter : NaN))
  let time: number | undefined
  if (Number.isFinite(at) && at > 0) time = at < 1e12 ? at * 1000 : at
  else if (Number.isFinite(seconds) && seconds > 0) time = now + seconds * 1000
  else if (retryAfter && !Number.isNaN(Date.parse(retryAfter))) time = Date.parse(retryAfter)
  if (time === undefined || time <= now || time > now + maxPause) return undefined
  return new Date(time).toISOString()
}

function responseError(body: unknown, status: number | undefined, requestId: string | null, retryAfter: string | null, now: number) {
  const error = z.object({ code: z.string().optional(), type: z.string().optional(), param: z.string().nullish() }).safeParse(body)
  const code = error.data?.code ?? error.data?.type
  return new PlanRequestError(status, code, error.data?.param ?? undefined, requestId, resetTime(body, retryAfter, now))
}

export class Responses {
  private cache?: { accessToken: string; expiresAt: number; models: string[] }
  private quotaPause?: { until: number; error: PlanRequestError }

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

  /** Pausa activa tras un aviso de límite de uso, para no seguir gastando pedidos que van a fallar. */
  quota() {
    if (!this.quotaPause || this.quotaPause.until <= this.now()) return undefined
    return { message: this.quotaPause.error.message, retry_at: this.quotaPause.error.retryAt }
  }

  assertAvailable() {
    if (this.quotaPause && this.quotaPause.until > this.now()) throw this.quotaPause.error
  }

  async *stream(accessToken: string, payload: unknown, signal: AbortSignal) {
    this.assertAvailable()
    try {
      const response = await this.request('/responses', accessToken, {
        method: 'POST',
        body: JSON.stringify(payload),
        signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
      })
      const requestId = response.headers.get('x-request-id')
      const contentType = response.headers.get('content-type') ?? 'sin content-type'
      for await (const event of events(response, contentType)) {
        if (event.type === 'response.failed' || event.type === 'response.incomplete' || event.type === 'error') {
          const failure = event.response ? object(event.response).error : event.error ?? event
          throw responseError(failure, undefined, requestId, null, this.now())
        }
        yield event
        if (event.type === 'response.completed') return
      }
      throw new PlanRequestError(response.status, 'stream_interrupted', contentType, requestId)
    } catch (error) {
      if (error instanceof PlanRequestError && error.code === 'plan_quota') {
        // Sin fecha de renovación, se pausa un minuto: ChatGPT decide cuándo vuelve el uso.
        const until = error.retryAt ? Date.parse(error.retryAt) : this.now() + 60_000
        this.quotaPause = { until, error }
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
      throw responseError(body.error, response.status, response.headers.get('x-request-id'), response.headers.get('retry-after'), this.now())
    }
    return response
  }
}

/**
 * Eventos de la respuesta. ChatGPT puede contestar con el objeto completo en JSON aunque se pida
 * `stream: true`; en ese caso se lo trata como un único `response.completed` (o su falla).
 */
async function* events(response: Response, contentType: string): AsyncGenerator<APIRecord> {
  if (!contentType.includes('json')) {
    yield* parseSse(response)
    return
  }
  const body = object(await readJson(response, 5_000_000))
  if (body.error && body.object !== 'response') {
    yield { type: 'error', error: body.error }
    return
  }
  const status = body.status
  if (status === 'failed' || status === 'incomplete') yield { type: `response.${status}`, response: body }
  else yield { type: 'response.completed', response: body }
}

async function* parseSse(response: Response) {
  if (!response.body) throw new PlanRequestError(response.status, 'expected_stream', undefined, response.headers.get('x-request-id'))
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
