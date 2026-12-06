import type { SupabaseClient } from '@supabase/supabase-js'
import { AgentError, checked, reportedError } from './errors.ts'
import { openApi, queryInput } from './openapi.ts'
import { handleMcp } from './mcp.ts'
import { isToolName, tools } from './tools.ts'
import { readBytes } from './photos.ts'

const allowedOrigins = new Set(['https://chatgpt.com', 'https://chat.openai.com'])
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
const requestLimit = 100_000

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...headers, ...extraHeaders } })
}

function cors(request: Request, response: Response) {
  response.headers.set('Cache-Control', 'no-store')
  const origin = request.headers.get('Origin')
  if (origin && allowedOrigins.has(origin)) response.headers.set('Access-Control-Allow-Origin', origin)
  response.headers.set('Vary', 'Origin')
  response.headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
  response.headers.set(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id',
  )
  response.headers.set(
    'Access-Control-Expose-Headers',
    'WWW-Authenticate, Retry-After, MCP-Protocol-Version, Mcp-Session-Id',
  )
  return response
}

async function readJson(request: Request): Promise<unknown> {
  const bytes = await readBytes(request.body, requestLimit)
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new AgentError(400, 'invalid_json', 'Enviá un cuerpo JSON válido.')
  }
}

async function authenticate(
  db: SupabaseClient,
  request: Request,
  mcp: boolean,
  authIssuer: string,
  resource: string,
  oauthClientId: string | undefined,
  now: Date,
) {
  const authorization = request.headers.get('Authorization') ?? ''
  const token = /^Bearer ([A-Za-z0-9._~-]{1,4096})$/i.exec(authorization)?.[1]
  if (token && /^trk_[A-Za-z0-9_-]{43}$/.test(token)) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
    const hash = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('')
    const row = checked(
      await db.from('agent_tokens').select('id,user_id').eq('token_hash', hash)
        .is('revoked_at', null).maybeSingle(),
    )
    if (row) return { userId: row.user_id as string, tokenId: row.id as string }
  } else if (token && mcp && oauthClientId && token.split('.').length === 3) {
    const result = await db.auth.getClaims(token)
    const claims = result.data?.claims
    if (
      !result.error && claims?.iss === authIssuer && claims.aud === resource &&
      claims.role === 'authenticated' && claims.client_id === oauthClientId && claims.is_anonymous !== true &&
      typeof claims.exp === 'number' && claims.exp > now.getTime() / 1000 &&
      typeof claims.sub === 'string' && /^[a-f0-9-]{36}$/i.test(claims.sub)
    ) {
      return { userId: claims.sub, tokenId: null }
    }
  }
  throw new AgentError(401, 'unauthorized', 'La credencial de Tracker falta, venció o fue revocada.')
}

export function createHandler(config: {
  db: SupabaseClient
  publicUrl: string
  authIssuer: string
  oauthClientId?: string
  now?: () => Date
}) {
  const { db, publicUrl, authIssuer, oauthClientId } = config
  const now = config.now ?? (() => new Date())
  const windows = new Map<string, number>()
  let windowStart = -1
  const resource = `${publicUrl}/mcp`
  const metadata = `${publicUrl}/oauth-protected-resource`

  return async (request: Request): Promise<Response> => {
    const { pathname, searchParams } = new URL(request.url)
    // The hosted gateway and local Edge Runtime can forward different path prefixes.
    const path = pathname.replace(/^(?:\/functions\/v1)?\/tracker-agent(?=\/|$)/, '')
    const isMcp = path === '/mcp'
    try {
      const origin = request.headers.get('Origin')
      if (origin && !allowedOrigins.has(origin)) {
        throw new AgentError(403, 'origin_forbidden', 'Origen no permitido.')
      }
      if (request.method === 'OPTIONS') return cors(request, new Response(null, { status: 204 }))
      if (path === '/openapi.json' && request.method === 'GET') {
        return cors(request, json(openApi(publicUrl)))
      }
      if (path === '/oauth-protected-resource' && request.method === 'GET') {
        return cors(
          request,
          json({
            resource,
            authorization_servers: [authIssuer],
            bearer_methods_supported: ['header'],
            scopes_supported: ['openid'],
          }),
        )
      }

      const name = path.slice(1)
      const tool = isToolName(name) ? tools[name] : undefined
      if (!isMcp && !tool) throw new AgentError(404, 'not_found', 'Ruta desconocida.')
      if (tool && request.method !== tool.method) {
        return cors(
          request,
          json({ error: 'method_not_allowed', message: 'Método no permitido.' }, 405, {
            Allow: tool.method,
          }),
        )
      }

      const currentTime = now()
      const { userId, tokenId } = await authenticate(
        db,
        request,
        isMcp,
        authIssuer,
        resource,
        oauthClientId,
        currentTime,
      )
      const minute = Math.floor(currentTime.getTime() / 60_000)
      if (minute !== windowStart) {
        windows.clear()
        windowStart = minute
      }
      const count = windows.get(userId) ?? 0
      if (count >= 60) throw new AgentError(429, 'rate_limited', 'Esperá un minuto y volvé a intentar.')
      windows.set(userId, count + 1)

      if (tokenId) {
        const updated = checked(
          await db.from('agent_tokens').update({ last_used_at: currentTime.toISOString() })
            .eq('id', tokenId).eq('user_id', userId).is('revoked_at', null).select('id').maybeSingle(),
        )
        if (!updated) throw new AgentError(401, 'unauthorized', 'El token fue revocado.')
      }

      const ctx = { db, userId, now: currentTime }
      if (isMcp) {
        if (request.method !== 'POST') {
          return cors(
            request,
            json({ error: 'method_not_allowed', message: 'Método no permitido.' }, 405, {
              Allow: 'POST',
            }),
          )
        }
        const body = await readJson(request)
        if (Array.isArray(body)) {
          throw new AgentError(400, 'invalid_input', 'Enviá un pedido MCP por solicitud.')
        }
        return cors(request, await handleMcp(ctx, request, body))
      }

      if (!tool) throw new AgentError(404, 'not_found', 'Ruta desconocida.')
      const input = request.method === 'POST'
        ? await readJson(request)
        : queryInput(tool.schema, searchParams)
      const result = await tool.execute(ctx, input)
      if (new TextEncoder().encode(JSON.stringify(result)).byteLength > requestLimit) {
        throw new AgentError(
          413,
          'response_too_large',
          'La respuesta es muy grande. Elegí un límite o rango menor.',
        )
      }
      return cors(request, json(result))
    } catch (error) {
      const failure = reportedError(error)
      const extra: Record<string, string> = {}
      if (failure.status === 401) {
        extra['WWW-Authenticate'] = isMcp
          ? `Bearer resource_metadata="${metadata}", scope="openid"`
          : 'Bearer'
      }
      if (failure.status === 429) extra['Retry-After'] = '60'
      return cors(request, json({ error: failure.code, message: failure.message }, failure.status, extra))
    }
  }
}
