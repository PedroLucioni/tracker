import { supabase } from '../supabaseClient'
import type { AgentToken } from './types'

/**
 * Tokens personales para que el agente de ChatGPT (Edge Function
 * `tracker-agent`) acceda a los datos con `Authorization: Bearer trk_…`.
 *
 * Formato: "trk_" + 32 bytes aleatorios en base64url sin padding (43 chars).
 * En la base solo se guarda `token_hash` = sha256 hex (minúsculas) del token
 * COMPLETO, incluido el prefijo, codificado en UTF-8. El backend tiene que
 * calcular el mismo hash sobre el Bearer recibido para buscarlo.
 */
export const AGENT_TOKEN_PREFIX = 'trk_'
export const AGENT_TOKEN_BYTES = 32
const TOKEN_PATTERN = /^trk_[A-Za-z0-9_-]{43}$/

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function generateAgentToken(): string {
  const bytes = new Uint8Array(AGENT_TOKEN_BYTES)
  crypto.getRandomValues(bytes)
  return AGENT_TOKEN_PREFIX + toBase64Url(bytes)
}

export function isAgentTokenFormat(value: string): boolean {
  return TOKEN_PATTERN.test(value)
}

/** sha256 hex (minúsculas) del token en UTF-8, con Web Crypto. */
export async function hashAgentToken(token: string): Promise<string> {
  const encoded = new TextEncoder().encode(token)
  // Copia a un ArrayBuffer propio: evita problemas de realms distintos
  // (jsdom/Node) y de vistas sobre buffers compartidos.
  const buffer = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength) as ArrayBuffer
  return toHex(await crypto.subtle.digest('SHA-256', buffer))
}

export function isAgentTokenActive(token: Pick<AgentToken, 'revoked_at'>): boolean {
  return token.revoked_at === null
}

export async function listAgentTokens(): Promise<AgentToken[]> {
  const { data, error } = await supabase
    .from('agent_tokens')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as AgentToken[]
}

export interface CreatedAgentToken {
  /** Token plano: se muestra UNA sola vez y no se guarda en ningún lado. */
  token: string
  record: AgentToken
}

export async function createAgentToken(name: string): Promise<CreatedAgentToken> {
  const cleanName = name.trim()
  if (!cleanName) throw new Error('Poné un nombre para reconocer el token.')
  if (cleanName.length > 80) throw new Error('El nombre puede tener hasta 80 caracteres.')
  const token = generateAgentToken()
  const tokenHash = await hashAgentToken(token)
  const { data, error } = await supabase
    .from('agent_tokens')
    .insert({ name: cleanName, token_hash: tokenHash })
    .select('*')
    .single()
  if (error) throw error
  return { token, record: data as AgentToken }
}

export async function revokeAgentToken(id: string): Promise<void> {
  const { error } = await supabase
    .from('agent_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
    .is('revoked_at', null)
  if (error) throw error
}
