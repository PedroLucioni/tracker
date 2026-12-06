import { createServer } from 'node:http'
import { join } from 'node:path'
import { rm } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { credentialConfig } from './config.js'
import { Credentials, hostIdSchema, type Registration } from './credentials.js'
import { OAuthError } from './errors.js'
import { OpenAIOAuth, planScope, readCallback, startAuthorization } from './oauth.js'

async function browserAuthorization(hostId: string, previous?: Registration, retryClientId?: string) {
  const callbackPath = '/auth/callback'
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(1455, '127.0.0.1', resolve)
  })
  const attempt = startAuthorization(`http://127.0.0.1:1455${callbackPath}`, hostId, previous, retryClientId)

  try {
    const result = await new Promise<ReturnType<typeof readCallback>>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new OAuthError('timeout', 'Venció el intento. Volvé a ejecutar conectar-ia.')), 300_000)
      server.on('close', () => clearTimeout(timeout))
      server.on('request', (request, response) => {
        const url = new URL(request.url?.startsWith('/') ? request.url : '/', attempt.redirectUri)
        response.setHeader('Cache-Control', 'no-store')
        response.setHeader('Referrer-Policy', 'no-referrer')
        response.setHeader('Content-Type', 'text/plain; charset=utf-8')
        if (request.method !== 'GET' || url.pathname !== callbackPath) {
          response.writeHead(404).end('Ruta desconocida.')
          return
        }
        try {
          const callback = readCallback(url, attempt)
          response.end('Volvé a la terminal de Tracker para terminar la conexión. Podés cerrar esta pestaña.')
          resolve(callback)
        } catch (error) {
          response.writeHead(400).end('No se completó la conexión. Revisá la terminal de Tracker.')
          if (error instanceof OAuthError && error.code === 'access_denied') reject(error)
        }
      })
      console.log('1. Continuá con ChatGPT. Abrí este enlace en el navegador de esta misma computadora:')
      console.log(attempt.url.href)
      console.log('2. Elegí tu cuenta de ChatGPT y autorizá a Tracker a usar tu plan. La terminal sigue sola al volver del navegador.')
    })
    return { attempt, result }
  } finally {
    server.close()
    server.closeIdleConnections()
  }
}

async function authorizeLocally(oauth: OpenAIOAuth, hostId: string, previous?: Registration) {
  let flow = await browserAuthorization(hostId, previous)
  try {
    return await oauth.exchange(flow.attempt, flow.result)
  } catch (error) {
    if (!(error instanceof OAuthError) || error.code !== 'invalid_grant') throw error
    console.log('El código venció. Abrí el nuevo enlace para terminar el registro.')
    flow = await browserAuthorization(hostId, previous, flow.result.clientId)
    return await oauth.exchange(flow.attempt, flow.result)
  }
}

export async function connect(args: string[]) {
  const { dataDir, key } = credentialConfig()
  const credentials = new Credentials(dataDir, key)
  const oauth = new OpenAIOAuth()
  const [command, target] = args
  if (command === 'preparar-vm' && args.length === 1) {
    console.log(await credentials.hostId())
    return
  }

  if (command === 'importar' && args.length === 1) {
    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of Readable.from(process.stdin)) {
      const bytes = Buffer.from(chunk)
      total += bytes.length
      if (total > 128_000) throw new OAuthError('large_transfer', 'El archivo cifrado supera el tamaño permitido.')
      chunks.push(bytes)
    }
    await credentials.importSession(Buffer.concat(chunks).toString('utf8'))
    console.log('Tracker ya está conectado a tu plan de ChatGPT. Podés abrir Asistente en la app.')
    return
  }

  const transfer = (command === 'exportar' || command === 'reautorizar-vm') && args.length === 2
  if (args.length && !transfer) {
    throw new OAuthError('unknown_command', 'Usá conectar-ia, conectar-ia preparar-vm, conectar-ia exportar ID, conectar-ia reautorizar-vm ID o conectar-ia importar.')
  }
  if (transfer && !hostIdSchema.safeParse(target).success) {
    throw new OAuthError('invalid_host', 'Copiá el ID completo urn:uuid:… que devuelve conectar-ia preparar-vm en Coolify.')
  }
  const localHost = await credentials.hostId()
  const previous = await credentials.read()
  const registration = await authorizeLocally(oauth, command === 'reautorizar-vm' ? target : localHost, previous)
  await credentials.lock(async () => {
    const current = await credentials.read()
    if (current?.clientId !== previous?.clientId || current?.subject !== previous?.subject) {
      throw new OAuthError('session_changed', 'La cuenta cambió durante la conexión. Volvé a ejecutar el comando.')
    }
    if (transfer && registration.tokens) {
      const path = await credentials.exportSession(registration, target)
      await credentials.write({ ...registration, tokens: undefined })
      console.log(`3. Transferí este archivo cifrado al servidor por SSH: ${path}`)
    } else {
      await credentials.write(registration)
    }
  })
  if (!registration.scopes.includes(planScope)) {
    throw new OAuthError('missing_scope', 'Tu cuenta quedó identificada. Para habilitar el uso del plan, repetí la conexión y aceptá el permiso.')
  }
  console.log('Los pedidos elegibles del asistente usan tu plan de ChatGPT. Administrá el uso en https://chatgpt.com/settings/usage.')
}

export async function disconnect() {
  const { dataDir, key } = credentialConfig()
  const credentials = new Credentials(dataDir, key)
  const oauth = new OpenAIOAuth()
  const revoked = await credentials.lock(async () => {
    const current = await credentials.read()
    const verified = !current || await oauth.revoke(current)
    await credentials.clear()
    await rm(join(dataDir, 'tracker-transferencia.enc'), { force: true })
    return verified
  })
  console.log('Borré la cuenta y los tokens guardados en esta instalación de Tracker.')
  if (!revoked) {
    console.log('ChatGPT no confirmó la revocación. Desconectá Tracker desde Configuración → Seguridad e inicio de sesión → Sign in with ChatGPT.')
  }
}

export function printCliError(error: unknown) {
  if (error instanceof OAuthError) console.error(error.message)
  else if (error instanceof Error && error.message.startsWith('Configurá ')) console.error(error.message)
  else console.error('No pude completar el paso. Revisá DATA_DIR, TOKEN_ENCRYPTION_KEY, el comando y que el puerto local 1455 esté libre.')
  process.exitCode = 1
}
