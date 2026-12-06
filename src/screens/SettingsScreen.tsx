import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Bot, Check, Copy, KeyRound, LogOut, UserRound } from 'lucide-react'
import { Button, ConfirmDialog, ErrorState, Field, ScreenHeader, Skeleton, TextInput, Toast } from '../components/ui'
import { useAuth } from '../auth/AuthProvider'
import { createAgentToken, isAgentTokenActive, listAgentTokens, revokeAgentToken } from '../lib/agentTokens'
import { AssistantSettingsCard } from '../components/AssistantSettingsCard'
import type { AgentToken } from '../lib/types'
import '../auth/auth.css'

const dateFormatter = new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires' })

function formatDate(value: string | null) {
  return value ? dateFormatter.format(new Date(value)) : null
}

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback
}

function AccountCard() {
  const { user, signOut } = useAuth()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const logout = async () => {
    setPending(true)
    setError('')
    try {
      await signOut()
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo cerrar la sesión.'))
      setPending(false)
    }
  }

  return (
    <section className="settingsCard" aria-labelledby="account-title">
      <div className="settingsCard__header"><span className="goalSection__icon"><UserRound size={20} aria-hidden="true" /></span><div><h2 id="account-title">Cuenta</h2><p>Sesión iniciada en este dispositivo.</p></div></div>
      <div className="settingsCard__row">
        <strong>{user?.email ?? 'Usuario'}</strong>
        <Button variant="secondary" loading={pending} onClick={() => void logout()}><LogOut size={18} aria-hidden="true" />Cerrar sesión</Button>
      </div>
      {error ? <p className="formError" role="alert">{error}</p> : null}
    </section>
  )
}

function TokenReveal({ token, onDone }: { token: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="tokenReveal" role="status">
      <strong>Token creado. Copialo ahora.</strong>
      <p>Por seguridad no se guarda: cuando cierres este aviso no lo vas a poder ver de nuevo. Pegalo en la configuración del GPT o del conector de ChatGPT.</p>
      <code aria-label="Token del agente">{token}</code>
      <div className="tokenReveal__actions">
        <Button type="button" onClick={() => void copy()}>{copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}{copied ? 'Copiado' : 'Copiar token'}</Button>
        <Button type="button" variant="secondary" onClick={onDone}>Ya lo guardé</Button>
      </div>
    </div>
  )
}

function AgentTokensCard() {
  const [tokens, setTokens] = useState<AgentToken[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('ChatGPT')
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState('')
  const [revealed, setRevealed] = useState<string | null>(null)
  const [toRevoke, setToRevoke] = useState<AgentToken | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      setTokens(await listAgentTokens())
    } catch (cause) {
      setLoadError(errorMessage(cause, 'No se pudieron cargar los tokens.'))
    }
  }, [])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const create = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) { setFormError('Poné un nombre para reconocer el token.'); return }
    setCreating(true)
    setFormError('')
    try {
      const { token, record } = await createAgentToken(name)
      setRevealed(token)
      setTokens((current) => [record, ...(current ?? [])])
      setName('ChatGPT')
    } catch (cause) {
      setFormError(errorMessage(cause, 'No se pudo crear el token.'))
    } finally {
      setCreating(false)
    }
  }

  const revoke = async () => {
    if (!toRevoke) return
    setRevoking(true)
    try {
      await revokeAgentToken(toRevoke.id)
      const revokedAt = new Date().toISOString()
      setTokens((current) => current?.map((token) => token.id === toRevoke.id ? { ...token, revoked_at: revokedAt } : token) ?? null)
      setToast({ message: 'Token revocado', tone: 'success' })
      setToRevoke(null)
    } catch (cause) {
      setToast({ message: errorMessage(cause, 'No se pudo revocar el token.'), tone: 'error' })
    } finally {
      setRevoking(false)
    }
  }

  return (
    <section className="settingsCard" aria-labelledby="tokens-title">
      <div className="settingsCard__header"><span className="goalSection__icon"><Bot size={20} aria-hidden="true" /></span><div><h2 id="tokens-title">Tokens del agente</h2><p>Permiten que ChatGPT lea y registre tus entrenamientos, comidas y objetivos. Revocá cualquier token que ya no uses.</p></div></div>

      {revealed ? <TokenReveal token={revealed} onDone={() => setRevealed(null)} /> : (
        <form className="tokenForm" onSubmit={(event) => void create(event)}>
          <Field label="Nombre del token" hint="Para reconocerlo después, ej. “GPT del celular”.">
            <TextInput value={name} onChange={(event) => setName(event.target.value)} maxLength={80} disabled={creating} />
          </Field>
          <Button type="submit" loading={creating}><KeyRound size={18} aria-hidden="true" />Generar token</Button>
        </form>
      )}
      {formError ? <p className="formError" role="alert">{formError}</p> : null}

      {loadError ? <ErrorState message={loadError} onRetry={() => void load()} />
        : tokens === null ? <div aria-busy="true"><span className="srOnly">Cargando tokens…</span><Skeleton variant="line" /></div>
          : tokens.length === 0 ? <p className="settingsEmpty">Todavía no generaste ningún token.</p>
            : (
              <ul className="tokenList" aria-label="Tokens generados">
                {tokens.map((token) => {
                  const active = isAgentTokenActive(token)
                  const lastUsed = formatDate(token.last_used_at)
                  return (
                    <li key={token.id} className={`tokenItem ${active ? '' : 'is-revoked'}`}>
                      <div className="tokenItem__main">
                        <strong>{token.name}<span className={`tokenBadge ${active ? '' : 'tokenBadge--revoked'}`}>{active ? 'Activo' : 'Revocado'}</span></strong>
                        <small>Creado {formatDate(token.created_at)} · {lastUsed ? `Último uso ${lastUsed}` : 'Sin usar'}{token.revoked_at ? ` · Revocado ${formatDate(token.revoked_at)}` : ''}</small>
                      </div>
                      {active ? <Button variant="danger" onClick={() => setToRevoke(token)} aria-label={`Revocar ${token.name}`}>Revocar</Button> : null}
                    </li>
                  )
                })}
              </ul>
            )}

      <ConfirmDialog open={toRevoke !== null} title="¿Revocar este token?" description={`“${toRevoke?.name ?? ''}” va a dejar de funcionar de inmediato. Si lo usa un GPT o conector, vas a tener que generar uno nuevo.`} confirmLabel="Revocar" pending={revoking} onConfirm={() => void revoke()} onClose={() => setToRevoke(null)} />
      <Toast message={toast?.message ?? null} tone={toast?.tone} />
    </section>
  )
}

export function SettingsScreen() {
  return (
    <div className="screen">
      <ScreenHeader eyebrow="Cuenta" title="Ajustes" description="Tu sesión, el asistente y los accesos del agente de ChatGPT." />
      <div className="settingsStack">
        <AccountCard />
        <AssistantSettingsCard />
        <AgentTokensCard />
      </div>
    </div>
  )
}
