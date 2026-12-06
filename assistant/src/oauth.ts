import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { type Credentials, type Registration, registrationSchema } from './credentials.js'
import { AssistantError, notConnected, OAuthError } from './errors.js'

const issuer = 'https://auth.openai.com'
const tokenEndpoint = `${issuer}/api/accounts/oauth/token`
export const resource = 'https://api.openai.com/v1'
export const planScope = 'chatgpt.tokens.use.direct'
const scopes = `openid profile email offline_access resource.invoke ${planScope}`
const random = () => randomBytes(32).toString('base64url')
const refreshFailures = new Set([
  'invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
  'refresh_token_invalidated', 'refresh_token_reused', 'invalid_client',
])

export function startAuthorization(redirectUri: string, hostId: string, previous?: Registration, retryClientId?: string) {
  const verifier = random()
  const state = random()
  const nonce = random()
  const url = new URL(`${issuer}/api/accounts/authorize`)
  const clientId = previous?.clientId ?? retryClientId
  url.search = new URLSearchParams({
    client_id: clientId ?? 'dynamic_agent_client',
    ext_agent_host_id: hostId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: scopes,
    resource,
    state,
    nonce,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  }).toString()
  if (!clientId) url.searchParams.set('agent_name_hint', 'Tracker')
  if (previous && !previous.scopes.includes(planScope)) url.searchParams.set('prompt', 'consent')
  // The CLI prints the authorization link. Keep ID tokens out of the terminal transcript.
  return { url, verifier, state, nonce, redirectUri, previous, clientId }
}

export function readCallback(url: URL, attempt: ReturnType<typeof startAuthorization>) {
  if (`${url.origin}${url.pathname}` !== attempt.redirectUri || url.username || url.password || url.hash) {
    throw new OAuthError('invalid_callback', 'La dirección de retorno de ChatGPT no coincide.')
  }
  const state = Buffer.from(url.searchParams.get('state') ?? '')
  const expected = Buffer.from(attempt.state)
  if (state.length !== expected.length || !timingSafeEqual(state, expected)) {
    throw new OAuthError('invalid_state', 'El retorno no corresponde a este intento de conexión.')
  }
  if (url.searchParams.has('error')) {
    throw new OAuthError('access_denied', 'No se autorizó la conexión. Volvé a iniciarla cuando quieras habilitar el plan.')
  }
  const code = url.searchParams.get('code')
  const issued = url.searchParams.get('client_id')
  const clientId = issued ?? attempt.clientId
  if (!code || !clientId || !registrationSchema.shape.clientId.safeParse(clientId).success ||
      (attempt.clientId && clientId !== attempt.clientId)) {
    throw new OAuthError('invalid_callback', 'ChatGPT no devolvió un registro válido para esta conexión.')
  }
  return { code, clientId }
}

const tokenReply = z.object({
  scope: z.string().optional(),
  access_token: z.string().min(1).optional(),
  refresh_token: z.string().min(1).optional(),
  id_token: z.string().min(1).optional(),
  token_type: z.string().optional(),
  expires_in: z.number().positive().optional(),
  earliest_refresh_at: z.union([z.number(), z.string()]).optional(),
})

