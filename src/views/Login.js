import { supabase } from '../supabaseClient.js'
import { icon } from '../ui/icons.js'

export function renderLogin(root) {
  root.innerHTML = `
    <div class="screen screen-center">
      <p class="eyebrow">${icon('lock', { size: 14 })}Acceso privado</p>
      <h1>Tracker</h1>
      <p class="muted">Iniciá sesión para ver tus objetivos.</p>
      <form id="login-form" class="stack">
        <label class="sr-only" for="email">Email</label>
        <input type="email" id="email" placeholder="Email" required autocomplete="username" />
        <label class="sr-only" for="password">Contraseña</label>
        <input type="password" id="password" placeholder="Contraseña" required autocomplete="current-password" />
        <button type="submit">Entrar</button>
        <p id="login-error" class="error"></p>
      </form>
    </div>
  `

  const form = root.querySelector('#login-form')
  const errorEl = root.querySelector('#login-error')

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    errorEl.textContent = ''
    const email = form.email.value.trim()
    const password = form.password.value

    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      errorEl.textContent = error.message
    }
    // El cambio de sesión dispara onAuthStateChange en main.js, que re-renderiza.
  })
}
