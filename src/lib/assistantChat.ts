import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AssistantError, buildChatPayload, getStatus, isAssistantConfigured, loadHistory, saveMessage, signChatPhotos, streamChat,
  type AssistantErrorCode, type AssistantStatus, type ToolStatus,
} from './assistant'
import { getMealPhotoUrls } from './meals'

export interface UiTool {
  id: string
  name: string
  status: ToolStatus
  summary: string
  /** Solo en el turno en vivo: para mostrar cuánto tardó cada paso. */
  startedAt?: number
  endedAt?: number
}

export interface UiImage {
  photo_path: string
  /** URL para mostrar: miniatura local (recién enviada) o URL firmada (historial). */
  url?: string
}

export interface UiMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  images: UiImage[]
  tools: UiTool[]
  /** `streaming` mientras llegan deltas; `error` si el turno falló; `stopped` si se cortó a mano. */
  state: 'done' | 'streaming' | 'error' | 'stopped'
  error?: { code: AssistantErrorCode; message: string }
  /** false hasta confirmar el insert en chat_messages (solo mensajes del usuario). */
  persisted: boolean
  /** Solo en el turno en vivo: cuándo empezó y terminó de trabajar el asistente. */
  startedAt?: number
  finishedAt?: number
}

export type Blocker = 'not_connected' | 'plan_quota' | null

export interface QuotaInfo {
  message: string
  /** ISO 8601, si ChatGPT dijo cuándo se renueva. */
  retryAt?: string
}

export interface SendInput {
  text: string
  photos: UiImage[]
}

let localCounter = 0
const localId = () => `local-${Date.now()}-${localCounter++}`

function errorOf(cause: unknown): { code: AssistantErrorCode; message: string } {
  if (cause instanceof AssistantError) return { code: cause.code, message: cause.message }
  return { code: 'network', message: cause instanceof Error && cause.message ? cause.message : 'Algo salió mal. Probá de nuevo.' }
}

function isAbort(cause: unknown) {
  return cause instanceof DOMException && cause.name === 'AbortError'
}

/** Límite de uso de ChatGPT vigente según el estado del servicio. */
export function quotaFromStatus(status: AssistantStatus | null): QuotaInfo | null {
  if (!status?.quota) return null
  return { message: status.quota.message, retryAt: status.quota.retry_at }
}

