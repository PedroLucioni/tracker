import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth/AuthProvider'
import { SettingsScreen } from './SettingsScreen'
import { createFakeAuthClient, fakeSession } from '../test/fakeAuthClient'
import type { AgentToken } from '../lib/types'

vi.mock('../supabaseClient', () => ({ supabase: {}, supabaseConfigError: null }))
const tokens = vi.hoisted(() => ({
  listAgentTokens: vi.fn(),
  createAgentToken: vi.fn(),
  revokeAgentToken: vi.fn(),
}))
vi.mock('../lib/agentTokens', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/agentTokens')>()), ...tokens }))

const existing: AgentToken = { id: 't1', user_id: 'user-1', created_at: '2026-12-01T12:00:00Z', name: 'GPT viejo', token_hash: 'a'.repeat(64), last_used_at: null, revoked_at: null }

afterEach(cleanup)
beforeEach(() => {
  tokens.listAgentTokens.mockResolvedValue([existing])
  tokens.createAgentToken.mockResolvedValue({ token: 'trk_PLAIN', record: { ...existing, id: 't2', name: 'ChatGPT', token_hash: 'b'.repeat(64) } })
  tokens.revokeAgentToken.mockResolvedValue(undefined)
})

async function renderSettings() {
  const fake = createFakeAuthClient(fakeSession('pedro@example.com'))
  render(<AuthProvider client={fake.client}><SettingsScreen /></AuthProvider>)
  await screen.findByText('GPT viejo')
  return fake
}

describe('SettingsScreen', () => {
  it('shows the account and signs out locally', async () => {
    const fake = await renderSettings()
    expect(screen.getByText('pedro@example.com')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('reveals a new token only until it is dismissed', async () => {
    await renderSettings()
    await userEvent.click(screen.getByRole('button', { name: 'Generar token' }))
    expect(tokens.createAgentToken).toHaveBeenCalledWith('ChatGPT')
    expect(await screen.findByText('trk_PLAIN')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Tokens generados' })).getAllByRole('listitem')).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Ya lo guardé' }))
    expect(screen.queryByText('trk_PLAIN')).not.toBeInTheDocument()
  })

  it('revokes a token after confirming', async () => {
    await renderSettings()
    await userEvent.click(screen.getByRole('button', { name: 'Revocar GPT viejo' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Revocar' }))
    expect(tokens.revokeAgentToken).toHaveBeenCalledWith('t1')
    expect(await screen.findByText('Revocado')).toBeInTheDocument()
  })
})
