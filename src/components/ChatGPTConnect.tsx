import { useState, type FormEvent } from 'react'
import { ExternalLink, Link2 } from 'lucide-react'
import { Button, Field, TextInput } from './ui'
import { finishChatGPTConnect, startChatGPTConnect, type AssistantStatus } from '../lib/assistant'

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback
}

/**
 * Conecta la cuenta de ChatGPT sin terminal. OpenAI solo permite volver a 127.0.0.1 para usar el plan,
 * así que la persona autoriza en la página oficial y pega acá la dirección a la que volvió el navegador.
 */
export function ChatGPTConnect({ onConnected }: { onConnected: (status: AssistantStatus) => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [pasted, setPasted] = useState('')
  const [pending, setPending] = useState<'start' | 'finish' | null>(null)
  const [error, setError] = useState('')

  const start = async () => {
    setPending('start')
    setError('')
    try {
      const next = await startChatGPTConnect()
      setUrl(next.url)
      setPasted('')
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo iniciar la conexión.'))
    } finally {
      setPending(null)
    }
  }

  const finish = async (event: FormEvent) => {
    event.preventDefault()
    if (!pasted.trim()) { setError('Pegá la dirección de la barra del navegador.'); return }
    setPending('finish')
    setError('')
    try {
      onConnected(await finishChatGPTConnect(pasted))
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo terminar la conexión.'))
    } finally {
      setPending(null)
    }
  }

  return (
    <div className="gptConnect">
      {!url ? (
        <>
          <p>Conectá tu cuenta de ChatGPT para que el asistente responda con tu suscripción. Se hace una sola vez.</p>
          <Button onClick={() => void start()} loading={pending === 'start'}><Link2 size={18} aria-hidden="true" />Conectar ChatGPT</Button>
        </>
      ) : (
        <>
          <ol className="gptConnect__steps">
            <li>
              <span>Abrí ChatGPT, entrá con tu cuenta y aceptá el permiso para usar tu plan.</span>
              <a className="button button--primary" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={18} aria-hidden="true" /><span>Abrir ChatGPT</span></a>
            </li>
            <li>Al terminar, el navegador va a mostrar que <strong>no puede abrir 127.0.0.1</strong>. Es normal: copiá la dirección completa de la barra.</li>
            <li>Pegala acá abajo. Tenés 15 minutos.</li>
          </ol>
          <form className="gptConnect__form" onSubmit={(event) => void finish(event)} noValidate>
            <Field label="Dirección del navegador" hint="Empieza con http://127.0.0.1:1455/auth/callback?code=…">
              <TextInput value={pasted} onChange={(event) => setPasted(event.target.value)} placeholder="http://127.0.0.1:1455/auth/callback?code=…" autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="url" />
            </Field>
            <div className="gptConnect__actions">
              <Button type="submit" loading={pending === 'finish'}>Terminar conexión</Button>
              <Button type="button" variant="ghost" onClick={() => void start()} disabled={pending !== null}>Empezar de nuevo</Button>
            </div>
          </form>
        </>
      )}
      {error ? <p className="gptConnect__error" role="alert">{error}</p> : null}
    </div>
  )
}
