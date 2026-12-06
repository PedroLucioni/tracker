import { useState, type FormEvent } from 'react'
import { motion } from 'motion/react'
import { Eye, EyeOff, LockKeyhole, LogIn } from 'lucide-react'
import { Button, Field, IconButton, TextInput } from '../components/ui'
import { useAuth } from '../auth/AuthProvider'
import '../auth/auth.css'

export function LoginScreen() {
  const { signIn, configError } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!email.trim() || !password) { setError('Completá email y contraseña.'); return }
    setPending(true)
    setError('')
    try {
      await signIn(email, password)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo iniciar sesión. Probá de nuevo.')
      setPending(false)
    }
  }

  return (
    <main className="authScreen">
      <motion.section className="authCard" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .28 }} aria-labelledby="login-title">
        <div className="authCard__brand"><img className="brand__mark" src="/icons/icon.svg" alt="" width={42} height={42} /><span><strong>Tracker</strong><small>rituales personales</small></span></div>
        <header className="authCard__header">
          <p className="eyebrow">Acceso privado</p>
          <h1 id="login-title">Entrá a tu tracker</h1>
          <p>Iniciá sesión con tu cuenta. En el celular la sesión queda guardada.</p>
        </header>

        {configError ? <p className="formError" role="alert">{configError}</p> : null}

        <form className="authForm" onSubmit={(event) => void submit(event)} noValidate>
          <Field label="Email">
            <TextInput type="email" name="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="vos@ejemplo.com" disabled={pending || Boolean(configError)} required />
          </Field>
          <Field label="Contraseña">
            <span className="passwordInput">
              <TextInput type={showPassword ? 'text' : 'password'} name="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} disabled={pending || Boolean(configError)} required />
              <IconButton type="button" className="passwordInput__toggle" label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setShowPassword((value) => !value)}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </IconButton>
            </span>
          </Field>
          {error ? <p className="formError" role="alert">{error}</p> : null}
          <Button type="submit" className="authForm__submit" loading={pending} disabled={Boolean(configError)}><LogIn size={18} aria-hidden="true" />Entrar</Button>
        </form>

        <p className="authCard__footnote"><LockKeyhole size={14} aria-hidden="true" />Sin registro público: la cuenta se crea desde Supabase.</p>
      </motion.section>
    </main>
  )
}
