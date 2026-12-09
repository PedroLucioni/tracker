import { readFile } from 'node:fs/promises'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { describe, expect, it, vi } from 'vitest'
import { prepareMessages } from '../src/chat-input.js'
import { Credentials } from '../src/credentials.js'
import { createApp } from '../src/http.js'
import { createService } from '../src/service.js'
import { resetTime } from '../src/responses.js'
import { nextReview, scheduledSlot } from '../src/state.js'
import { loadTools, openApiTools, toolLabel } from '../src/tools.js'
import { completed, fixture, now, registration, upstreamStream } from './fixtures.js'

const schema = JSON.parse(await readFile(new URL('../assets/tracker-openapi.json', import.meta.url), 'utf8'))
const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xff, 0xd9)

const ownerId = '934b13e3-2896-49af-b7e3-580ad988e622'
const jwt = (claims: object) =>
  ['{"alg":"ES256"}', JSON.stringify(claims)].map((part) => Buffer.from(part).toString('base64url')).join('.') + '.c2ln'
const tokens = {
  owner: jwt({ sub: ownerId, role: 'authenticated' }),
  other: jwt({ sub: 'other-user', role: 'authenticated' }),
  expired: jwt({ sub: ownerId, role: 'authenticated', exp: 1 }),
  connector: jwt({ sub: ownerId, role: 'authenticated', client_id: 'chatgpt-connector' }),
}

function events(text: string) {
  return text.trim().split('\n\n').filter((frame) => frame.startsWith('event: '))
    .map((frame) => {
      const [event, data] = frame.split('\n')
      return { event: event.slice(7), data: JSON.parse(data.slice(6)) }
    })
}

type Extra = (url: URL, init?: RequestInit) => Response | Promise<Response> | undefined

async function setup(connected = true, openai?: (payload: Record<string, unknown>) => Response | Promise<Response>, extra?: Extra) {
  const config = await fixture()
  const credentials = new Credentials(config.dataDir, config.key)
  if (connected) await credentials.write(registration())
  const photoPath = `${config.ownerId}/73af9aab-d34c-4ecd-9f86-fc6356eb60fa.jpg`
  const signedUrl = `${config.supabaseOrigin}/storage/v1/object/sign/meal-photos/${photoPath}?token=fake-signed-token`
  const http = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    const headers = new Headers(init?.headers)
    if (url.href === `${config.agentUrl}/openapi.json`) return Response.json(schema)
    if (url.href === `${config.supabaseOrigin}/auth/v1/user`) {
      expect(headers.get('apikey')).toBe(config.anonKey)
      const bearer = headers.get('authorization')
      if (bearer === `Bearer ${tokens.expired}`) return Response.json({}, { status: 401 })
      const owner = bearer === `Bearer ${tokens.owner}` || bearer === `Bearer ${tokens.connector}`
      return Response.json({ id: owner ? config.ownerId : 'other-user' })
    }
    if (url.href === signedUrl) {
      expect(init?.redirect).toBe('error')
      return new Response(jpeg, { headers: { 'Content-Type': 'image/jpeg' } })
    }
    if (url.href === `${config.agentUrl}/log_meal`) {
      expect(headers.get('authorization')).toBe(`Bearer ${config.agentToken}`)
      expect(init?.method).toBe('POST')
      expect(JSON.parse(String(init?.body))).toEqual({ photo_path: photoPath, description: 'Milanesa', kcal: 780 })
      return Response.json({ id: 'meal-id', photo_path: photoPath })
    }
    if (url.href === 'https://api.openai.com/v1/models') {
      expect(headers.get('authorization')).toBe('Bearer fake-access')
      return Response.json({
        models: [
          { slug: 'test-model', visibility: 'list' }, { slug: 'hidden', visibility: 'hide' },
          { slug: 'second-model', display_name: 'Segundo', visibility: 'list' },
        ],
      })
    }
    if (url.href === 'https://api.openai.com/v1/responses' && openai) {
      expect(headers.get('authorization')).toBe('Bearer fake-access')
      return openai(JSON.parse(String(init!.body)))
    }
    const handled = await extra?.(url, init)
    if (handled) return handled
    throw new Error(`Unexpected mock path: ${url.pathname}`)
  })
  const service = await createService(config, http, () => now)
  const app = createApp(config, service, http)
  const headers = {
    Authorization: `Bearer ${tokens.owner}`,
    Origin: config.allowedOrigin,
    'Content-Type': 'application/json',
  }
  const chat = (body: unknown) => app.request('/v1/chat', { method: 'POST', headers, body: JSON.stringify(body) })
  return { app, chat, config, credentials, headers, http, photoPath, signedUrl, service }
}

