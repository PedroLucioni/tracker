import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach } from 'vitest'
import type { Config } from '../src/config.js'
import type { Registration } from '../src/credentials.js'
import { planScope } from '../src/oauth.js'

const temporaryRoot = resolve(tmpdir())
const directories: string[] = []
afterEach(async () => {
  for (const directory of directories.splice(0)) {
    if (dirname(directory) === temporaryRoot) await rm(directory, { recursive: true, force: true })
  }
})

export async function fixture(): Promise<Config> {
  const dataDir = await mkdtemp(join(temporaryRoot, 'tracker-assistant-test-'))
  directories.push(dataDir)
  return {
    dataDir, key: randomBytes(32), port: 8787,
    supabaseOrigin: 'https://tracker-tests.invalid',
    anonKey: 'fake-supabase-key',
    ownerId: '934b13e3-2896-49af-b7e3-580ad988e622',
    allowedOrigin: 'https://app.tracker-tests.invalid',
    agentUrl: 'https://tracker-tests.invalid/functions/v1/tracker-agent',
    agentToken: 'trk_fake-test-key',
  }
}

export const now = new Date('2026-12-07T11:00:10Z')

export function registration(expiresAt = now.getTime() + 3_600_000): Registration {
  return {
    clientId: 'oaiapp_tracker-test',
    subject: 'example-subject',
    email: 'example@example.invalid',
    scopes: [planScope],
    tokens: { accessToken: 'fake-access', refreshToken: 'fake-refresh', idToken: 'fake-id', expiresAt },
  }
}

export function upstreamStream(...events: object[]) {
  const bytes = new TextEncoder().encode(events.map((event) => `data: ${JSON.stringify(event)}\r\n\r\n`).join(''))
  const body = new ReadableStream({
    start(controller) {
      for (let offset = 0; offset < bytes.length; offset += 13) controller.enqueue(bytes.slice(offset, offset + 13))
      controller.close()
    },
  })
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
}

export const completed = (...output: object[]) => ({ type: 'response.completed', response: { output } })
