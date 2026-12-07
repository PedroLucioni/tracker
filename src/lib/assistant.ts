import { supabase } from '../supabaseClient'
import { MEAL_PHOTOS_BUCKET, type ChatMessage } from './types'
import { compressImage, uploadMealPhoto } from './meals'

// Cliente del servicio `tracker-assistant` (contrato HTTP en docs/PLAN.md, Fase 2)
// y persistencia del chat en `chat_messages`.

// ---------------------------------------------------------------------------
// Tipos del contrato
// ---------------------------------------------------------------------------

export type AssistantErrorCode =
  | 'not_connected' | 'plan_quota' | 'unauthorized' | 'upstream' | 'bad_request'
  /** Solo del cliente: falta VITE_ASSISTANT_URL. */
  | 'not_configured'
  /** Solo del cliente: no hubo respuesta (red caída, CORS, corte del stream). */
  | 'network'

export class AssistantError extends Error {
  readonly code: AssistantErrorCode
  /** ISO 8601: cuándo vuelve a haber uso de ChatGPT, si se sabe (solo `plan_quota`). */
  readonly retryAt?: string
  constructor(code: AssistantErrorCode, message: string, retryAt?: string) {
    super(message)
    this.name = 'AssistantError'
    this.code = code
    if (retryAt) this.retryAt = retryAt
  }
}

export interface AssistantStatus {
  connected: boolean
  account?: { email?: string; plan?: string }
  model: string | null
  models: string[]
  /** Presente cuando ChatGPT avisó que se terminó el uso del plan. */
  quota?: { message: string; retry_at?: string } | null
  weekly_review: { next_run: string; last_run?: string; last_status?: 'ok' | 'error' }
}

export interface AssistantSettingsInput {
  model?: string
}

export interface ChatImagePayload {
  url: string
  photo_path: string
}

export interface ChatPayloadMessage {
  role: 'user' | 'assistant'
  content: string
  images?: ChatImagePayload[]
}

export interface ToolSummary {
  name: string
  summary: string
}

export type ToolStatus = 'start' | 'done' | 'error'

export type ChatStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; id: string; name: string; status: ToolStatus; summary: string }
  | { type: 'done'; message: { role: 'assistant'; content: string }; tools: ToolSummary[] }

export interface ReviewResult {
  message?: { role: 'assistant'; content: string }
  tools: ToolSummary[]
}

export const CHAT_CONTEXT_LIMIT = 30
export const HISTORY_LIMIT = 50
export const CHAT_PHOTO_URL_SECONDS = 10 * 60
export const MAX_CHAT_PHOTOS = 4

// ---------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------

/** URL base del servicio sin barra final, o `null` si el deploy no la configuró. */
export function getAssistantUrl(): string | null {
  const raw = (import.meta.env.VITE_ASSISTANT_URL as string | undefined)?.trim()
  return raw ? raw.replace(/\/+$/, '') : null
}

export function isAssistantConfigured(): boolean {
  return getAssistantUrl() !== null
}

export const NOT_CONFIGURED_MESSAGE = 'El asistente no está configurado en este deploy.'

const DEFAULT_ERROR_MESSAGES: Record<AssistantErrorCode, string> = {
  not_connected: 'El asistente todavía no está conectado a ChatGPT.',
  plan_quota: 'Se terminó el uso de ChatGPT disponible en tu plan por ahora.',
  unauthorized: 'Tu sesión no es válida para el asistente. Volvé a iniciar sesión.',
  upstream: 'El asistente tuvo un problema para responder. Probá de nuevo.',
  bad_request: 'El asistente no pudo entender el pedido.',
  not_configured: NOT_CONFIGURED_MESSAGE,
  network: 'No se pudo conectar con el asistente. Revisá tu conexión.',
}

const SERVER_CODES: AssistantErrorCode[] = ['not_connected', 'plan_quota', 'unauthorized', 'upstream', 'bad_request']

function asServerCode(value: unknown): AssistantErrorCode | null {
  return SERVER_CODES.includes(value as AssistantErrorCode) ? (value as AssistantErrorCode) : null
}

