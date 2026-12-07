import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowUp, ImagePlus, LoaderCircle, Settings, Sparkles, Square, TriangleAlert, X } from 'lucide-react'
import { navigate } from '../app/router'
import { AssistantBubble } from '../components/AssistantMessage'
import { Button, EmptyState, IconButton, Skeleton } from '../components/ui'
import { MAX_CHAT_PHOTOS, uploadChatPhoto } from '../lib/assistant'
import { useAssistantChat, type UiImage } from '../lib/assistantChat'
import { removeMealPhotos } from '../lib/meals'
import '../components/assistant.css'

const resetZone = 'America/Argentina/Buenos_Aires'
const weekdayFormatter = new Intl.DateTimeFormat('es-AR', { weekday: 'long', timeZone: resetZone })
const timeFormatter = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: resetZone })

/** "el lunes a las 14:30" para avisar cuándo vuelve el uso de ChatGPT. */
export function formatQuotaReset(retryAt: string | undefined): string | null {
  if (!retryAt) return null
  const date = new Date(retryAt)
  return Number.isNaN(date.getTime()) ? null : `el ${weekdayFormatter.format(date)} a las ${timeFormatter.format(date)}`
}

const SUGGESTIONS = ['¿Cómo vengo esta semana?', 'Registrá lo que comí', 'Armame el plan de la semana que viene']

interface Attachment {
  id: string
  status: 'uploading' | 'ready' | 'error'
  previewUrl?: string
  photo_path?: string
  error?: string
}

/** Alto visible real (con teclado abierto en iPhone/Android) para que el input quede pegado al teclado. */
function useVisibleHeight(): number | null {
  const [height, setHeight] = useState<number | null>(null)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const update = () => setHeight(Math.round(viewport.height))
    update()
    viewport.addEventListener('resize', update)
    return () => viewport.removeEventListener('resize', update)
  }, [])
  return height
}

function previewFor(blob: Blob): string | undefined {
  return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : undefined
}

function Banner({ tone = 'warning', title, children, action }: { tone?: 'warning' | 'danger'; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className={`chatBanner chatBanner--${tone}`} role="status">
      <TriangleAlert size={18} aria-hidden="true" />
      <div><strong>{title}</strong><p>{children}</p></div>
      {action}
    </section>
  )
}

export function AssistantScreen() {
  const chat = useAssistantChat()
  if (!chat.configured) {
    return (
      <div className="screen">
        <EmptyState icon={<Sparkles size={28} aria-hidden="true" />} title="El asistente no está configurado en este deploy" description="Falta la variable VITE_ASSISTANT_URL con la dirección del servicio tracker-assistant. Está explicado en docs/DEPLOY.md y docs/agent/ASSISTANT.md." />
      </div>
    )
  }
  return <ChatView chat={chat} />
}