export function useAssistantChat() {
  const configured = isAssistantConfigured()
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [historyError, setHistoryError] = useState('')
  const [status, setStatus] = useState<AssistantStatus | null>(null)
  const [statusError, setStatusError] = useState('')
  const [blockedByError, setBlockedByError] = useState<Blocker>(null)
  const [quotaError, setQuotaError] = useState<QuotaInfo | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const messagesRef = useRef<UiMessage[]>([])
  const abortRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  const commit = useCallback((updater: (current: UiMessage[]) => UiMessage[]) => {
    messagesRef.current = updater(messagesRef.current)
    setMessages(messagesRef.current)
  }, [])
  const patch = useCallback((id: string, change: Partial<UiMessage> | ((message: UiMessage) => Partial<UiMessage>)) => {
    commit((current) => current.map((message) => message.id === id ? { ...message, ...(typeof change === 'function' ? change(message) : change) } : message))
  }, [commit])

  const refreshStatus = useCallback(async () => {
    if (!isAssistantConfigured()) return
    setStatusError('')
    try {
      const next = await getStatus()
      if (!mountedRef.current) return
      setStatus(next)
      setBlockedByError(null)
      setQuotaError(null)
    } catch (cause) {
      if (mountedRef.current) setStatusError(errorOf(cause).message)
    }
  }, [])

  const loadMessages = useCallback(async () => {
    setHistoryState('loading')
    setHistoryError('')
    try {
      const rows = await loadHistory()
      const paths = rows.flatMap((row) => row.images.map((image) => image.photo_path))
      const urls = await getMealPhotoUrls(paths).catch(() => ({} as Record<string, string>))
      if (!mountedRef.current) return
      const history: UiMessage[] = rows.map((row) => ({
        id: row.id, role: row.role, content: row.content, state: 'done', persisted: true,
        images: row.images.map((image) => ({ photo_path: image.photo_path, url: urls[image.photo_path] })),
        tools: row.tools.map((tool, index) => ({ id: `${row.id}-${index}`, name: tool.name, summary: tool.summary, status: 'done' as const })),
      }))
      // Si el usuario ya mandó algo mientras cargaba, se conserva lo local al final.
      commit((current) => [...history, ...current.filter((message) => !history.some((saved) => saved.id === message.id))])
      setHistoryState('ready')
    } catch (cause) {
      if (!mountedRef.current) return
      setHistoryError(cause instanceof Error && cause.message ? cause.message : 'No se pudo cargar el historial.')
      setHistoryState('error')
    }
  }, [commit])

  useEffect(() => {
    mountedRef.current = true
    if (configured) {
      void loadMessages()
      void refreshStatus()
    }
    return () => {
      mountedRef.current = false
      abortRef.current?.abort()
    }
  }, [configured, loadMessages, refreshStatus])

  /** Persiste el mensaje del usuario (si falta) y pide la respuesta al servicio. */
  const runTurn = useCallback(async (userMessageId: string) => {
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setNotice('')
    const assistantId = localId()

    try {
      let userMessage = messagesRef.current.find((message) => message.id === userMessageId)
      if (!userMessage) return

      commit((current) => [...current.filter((message) => message.state !== 'error'), { id: assistantId, role: 'assistant', content: '', images: [], tools: [], state: 'streaming', persisted: false, startedAt: Date.now() }])

      if (!userMessage.persisted) {
        try {
          const saved = await saveMessage({ role: 'user', content: userMessage.content, images: userMessage.images.map(({ photo_path }) => ({ photo_path })) })
          const previousId = userMessage.id
          patch(previousId, { id: saved.id, persisted: true })
          userMessage = { ...userMessage, id: saved.id, persisted: true }
        } catch (cause) {
          // Sin historial guardado no se envía: así el reintento no duplica ni pierde el mensaje.
          patch(assistantId, { state: 'error', error: { code: 'upstream', message: `No se pudo guardar tu mensaje: ${errorOf(cause).message}` } })
          return
        }
      }
      const sentId = userMessage.id

      const conversation = messagesRef.current.filter((message) => message.id !== assistantId && message.state !== 'error' && (message.content.trim() || message.images.length))
      const lastIndex = conversation.findIndex((message) => message.id === sentId)
      const upToSent = lastIndex === -1 ? conversation : conversation.slice(0, lastIndex + 1)
      const images = await signChatPhotos(userMessage.images.map((image) => image.photo_path))
      if (userMessage.images.length && !images.length) throw new AssistantError('upstream', 'No se pudo preparar la foto para el asistente. Probá adjuntarla de nuevo.')
      const payload = buildChatPayload(upToSent, images)

      let content = ''
      let done = false
      for await (const event of streamChat({ messages: payload, signal: controller.signal })) {
        if (event.type === 'delta') {
          content += event.text
          patch(assistantId, { content })
        } else if (event.type === 'tool') {
          patch(assistantId, (message) => {
            const known = message.tools.some((tool) => tool.id === event.id)
            const at = Date.now()
            const tool: UiTool = { id: event.id, name: event.name, status: event.status, summary: event.summary }
            if (event.status !== 'start') tool.endedAt = at
            return { tools: known ? message.tools.map((item) => item.id === event.id ? { ...item, ...tool, summary: tool.summary || item.summary } : item) : [...message.tools, { ...tool, startedAt: at }] }
          })
        } else {
          done = true
          const finalContent = event.message.content || content
          const finished = messagesRef.current.find((message) => message.id === assistantId)
          const doneTools = event.tools.length ? event.tools : (finished?.tools ?? []).filter((tool) => tool.status === 'done').map(({ name, summary }) => ({ name, summary }))
          patch(assistantId, (message) => ({
            content: finalContent, state: 'done' as const, finishedAt: Date.now(),
            // Se conservan los chips con estado; si el stream no los trajo, salen de `done.tools`.
            tools: message.tools.length ? message.tools.map((tool) => tool.status === 'start' ? { ...tool, status: 'done' as const, endedAt: Date.now() } : tool) : doneTools.map((tool, index) => ({ id: `${assistantId}-${index}`, name: tool.name, summary: tool.summary, status: 'done' as const })),
          }))
          try {
            const saved = await saveMessage({ role: 'assistant', content: finalContent, tools: doneTools })
            patch(assistantId, { id: saved.id, persisted: true })
          } catch {
            if (mountedRef.current) setNotice('La respuesta no se pudo guardar en el historial.')
          }
        }
      }
      if (!done) throw new AssistantError('network', 'Se cortó la conexión antes de terminar la respuesta.')
      void refreshStatus()
    } catch (cause) {
      if (isAbort(cause) || controller.signal.aborted) {
        const partial = messagesRef.current.find((message) => message.id === assistantId)
        if (partial && partial.content.trim()) {
          patch(assistantId, { state: 'stopped', finishedAt: Date.now() })
          void saveMessage({ role: 'assistant', content: partial.content, tools: partial.tools.filter((tool) => tool.status === 'done').map(({ name, summary }) => ({ name, summary })) })
            .then((saved) => { if (mountedRef.current) patch(assistantId, { id: saved.id, persisted: true }) })
            .catch(() => undefined)
        } else {
          commit((current) => current.filter((message) => message.id !== assistantId))
        }
      } else {
        const error = errorOf(cause)
        if (error.code === 'not_connected' || error.code === 'plan_quota') setBlockedByError(error.code)
        if (error.code === 'plan_quota') setQuotaError({ message: error.message, retryAt: cause instanceof AssistantError ? cause.retryAt : undefined })
        patch(assistantId, { state: 'error', error, finishedAt: Date.now() })
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      if (mountedRef.current) setBusy(false)
    }
  }, [commit, patch, refreshStatus])

  const send = useCallback(async ({ text, photos }: SendInput) => {
    const content = text.trim()
    if (busy || (!content && !photos.length)) return
    const message: UiMessage = { id: localId(), role: 'user', content, images: photos, tools: [], state: 'done', persisted: false }
    commit((current) => [...current, message])
    await runTurn(message.id)
  }, [busy, commit, runTurn])

  /** Reintenta el último turno fallido sin duplicar el mensaje del usuario. */
  const retry = useCallback(async () => {
    if (busy) return
    const lastUser = [...messagesRef.current].reverse().find((message) => message.role === 'user')
    if (lastUser) await runTurn(lastUser.id)
  }, [busy, runTurn])

  const stop = useCallback(() => abortRef.current?.abort(), [])

  const quota = quotaError ?? quotaFromStatus(status)
  const blocker: Blocker = blockedByError ?? (status && !status.connected ? 'not_connected' : quota ? 'plan_quota' : null)

  // Cuando ChatGPT dijo a qué hora vuelve el uso, se reconsulta el estado a esa hora y el chat se destraba solo.
  const retryAt = blocker === 'plan_quota' ? quota?.retryAt : undefined
  useEffect(() => {
    if (!retryAt) return
    const wait = Date.parse(retryAt) - Date.now()
    const timer = window.setTimeout(() => void refreshStatus(), Math.min(Math.max(wait, 0) + 1000, 2 ** 31 - 1))
    return () => window.clearTimeout(timer)
  }, [retryAt, refreshStatus])

  return { configured, messages, historyState, historyError, status, statusError, blocker, quota, notice, busy, send, retry, stop, reloadHistory: loadMessages, refreshStatus }
}