function errorFromPayload(payload: unknown, fallback: AssistantErrorCode): AssistantError {
  const data = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>
  // Acepta `{code,message}` y también `{error:{code,message}}`.
  const inner = data.error && typeof data.error === 'object' ? data.error as Record<string, unknown> : data
  const code = asServerCode(inner.code) ?? fallback
  const message = typeof inner.message === 'string' && inner.message.trim() ? inner.message : DEFAULT_ERROR_MESSAGES[code]
  const retryAt = typeof inner.retry_at === 'string' && !Number.isNaN(Date.parse(inner.retry_at)) ? inner.retry_at : undefined
  return new AssistantError(code, message, retryAt)
}

function isAbort(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === 'AbortError'
}

// ---------------------------------------------------------------------------
// SSE: parser incremental
// ---------------------------------------------------------------------------

export interface SseEvent {
  event: string
  data: string
}

/**
 * Parser de Server-Sent Events hecho a mano (el chat es un POST con header
 * Authorization, que EventSource no permite). Acepta chunks cortados en
 * cualquier punto, saltos \n, \r\n o \r, comentarios (`:`) y `data:` multilínea.
 */
export function createSseParser(onEvent: (event: SseEvent) => void) {
  let buffer = ''
  let eventName = ''
  let dataLines: string[] = []

  const dispatch = () => {
    if (dataLines.length || eventName) onEvent({ event: eventName || 'message', data: dataLines.join('\n') })
    eventName = ''
    dataLines = []
  }

  const processLine = (line: string) => {
    if (line === '') { dispatch(); return }
    if (line.startsWith(':')) return
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') eventName = value
    else if (field === 'data') dataLines.push(value)
  }

  return {
    push(chunk: string) {
      buffer += chunk
      // Un \r al final del buffer puede ser la primera mitad de un \r\n: se espera al próximo chunk.
      const lines = buffer.split(/\r\n|\n|\r(?!$)/)
      buffer = lines.pop() ?? ''
      for (const line of lines) processLine(line)
    },
    /** Cierre del stream: procesa lo que quedó sin salto de línea final. */
    flush() {
      if (buffer) processLine(buffer.replace(/\r$/, ''))
      buffer = ''
      dispatch()
    },
  }
}

/** Convierte un evento SSE crudo en un evento tipado, o lanza `AssistantError` si es `error`. Los desconocidos se ignoran. */
export function interpretSseEvent(raw: SseEvent): ChatStreamEvent | null {
  let data: unknown
  try {
    data = raw.data ? JSON.parse(raw.data) : {}
  } catch {
    if (raw.event === 'error') throw new AssistantError('upstream', DEFAULT_ERROR_MESSAGES.upstream)
    return null
  }
  const record = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  switch (raw.event) {
    case 'delta':
      return typeof record.text === 'string' && record.text ? { type: 'delta', text: record.text } : null
    case 'tool': {
      const status = record.status === 'start' || record.status === 'done' || record.status === 'error' ? record.status : null
      if (!status) return null
      return {
        type: 'tool',
        id: typeof record.id === 'string' ? record.id : String(record.name ?? ''),
        name: typeof record.name === 'string' ? record.name : '',
        status,
        summary: typeof record.summary === 'string' ? record.summary : '',
      }
    }
    case 'done': {
      const message = record.message && typeof record.message === 'object' ? record.message as Record<string, unknown> : {}
      const tools = Array.isArray(record.tools) ? record.tools : []
      return {
        type: 'done',
        message: { role: 'assistant', content: typeof message.content === 'string' ? message.content : '' },
        tools: tools
          .filter((tool): tool is Record<string, unknown> => Boolean(tool) && typeof tool === 'object')
          .map((tool) => ({ name: String(tool.name ?? ''), summary: String(tool.summary ?? '') })),
      }
    }
    case 'error':
      throw errorFromPayload(record, 'upstream')
    default:
      return null
  }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

async function getAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (error || !token) throw new AssistantError('unauthorized', DEFAULT_ERROR_MESSAGES.unauthorized)
  return token
}

