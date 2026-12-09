import { useState } from 'react'
import { Check, Copy, ImageOff, RotateCcw, Sparkles, Square } from 'lucide-react'
import type { UiImage, UiMessage } from '../lib/assistantChat'
import { AgentActivity } from './AgentActivity'
import { Button } from './ui'
import { AssistantMarkdown } from './AssistantMarkdown'
import './assistant.css'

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

export function TypingIndicator({ label = 'Pensando' }: { label?: string }) {
  return (
    <span className="thinking" role="status">
      <Sparkles size={14} aria-hidden="true" className="thinking__icon" />
      <span className="shimmerText">{label}…</span>
    </span>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  if (typeof navigator === 'undefined' || !navigator.clipboard) return null
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch { /* sin permiso de portapapeles */ }
  }
  return (
    <button type="button" className={`msgAction ${copied ? 'is-done' : ''}`} aria-label={copied ? 'Copiado' : 'Copiar respuesta'} title={copied ? 'Copiado' : 'Copiar'} onClick={() => void copy()}>
      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    </button>
  )
}

const ERROR_TITLES: Record<string, string> = {
  not_connected: 'El asistente no está conectado',
  plan_quota: 'Sin uso de ChatGPT disponible',
  unauthorized: 'Sesión no válida',
  network: 'Sin conexión con el asistente',
  upstream: 'El asistente no pudo responder',
  bad_request: 'No se pudo enviar el mensaje',
}

export function AssistantBubble({ message, onRetry, canRetry }: { message: UiMessage; onRetry?: () => void; canRetry?: boolean }) {
  const isUser = message.role === 'user'
  const streaming = message.state === 'streaming'
  const working = message.tools.some((tool) => tool.status === 'start')
  const waiting = streaming && !message.content && !working
  const elapsed = message.startedAt && message.finishedAt ? message.finishedAt - message.startedAt : undefined
  const classes = ['bubble', `bubble--${isUser ? 'user' : 'assistant'}`, message.state === 'error' ? 'bubble--error' : '', streaming && message.content ? 'bubble--streaming' : '']
  return (
    <li className={`bubbleRow bubbleRow--${isUser ? 'user' : 'assistant'}`}>
      {isUser ? null : <span className={`bubbleAvatar ${streaming ? 'is-working' : ''}`} aria-hidden="true"><Sparkles size={15} /></span>}
      <div className={classes.filter(Boolean).join(' ')}>
        <span className="srOnly">{isUser ? 'Vos' : 'Asistente'}: </span>
        {message.images.length ? <Thumbnails images={message.images} /> : null}
        {message.tools.length ? <AgentActivity tools={message.tools} streaming={streaming} elapsed={elapsed} /> : null}
        {message.content ? (isUser ? <p className="bubble__text">{message.content}</p> : <AssistantMarkdown text={message.content} />) : null}
        {waiting ? <TypingIndicator label={message.tools.length ? 'Armando la respuesta' : 'Pensando'} /> : null}
        {message.state === 'stopped' ? <small className="bubble__note"><Square size={10} aria-hidden="true" /> Detenido</small> : null}
        {message.state === 'error' && message.error ? (
          <div className="bubbleError" role="alert">
            <strong>{ERROR_TITLES[message.error.code] ?? 'Algo salió mal'}</strong>
            <p>{message.error.message}</p>
            {canRetry && onRetry ? <Button variant="secondary" onClick={onRetry}><RotateCcw size={16} aria-hidden="true" />Reintentar</Button> : null}
          </div>
        ) : null}
        {!isUser && message.content && (message.state === 'done' || message.state === 'stopped') ? (
          <div className="msgActions"><CopyButton text={message.content} /></div>
        ) : null}
      </div>
    </li>
  )
}
