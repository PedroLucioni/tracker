import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { PlayCircle, Sparkles, Trash2 } from 'lucide-react'
import { Button, ConfirmDialog, ErrorState, Field, SelectInput, Skeleton, TextInput, Toast } from './ui'
import {
  clearHistory, getStatus, isAssistantConfigured, NOT_CONFIGURED_MESSAGE, runReview, updateSettings,
  type AssistantStatus,
} from '../lib/assistant'
import './assistant.css'

const dateFormatter = new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires' })

function formatDate(value: string | undefined) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : dateFormatter.format(date)
}

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback
}

type ToastState = { message: string; tone: 'success' | 'error' } | null

export function AssistantSettingsCard() {
  const configured = isAssistantConfigured()
  const [status, setStatus] = useState<AssistantStatus | null>(null)
  const [loadError, setLoadError] = useState('')
  const [capDraft, setCapDraft] = useState('')
  const [saving, setSaving] = useState<'model' | 'cap' | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [toast, setToast] = useState<ToastState>(null)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const next = await getStatus()
      setStatus(next)
      setCapDraft(String(next.daily.cap))
    } catch (cause) {
      setLoadError(errorMessage(cause, 'No se pudo consultar el asistente.'))
    }
  }, [])

  useEffect(() => { if (configured) void load() }, [configured, load])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  const applySettings = async (kind: 'model' | 'cap', settings: { model?: string; daily_cap?: number }, success: string) => {
    setSaving(kind)
    try {
      const next = await updateSettings(settings)
      setStatus(next)
      setCapDraft(String(next.daily.cap))
      setToast({ message: success, tone: 'success' })
    } catch (cause) {
      setToast({ message: errorMessage(cause, 'No se pudo guardar el cambio.'), tone: 'error' })
    } finally {
      setSaving(null)
    }
  }

  const saveCap = (event: FormEvent) => {
    event.preventDefault()
    const cap = Number(capDraft)
    if (!Number.isInteger(cap) || cap < 1) { setToast({ message: 'El tope diario tiene que ser un número entero de 1 o más.', tone: 'error' }); return }
    void applySettings('cap', { daily_cap: cap }, 'Tope diario guardado')
  }

  const review = async () => {
    setReviewing(true)
    try {
      const result = await runReview()
      setToast({ message: result.tools.length ? `Revisión lista: ${result.tools.map((tool) => tool.summary).filter(Boolean).join(' · ') || 'se actualizaron tus planes'}` : 'Revisión semanal lista', tone: 'success' })
      void load()
    } catch (cause) {
      setToast({ message: errorMessage(cause, 'No se pudo correr la revisión.'), tone: 'error' })
    } finally {
      setReviewing(false)
    }
  }

  const clear = async () => {
    setClearing(true)
    try {
      await clearHistory()
      setConfirmClear(false)
      setToast({ message: 'Historial del chat borrado', tone: 'success' })
    } catch (cause) {
      setToast({ message: errorMessage(cause, 'No se pudo borrar el historial.'), tone: 'error' })
    } finally {
      setClearing(false)
    }
  }

  const models = status ? [...new Set([...(status.model ? [status.model] : []), ...status.models])] : []
  const lastRun = formatDate(status?.weekly_review.last_run)
  const nextRun = formatDate(status?.weekly_review.next_run)

  return (
    <section className="settingsCard" aria-labelledby="assistant-title">
      <div className="settingsCard__header"><span className="goalSection__icon"><Sparkles size={20} aria-hidden="true" /></span><div><h2 id="assistant-title">Asistente</h2><p>El chat que registra comidas, revisa tu semana y arma tus planes usando tu plan de ChatGPT.</p></div></div>

      {!configured ? <p className="settingsEmpty">{NOT_CONFIGURED_MESSAGE} Falta la variable <code>VITE_ASSISTANT_URL</code>.</p>
        : loadError ? <ErrorState message={loadError} onRetry={() => void load()} />
          : !status ? <div aria-busy="true"><span className="srOnly">Cargando asistente…</span><Skeleton variant="line" /></div>
            : (
              <div className="settingsAssistant">
                <dl className="settingsAssistant__grid">
                  <div><dt>Conexión</dt><dd>{status.connected ? 'Conectado a ChatGPT' : 'No conectado'}</dd></div>
                  <div><dt>Cuenta de ChatGPT</dt><dd>{status.account?.email ? `${status.account.email}${status.account.plan ? ` (${status.account.plan})` : ''}` : '—'}</dd></div>
                  <div><dt>Uso de hoy</dt><dd>{status.daily.used} de {status.daily.cap} mensajes</dd></div>
                  <div><dt>Revisión semanal</dt><dd>{nextRun ? `Próxima: ${nextRun}` : 'Sin programar'}{lastRun ? <><br />Última: {lastRun}{status.weekly_review.last_status === 'error' ? ' (con error)' : ''}</> : null}</dd></div>
                </dl>

                {!status.connected ? <p className="field__hint">Para conectarlo, en la consola del servidor del asistente corré <code>conectar-ia</code> y seguí los pasos (guía en <code>docs/agent/ASSISTANT.md</code>).</p> : null}

                <Field label="Modelo" hint="Los modelos que ofrece tu plan.">
                  <SelectInput value={status.model ?? ''} disabled={!models.length || saving !== null} onChange={(event) => void applySettings('model', { model: event.target.value }, 'Modelo actualizado')}>
                    {status.model === null ? <option value="" disabled>Por defecto</option> : null}
                    {models.map((model) => <option key={model} value={model}>{model}</option>)}
                  </SelectInput>
                </Field>

                <form className="settingsAssistant__cap" onSubmit={saveCap} noValidate>
                  <Field label="Tope diario de mensajes" hint="Protege tu cuota del plan. Se reinicia cada día.">
                    <TextInput type="number" inputMode="numeric" min={1} step={1} value={capDraft} onChange={(event) => setCapDraft(event.target.value)} disabled={saving !== null} />
                  </Field>
                  <Button type="submit" variant="secondary" loading={saving === 'cap'}>Guardar tope</Button>
                </form>

                <div className="settingsAssistant__actions">
                  <Button onClick={() => void review()} loading={reviewing} disabled={!status.connected}><PlayCircle size={18} aria-hidden="true" />Correr revisión ahora</Button>
                </div>
              </div>
            )}

      <div className="settingsAssistant__actions">
        <Button variant="danger" onClick={() => setConfirmClear(true)}><Trash2 size={18} aria-hidden="true" />Borrar historial del chat</Button>
      </div>

      <ConfirmDialog open={confirmClear} title="¿Borrar el historial del chat?" description="Se borran todos los mensajes de la conversación con el asistente. Lo que ya registró (comidas, entrenamientos, planes) y las fotos subidas no se tocan." confirmLabel="Borrar historial" pending={clearing} onConfirm={() => void clear()} onClose={() => setConfirmClear(false)} />
      <Toast message={toast?.message ?? null} tone={toast?.tone} />
    </section>
  )
}