async function assistantFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const base = getAssistantUrl()
  if (!base) throw new AssistantError('not_configured', NOT_CONFIGURED_MESSAGE)
  const token = await getAccessToken()
  let response: Response
  try {
    response = await fetch(`${base}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
    })
  } catch (cause) {
    if (isAbort(cause)) throw cause
    throw new AssistantError('network', DEFAULT_ERROR_MESSAGES.network)
  }
  if (!response.ok) {
    const fallback: AssistantErrorCode = response.status === 401 || response.status === 403 ? 'unauthorized' : response.status === 400 ? 'bad_request' : 'upstream'
    let payload: unknown = null
    try {
      const text = await response.text()
      if (response.headers.get('Content-Type')?.startsWith('text/event-stream')) {
        // /v1/chat responde los errores previos al stream como un evento SSE `error`.
        const parser = createSseParser((raw) => { if (raw.event === 'error' && payload === null) payload = JSON.parse(raw.data) })
        parser.push(text)
        parser.flush()
      } else {
        payload = JSON.parse(text)
      }
    } catch { /* cuerpo vacío o ilegible */ }
    throw errorFromPayload(payload, fallback)
  }
  return response
}

async function jsonRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await assistantFetch(path, init)
  try {
    return await response.json() as T
  } catch {
    throw new AssistantError('upstream', DEFAULT_ERROR_MESSAGES.upstream)
  }
}

export function getStatus(): Promise<AssistantStatus> {
  return jsonRequest<AssistantStatus>('/v1/status')
}

export function updateSettings(settings: AssistantSettingsInput): Promise<AssistantStatus> {
  return jsonRequest<AssistantStatus>('/v1/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  })
}

/** Empieza la conexión con ChatGPT: devuelve el enlace oficial de autorización de OpenAI. */
export function startChatGPTConnect(): Promise<{ url: string }> {
  return jsonRequest<{ url: string }>('/v1/connect/start', { method: 'POST' })
}

/** Termina la conexión con la dirección a la que volvió el navegador (http://127.0.0.1:1455/auth/callback?…). */
export function finishChatGPTConnect(redirectUrl: string): Promise<AssistantStatus> {
  return jsonRequest<AssistantStatus>('/v1/connect/finish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ redirect_url: redirectUrl }),
  })
}

/** Dispara la revisión semanal ahora. La salida es como `done`/`error` pero en JSON. */
export async function runReview(): Promise<ReviewResult> {
  const data = await jsonRequest<Record<string, unknown>>('/v1/review/run', { method: 'POST' })
  // Error en JSON: `message` es un string; en `done` es un objeto.
  if (typeof data.message === 'string' || (typeof data.code === 'string' && !data.message) || data.error) throw errorFromPayload(data, 'upstream')
  const done = interpretSseEvent({ event: 'done', data: JSON.stringify(data) })
  if (done?.type !== 'done') return { tools: [] }
  return { message: done.message.content ? done.message : undefined, tools: done.tools }
}

export interface StreamChatOptions {
  messages: ChatPayloadMessage[]
  clientTime?: string
  signal?: AbortSignal
}

/** Hora local con offset (`2026-12-06T13:05:00-03:00`) para que el asistente sepa "hoy". */
export function clientTimeNow(now = new Date()): string {
  const pad = (value: number, size = 2) => String(Math.trunc(Math.abs(value))).padStart(size, '0')
  const offset = -now.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}${sign}${pad(offset / 60)}:${pad(offset % 60)}`
}

/**
 * POST /v1/chat y consume la respuesta SSE. Emite `delta`, `tool` y `done`; el
 * evento `error` (o un corte antes de `done`) se lanza como `AssistantError`.
 * Cancelar con `signal` lanza el `AbortError` del navegador.
 */
export async function* streamChat({ messages, clientTime, signal }: StreamChatOptions): AsyncGenerator<ChatStreamEvent, void, void> {
  const response = await assistantFetch('/v1/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ messages, client_time: clientTime ?? clientTimeNow() }),
    signal,
  })
  if (!response.body) throw new AssistantError('network', DEFAULT_ERROR_MESSAGES.network)

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const queue: ChatStreamEvent[] = []
  let failure: AssistantError | null = null
  const parser = createSseParser((raw) => {
    if (failure) return
    try {
      const event = interpretSseEvent(raw)
      if (event) queue.push(event)
    } catch (cause) {
      failure = cause as AssistantError
    }
  })

  let finished = false
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>
      try {
        chunk = await reader.read()
      } catch (cause) {
        if (isAbort(cause) || signal?.aborted) throw cause
        throw new AssistantError('network', DEFAULT_ERROR_MESSAGES.network)
      }
      if (chunk.done) { parser.push(decoder.decode()); parser.flush() } else parser.push(decoder.decode(chunk.value, { stream: true }))
      while (queue.length) {
        const event = queue.shift()!
        yield event
        if (event.type === 'done') { finished = true; return }
      }
      if (failure) throw failure
      if (chunk.done) break
    }
    if (!finished) throw new AssistantError('network', 'Se cortó la conexión antes de terminar la respuesta.')
  } finally {
    reader.cancel().catch(() => undefined)
  }
}

