import { AlertTriangle, Check, ImageOff, LoaderCircle, RotateCcw, Sparkles, Square } from 'lucide-react'
import type { UiImage, UiMessage, UiTool } from '../lib/assistantChat'
import { Button } from './ui'
import { AssistantMarkdown } from './AssistantMarkdown'
import './assistant.css'

function toolLabel(tool: UiTool): string {
  if (tool.summary) return tool.summary
  const name = tool.name.replace(/_/g, ' ').trim() || 'una herramienta'
  return tool.status === 'error' ? `No pude usar ${name}` : `Trabajando en ${name}…`
}

export function ToolChip({ tool }: { tool: UiTool }) {
  const Icon = tool.status === 'done' ? Check : tool.status === 'error' ? AlertTriangle : LoaderCircle
  const stateLabel = tool.status === 'done' ? 'Listo' : tool.status === 'error' ? 'Error' : 'En curso'
  return (
    <li className={`toolChip toolChip--${tool.status}`}>
      <Icon size={14} aria-hidden="true" className={tool.status === 'start' ? 'spin' : undefined} />
      <span className="srOnly">{stateLabel}: </span>
      <span>{toolLabel(tool)}</span>
    </li>
  )
}

function Thumbnails({ images }: { images: UiImage[] }) {
  return (
    <ul className="bubbleImages" aria-label="Fotos adjuntas">
      {images.map((image) => (
        <li key={image.photo_path}>
          {image.url
            ? <a href={image.url} target="_blank" rel="noopener noreferrer"><img src={image.url} alt="Foto adjunta" loading="lazy" /></a>
            : <span className="bubbleImages__missing"><ImageOff size={20} aria-hidden="true" /><span className="srOnly">Foto no disponible</span></span>}
        </li>
      ))}
    </ul>
  )
}

export function TypingIndicator() {
  return <span className="typing" role="status" aria-label="El asistente está escribiendo"><i /><i /><i /></span>
}

const ERROR_TITLES: Record<string, string> = {
  not_connected: 'El asistente no está conectado',
  daily_cap: 'Tope diario alcanzado',
  plan_quota: 'Cuota del plan agotada',
  unauthorized: 'Sesión no válida',
  network: 'Sin conexión con el asistente',
  upstream: 'El asistente no pudo responder',
  bad_request: 'No se pudo enviar el mensaje',
}

export function AssistantBubble({ message, onRetry, canRetry }: { message: UiMessage; onRetry?: () => void; canRetry?: boolean }) {
  const isUser = message.role === 'user'
  const waiting = message.state === 'streaming' && !message.content && !message.tools.some((tool) => tool.status === 'start')
  return (
    <li className={`bubbleRow bubbleRow--${isUser ? 'user' : 'assistant'}`}>
      {isUser ? null : <span className="bubbleAvatar" aria-hidden="true"><Sparkles size={15} /></span>}
      <div className={`bubble bubble--${isUser ? 'user' : 'assistant'} ${message.state === 'error' ? 'bubble--error' : ''}`}>
        <span className="srOnly">{isUser ? 'Vos' : 'Asistente'}: </span>
        {message.images.length ? <Thumbnails images={message.images} /> : null}
        {message.tools.length ? <ul className="toolChips" aria-label="Acciones del asistente">{message.tools.map((tool) => <ToolChip key={tool.id} tool={tool} />)}</ul> : null}
        {message.content ? (isUser ? <p className="bubble__text">{message.content}</p> : <AssistantMarkdown text={message.content} />) : null}
        {waiting ? <TypingIndicator /> : null}
        {message.state === 'stopped' ? <small className="bubble__note"><Square size={10} aria-hidden="true" /> Detenido</small> : null}
        {message.state === 'error' && message.error ? (
          <div className="bubbleError" role="alert">
            <strong>{ERROR_TITLES[message.error.code] ?? 'Algo salió mal'}</strong>
            <p>{message.error.message}</p>
            {canRetry && onRetry ? <Button variant="secondary" onClick={onRetry}><RotateCcw size={16} aria-hidden="true" />Reintentar</Button> : null}
          </div>
        ) : null}
      </div>
    </li>
  )
}
