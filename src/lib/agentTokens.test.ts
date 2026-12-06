// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const insert = vi.fn()
const update = vi.fn()
vi.mock('../supabaseClient', () => ({
  supabaseConfigError: null,
  supabase: {
    from: vi.fn(() => ({
      insert: (row: unknown) => {
        insert(row)
        return { select: () => ({ single: async () => ({ data: { id: 't1', user_id: 'u1', created_at: '2026-12-05T00:00:00Z', last_used_at: null, revoked_at: null, ...(row as object) }, error: null }) }) }
      },
      update: (patch: unknown) => {
        update(patch)
        const chain = { eq: () => chain, is: async () => ({ error: null }) }
        return chain
      },
    })),
  },
}))

const { AGENT_TOKEN_PREFIX, createAgentToken, generateAgentToken, hashAgentToken, isAgentTokenActive, isAgentTokenFormat, revokeAgentToken } = await import('./agentTokens')

describe('agent token hashing', () => {
  it('produces lowercase sha256 hex (known vectors)', async () => {
    expect(await hashAgentToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(await hashAgentToken('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })

  it('hashes the full token including the prefix, as UTF-8', async () => {
    // Vector calculado con node:crypto createHash('sha256').update(token, 'utf8')
    expect(await hashAgentToken('trk_ñandú-🔥')).toBe('741ffa73b6c2fd24e12f132f8ac64e8b95bc3b1b2576c493c4243cb0cacc32d5')
  })
})

describe('agent token generation', () => {
  it('uses the trk_ prefix and 32 random bytes in base64url', () => {
    const token = generateAgentToken()
    expect(token.startsWith(AGENT_TOKEN_PREFIX)).toBe(true)
    expect(token).toHaveLength(4 + 43)
    expect(isAgentTokenFormat(token)).toBe(true)
    const base64 = token.slice(4).replace(/-/g, '+').replace(/_/g, '/') + '='
    expect(atob(base64)).toHaveLength(32)
  })

  it('never repeats tokens', () => {
    const tokens = new Set(Array.from({ length: 200 }, generateAgentToken))
    expect(tokens.size).toBe(200)
  })

  it('reads randomness from crypto.getRandomValues', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      new Uint8Array(array.buffer, array.byteOffset, array.byteLength).fill(0)
      return array
    })
    expect(generateAgentToken()).toBe(`trk_${'A'.repeat(43)}`)
    spy.mockRestore()
  })
})

describe('agent token persistence', () => {
  beforeEach(() => { insert.mockClear(); update.mockClear() })

  it('stores only the hash and returns the plain token once', async () => {
    const { token, record } = await createAgentToken('  GPT del celular ')
    expect(insert).toHaveBeenCalledTimes(1)
    const row = insert.mock.calls[0][0] as Record<string, unknown>
    expect(row).toEqual({ name: 'GPT del celular', token_hash: await hashAgentToken(token) })
    expect(JSON.stringify(row)).not.toContain(token)
    expect(record.token_hash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('rejects an empty name', async () => {
    await expect(createAgentToken('   ')).rejects.toThrow('Poné un nombre')
    expect(insert).not.toHaveBeenCalled()
  })

  it('revokes by setting revoked_at', async () => {
    await revokeAgentToken('t1')
    expect(update).toHaveBeenCalledWith({ revoked_at: expect.any(String) })
    expect(isAgentTokenActive({ revoked_at: null })).toBe(true)
    expect(isAgentTokenActive({ revoked_at: '2026-12-05T00:00:00Z' })).toBe(false)
  })
})
