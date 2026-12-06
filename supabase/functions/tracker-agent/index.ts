import { createClient } from '@supabase/supabase-js'
import { createHandler } from './http.ts'

const supabaseUrl = Deno.env.get('SUPABASE_URL')!.replace(/\/$/, '')
const basePath = '/functions/v1/tracker-agent'
const publicUrl = (Deno.env.get('TRACKER_AGENT_PUBLIC_URL') ?? `${supabaseUrl}${basePath}`).replace(/\/$/, '')

Deno.serve(createHandler({
  db: createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }),
  publicUrl,
  authIssuer: Deno.env.get('TRACKER_MCP_AUTH_ISSUER') ?? `${new URL(publicUrl).origin}/auth/v1`,
  oauthClientId: Deno.env.get('TRACKER_MCP_OAUTH_CLIENT_ID'),
}))