// ---------------------------------------------------------------------------
// Persistencia: chat_messages
// ---------------------------------------------------------------------------

/** Últimos `limit` mensajes, del más viejo al más nuevo. */
export async function loadHistory(limit = HISTORY_LIMIT): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('chat_messages')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return ((data ?? []) as ChatMessage[]).reverse()
}

export interface NewChatMessage {
  role: 'user' | 'assistant'
  content: string
  images?: { photo_path: string }[]
  tools?: ToolSummary[]
}

export async function saveMessage(message: NewChatMessage): Promise<ChatMessage> {
  const { data, error } = await supabase
    .from('chat_messages')
    .insert({ role: message.role, content: message.content, images: message.images ?? [], tools: message.tools ?? [] })
    .select('*')
    .single()
  if (error) throw error
  return data as ChatMessage
}

/** Borra todo el historial propio (las fotos subidas no se tocan: pueden estar ligadas a comidas). */
export async function clearHistory(): Promise<void> {
  const { error } = await supabase.from('chat_messages').delete().not('id', 'is', null)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Fotos
// ---------------------------------------------------------------------------

/** Comprime (JPEG ≤1280 px, misma rutina que Comidas) y sube a `meal-photos/{user_id}/{uuid}.jpg`. */
export async function uploadChatPhoto(file: File): Promise<{ photo_path: string; blob: Blob }> {
  const blob = await compressImage(file)
  const photo_path = await uploadMealPhoto(blob)
  return { photo_path, blob }
}

/** URLs firmadas de 10 min para que el servicio descargue las fotos al armar la respuesta. */
export async function signChatPhotos(paths: string[]): Promise<ChatImagePayload[]> {
  const unique = [...new Set(paths)]
  if (!unique.length) return []
  const { data, error } = await supabase.storage.from(MEAL_PHOTOS_BUCKET).createSignedUrls(unique, CHAT_PHOTO_URL_SECONDS)
  if (error) throw error
  const urls = new Map<string, string>()
  for (const entry of data ?? []) if (entry.path && entry.signedUrl && !entry.error) urls.set(entry.path, entry.signedUrl)
  return unique.flatMap((path) => urls.has(path) ? [{ url: urls.get(path)!, photo_path: path }] : [])
}

/** Texto por defecto cuando se manda solo una foto. */
export const PHOTO_ONLY_TEXT = 'Mirá esta foto.'

/**
 * Arma el cuerpo de /v1/chat: últimos 30 mensajes; solo el último (el que se
 * está enviando) lleva las fotos con URL firmada, para no reprocesar imágenes viejas.
 */
export function buildChatPayload(
  history: { role: 'user' | 'assistant'; content: string; images?: readonly unknown[] }[],
  images: ChatImagePayload[],
): ChatPayloadMessage[] {
  const window = history.slice(-CHAT_CONTEXT_LIMIT)
  return window.map((message, index) => {
    const isLast = index === window.length - 1
    // Un mensaje viejo de solo foto viaja sin la imagen: se manda el texto por defecto en vez de un mensaje vacío.
    const hadPhotos = isLast ? images.length > 0 : Boolean(message.images?.length)
    const content = !message.content.trim() && hadPhotos ? PHOTO_ONLY_TEXT : message.content
    return isLast && images.length ? { role: message.role, content, images } : { role: message.role, content }
  })
}
