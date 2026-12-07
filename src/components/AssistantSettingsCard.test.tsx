import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AssistantSettingsCard } from './AssistantSettingsCard'
import { AssistantError, type AssistantStatus } from '../lib/assistant'

vi.mock('../supabaseClient', () => ({ supabase: {}, supabaseConfigError: null }))
const mocks = vi.hoisted(() => ({
  isAssistantConfigured: vi.fn(() => true),
  getStatus: vi.fn(),
  updateSettings: vi.fn(),
  runReview: vi.fn(),
  clearHistory: vi.fn(),
  startChatGPTConnect: vi.fn(),
  finishChatGPTConnect: vi.fn(),
}))
vi.mock('../lib/assistant', async (original) => ({ ...(await original<typeof import('../lib/assistant')>()), ...mocks }))

const status: AssistantStatus = {
  connected: true, account: { email: 'pedro@example.com', plan: 'plus' }, model: 'gpt-5', models: ['gpt-5', 'gpt-5-mini'],
  quota: null, weekly_review: { next_run: '2026-12-07T11:00:00Z', last_run: '2026-11-30T11:00:00Z', last_status: 'ok' },
}

beforeEach(() => {
  mocks.isAssistantConfigured.mockReturnValue(true)
  mocks.getStatus.mockResolvedValue(status)
  mocks.updateSettings.mockImplementation(async (settings) => ({ ...status, ...(settings.model ? { model: settings.model } : {}) }))
  mocks.runReview.mockResolvedValue({ message: { role: 'assistant', content: 'ok' }, tools: [{ name: 'create_plan', summary: 'Armé el plan' }] })
  mocks.clearHistory.mockResolvedValue(undefined)
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('AssistantSettingsCard', () => {
  it('shows connection, account, usage and the weekly review schedule', async () => {
    render(<AssistantSettingsCard />)
    expect(await screen.findByText('Conectado a ChatGPT')).toBeInTheDocument()
    expect(screen.getByText('pedro@example.com (plus)')).toBeInTheDocument()
    expect(screen.getByText('Disponible')).toBeInTheDocument()
    expect(screen.getByText(/Próxima:/)).toBeInTheDocument()
    expect(screen.getByText(/Última:/)).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /^Modelo/ })).toHaveValue('gpt-5')
  })

  it('offers to connect ChatGPT when it is not connected and shows the account afterwards', async () => {
    mocks.getStatus.mockResolvedValue({ ...status, connected: false, account: undefined })
    mocks.startChatGPTConnect.mockResolvedValue({ url: 'https://auth.openai.com/api/accounts/authorize?state=s' })
    mocks.finishChatGPTConnect.mockResolvedValue(status)
    render(<AssistantSettingsCard />)
    const user = userEvent.setup()
    expect(await screen.findByText('No conectado')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Correr revisión ahora/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Conectar ChatGPT' }))
    await user.type(await screen.findByLabelText(/Dirección del navegador/), 'http://127.0.0.1:1455/auth/callback?code=c')
    await user.click(screen.getByRole('button', { name: 'Terminar conexión' }))
    expect(await screen.findByText('ChatGPT conectado')).toBeInTheDocument()
    expect(screen.getByText('Conectado a ChatGPT')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Conectar ChatGPT' })).not.toBeInTheDocument()
  })

  it('says so when the assistant is not configured, but still lets the history be cleared', async () => {
    mocks.isAssistantConfigured.mockReturnValue(false)
    render(<AssistantSettingsCard />)
    expect(screen.getByText(/El asistente no está configurado en este deploy/)).toBeInTheDocument()
    expect(mocks.getStatus).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Borrar historial del chat/ })).toBeInTheDocument()
  })

  it('changes the model through PUT /v1/settings and has no daily cap', async () => {
    render(<AssistantSettingsCard />)
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByRole('combobox', { name: /^Modelo/ }), 'gpt-5-mini')
    await waitFor(() => expect(mocks.updateSettings).toHaveBeenCalledWith({ model: 'gpt-5-mini' }))
    expect(screen.getByRole('combobox', { name: /^Modelo/ })).toHaveValue('gpt-5-mini')
    expect(await screen.findByText('Modelo actualizado')).toBeInTheDocument()
    expect(screen.queryByText(/Tope diario/)).not.toBeInTheDocument()
    expect(screen.getByText('Disponible')).toBeInTheDocument()
  })

  it('shows when the ChatGPT usage is exhausted', async () => {
    mocks.getStatus.mockResolvedValue({ ...status, quota: { message: 'Sin uso', retry_at: '2026-12-07T18:30:00Z' } })
    render(<AssistantSettingsCard />)
    expect(await screen.findByText(/^Agotado hasta/)).toBeInTheDocument()
  })

  it('runs the weekly review now and reports failures', async () => {
    render(<AssistantSettingsCard />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Correr revisión ahora/ }))
    expect(await screen.findByText(/Revisión lista: Armé el plan/)).toBeInTheDocument()
    expect(mocks.runReview).toHaveBeenCalledTimes(1)

    mocks.runReview.mockRejectedValueOnce(new AssistantError('plan_quota', 'Se agotó la cuota del plan.'))
    await user.click(screen.getByRole('button', { name: /Correr revisión ahora/ }))
    expect(await screen.findByText('Se agotó la cuota del plan.')).toBeInTheDocument()
  })

  it('clears the chat history only after confirming', async () => {
    render(<AssistantSettingsCard />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Borrar historial del chat/ }))
    const dialog = screen.getByRole('alertdialog')
    expect(mocks.clearHistory).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expect(mocks.clearHistory).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: /Borrar historial del chat/ }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Borrar historial' }))
    await waitFor(() => expect(mocks.clearHistory).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('Historial del chat borrado')).toBeInTheDocument()
  })

  it('offers a retry when the status cannot be loaded', async () => {
    mocks.getStatus.mockRejectedValueOnce(new AssistantError('network', 'No se pudo conectar con el asistente. Revisá tu conexión.'))
    render(<AssistantSettingsCard />)
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con el asistente')
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Conectado a ChatGPT')).toBeInTheDocument()
  })
})
