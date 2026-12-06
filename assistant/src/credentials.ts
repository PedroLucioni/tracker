import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { OAuthError } from './errors.js'
import { readOptional, withFileLock, writeAtomic } from './files.js'

const format = 'tracker-siwc-v1'
export const hostIdSchema = z.string().regex(/^urn:uuid:[a-f0-9-]{36}$/)
export const registrationSchema = z.object({
  clientId: z.string().regex(/^oaiapp_[A-Za-z0-9_-]+$/),
  subject: z.string().min(1),
  email: z.string().optional(),
  scopes: z.array(z.string()),
  tokens: z.object({
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1),
    idToken: z.string().optional(),
    expiresAt: z.number(),
    earliestRefreshAt: z.number().optional(),
  }).optional(),
})

export type Registration = z.infer<typeof registrationSchema>

export function seal(value: unknown, key: Buffer) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(format))
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()])
  return [format, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.')
}

export function unseal(envelope: string, key: Buffer): unknown {
  const [version, iv, tag, ciphertext, extra] = envelope.trim().split('.')
  if (version !== format || !iv || !tag || !ciphertext || extra !== undefined) {
    throw new Error('Formato de sesión cifrada inválido.')
  }
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'), { authTagLength: 16 })
  decipher.setAAD(Buffer.from(format))
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString())
}

export class Credentials {
  private readonly sessionPath: string
  private readonly hostPath: string

  constructor(readonly directory: string, private readonly key: Buffer) {
    this.sessionPath = join(directory, 'chatgpt-session.enc')
    this.hostPath = join(directory, 'chatgpt-host-id')
  }

  lock<T>(action: () => Promise<T>) {
    return withFileLock(this.directory, 'chatgpt-session', action)
  }

  async hostId() {
    return this.lock(async () => {
      const saved = await readOptional(this.hostPath)
      if (saved) return hostIdSchema.parse(saved)
      const id = `urn:uuid:${randomUUID()}`
      await writeAtomic(this.hostPath, id)
      return id
    })
  }

  async read() {
    const envelope = await readOptional(this.sessionPath)
    return envelope ? registrationSchema.parse(unseal(envelope, this.key)) : undefined
  }

  write(registration: Registration) {
    return writeAtomic(this.sessionPath, seal(registration, this.key))
  }

  clear() {
    return rm(this.sessionPath, { force: true })
  }

  async exportSession(registration: Registration, targetHost: string) {
    const path = join(this.directory, 'tracker-transferencia.enc')
    await writeAtomic(path, seal({ registration, targetHost: hostIdSchema.parse(targetHost) }, this.key))
    return path
  }

  async importSession(envelope: string) {
    const transfer = z.object({ registration: registrationSchema, targetHost: hostIdSchema })
      .parse(unseal(envelope, this.key))
    const incoming = transfer.registration.tokens
    if (transfer.targetHost !== await this.hostId() || !incoming) {
      throw new OAuthError('wrong_host', 'La sesión cifrada no corresponde a este servidor.')
    }
    await this.lock(async () => {
      const existing = await this.read()
      if (existing && (existing.subject !== transfer.registration.subject || existing.clientId !== transfer.registration.clientId)) {
        throw new OAuthError('wrong_account', 'Ya hay otra cuenta en este servidor. Usá desconectar-ia antes de cambiar de cuenta.')
      }
      if (existing?.tokens?.refreshToken === incoming.refreshToken) return
      if (existing?.tokens && existing.tokens.expiresAt >= incoming.expiresAt) {
        throw new OAuthError('stale_transfer', 'El archivo contiene una sesión anterior a la del servidor. Generá un archivo nuevo.')
      }
      await this.write(transfer.registration)
    })
  }
}