function ChatView({ chat }: { chat: ReturnType<typeof useAssistantChat> }) {
  const { messages, historyState, historyError, status, statusError, blocker, quota, notice, busy } = chat
  const [draft, setDraft] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [focused, setFocused] = useState(false)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const stickRef = useRef(true)
  const visibleHeight = useVisibleHeight()

  const uploading = attachments.some((item) => item.status === 'uploading')
  const readyPhotos = attachments.filter((item) => item.status === 'ready' && item.photo_path)
  const canSend = !blocker && !busy && !uploading && (draft.trim().length > 0 || readyPhotos.length > 0)

  // Autoscroll: sigue al final salvo que la persona haya subido a leer.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (scroller && stickRef.current) scroller.scrollTop = scroller.scrollHeight
  }, [messages, historyState])
  const onScroll = () => {
    const scroller = scrollerRef.current
    if (scroller) stickRef.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80
  }

  useLayoutEffect(() => {
    const area = textareaRef.current
    if (!area) return
    area.style.height = 'auto'
    area.style.height = `${Math.min(area.scrollHeight, 140)}px`
  }, [draft])

  const attachmentsRef = useRef(attachments)
  useEffect(() => { attachmentsRef.current = attachments }, [attachments])
  useEffect(() => () => {
    for (const item of attachmentsRef.current) if (item.previewUrl && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(item.previewUrl)
  }, [])

  const submit = useCallback(async (override?: string) => {
    const text = override ?? draft
    const photos: UiImage[] = override ? [] : readyPhotos.map((item) => ({ photo_path: item.photo_path!, url: item.previewUrl }))
    if (blocker || busy || (!text.trim() && !photos.length) || (!override && uploading)) return
    stickRef.current = true
    if (!override) { setDraft(''); setAttachments([]) }
    await chat.send({ text, photos })
  }, [blocker, busy, chat, draft, readyPhotos, uploading])

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    // En pantallas táctiles Enter hace salto de línea; se envía con el botón.
    if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) return
    event.preventDefault()
    void submit()
  }

  const pickFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])].slice(0, Math.max(0, MAX_CHAT_PHOTOS - attachments.length))
    event.target.value = ''
    for (const file of files) {
      const id = crypto.randomUUID()
      setAttachments((current) => [...current, { id, status: 'uploading' }])
      try {
        const { photo_path, blob } = await uploadChatPhoto(file)
        setAttachments((current) => current.map((item) => item.id === id ? { ...item, status: 'ready', photo_path, previewUrl: previewFor(blob) } : item))
      } catch (cause) {
        const error = cause instanceof Error && cause.message ? cause.message : 'No se pudo subir la foto.'
        setAttachments((current) => current.map((item) => item.id === id ? { ...item, status: 'error', error } : item))
      }
    }
  }

  const removeAttachment = (item: Attachment) => {
    setAttachments((current) => current.filter((other) => other.id !== item.id))
    if (item.previewUrl && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(item.previewUrl)
    if (item.photo_path) void removeMealPhotos([item.photo_path]).catch(() => undefined)
  }

  const style = visibleHeight ? ({ '--chat-h': `${visibleHeight}px` } as CSSProperties) : undefined
  const lastIndex = messages.length - 1
  const showSuggestions = messages.length === 0 && historyState !== 'loading' && !blocker

  return (
    <section className={`chat ${focused ? 'is-focused' : ''}`} style={style} aria-label="Chat con el asistente">
      <header className="chat__header">
        <span className="chat__logo" aria-hidden="true"><Sparkles size={20} /></span>
        <div className="chat__title">
          <h1>Asistente</h1>
          <p>{status?.connected ? status.model ?? 'Modelo por defecto' : 'Entrenamiento, comidas y objetivos'}</p>
        </div>
        <IconButton label="Ajustes del asistente" onClick={() => navigate('#/settings')}><Settings size={19} aria-hidden="true" /></IconButton>
      </header>

      <div className="chat__scroll" ref={scrollerRef} onScroll={onScroll} role="log" aria-live="off" aria-label="Mensajes">
        <div className="chat__inner">
          {historyState === 'loading' ? <div aria-busy="true"><span className="srOnly">Cargando conversación…</span><Skeleton variant="line" /><Skeleton variant="line" /></div> : null}
          {historyState === 'error' ? <Banner tone="danger" title="No se pudo cargar el historial" action={<Button variant="secondary" onClick={() => void chat.reloadHistory()}>Reintentar</Button>}>{historyError}</Banner> : null}

          {showSuggestions ? (
            <div className="chatEmpty">
              <span className="chatEmpty__icon" aria-hidden="true"><Sparkles size={26} /></span>
              <h2>¿En qué te ayudo?</h2>
              <p>Puedo registrar comidas (hasta con foto), revisar tu semana y armar tus planes de entrenamiento y comidas.</p>
              <div className="suggestions" role="group" aria-label="Sugerencias">
                {SUGGESTIONS.map((text) => <button key={text} type="button" className="suggestion" disabled={busy} onClick={() => void submit(text)}>{text}</button>)}
              </div>
            </div>
          ) : null}

          {messages.length ? (
            <ol className="chat__list" aria-label="Conversación">
              {messages.map((message, index) => <AssistantBubble key={message.id} message={message} canRetry={index === lastIndex && !busy && !blocker} onRetry={() => void chat.retry()} />)}
            </ol>
          ) : null}
        </div>
      </div>

      {blocker === 'not_connected' ? (
        <Banner title="El asistente no está conectado a ChatGPT" action={<Button variant="secondary" onClick={() => void chat.refreshStatus()}>Volver a chequear</Button>}>
          Falta conectarlo una sola vez: en la consola del servidor del asistente corré <code>conectar-ia</code> y seguí los pasos (guía en <code>docs/agent/ASSISTANT.md</code>).
        </Banner>
      ) : null}
      {blocker === 'plan_quota' ? (
        <Banner title="Se terminó el uso de ChatGPT por ahora" action={<Button variant="secondary" onClick={() => void chat.refreshStatus()}>Volver a chequear</Button>}>
          {formatQuotaReset(quota?.retryAt)
            ? `Tu plan de ChatGPT llegó a su límite de uso. Se renueva ${formatQuotaReset(quota?.retryAt)} y el chat se habilita solo.`
            : 'Tu plan de ChatGPT llegó a su límite de uso. Probá de nuevo más tarde.'}{' '}
          Podés ver tu uso en <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">chatgpt.com</a>. Tus datos y el historial no se pierden.
        </Banner>
      ) : null}
      {!status && statusError && !blocker ? <Banner title="No pude consultar el estado del asistente" action={<Button variant="secondary" onClick={() => void chat.refreshStatus()}>Reintentar</Button>}>{statusError}</Banner> : null}
      {notice ? <p className="chat__notice" role="status">{notice}</p> : null}

      <form className="composer" onSubmit={onSubmit}>
        {attachments.length ? (
          <ul className="attachments" aria-label="Fotos para enviar">
            {attachments.map((item) => (
              <li key={item.id} className={`attachment attachment--${item.status}`}>
                {item.status === 'uploading' ? <span className="attachment__state"><LoaderCircle size={18} className="spin" aria-hidden="true" /><span className="srOnly">Subiendo foto…</span></span> : null}
                {item.status === 'ready' && item.previewUrl ? <img src={item.previewUrl} alt="Foto adjunta" /> : null}
                {item.status === 'ready' && !item.previewUrl ? <span className="attachment__state">Foto</span> : null}
                {item.status === 'error' ? <span className="attachment__state" role="alert" title={item.error}>Error<span className="srOnly">: {item.error}</span></span> : null}
                <button type="button" className="attachment__remove" aria-label="Quitar foto" onClick={() => removeAttachment(item)}><X size={13} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="composer__row">
          <input ref={fileRef} className="fileInput" type="file" accept="image/*" multiple aria-label="Elegir foto" tabIndex={-1} disabled={Boolean(blocker) || attachments.length >= MAX_CHAT_PHOTOS} onChange={(event) => void pickFiles(event)} />
          <button type="button" className="composer__icon" aria-label="Adjuntar foto" disabled={Boolean(blocker) || attachments.length >= MAX_CHAT_PHOTOS} onClick={() => fileRef.current?.click()}><ImagePlus size={21} aria-hidden="true" /></button>
          <textarea
            ref={textareaRef}
            className="composer__input"
            rows={1}
            value={draft}
            placeholder={blocker ? 'El asistente no está disponible ahora' : 'Escribile al asistente…'}
            aria-label="Mensaje"
            disabled={Boolean(blocker)}
            enterKeyHint="send"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          />
          {busy
            ? <button type="button" className="composer__send composer__send--stop" aria-label="Detener" onClick={chat.stop}><Square size={16} fill="currentColor" aria-hidden="true" /></button>
            : <button type="submit" className="composer__send" aria-label="Enviar" disabled={!canSend}><ArrowUp size={20} aria-hidden="true" /></button>}
        </div>
      </form>
    </section>
  )
}
