import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const supa = vi.hoisted(() => {
  const state = { token: 'tok-123' as string | null, rows: [] as unknown[], error: null as unknown, signed: [] as { path: string; signedUrl: string; error: null }[] }
  const calls: Record<string, unknown[]> = {}
  const query = {
    select: vi.fn(() => query),
    order: vi.fn(() => query),
    limit: vi.fn(async () => ({ data: state.rows, error: state.error })),
    insert: vi.fn((row: unknown) => { calls.insert = [row]; return query }),
    single: vi.fn(async () => ({ data: { id: 'row-1', ...(calls.insert?.[0] as object) }, error: state.error })),
    delete: vi.fn(() => query),
    not: vi.fn(async () => ({ error: state.error })),
  }
  return {
    state, calls, query,
    client: {
      auth: { getSession: vi.fn(async () => ({ data: { session: state.token ? { access_token: state.token } : null }, error: null })) },
      from: vi.fn(() => query),
      storage: { from: vi.fn(() => ({ createSignedUrls: vi.fn(async (paths: string[], seconds: number) => { calls.signed = [paths, seconds]; return { data: state.signed, error: null } }) })) },
    },
  }
})
vi.mock('../supabaseClient', () => ({ supabase: supa.client, supabaseConfigError: null }))

import {
  AssistantError, buildChatPayload, clientTimeNow, createSseParser, getAssistantUrl, getStatus, interpretSseEvent, isAssistantConfigured,
  loadHistory, runReview, saveMessage, signChatPhotos, streamChat, updateSettings, clearHistory,
  type ChatStreamEvent, type SseEvent,
} from './assistant'

function parse(chunks: string[]): SseEvent[] {
  const events: SseEvent[] = []
  const parser = createSseParser((event) => events.push(event))
  for (const chunk of chunks) parser.push(chunk)
  parser.flush()
  return events
}

describe('SSE parser', () => {
  it('parses complete events', () => {
    expect(parse(['event: delta\ndata: {"text":"Hola"}\n\nevent: done\ndata: {}\n\n'])).toEqual([
      { event: 'delta', data: '{"text":"Hola"}' },
      { event: 'done', data: '{}' },
    ])
  })

  it('reassembles events split anywhere between chunks', () => {
    const raw = 'event: delta\ndata: {"text":"Ho"}\n\nevent: tool\ndata: {"id":"1","status":"start"}\n\n'
    for (let size = 1; size <= raw.length; size += 1) {
      const chunks: string[] = []
      for (let index = 0; index < raw.length; index += size) chunks.push(raw.slice(index, index + size))
      expect(parse(chunks), `chunk size ${size}`).toEqual([
        { event: 'delta', data: '{"text":"Ho"}' },
        { event: 'tool', data: '{"id":"1","status":"start"}' },
      ])
    }
  })

  it('handles CRLF, a CR/LF pair split across chunks, comments and multi-line data', () => {
    expect(parse(['event: delta\r', '\ndata: a\r\ndata: b\r\n', '\r\n: keep-alive\n\n'])).toEqual([{ event: 'delta', data: 'a\nb' }])
  })

  it('defaults the event name to "message" and strips only one leading space', () => {
    expect(parse(['data:  dos espacios\n\n'])).toEqual([{ event: 'message', data: ' dos espacios' }])
  })

  it('flushes a last event that has no trailing blank line', () => {
    expect(parse(['event: done\ndata: {"a":1}'])).toEqual([{ event: 'done', data: '{"a":1}' }])
  })

  it('keeps UTF-8 text intact', () => {
    expect(parse(['event: delta\ndata: {"text":"¡Registré ñandú! 🍽️"}\n\n'])[0].data).toContain('¡Registré ñandú! 🍽️')
  })
})

