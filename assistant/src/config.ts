function required(env: NodeJS.ProcessEnv, name: string) {
  const value = env[name]?.trim()
  if (!value) throw new Error(`Configurá ${name} antes de iniciar Tracker.`)
  return value
}

function httpsUrl(env: NodeJS.ProcessEnv, name: string) {
  const url = new URL(required(env, name))
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error(`Configurá una URL HTTPS válida en ${name}.`)
  }
  return url
}

export function credentialConfig(env = process.env) {
  const encoded = required(env, 'TOKEN_ENCRYPTION_KEY')
  const key = Buffer.from(encoded, 'base64')
  if (key.length !== 32 || key.toString('base64') !== encoded) {
    throw new Error('TOKEN_ENCRYPTION_KEY tiene que contener 32 bytes aleatorios codificados en base64.')
  }
  return { dataDir: env.DATA_DIR || '/data', key }
}

export function loadConfig(env = process.env) {
  const port = Number(env.PORT ?? '8787')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Configurá un PORT válido.')
  const supabase = httpsUrl(env, 'SUPABASE_URL')
  const allowedOrigin = httpsUrl(env, 'ALLOWED_ORIGIN')
  if (supabase.pathname !== '/' || allowedOrigin.pathname !== '/') {
    throw new Error('SUPABASE_URL y ALLOWED_ORIGIN tienen que ser orígenes HTTPS sin ruta.')
  }
  return {
    ...credentialConfig(env),
    port,
    supabaseOrigin: supabase.origin,
    anonKey: required(env, 'SUPABASE_ANON_KEY'),
    ownerId: required(env, 'OWNER_USER_ID'),
    allowedOrigin: allowedOrigin.origin,
    agentUrl: httpsUrl(env, 'TRACKER_AGENT_URL').href.replace(/\/$/, ''),
    agentToken: required(env, 'TRACKER_AGENT_TOKEN'),
  }
}

export type Config = ReturnType<typeof loadConfig>
