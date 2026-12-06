import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { describe, expect, it, vi } from 'vitest'
import { Credentials, seal, unseal } from '../src/credentials.js'
import { OpenAIOAuth, planScope, readCallback, startAuthorization } from '../src/oauth.js'
import { fixture, now, registration } from './fixtures.js'

const callback = 'http://127.0.0.1:1455/auth/callback'
const host = 'urn:uuid:934b13e3-2896-49af-b7e3-580ad988e622'

describe('Sign in with ChatGPT', () => {
  it('creates fresh PKCE, state and nonce and rejects invalid callbacks before exchange', () => {
    const attempt = startAuthorization(callback, host)
    const params = attempt.url.searchParams
    expect(params.get('client_id')).toBe('dynamic_agent_client')
    expect(params.get('agent_name_hint')).toBe('Tracker')
    expect(params.get('ext_agent_host_id')).toBe(host)
    expect(params.get('scope')?.split(' ')).toContain(planScope)
    expect(params.get('code_challenge_method')).toBe('S256')
    expect(params.get('code_challenge')).toBe(createHash('sha256').update(attempt.verifier).digest('base64url'))
    expect(startAuthorization(callback, host).state).not.toBe(attempt.state)
    expect(startAuthorization(callback, host).nonce).not.toBe(attempt.nonce)
    expect(() => readCallback(new URL(`${callback}?state=wrong&code=fake`), attempt)).toThrow()
    expect(() => readCallback(new URL(`${callback}?state=${attempt.state}&error=access_denied`), attempt))
      .toThrow(/No se autorizó/)
    expect(readCallback(new URL(`${callback}?state=${attempt.state}&code=fake&client_id=oaiapp_tracker`), attempt))
      .toEqual({ code: 'fake', clientId: 'oaiapp_tracker' })
    const returning = startAuthorization(callback, host, registration())
    expect(returning.url.searchParams.has('agent_name_hint')).toBe(false)
    expect(returning.url.searchParams.has('id_token_hint')).toBe(false)
    expect(() => readCallback(new URL(`${callback}?state=${returning.state}&code=fake&client_id=oaiapp_other`), returning))
      .toThrow()
  })

  it('verifies the RS256 ID token, audience, issuer and nonce and uses returned plan scope', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256')
    const jwk = { ...await exportJWK(publicKey), kid: 'fake-key', alg: 'RS256' }
    const attempt = startAuthorization(callback, host)
    const clientId = 'oaiapp_tracker'
    let nonce = attempt.nonce
    let scope = planScope
    const http = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith('/.well-known/jwks.json')) return Response.json({ keys: [jwk] })
      expect(String(url)).toBe('https://auth.openai.com/api/accounts/oauth/token')
      const form = init?.body as URLSearchParams
      expect(Object.fromEntries(form)).toEqual({
        grant_type: 'authorization_code', client_id: clientId, code: 'fake',
        redirect_uri: callback, code_verifier: attempt.verifier, resource: 'https://api.openai.com/v1',
      })
      const id_token = await new SignJWT({ nonce, email: 'test@example.invalid' })
        .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
        .setIssuedAt(now.getTime() / 1000).setExpirationTime(now.getTime() / 1000 + 3600)
        .setIssuer('https://auth.openai.com').setAudience(clientId).setSubject('verified-user').sign(privateKey)
      return Response.json({
        id_token, scope, token_type: 'Bearer', access_token: 'fake-access',
        expires_in: 3600, refresh_token: 'fake-refresh',
      })
    })
    const oauth = new OpenAIOAuth(http, () => now.getTime())
    await expect(oauth.exchange(attempt, { clientId, code: 'fake' })).resolves.toMatchObject({
      subject: 'verified-user', scopes: [planScope], tokens: { refreshToken: 'fake-refresh' },
    })
    scope = 'openid email'
    await expect(oauth.exchange(attempt, { clientId, code: 'fake' })).resolves.toMatchObject({ tokens: undefined })
    nonce = 'different'
    await expect(oauth.exchange(attempt, { clientId, code: 'fake' })).rejects.toThrow(/identidad/)
  })

  it('encrypts and authenticates credential files and only imports into the intended VM', async () => {
    const { dataDir, key } = await fixture()
    const local = new Credentials(dataDir, key)
    const vm = new Credentials(join(dataDir, 'vm'), key)
    const value = registration()
    const sealed = seal(value, key)
    expect(sealed).not.toContain('fake-refresh')
    expect(seal(value, key)).not.toBe(sealed)
    expect(unseal(sealed, key)).toEqual(value)
    expect(() => unseal(sealed, randomBytes(32))).toThrow()
    const parts = sealed.split('.')
    const changed = Buffer.from(parts[3], 'base64url')
    changed[0] ^= 1
    parts[3] = changed.toString('base64url')
    expect(() => unseal(parts.join('.'), key)).toThrow()

    const hostId = await vm.hostId()
    const path = await local.exportSession(value, hostId)
    const envelope = await readFile(path, 'utf8')
    await expect(local.importSession(envelope)).rejects.toThrow(/corresponde/)
    await vm.importSession(envelope)
    expect(await vm.hostId()).toBe(hostId)
    expect(await vm.read()).toEqual(value)
    expect(await readFile(join(vm.directory, 'chatgpt-session.enc'), 'utf8')).not.toContain(value.subject)
  })

  it('serializes rotating refresh across independent stores sharing the volume', async () => {
    const { dataDir, key } = await fixture()
    const first = new Credentials(dataDir, key)
    const second = new Credentials(dataDir, key)
    await first.write(registration(now.getTime() + 5_000))
    const http = vi.fn<typeof fetch>(async (url, init) => {
      expect(String(url)).toBe('https://auth.openai.com/api/accounts/oauth/token')
      expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
        grant_type: 'refresh_token', client_id: 'oaiapp_tracker-test',
        refresh_token: 'fake-refresh', resource: 'https://api.openai.com/v1',
      })
      return Response.json({
        token_type: 'Bearer', access_token: 'next-access',
        refresh_token: 'next-refresh', expires_in: 3600, scope: planScope,
      })
    })
    const sessions = await Promise.all([
      new OpenAIOAuth(http, () => now.getTime()).session(first),
      new OpenAIOAuth(http, () => now.getTime()).session(second),
    ])
    expect(http).toHaveBeenCalledTimes(1)
    expect(sessions.map((session) => session.tokens?.accessToken)).toEqual(['next-access', 'next-access'])
    expect((await second.read())?.tokens?.refreshToken).toBe('next-refresh')
  })

  it('keeps registration after terminal refresh failure and keeps tokens after a temporary failure', async () => {
    const { dataDir, key } = await fixture()
    const credentials = new Credentials(dataDir, key)
    await credentials.write(registration(now.getTime() - 60_000))
    let permanent = false
    const http = vi.fn<typeof fetch>(async () => permanent
      ? Response.json({ error: 'invalid_grant' }, { status: 400 })
      : Response.json({ error: 'temporary' }, { status: 503 }))
    const oauth = new OpenAIOAuth(http, () => now.getTime())
    await expect(oauth.session(credentials)).rejects.toMatchObject({ code: 'upstream' })
    expect((await credentials.read())?.tokens?.refreshToken).toBe('fake-refresh')
    permanent = true
    await expect(oauth.session(credentials)).rejects.toMatchObject({ code: 'not_connected' })
    const saved = await credentials.read()
    expect(saved?.clientId).toBe('oaiapp_tracker-test')
    expect(saved?.tokens).toBeUndefined()
  })
})