describe('interpretSseEvent', () => {
  it('maps delta, tool and done', () => {
    expect(interpretSseEvent({ event: 'delta', data: '{"text":"Hola"}' })).toEqual({ type: 'delta', text: 'Hola' })
    expect(interpretSseEvent({ event: 'tool', data: '{"id":"t1","name":"log_meal","status":"done","summary":"Registré: milanesa"}' })).toEqual({ type: 'tool', id: 't1', name: 'log_meal', status: 'done', summary: 'Registré: milanesa' })
    expect(interpretSseEvent({ event: 'done', data: '{"message":{"role":"assistant","content":"Listo"},"tools":[{"name":"log_meal","summary":"Registré: milanesa"}]}' }))
      .toEqual({ type: 'done', message: { role: 'assistant', content: 'Listo' }, tools: [{ name: 'log_meal', summary: 'Registré: milanesa' }] })
  })

  it('throws an AssistantError with the server code on `error`', () => {
    expect(() => interpretSseEvent({ event: 'error', data: '{"code":"plan_quota","message":"Sin uso","retry_at":"2026-12-07T18:30:00.000Z"}' })).toThrowError(expect.objectContaining({ code: 'plan_quota', message: 'Sin uso', retryAt: '2026-12-07T18:30:00.000Z' }))
    expect(() => interpretSseEvent({ event: 'error', data: '{"code":"daily_cap","message":"Tope"}' })).toThrowError(expect.objectContaining({ code: 'upstream' }))
    expect(() => interpretSseEvent({ event: 'error', data: '{"code":"???"}' })).toThrowError(expect.objectContaining({ code: 'upstream' }))
  })

  it('ignores unknown events, empty deltas and invalid tool statuses', () => {
    expect(interpretSseEvent({ event: 'ping', data: '{}' })).toBeNull()
    expect(interpretSseEvent({ event: 'delta', data: '{"text":""}' })).toBeNull()
    expect(interpretSseEvent({ event: 'tool', data: '{"id":"1","status":"weird"}' })).toBeNull()
    expect(interpretSseEvent({ event: 'delta', data: 'no-json' })).toBeNull()
  })
})

function sseResponse(chunks: string[], init: ResponseInit = { status: 200 }) {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Response(body, { ...init, headers: { 'Content-Type': 'text/event-stream' } })
}

async function collect(iterator: AsyncGenerator<ChatStreamEvent>) {
  const events: ChatStreamEvent[] = []
  for await (const event of iterator) events.push(event)
  return events
}