function refreshTime(value?: number | string) {
  if (typeof value === 'string' && !/^\d+$/.test(value)) {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  if (value === undefined) return undefined
  const number = Number(value)
  return number < 1e12 ? number * 1000 : number
}

function applyTokens(previous: Registration, reply: z.infer<typeof tokenReply>, now: number): Registration {
  const granted = reply.scope?.split(/\s+/).filter(Boolean) ?? previous.scopes
  if (!granted.includes(planScope)) return { ...previous, scopes: granted, tokens: undefined }
  if (reply.token_type?.toLowerCase() !== 'bearer' || !reply.access_token || !reply.refresh_token || !reply.expires_in) {
    throw new OAuthError('invalid_response', 'ChatGPT no devolvió una sesión renovable. Volvé a conectar la cuenta.')
  }
  return {
    ...previous,
    scopes: granted,
    tokens: {
      accessToken: reply.access_token,
      refreshToken: reply.refresh_token,
      idToken: reply.id_token ?? previous.tokens?.idToken,
      expiresAt: now + reply.expires_in * 1000,
      earliestRefreshAt: refreshTime(reply.earliest_refresh_at),
    },
  }
}

export class OpenAIOAuth {
  private readonly jwks

  constructor(private readonly http: typeof fetch = fetch, private readonly now = Date.now) {
    this.jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), {
      [customFetch]: http,
      timeoutDuration: 5_000,
    })
  }

  private async grant(fields: Record<string, string>) {
    const response = await this.http(tokenEndpoint, {
      method: 'POST',
      body: new URLSearchParams({ ...fields, resource }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    const body = await response.json().catch(() => undefined)
    if (!response.ok) {
      const code = typeof body?.error === 'string' ? body.error : 'token_endpoint_error'
      throw new OAuthError(code, 'ChatGPT no pudo autorizar o renovar la sesión.')
    }
    return tokenReply.parse(body)
  }

  async exchange(attempt: ReturnType<typeof startAuthorization>, { code, clientId }: ReturnType<typeof readCallback>) {
    const reply = await this.grant({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      code_verifier: attempt.verifier,
      redirect_uri: attempt.redirectUri,
    })
    if (!reply.id_token) throw new OAuthError('missing_identity', 'ChatGPT no devolvió una identidad verificable.')
    const { payload } = await jwtVerify(reply.id_token, this.jwks, {
      algorithms: ['RS256'],
      issuer,
      audience: clientId,
      requiredClaims: ['sub', 'exp', 'iat', 'nonce'],
      currentDate: new Date(this.now()),
      clockTolerance: 5,
    })
    if (payload.nonce !== attempt.nonce || !payload.sub ||
        (attempt.previous && payload.sub !== attempt.previous.subject) ||
        (payload.azp !== undefined && payload.azp !== clientId) ||
        (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== clientId)) {
      throw new OAuthError('invalid_identity', 'La identidad de ChatGPT no coincide con la conexión solicitada.')
    }
    return applyTokens({
      clientId,
      subject: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      scopes: [],
    }, reply, this.now())
  }

  async session(credentials: Credentials) {
    const margin = 60_000
    const usable = (registration?: Registration) => {
      const tokens = registration?.tokens
      if (!tokens || !registration?.scopes.includes(planScope)) throw notConnected()
      return tokens.expiresAt > this.now() + margin ||
        (tokens.expiresAt > this.now() && (tokens.earliestRefreshAt ?? 0) > this.now())
    }
    const snapshot = await credentials.read()
    if (snapshot && usable(snapshot)) return snapshot
    return credentials.lock(async () => {
      const current = await credentials.read()
      if (usable(current) && current) return current
      if (!current?.tokens) throw notConnected()
      if ((current.tokens.earliestRefreshAt ?? 0) > this.now()) {
        throw new AssistantError('upstream', 'Todavía no se puede renovar la sesión de ChatGPT. Probá en un rato.', 503)
      }

      let refreshed: Registration
      try {
        const reply = await this.grant({
          grant_type: 'refresh_token',
          client_id: current.clientId,
          refresh_token: current.tokens.refreshToken,
        })
        // Only the ID token verified during interactive authorization is needed for identity.
        delete reply.id_token
        refreshed = applyTokens(current, reply, this.now())
      } catch (error) {
        if (error instanceof OAuthError && refreshFailures.has(error.code)) {
          await credentials.write({ ...current, tokens: undefined })
          throw notConnected()
        }
        if (current.tokens.expiresAt > this.now()) return current
        throw new AssistantError('upstream', 'No se pudo renovar la sesión de ChatGPT. Probá en un rato.', 503)
      }
      await credentials.write(refreshed)
      if (!refreshed.tokens) throw notConnected()
      return refreshed
    })
  }

  async revoke(registration: Registration) {
    if (!registration.tokens) return true
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const metadata = await this.http(`${issuer}/.well-known/openid-configuration`, {
          redirect: 'error', signal: AbortSignal.timeout(4_000),
        })
        if (metadata.ok) {
          const { revocation_endpoint } = await metadata.json()
          if (typeof revocation_endpoint !== 'string') return false
          const endpoint = new URL(revocation_endpoint)
          if (endpoint.origin !== issuer || endpoint.username || endpoint.password) return false
          const response = await this.http(endpoint, {
            method: 'POST',
            body: new URLSearchParams({
              token: registration.tokens.refreshToken,
              token_type_hint: 'refresh_token',
              client_id: registration.clientId,
            }),
            redirect: 'error',
            signal: AbortSignal.timeout(4_000),
          })
          await response.body?.cancel()
          if (response.status < 500) return response.status === 200
        } else {
          await metadata.body?.cancel()
          if (metadata.status < 500) return false
        }
      } catch {
        // Retry temporary discovery or revocation failures before forgetting the token.
      }
      if (attempt < 2) await delay(250 * 2 ** attempt)
    }
    return false
  }
}
