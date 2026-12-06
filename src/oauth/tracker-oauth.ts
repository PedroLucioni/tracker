import './oauth.css'

const env = import.meta.env
const projectUrl = (env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '')
const auth = `${projectUrl}/auth/v1`
const apiKey: string = env.VITE_SUPABASE_ANON_KEY ?? ''
const clientId: string = env.VITE_OAUTH_CLIENT_ID ?? ''
const callback: string = env.VITE_OAUTH_REDIRECT_URL ?? ''
const authorizationId = new URL(location.href).searchParams.get('authorization_id')
const form = document.querySelector<HTMLFormElement>('#login')!
const consent = document.querySelector<HTMLElement>('#consent')!
const notice = document.querySelector<HTMLElement>('#notice')!
let accessToken: string | undefined

function redirect(destination: string) {
  const url = new URL(destination)
  if (url.username || url.password || url.protocol !== 'https:' || url.origin + url.pathname !== callback) {
    throw new Error('La URL de retorno de ChatGPT no coincide con la configuración.')
  }
  location.replace(url.href)
}

async function authRequest(path: string, method = 'GET', body?: unknown) {
  const headers: Record<string, string> = { apikey: apiKey }
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(`${auth}${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'error', cache: 'no-store',
  })
  if (!response.ok) throw new Error('Supabase no pudo validar la solicitud. Volvé a iniciar la conexión desde ChatGPT.')
  return await response.json()
}

if (!projectUrl || !apiKey || !clientId || !callback) {
  notice.textContent = 'Falta configurar la conexión con ChatGPT (VITE_OAUTH_CLIENT_ID / VITE_OAUTH_REDIRECT_URL) en este deploy.'
} else if (window.top !== window.self) {
  notice.textContent = 'Abrí la autorización de Tracker en una pestaña propia.'
} else if (!authorizationId || !/^[a-f0-9-]{36}$/i.test(authorizationId)) {
  notice.textContent = 'Iniciá la conexión desde el plugin de Tracker en ChatGPT.'
} else {
  notice.textContent = 'Iniciá sesión con tu cuenta de Tracker para continuar.'
  form.hidden = false
}

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  const button = form.querySelector('button')!
  button.disabled = true
  const fields = new FormData(form)
  try {
    accessToken = undefined
    const session = await authRequest('/token?grant_type=password', 'POST', {
      email: fields.get('email'), password: fields.get('password'),
    })
    accessToken = session.access_token
    const details = await authRequest(`/oauth/authorizations/${authorizationId}`)
    if (details.redirect_url) return redirect(details.redirect_url)
    if (details.client?.id !== clientId || details.redirect_uri !== callback) {
      throw new Error('La solicitud no corresponde al cliente de ChatGPT configurado.')
    }
    notice.textContent = `Autorización para ${details.user.email}`
    form.hidden = true
    consent.hidden = false
  } catch (error) {
    notice.textContent = error instanceof Error ? error.message : 'No se pudo iniciar sesión.'
  } finally {
    form.reset()
    button.disabled = false
  }
})

for (const action of ['approve', 'deny']) {
  document.getElementById(action)!.addEventListener('click', async () => {
    consent.hidden = true
    try {
      const result = await authRequest(`/oauth/authorizations/${authorizationId}/consent`, 'POST', { action })
      redirect(result.redirect_url)
    } catch (error) {
      notice.textContent = error instanceof Error ? error.message : 'No se pudo completar la autorización.'
      consent.hidden = false
    }
  })
}