describe('assistant client', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.stubEnv('VITE_ASSISTANT_URL', 'https://asistente.example.com/')
    vi.stubGlobal('fetch', fetchMock)
    supa.state.token = 'tok-123'
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); fetchMock.mockReset(); vi.clearAllMocks() })

  it('reads VITE_ASSISTANT_URL without trailing slash and reports when it is missing', () => {
    expect(getAssistantUrl()).toBe('https://asistente.example.com')
    expect(isAssistantConfigured()).toBe(true)
    vi.stubEnv('VITE_ASSISTANT_URL', '  ')
    expect(getAssistantUrl()).toBeNull()
    expect(isAssistantConfigured()).toBe(false)
  })

  it('fails with not_configured and never calls fetch when the URL is missing', async () => {
    vi.stubEnv('VITE_ASSISTANT_URL', '')
    await expect(getStatus()).rejects.toMatchObject({ code: 'not_configured' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('GET /v1/status sends the Supabase access token as Bearer', async () => {
    const status = { connected: true, model: 'gpt-x', models: ['gpt-x'], quota: null, weekly_review: { next_run: '2026-12-07T11:00:00Z' } }
    fetchMock.mockResolvedValue(new Response(JSON.stringify(status), { status: 200 }))
    await expect(getStatus()).resolves.toEqual(status)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://asistente.example.com/v1/status')
    expect(init.headers.Authorization).toBe('Bearer tok-123')
  })

  it('refuses to call the service without a session', async () => {
    supa.state.token = null
    await expect(getStatus()).rejects.toMatchObject({ code: 'unauthorized' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    [401, '{"code":"unauthorized","message":"No autorizado"}', 'unauthorized', 'No autorizado'],
    [429, '{"code":"plan_quota","message":"Sin uso"}', 'plan_quota', 'Sin uso'],
    [400, '', 'bad_request', 'El asistente no pudo entender el pedido.'],
    [502, 'oops', 'upstream', 'El asistente tuvo un problema para responder. Probá de nuevo.'],
  ])('maps HTTP %i to an AssistantError', async (status, body, code, message) => {
    fetchMock.mockResolvedValue(new Response(body, { status }))
    await expect(getStatus()).rejects.toMatchObject({ code, message })
  })

  it('maps a failed fetch to a network error', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(getStatus()).rejects.toMatchObject({ code: 'network' })
  })

  it('PUT /v1/settings sends the JSON body', async () => {
    fetchMock.mockResolvedValue(new Response('{"connected":true,"model":"m","models":["m"],"quota":null,"weekly_review":{"next_run":"x"}}', { status: 200 }))
    const status = await updateSettings({ model: 'm' })
    expect(status.model).toBe('m')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://asistente.example.com/v1/settings')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toEqual({ model: 'm' })
  })

  it('runReview returns the done payload and throws on an error payload', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"message":{"role":"assistant","content":"Semana lista"},"tools":[{"name":"create_plan","summary":"Armé el plan"}]}', { status: 200 }))
    await expect(runReview()).resolves.toEqual({ message: { role: 'assistant', content: 'Semana lista' }, tools: [{ name: 'create_plan', summary: 'Armé el plan' }] })
    expect(fetchMock.mock.calls[0][1].method).toBe('POST')

    fetchMock.mockResolvedValueOnce(new Response('{"code":"not_connected","message":"Conectá ChatGPT"}', { status: 200 }))
    await expect(runReview()).rejects.toMatchObject({ code: 'not_connected', message: 'Conectá ChatGPT' })
  })

  describe('streamChat', () => {
    it('POSTs the messages and yields events parsed across chunk boundaries', async () => {
      fetchMock.mockResolvedValue(sseResponse([
        'event: delta\ndata: {"te', 'xt":"Hola "}\n\nevent: tool\ndata: {"id":"t1","name":"log_meal","status":"start","summary":""}\n',
        '\nevent: delta\ndata: {"text":"mundo"}\n\nevent: done\ndata: {"message":{"role":"assistant","content":"Hola mundo"},"tools":[]}\n\n',
      ]))
      const events = await collect(streamChat({ messages: [{ role: 'user', content: 'hola' }], clientTime: '2026-12-06T13:05:00-03:00' }))
      expect(events.map((event) => event.type)).toEqual(['delta', 'tool', 'delta', 'done'])
      expect(events[0]).toEqual({ type: 'delta', text: 'Hola ' })
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe('https://asistente.example.com/v1/chat')
      expect(init.method).toBe('POST')
      expect(init.headers.Authorization).toBe('Bearer tok-123')
      expect(JSON.parse(init.body)).toEqual({ messages: [{ role: 'user', content: 'hola' }], client_time: '2026-12-06T13:05:00-03:00' })
    })

    it('throws the AssistantError carried by an `error` event, after the earlier events', async () => {
      fetchMock.mockResolvedValue(sseResponse(['event: delta\ndata: {"text":"a"}\n\nevent: error\ndata: {"code":"plan_quota","message":"Sin cuota"}\n\n']))
      const seen: string[] = []
      await expect((async () => { for await (const event of streamChat({ messages: [] })) seen.push(event.type) })()).rejects.toMatchObject({ code: 'plan_quota', message: 'Sin cuota' })
      expect(seen).toEqual(['delta'])
    })

    it('fails with a network error when the stream ends without `done`', async () => {
      fetchMock.mockResolvedValue(sseResponse(['event: delta\ndata: {"text":"a"}\n\n']))
      await expect(collect(streamChat({ messages: [] }))).rejects.toMatchObject({ code: 'network' })
    })

    it('surfaces an HTTP error before streaming starts', async () => {
      fetchMock.mockResolvedValue(new Response('{"code":"not_connected","message":"No conectado"}', { status: 409 }))
      await expect(collect(streamChat({ messages: [] }))).rejects.toBeInstanceOf(AssistantError)
    })

    it('reads the code and message of an `error` event sent with an HTTP error status', async () => {
      fetchMock.mockResolvedValue(sseResponse(['event: error\ndata: {"code":"bad_request","message":"El pedido supera el tamaño permitido."}\n\n'], { status: 413 }))
      await expect(collect(streamChat({ messages: [] }))).rejects.toMatchObject({ code: 'bad_request', message: 'El pedido supera el tamaño permitido.' })
    })

    it('can be cancelled with an AbortController', async () => {
      fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
        const encoder = new TextEncoder()
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('event: delta\ndata: {"text":"a"}\n\n'))
            init.signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')))
          },
        })
        return new Response(body, { status: 200 })
      })
      const controller = new AbortController()
      const seen: string[] = []
      const run = (async () => {
        for await (const event of streamChat({ messages: [], signal: controller.signal })) {
          seen.push(event.type)
          controller.abort()
        }
      })()
      await expect(run).rejects.toMatchObject({ name: 'AbortError' })
      expect(seen).toEqual(['delta'])
    })
  })
})