describe('Contrato de Tracker Assistant', () => {
  it('validates the Supabase access token against Auth and allows only the owner and app origin', async () => {
    const { app, config, headers, http } = await setup(false)
    expect(await (await app.request('/health')).json()).toEqual({ ok: true })
    expect((await app.request('/v1/status')).status).toBe(401)
    expect(config.ownerId).toBe(ownerId)
    for (const invalidToken of [tokens.other, tokens.expired, tokens.connector]) {
      const response = await app.request('/v1/status', { headers: { ...headers, Authorization: `Bearer ${invalidToken}` } })
      expect(response.status).toBe(401)
      expect(await response.json()).toMatchObject({ code: 'unauthorized' })
    }
    const owner = await app.request('/v1/status', { headers })
    expect(owner.headers.get('access-control-allow-origin')).toBe(config.allowedOrigin)
    expect(await owner.json()).toEqual({
      connected: false, model: null, models: [], quota: null,
      weekly_review: { next_run: '2026-12-14T11:00:00.000Z' },
    })
    const wrongOrigin = await app.request('/v1/status', { headers: { ...headers, Origin: 'https://wrong.invalid' } })
    expect(wrongOrigin.status).toBe(401)
    expect(wrongOrigin.headers.get('access-control-allow-origin')).toBeNull()
    const preflight = await app.request('/v1/chat', { method: 'OPTIONS', headers: { Origin: config.allowedOrigin } })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe(config.allowedOrigin)
    const wrongChat = await app.request('/v1/chat', { method: 'POST' })
    expect(wrongChat.status).toBe(401)
    expect(events(await wrongChat.text())).toMatchObject([{ event: 'error', data: { code: 'unauthorized' } }])
    expect(http.mock.calls.filter(([url]) => String(url).includes('/auth/v1/user'))).toHaveLength(4)
  })

  it('uses visible models, saves settings and validates input before starting a chat', async () => {
    const { app, headers, chat } = await setup()
    const status = await (await app.request('/v1/status', { headers })).json()
    expect(status).toMatchObject({
      connected: true, account: { email: 'example@example.invalid' },
      model: 'test-model', models: ['test-model', 'second-model'],
    })
    const update = await app.request('/v1/settings', {
      method: 'PUT', headers, body: JSON.stringify({ model: 'second-model' }),
    })
    expect(await update.json()).toMatchObject({ model: 'second-model', quota: null })
    const hidden = await app.request('/v1/settings', { method: 'PUT', headers, body: '{"model":"hidden"}' })
    expect(hidden.status).toBe(400)
    const wrongRole = await chat({ messages: [{ role: 'assistant', content: 'hola' }] })
    expect(wrongRole.status).toBe(400)
    expect(events(await wrongRole.text())).toMatchObject([{ event: 'error', data: { code: 'bad_request' } }])
    const large = await chat({ messages: [{ role: 'user', content: 'a'.repeat(264_000) }] })
    expect([400, 413]).toContain(large.status)
    expect(events(await large.text())).toMatchObject([{ event: 'error', data: { code: 'bad_request' } }])
  })

  it('converts GET, POST and DELETE from the versioned OpenAPI and strips synthetic Actions inputs', () => {
    const tools = openApiTools(schema)
    expect(tools.size).toBe(Object.keys(schema.paths).length)
    expect(tools.get('get_training_plan')).toMatchObject({
      method: 'GET', definition: { type: 'function', strict: false, parameters: { required: ['week_start'] } },
    })
    const meal = tools.get('log_meal')!
    expect(meal.method).toBe('POST')
    const parameters = meal.definition.parameters.properties
    expect(parameters).toHaveProperty('photo_path')
    expect(parameters).not.toHaveProperty('openaiFileIdRefs')
    expect(tools.get('delete_meal_log')).toMatchObject({ method: 'DELETE', path: '/delete_meal_log' })
  })

  it('loads tools from the bundled OpenAPI when the Edge Function is unavailable', async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }))
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const tools = await loadTools('https://mock.invalid/tracker-agent', schema, http)
      expect(tools.get('log_meal')).toBeDefined()
      expect(http).toHaveBeenCalledWith('https://mock.invalid/tracker-agent/openapi.json', expect.objectContaining({ redirect: 'error' }))
    } finally {
      warning.mockRestore()
    }
  })

  it('replays complete output items and tool results, downloads signed JPEGs and streams the agreed events', async () => {
    let round = 0
    const reasoning = { type: 'reasoning', id: 'reasoning-id', encrypted_content: 'opaque', summary: [] }
    const { chat, photoPath, signedUrl } = await setup(true, (request) => {
      expect(request).toMatchObject({ model: 'test-model', store: false, stream: true, include: ['reasoning.encrypted_content'] })
      for (const field of ['previous_response_id', 'temperature', 'max_output_tokens']) expect(request).not.toHaveProperty(field)
      expect(request.instructions).toContain('Buenos Aires')
      expect(request.tools).toMatchObject([{ type: 'namespace', name: 'tracker' }])
      const toolCall = {
        type: 'function_call', namespace: 'tracker', name: 'log_meal', call_id: 'call-1',
        arguments: JSON.stringify({ photo_path: photoPath, description: 'Milanesa', kcal: 780 }),
      }
      const history = request.input as Record<string, unknown>[]
      expect(history[0]).toMatchObject({
        role: 'user', content: [
          { type: 'input_text', text: 'Milanesa' },
          { type: 'input_text', text: expect.stringContaining(photoPath) },
          { type: 'input_image', image_url: `data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}` },
        ],
      })
      // A reasoning item without encrypted_content cannot be replayed with store:false.
      const stateless = { type: 'reasoning', id: 'stateless-reasoning', summary: [] }
      if (round++ === 0) {
        return upstreamStream({ type: 'response.output_item.done', item: toolCall }, completed(stateless, reasoning, toolCall))
      }
      expect(history).not.toContainEqual(stateless)
      expect(history.slice(-3)).toEqual([
        reasoning, toolCall,
        { type: 'function_call_output', call_id: 'call-1', output: JSON.stringify({ id: 'meal-id', photo_path: photoPath }) },
      ])
      return upstreamStream(
        { type: 'response.output_text.delta', delta: 'Registré ' },
        { type: 'response.output_text.delta', delta: 'tu comida.' },
        completed({ type: 'message', content: [{ type: 'output_text', text: 'Registré tu comida.' }] }),
      )
    })
    const response = await chat({ messages: [
      { role: 'user', content: 'Milanesa', images: [{ url: signedUrl, photo_path: photoPath }] },
      { role: 'assistant', content: 'Estimo 780 kcal. ¿La guardo?' },
      { role: 'user', content: 'Sí' },
    ], client_time: '2026-12-07T08:00:10-03:00' })
    expect(response.headers.get('content-type')).toContain('text/event-stream')
    expect(response.headers.get('x-accel-buffering')).toBe('no')
    expect(response.headers.get('cache-control')).toBe('no-store, no-transform')
    expect(events(await response.text())).toEqual([
      { event: 'tool', data: { id: 'call-1', name: 'log_meal', status: 'start', summary: 'Registrando la comida · Milanesa (780 kcal)' } },
      { event: 'tool', data: { id: 'call-1', name: 'log_meal', status: 'done', summary: 'Registré la comida · Milanesa (780 kcal)' } },
      { event: 'delta', data: { text: 'Registré ' } },
      { event: 'delta', data: { text: 'tu comida.' } },
      { event: 'done', data: {
        message: { role: 'assistant', content: 'Registré tu comida.' },
        tools: [{ name: 'log_meal', summary: 'Registré la comida · Milanesa (780 kcal)' }],
      } },
    ])
    expect(round).toBe(2)
  })

  it('maps plan limits from HTTP and failed SSE, and rejects streams without response.completed', async () => {
    const body = { messages: [{ role: 'user', content: 'Hola' }] }
    const quota = { code: 'subscription_sharing_usage_limit_exceeded' }
    const sources = [
      { openai: () => Response.json({ error: quota }, { status: 429 }), code: 'plan_quota' },
      { openai: () => upstreamStream({ type: 'response.failed', response: { error: quota } }), code: 'plan_quota' },
      { openai: () => upstreamStream({ type: 'response.output_text.delta', delta: 'Parte' }), code: 'upstream' },
    ]
    for (const { openai, code } of sources) {
      const { chat } = await setup(true, openai)
      expect(events(await (await chat(body)).text()).at(-1)).toMatchObject({ event: 'error', data: { code } })
    }
    let calls = 0
    const limited = await setup(true, () => {
      calls++
      return Response.json({ error: { type: 'usage_limit_reached', resets_in_seconds: 1800 } }, { status: 429 })
    })
    const retryAt = new Date(now.getTime() + 1_800_000).toISOString()
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(events(await (await limited.chat(body)).text()).at(-1)).toMatchObject({
        event: 'error', data: { code: 'plan_quota', retry_at: retryAt },
      })
    }
    expect(calls).toBe(1)
    expect(await (await limited.app.request('/v1/status', { headers: limited.headers })).json())
      .toMatchObject({ quota: { retry_at: retryAt, message: expect.stringContaining('chatgpt.com/settings/usage') } })
    const { chat } = await setup(false)
    expect(events(await (await chat(body)).text())).toMatchObject([{ event: 'error', data: { code: 'not_connected' } }])
  })

  it('describes each tool with its own words and the dates it asked for', () => {
    expect(toolLabel('list_meals', { from: '2026-12-01', to: '2026-12-07' }, 'running')).toBe('Buscando tus comidas · del 1 al 7 dic')
    expect(toolLabel('list_workouts', { from: '2026-11-30', to: '2026-12-06' }, 'done')).toBe('Revisé tus entrenamientos · del 30 nov al 6 dic')
    expect(toolLabel('get_meal_plan', { week_start: '2026-12-07' }, 'done')).toBe('Revisé tu plan de comidas · semana del 7 dic')
    expect(toolLabel('list_goals', {}, 'done')).toBe('Revisé tus objetivos')
    expect(toolLabel('unknown', {}, 'running')).toBe('Consultando Tracker')
  })

  it('accepts a complete JSON response when ChatGPT does not stream', async () => {
    const body = { messages: [{ role: 'user', content: 'Hola' }] }
    const message = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Hola, Pedro' }] }
    const { chat } = await setup(true, () => Response.json({ object: 'response', status: 'completed', output: [message] }))
    const sent = events(await (await chat(body)).text())
    expect(sent[0]).toMatchObject({ event: 'delta', data: { text: 'Hola, Pedro' } })
    expect(sent.at(-1)).toMatchObject({ event: 'done', data: { message: { content: 'Hola, Pedro' } } })
    const failed = await setup(true, () => Response.json({ object: 'response', status: 'failed', error: { code: 'usage_limit_reached' } }))
    expect(events(await (await failed.chat(body)).text()).at(-1)).toMatchObject({ event: 'error', data: { code: 'plan_quota' } })
  })

  it('rejects unrelated paths, invalid content types and streamed photos over 10 MB', async () => {
    const { config, photoPath, signedUrl } = await setup(false)
    const signal = AbortSignal.timeout(6000)
    const http = vi.fn<typeof fetch>()
    const prepare = (url: string) => prepareMessages(
      [{ role: 'user', content: '', images: [{ url, photo_path: photoPath }] }], config, http, signal,
    )
    await expect(prepare(signedUrl.replace(config.supabaseOrigin, 'https://wrong.invalid'))).rejects.toMatchObject({ code: 'bad_request' })
    await expect(prepare(signedUrl.replace('meal-photos/', 'other-photos/'))).rejects.toMatchObject({ code: 'bad_request' })
    expect(http).not.toHaveBeenCalled()
    http.mockResolvedValueOnce(new Response(jpeg, { headers: { 'Content-Type': 'image/png' } }))
    await expect(prepare(signedUrl)).rejects.toMatchObject({ code: 'bad_request' })
    const imageBody = new ReadableStream({
      start(controller) {
        const chunk = new Uint8Array(1024 * 1024)
        for (let i = 0; i < 11; i++) controller.enqueue(chunk)
        controller.close()
      },
    })
    http.mockResolvedValueOnce(new Response(imageBody, { headers: { 'Content-Type': 'image/jpeg' } }))
    await expect(prepare(signedUrl)).rejects.toMatchObject({ code: 'bad_request' })
  })

  it('connects ChatGPT from the app with the pasted loopback redirect', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256')
    const jwk = { ...await exportJWK(publicKey), kid: 'fake-key', alg: 'RS256' }
    let nonce = ''
    let codes = 0
    const { app, headers, credentials } = await setup(false, undefined, async (url, init) => {
      if (url.href === 'https://auth.openai.com/.well-known/jwks.json') return Response.json({ keys: [jwk] })
      if (url.href !== 'https://auth.openai.com/api/accounts/oauth/token') return undefined
      const form = Object.fromEntries(init?.body as URLSearchParams)
      expect(form).toMatchObject({ grant_type: 'authorization_code', redirect_uri: 'http://127.0.0.1:1455/auth/callback', client_id: 'oaiapp_tracker' })
      if (form.code === 'used') return Response.json({ error: 'invalid_grant' }, { status: 400 })
      codes++
      const id_token = await new SignJWT({ nonce, email: 'example@example.invalid' })
        .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
        .setIssuedAt(now.getTime() / 1000).setExpirationTime(now.getTime() / 1000 + 3600)
        .setIssuer('https://auth.openai.com').setAudience('oaiapp_tracker').setSubject('verified-user').sign(privateKey)
      return Response.json({
        id_token, scope: 'openid email offline_access resource.invoke chatgpt.tokens.use.direct', token_type: 'Bearer',
        access_token: 'fake-access', expires_in: 3600, refresh_token: 'fake-refresh',
      })
    })
    const post = (path: string, body?: unknown) => app.request(path, { method: 'POST', headers, body: body ? JSON.stringify(body) : undefined })

    const early = await post('/v1/connect/finish', { redirect_url: 'http://127.0.0.1:1455/auth/callback?code=x&state=y' })
    expect(early.status).toBe(400)
    expect(await early.json()).toMatchObject({ code: 'bad_request', message: expect.stringContaining('venció') })

    const start = async () => {
      const { url } = await (await post('/v1/connect/start')).json()
      const authorize = new URL(url)
      expect(authorize.origin).toBe('https://auth.openai.com')
      expect(authorize.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:1455/auth/callback')
      nonce = authorize.searchParams.get('nonce')!
      return authorize
    }
    let authorize = await start()
    expect(authorize.searchParams.get('client_id')).toBe('dynamic_agent_client')
    const state = authorize.searchParams.get('state')!
    const wrong = await post('/v1/connect/finish', { redirect_url: `http://127.0.0.1:1455/auth/callback?code=c&state=other&client_id=oaiapp_tracker` })
    expect(await wrong.json()).toMatchObject({ code: 'bad_request', message: expect.stringContaining('no corresponde') })
    const expired = await post('/v1/connect/finish', { redirect_url: `http://127.0.0.1:1455/auth/callback?code=used&state=${state}&client_id=oaiapp_tracker` })
    expect(await expired.json()).toMatchObject({ code: 'bad_request', message: expect.stringContaining('venció o ya se usó') })

    // The retry reuses the client_id that the first registration issued.
    authorize = await start()
    expect(authorize.searchParams.get('client_id')).toBe('oaiapp_tracker')
    const pasted = ` 127.0.0.1:1455/auth/callback?code=good&state=${authorize.searchParams.get('state')}&client_id=oaiapp_tracker `
    const done = await post('/v1/connect/finish', { redirect_url: pasted })
    expect(done.status).toBe(200)
    expect(await done.json()).toMatchObject({ connected: true, account: { email: 'example@example.invalid' } })
    expect(codes).toBe(1)
    expect(await credentials.read()).toMatchObject({ clientId: 'oaiapp_tracker', subject: 'verified-user', tokens: { refreshToken: 'fake-refresh' } })
  })

  it('reads when ChatGPT usage resets from the error body or Retry-After', () => {
    const at = now.getTime()
    expect(resetTime({ resets_in_seconds: 3600 }, null, at)).toBe(new Date(at + 3_600_000).toISOString())
    expect(resetTime({ resets_at: Math.floor(at / 1000) + 60 }, null, at)).toBe(new Date(Math.floor(at / 1000) * 1000 + 60_000).toISOString())
    expect(resetTime({}, '120', at)).toBe(new Date(at + 120_000).toISOString())
    expect(resetTime({}, null, at)).toBeUndefined()
    expect(resetTime({ resets_in_seconds: -5 }, null, at)).toBeUndefined()
  })

  it('runs and records one scheduled weekly review and rejects an overlapping manual review', async () => {
    let count = 0
    let entered!: () => void
    let release!: () => void
    const started = new Promise<void>((resolve) => { entered = resolve })
    const paused = new Promise<void>((resolve) => { release = resolve })
    const { service, app, headers } = await setup(true, async (payload) => {
      count++
      expect(payload.input).toMatchObject([{ role: 'user', content: expect.stringContaining('Revisión semanal de Tracker') }])
      entered()
      await paused
      return upstreamStream(completed({ type: 'message', content: [{ type: 'output_text', text: 'Revisión terminada' }] }))
    })
    const slot = scheduledSlot(now)
    expect(slot).toBe('2026-12-07')
    expect(scheduledSlot(new Date('2026-12-07T10:59:59Z'))).toBeUndefined()
    expect(nextReview(new Date('2026-12-07T10:59:59Z')).toISOString()).toBe('2026-12-07T11:00:00.000Z')
    const first = service.review(slot)
    await started
    try {
      const response = await app.request('/v1/review/run', { method: 'POST', headers })
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ code: 'upstream' })
    } finally {
      release()
    }
    await expect(first).resolves.toMatchObject({ message: { content: 'Revisión terminada' } })
    await expect(service.review(slot)).resolves.toBeUndefined()
    expect(count).toBe(1)
    expect(await service.status()).toMatchObject({
      weekly_review: { last_run: now.toISOString(), last_status: 'ok' },
    })
  })
})
