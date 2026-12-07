import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import { chatInput } from './chat-input.js'
import type { Config } from './config.js'
import { AssistantError, errorBody, invalid, publicError } from './errors.js'
import { object } from './io.js'
import type { Service } from './service.js'

const settings = z.object({ model: z.string().min(1).max(200).optional() })
const connectFinish = z.object({ redirect_url: z.string().min(1).max(8192) })
const authorizationError = () =>
  new AssistantError('unauthorized', 'Iniciá sesión en Tracker con la cuenta dueña para usar el asistente.', 401)

export async function requireOwner(
  authorization: string | undefined,
  config: Pick<Config, 'supabaseOrigin' | 'anonKey' | 'ownerId'>,
  http: typeof fetch,
) {
  const bearer = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(authorization ?? '')
  if (!bearer || bearer[0].length > 8192) throw authorizationError()
  const response = await http(`${config.supabaseOrigin}/auth/v1/user`, {
    headers: { apikey: config.anonKey, Authorization: `Bearer ${bearer[1]}` },
    redirect: 'error', signal: AbortSignal.timeout(5_000),
  }).catch(() => undefined)
  if (!response || response.status >= 500 || response.status === 429) {
    await response?.body?.cancel()
    throw new AssistantError('upstream', 'No pude validar tu sesión de Tracker. Probá de nuevo en un rato.', 503)
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw authorizationError()
  }
  const user = await response.json()
  if (user?.id !== config.ownerId || user?.is_anonymous === true) throw authorizationError()
  // Supabase Auth already verified the signature and expiry. Tokens issued to OAuth clients (the ChatGPT
  // connector) also belong to the owner, but carry client_id and must not unlock the full assistant.
  let claims: Record<string, unknown> | undefined
  try {
    claims = object(JSON.parse(Buffer.from(bearer[1].split('.')[1], 'base64url').toString('utf8')))
  } catch {
    claims = undefined
  }
  if (!claims || claims.sub !== config.ownerId || claims.role !== 'authenticated' ||
      (claims.client_id !== undefined && claims.client_id !== null)) throw authorizationError()
}

export function createApp(config: Config, service: Service, http: typeof fetch = fetch) {
  const app = new Hono()
  const chatPath = '/v1/chat'
  app.use('*', async (context, next) => {
    context.header('Cache-Control', 'no-store')
    context.header('X-Content-Type-Options', 'nosniff')
    await next()
    if (context.res.headers.get('Content-Type')?.startsWith('text/event-stream')) {
      context.res.headers.set('Cache-Control', 'no-store, no-transform')
      context.res.headers.set('X-Accel-Buffering', 'no')
    }
  })
  app.use('/v1/*', cors({
    origin: config.allowedOrigin,
    allowMethods: ['GET', 'PUT', 'POST', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
  }))
  app.use('/v1/*', async (context, next) => {
    const origin = context.req.header('Origin')
    if (origin && origin !== config.allowedOrigin) throw authorizationError()
    await requireOwner(context.req.header('Authorization'), config, http)
    await next()
  })
  app.use('/v1/*', bodyLimit({
    maxSize: 256 * 1024,
    onError: () => { throw new AssistantError('bad_request', 'El pedido supera el tamaño permitido.', 413) },
  }))

  app.onError((error, context) => {
    const failure = publicError(error)
    if (context.req.method === 'POST' && context.req.path === chatPath) {
      context.status(failure.status as 400 | 401 | 403 | 409 | 413 | 429 | 502 | 503)
      return streamSSE(context, async (stream) => {
        await stream.writeSSE({ event: 'error', data: JSON.stringify(errorBody(failure)) })
      })
    }
    return context.json(errorBody(failure), failure.status as 400 | 401 | 403 | 409 | 413 | 429 | 502 | 503)
  })

  app.get('/health', (context) => context.json({ ok: true }))
  app.get('/v1/status', async (context) => context.json(await service.status()))
  app.put('/v1/settings', async (context) => {
    const update = settings.safeParse(await context.req.json().catch(() => undefined))
    if (!update.success) throw invalid('Enviá un modelo válido.')
    return context.json(await service.settings(update.data))
  })
  app.post(chatPath, async (context) => {
    const chat = chatInput.safeParse(await context.req.json().catch(() => undefined))
    if (!chat.success) throw invalid('Enviá hasta 30 mensajes y terminá con un mensaje del usuario con texto o una foto.')
    return streamSSE(context, async (stream) => {
      const abort = new AbortController()
      stream.onAbort(() => abort.abort())
      const signal = AbortSignal.any([abort.signal, context.req.raw.signal, AbortSignal.timeout(5 * 60_000)])
      let heartbeatPending = false
      const heartbeat = setInterval(() => {
        if (heartbeatPending) return
        heartbeatPending = true
        void stream.write(': keep-alive\n\n').finally(() => { heartbeatPending = false })
      }, 15_000)
      const emit = async (event: string, body: unknown) => {
        await stream.writeSSE({ event, data: JSON.stringify(body) })
      }
      try {
        const { done } = await service.run(chat.data.messages, ({ event, data }) => emit(event, data), signal)
        await emit('done', done)
      } catch (error) {
        if (!abort.signal.aborted) await emit('error', errorBody(publicError(error)))
      } finally {
        clearInterval(heartbeat)
      }
    })
  })
  app.post('/v1/connect/start', async (context) => context.json(await service.connectStart()))
  app.post('/v1/connect/finish', async (context) => {
    const body = connectFinish.safeParse(await context.req.json().catch(() => undefined))
    if (!body.success) throw invalid('Pegá la dirección completa a la que volvió el navegador.')
    return context.json(await service.connectFinish(body.data.redirect_url))
  })
  app.post('/v1/review/run', async (context) => context.json(await service.review()))
  return app
}