describe('buildChatPayload', () => {
  const history = Array.from({ length: 40 }, (_, index) => ({ role: (index % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant', content: `m${index}` }))

  it('sends only the last 30 messages and attaches photos to the newest one only', () => {
    const payload = buildChatPayload(history.slice(0, 39), [{ url: 'https://u', photo_path: 'u/1.jpg' }])
    expect(payload).toHaveLength(30)
    expect(payload[0].content).toBe('m9')
    expect(payload.slice(0, -1).every((message) => !('images' in message))).toBe(true)
    expect(payload.at(-1)).toEqual({ role: 'user', content: 'm38', images: [{ url: 'https://u', photo_path: 'u/1.jpg' }] })
  })

  it('uses a default text for a photo-only message', () => {
    expect(buildChatPayload([{ role: 'user', content: '' }], [{ url: 'https://u', photo_path: 'a.jpg' }])[0].content).toBe('Mirá esta foto.')
  })

  it('never sends an older photo-only message as empty text', () => {
    const payload = buildChatPayload([
      { role: 'user', content: '', images: [{ photo_path: 'u/1.jpg' }] },
      { role: 'assistant', content: 'Veo una milanesa.' },
      { role: 'user', content: 'Guardala' },
    ], [])
    expect(payload[0]).toEqual({ role: 'user', content: 'Mirá esta foto.' })
    expect(payload.at(-1)).toEqual({ role: 'user', content: 'Guardala' })
  })
})

describe('clientTimeNow', () => {
  it('formats the local time with its UTC offset', () => {
    expect(clientTimeNow(new Date(2026, 11, 6, 13, 5, 9))).toMatch(/^2026-12-06T13:05:09[+-]\d{2}:\d{2}$/)
  })
})

describe('chat_messages persistence', () => {
  beforeEach(() => { supa.state.rows = []; supa.state.error = null; supa.state.signed = [] })
  afterEach(() => vi.clearAllMocks())

  it('loads the last 50 messages and returns them oldest first', async () => {
    supa.state.rows = [{ id: 'b', created_at: '2026-12-06T10:00:00Z' }, { id: 'a', created_at: '2026-12-06T09:00:00Z' }]
    const rows = await loadHistory()
    expect(supa.client.from).toHaveBeenCalledWith('chat_messages')
    expect(supa.query.order).toHaveBeenCalledWith('created_at', { ascending: false })
    expect(supa.query.limit).toHaveBeenCalledWith(50)
    expect(rows.map((row) => row.id)).toEqual(['a', 'b'])
  })

  it('inserts a message with empty defaults for images and tools', async () => {
    await saveMessage({ role: 'user', content: 'hola' })
    expect(supa.query.insert).toHaveBeenCalledWith({ role: 'user', content: 'hola', images: [], tools: [] })
    await saveMessage({ role: 'assistant', content: 'listo', tools: [{ name: 'log_meal', summary: 'Registré: pasta' }], images: [{ photo_path: 'u/1.jpg' }] })
    expect(supa.query.insert).toHaveBeenLastCalledWith({ role: 'assistant', content: 'listo', images: [{ photo_path: 'u/1.jpg' }], tools: [{ name: 'log_meal', summary: 'Registré: pasta' }] })
  })

  it('throws Supabase errors', async () => {
    supa.state.error = new Error('relation "chat_messages" does not exist')
    await expect(loadHistory()).rejects.toThrow('chat_messages')
    await expect(clearHistory()).rejects.toThrow('chat_messages')
  })

  it('clears the whole history', async () => {
    await clearHistory()
    expect(supa.query.delete).toHaveBeenCalled()
    expect(supa.query.not).toHaveBeenCalledWith('id', 'is', null)
  })

  it('signs photo URLs for 10 minutes and drops paths that failed', async () => {
    supa.state.signed = [{ path: 'u/1.jpg', signedUrl: 'https://signed/1', error: null }]
    const result = await signChatPhotos(['u/1.jpg', 'u/2.jpg', 'u/1.jpg'])
    expect(supa.calls.signed).toEqual([['u/1.jpg', 'u/2.jpg'], 600])
    expect(result).toEqual([{ url: 'https://signed/1', photo_path: 'u/1.jpg' }])
    await expect(signChatPhotos([])).resolves.toEqual([])
  })
})
