import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AssistantScreen } from './AssistantScreen'
import type { AssistantStatus, ChatStreamEvent } from '../lib/assistant'
import { AssistantError } from '../lib/assistant'
import type { ChatMessage } from '../lib/types'

vi.mock('../supabaseClient', () => ({ supabase: {}, supabaseConfigError: null }))

const mocks = vi.hoisted(() => ({
  isAssistantConfigured: vi.fn(() => true),
  getStatus: vi.fn(),
  loadHistory: vi.fn(),
  saveMessage: vi.fn(),
  streamChat: vi.fn(),
  signChatPhotos: vi.fn(),
  uploadChatPhoto: vi.fn(),
  getMealPhotoUrls: vi.fn(),
  removeMealPhotos: vi.fn(),
  startChatGPTConnect: vi.fn(),
  finishChatGPTConnect: vi.fn(),
}))
vi.mock('../lib/assistant', async (original) => ({
  ...(await original<typeof import('../lib/assistant')>()),
  isAssistantConfigured: mocks.isAssistantConfigured, getStatus: mocks.getStatus, loadHistory: mocks.loadHistory, saveMessage: mocks.saveMessage,
  streamChat: mocks.streamChat, signChatPhotos: mocks.signChatPhotos, uploadChatPhoto: mocks.uploadChatPhoto,
  startChatGPTConnect: mocks.startChatGPTConnect, finishChatGPTConnect: mocks.finishChatGPTConnect,
}))
vi.mock('../lib/meals', async (original) => ({ ...(await original<typeof import('../lib/meals')>()), getMealPhotoUrls: mocks.getMealPhotoUrls, removeMealPhotos: mocks.removeMealPhotos }))

const okStatus: AssistantStatus = { connected: true, account: { email: 'pedro@example.com', plan: 'plus' }, model: 'gpt-5', models: ['gpt-5'], quota: null, weekly_review: { next_run: '2026-12-07T11:00:00Z' } }

function row(partial: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'role' | 'content'>): ChatMessage {
  return { user_id: 'user-1', created_at: '2026-12-06T10:00:00Z', images: [], tools: [], ...partial }
}

/** Stream controlado a mano: cada `push` entrega un evento y `finish` cierra. */
function controlledStream() {
  const queue: ChatStreamEvent[] = []
  let wake: (() => void) | null = null
  let ended = false
  let failure: unknown = null
  const notify = () => { wake?.(); wake = null }
  return {
    push(event: ChatStreamEvent) { queue.push(event); notify() },
    fail(error: unknown) { failure = error; notify() },
    finish() { ended = true; notify() },
    iterator(signal?: AbortSignal) {
      return (async function* () {
        for (;;) {
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
          if (queue.length) { yield queue.shift()!; continue }
          if (failure) throw failure
          if (ended) return
          await new Promise<void>((resolve) => { wake = resolve; signal?.addEventListener('abort', () => resolve(), { once: true }) })
        }
      })()
    },
  }
}

const done = (content: string, tools: { name: string; summary: string }[] = []): ChatStreamEvent => ({ type: 'done', message: { role: 'assistant', content }, tools })

beforeEach(() => {
  mocks.isAssistantConfigured.mockReturnValue(true)
  mocks.getStatus.mockResolvedValue(okStatus)
  mocks.loadHistory.mockResolvedValue([])
  let counter = 0
  mocks.saveMessage.mockImplementation(async (message: { role: string; content: string }) => ({ id: `saved-${counter++}`, user_id: 'user-1', created_at: 'x', images: [], tools: [], ...message }))
  mocks.signChatPhotos.mockImplementation(async (paths: string[]) => paths.map((path) => ({ url: `https://signed/${path}`, photo_path: path })))
  mocks.getMealPhotoUrls.mockResolvedValue({})
  mocks.removeMealPhotos.mockResolvedValue(undefined)
  URL.createObjectURL = vi.fn(() => 'blob:thumb')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

async function renderChat() {
  render(<AssistantScreen />)
  await screen.findByLabelText('Mensaje')
  await waitFor(() => expect(mocks.getStatus).toHaveBeenCalled())
}

describe('AssistantScreen states', () => {
  it('explains when the assistant is not configured in this deploy', () => {
    mocks.isAssistantConfigured.mockReturnValue(false)
    render(<AssistantScreen />)
    expect(screen.getByRole('heading', { name: 'El asistente no está configurado en este deploy' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Mensaje')).not.toBeInTheDocument()
    expect(mocks.getStatus).not.toHaveBeenCalled()
  })

  it('shows the suggestions on an empty chat and sends one on click', async () => {
    const stream = controlledStream()
    mocks.streamChat.mockImplementation(({ signal }) => stream.iterator(signal))
    await renderChat()
    for (const text of ['¿Cómo vengo esta semana?', 'Registrá lo que comí', 'Armame el plan de la semana que viene']) expect(screen.getByRole('button', { name: text })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '¿Cómo vengo esta semana?' }))
    expect(await screen.findByText('¿Cómo vengo esta semana?')).toBeInTheDocument()
    await waitFor(() => expect(mocks.streamChat).toHaveBeenCalled())
    expect(mocks.streamChat.mock.calls[0][0].messages).toEqual([{ role: 'user', content: '¿Cómo vengo esta semana?' }])
    stream.push(done('Venís bien.'))
    stream.finish()
    expect(await screen.findByText('Venís bien.')).toBeInTheDocument()
  })

  it('connects ChatGPT from the chat by pasting the redirect address, and unlocks the input', async () => {
    mocks.getStatus.mockResolvedValue({ ...okStatus, connected: false })
    mocks.startChatGPTConnect.mockResolvedValue({ url: 'https://auth.openai.com/api/accounts/authorize?state=s' })
    render(<AssistantScreen />)
    const user = userEvent.setup()
    expect(await screen.findByText('El asistente no está conectado a ChatGPT')).toBeInTheDocument()
    expect(screen.getByLabelText('Mensaje')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Adjuntar foto' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Conectar ChatGPT' }))
    expect(await screen.findByRole('link', { name: 'Abrir ChatGPT' })).toHaveAttribute('href', 'https://auth.openai.com/api/accounts/authorize?state=s')
    expect(screen.getByText(/no puede abrir 127.0.0.1/)).toBeInTheDocument()

    mocks.finishChatGPTConnect.mockRejectedValueOnce(new AssistantError('bad_request', 'El retorno no corresponde a este intento de conexión.'))
    await user.type(screen.getByLabelText(/Dirección del navegador/), 'http://127.0.0.1:1455/auth/callback?code=c&state=x')
    await user.click(screen.getByRole('button', { name: 'Terminar conexión' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('no corresponde')

    mocks.finishChatGPTConnect.mockResolvedValueOnce(okStatus)
    mocks.getStatus.mockResolvedValue(okStatus)
    await user.click(screen.getByRole('button', { name: 'Terminar conexión' }))
    await waitFor(() => expect(screen.getByLabelText('Mensaje')).toBeEnabled())
    expect(mocks.finishChatGPTConnect).toHaveBeenLastCalledWith('http://127.0.0.1:1455/auth/callback?code=c&state=x')
    expect(screen.queryByText('El asistente no está conectado a ChatGPT')).not.toBeInTheDocument()
  })

  it('blocks sending while the ChatGPT usage is exhausted and says when it renews', async () => {
    mocks.getStatus.mockResolvedValue({ ...okStatus, quota: { message: 'Sin uso', retry_at: '2026-12-07T18:30:00Z' } })
    render(<AssistantScreen />)
    expect(await screen.findByText('Se terminó el uso de ChatGPT por ahora')).toBeInTheDocument()
    expect(screen.getByText(/Se renueva el lunes a las 15:30/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'chatgpt.com' })).toHaveAttribute('href', 'https://chatgpt.com/settings/usage')
    expect(screen.getByLabelText('Mensaje')).toBeDisabled()
    expect(screen.queryByText(/tope/i)).not.toBeInTheDocument()
  })

  it('keeps the chat usable when the status call fails and offers a retry', async () => {
    mocks.getStatus.mockRejectedValueOnce(new AssistantError('network', 'No se pudo conectar con el asistente. Revisá tu conexión.'))
    render(<AssistantScreen />)
    expect(await screen.findByText('No pude consultar el estado del asistente')).toBeInTheDocument()
    expect(screen.getByLabelText('Mensaje')).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(screen.queryByText('No pude consultar el estado del asistente')).not.toBeInTheDocument())
  })

  it('renders history with markdown, tool chips and signed-URL thumbnails', async () => {
    mocks.loadHistory.mockResolvedValue([
      row({ id: 'a', role: 'user', content: 'Almorcé esto', images: [{ photo_path: 'user-1/a.jpg' }] }),
      row({ id: 'b', role: 'assistant', content: 'Listo, **780 kcal**.\n- milanesa\n- ensalada', tools: [{ name: 'log_meal', summary: 'Registré: milanesa con ensalada (780 kcal)' }] }),
    ])
    mocks.getMealPhotoUrls.mockResolvedValue({ 'user-1/a.jpg': 'https://signed/a.jpg' })
    render(<AssistantScreen />)
    // Historial viejo ("Registré: …") y nuevo ("título · detalle") se muestran igual: título del paso + detalle.
    expect(await screen.findByText('milanesa con ensalada (780 kcal)')).toBeInTheDocument()
    expect(screen.getAllByText('Registré la comida').length).toBeGreaterThan(0)
    expect(screen.getByText('780 kcal').tagName).toBe('STRONG')
    expect(screen.getAllByRole('listitem').some((item) => item.textContent === 'milanesa')).toBe(true)
    expect(await screen.findByRole('img', { name: 'Foto adjunta' })).toHaveAttribute('src', 'https://signed/a.jpg')
    expect(mocks.getMealPhotoUrls).toHaveBeenCalledWith(['user-1/a.jpg'])
    expect(screen.queryByText('¿En qué te ayudo?')).not.toBeInTheDocument()
  })

  it('offers a retry when the history fails to load', async () => {
    mocks.loadHistory.mockRejectedValueOnce(new Error('relation "chat_messages" does not exist'))
    render(<AssistantScreen />)
    expect(await screen.findByText('No se pudo cargar el historial')).toBeInTheDocument()
    mocks.loadHistory.mockResolvedValueOnce([row({ id: 'a', role: 'user', content: 'Hola de nuevo' })])
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Hola de nuevo')).toBeInTheDocument()
  })
})

describe('AssistantScreen sending', () => {
  it('saves the user message first, streams deltas and tool chips, then saves the assistant message with its tools', async () => {
    const stream = controlledStream()
    mocks.streamChat.mockImplementation(({ signal }) => stream.iterator(signal))
    mocks.loadHistory.mockResolvedValue([row({ id: 'h1', role: 'user', content: 'Antes' }), row({ id: 'h2', role: 'assistant', content: 'Respuesta previa' })])
    await renderChat()
    await screen.findByText('Respuesta previa')

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Mensaje'), 'Comí milanesa con ensalada{Enter}')

    expect(screen.getByLabelText('Mensaje')).toHaveValue('')
    expect(await screen.findByText('Comí milanesa con ensalada')).toBeInTheDocument()
    await waitFor(() => expect(mocks.streamChat).toHaveBeenCalledTimes(1))
    // Primero se guarda el mensaje del usuario, recién después se llama al servicio.
    expect(mocks.saveMessage.mock.invocationCallOrder[0]).toBeLessThan(mocks.streamChat.mock.invocationCallOrder[0])
    expect(mocks.saveMessage).toHaveBeenCalledWith({ role: 'user', content: 'Comí milanesa con ensalada', images: [] })
    expect(mocks.streamChat.mock.calls[0][0].messages.map((message: { content: string }) => message.content)).toEqual(['Antes', 'Respuesta previa', 'Comí milanesa con ensalada'])

    // Escribiendo + botón Detener mientras dura el turno.
    expect(screen.getByText('Pensando…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Detener' })).toBeInTheDocument()

    stream.push({ type: 'tool', id: 't1', name: 'log_meal', status: 'start', summary: 'Registrando la comida · milanesa con ensalada (780 kcal)' })
    expect(await screen.findByText('Registrando la comida…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Registrando la comida/ })).toHaveAttribute('aria-expanded', 'true')
    stream.push({ type: 'tool', id: 't1', name: 'log_meal', status: 'done', summary: 'Registré la comida · milanesa con ensalada (780 kcal)' })
    expect((await screen.findAllByText('Registré la comida')).length).toBeGreaterThan(0)
    stream.push({ type: 'delta', text: 'Anotado, ' })
    stream.push({ type: 'delta', text: '**780 kcal**.' })
    expect((await screen.findByText('780 kcal')).tagName).toBe('STRONG')
    stream.push(done('Anotado, **780 kcal**.', [{ name: 'log_meal', summary: 'Registré la comida · milanesa con ensalada (780 kcal)' }]))
    stream.finish()

    await waitFor(() => expect(mocks.saveMessage).toHaveBeenCalledTimes(2))
    expect(mocks.saveMessage).toHaveBeenLastCalledWith({ role: 'assistant', content: 'Anotado, **780 kcal**.', tools: [{ name: 'log_meal', summary: 'Registré la comida · milanesa con ensalada (780 kcal)' }] })
    expect(await screen.findByRole('button', { name: 'Enviar' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Detener' })).not.toBeInTheDocument()
    expect(mocks.getStatus.mock.calls.length).toBeGreaterThanOrEqual(2) // refresca el uso diario
  })

  it('Shift+Enter inserts a new line instead of sending', async () => {
    await renderChat()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Mensaje'), 'línea 1{Shift>}{Enter}{/Shift}línea 2')
    expect(screen.getByLabelText('Mensaje')).toHaveValue('línea 1\nlínea 2')
    expect(mocks.streamChat).not.toHaveBeenCalled()
  })

  it('stops the answer, keeps the partial text and saves it', async () => {
    const stream = controlledStream()
    mocks.streamChat.mockImplementation(({ signal }) => stream.iterator(signal))
    await renderChat()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Mensaje'), 'Contame algo largo{Enter}')
    stream.push({ type: 'delta', text: 'Había una vez' })
    expect(await screen.findByText('Había una vez')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Detener' }))
    expect(await screen.findByText('Detenido')).toBeInTheDocument()
    expect(screen.getByText('Había una vez')).toBeInTheDocument()
    await waitFor(() => expect(mocks.saveMessage).toHaveBeenLastCalledWith({ role: 'assistant', content: 'Había una vez', tools: [] }))
    expect(screen.getByLabelText('Mensaje')).toBeEnabled()
  })

  it('blocks the chat on a plan-quota error and, once usage is back, retries without duplicating the user message', async () => {
    mocks.streamChat.mockImplementationOnce(() => (async function* () { throw new AssistantError('plan_quota', 'Se agotó la cuota de tu plan de ChatGPT.') })())
    await renderChat()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Mensaje'), 'Hola{Enter}')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Sin uso de ChatGPT disponible')
    expect(alert).toHaveTextContent('Se agotó la cuota de tu plan de ChatGPT.')
    expect(await screen.findByText('Se terminó el uso de ChatGPT por ahora')).toBeInTheDocument()
    expect(screen.getByText(/Probá de nuevo más tarde/)).toBeInTheDocument()
    expect(screen.getByLabelText('Mensaje')).toBeDisabled()
    expect(within(alert).queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
    expect(mocks.saveMessage).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Volver a chequear' }))
    await waitFor(() => expect(screen.getByLabelText('Mensaje')).toBeEnabled())
    const stream = controlledStream()
    mocks.streamChat.mockImplementationOnce(({ signal }) => stream.iterator(signal))
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Reintentar' }))
    stream.push(done('Ahora sí.'))
    stream.finish()
    expect(await screen.findByText('Ahora sí.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mocks.saveMessage.mock.calls.filter(([message]) => message.role === 'user')).toHaveLength(1)
    expect(mocks.streamChat.mock.calls[1][0].messages).toEqual([{ role: 'user', content: 'Hola' }])
  })

  it('shows a network error and blocks the input when the server reports not_connected', async () => {
    mocks.streamChat.mockImplementationOnce(() => (async function* () { throw new AssistantError('network', 'No se pudo conectar con el asistente. Revisá tu conexión.') })())
    await renderChat()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Mensaje'), 'Hola{Enter}')
    expect(await screen.findByText('Sin conexión con el asistente')).toBeInTheDocument()

    mocks.streamChat.mockImplementationOnce(() => (async function* () { throw new AssistantError('not_connected', 'Falta conectar ChatGPT.') })())
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('El asistente no está conectado a ChatGPT')).toBeInTheDocument()
    expect(screen.getByLabelText('Mensaje')).toBeDisabled()
  })

  it('does not call the service when the user message cannot be saved, and retries the save', async () => {
    mocks.saveMessage.mockRejectedValueOnce(new Error('boom'))
    await renderChat()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Mensaje'), 'Hola{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo guardar tu mensaje: boom')
    expect(mocks.streamChat).not.toHaveBeenCalled()

    const stream = controlledStream()
    mocks.streamChat.mockImplementationOnce(({ signal }) => stream.iterator(signal))
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    stream.push(done('Hola!'))
    stream.finish()
    expect(await screen.findByText('Hola!')).toBeInTheDocument()
    expect(mocks.saveMessage.mock.calls.filter(([message]) => message.role === 'user')).toHaveLength(2)
  })
})

describe('AssistantScreen photos', () => {
  it('uploads the photo, shows a thumbnail, signs it and sends {url, photo_path}', async () => {
    const stream = controlledStream()
    mocks.streamChat.mockImplementation(({ signal }) => stream.iterator(signal))
    mocks.uploadChatPhoto.mockResolvedValue({ photo_path: 'user-1/p1.jpg', blob: new Blob(['jpg'], { type: 'image/jpeg' }) })
    await renderChat()
    const user = userEvent.setup()

    const input = screen.getByLabelText('Elegir foto') as HTMLInputElement
    expect(input).toHaveAttribute('accept', 'image/*')
    const file = new File(['raw'], 'plato.png', { type: 'image/png' })
    await user.upload(input, file)
    expect(mocks.uploadChatPhoto).toHaveBeenCalledWith(file)
    const preview = await within(screen.getByRole('list', { name: 'Fotos para enviar' })).findByRole('img', { name: 'Foto adjunta' })
    expect(preview).toHaveAttribute('src', 'blob:thumb')

    // Solo con la foto ya se puede enviar.
    await user.click(screen.getByRole('button', { name: 'Enviar' }))
    await waitFor(() => expect(mocks.streamChat).toHaveBeenCalled())
    expect(mocks.saveMessage).toHaveBeenCalledWith({ role: 'user', content: '', images: [{ photo_path: 'user-1/p1.jpg' }] })
    expect(mocks.signChatPhotos).toHaveBeenCalledWith(['user-1/p1.jpg'])
    expect(mocks.streamChat.mock.calls[0][0].messages).toEqual([{ role: 'user', content: 'Mirá esta foto.', images: [{ url: 'https://signed/user-1/p1.jpg', photo_path: 'user-1/p1.jpg' }] }])
    expect(screen.queryByRole('list', { name: 'Fotos para enviar' })).not.toBeInTheDocument()
    expect(await screen.findByRole('list', { name: 'Fotos adjuntas' })).toBeInTheDocument()
    stream.push(done('Linda foto.'))
    stream.finish()
    await screen.findByText('Linda foto.')
  })

  it('reports upload failures and removes the photo from the tray', async () => {
    mocks.uploadChatPhoto.mockRejectedValue(new Error('El archivo tiene que ser una imagen.'))
    await renderChat()
    const user = userEvent.setup()
    await user.upload(screen.getByLabelText('Elegir foto'), new File(['x'], 'x.png', { type: 'image/png' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('El archivo tiene que ser una imagen.')
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Quitar foto' }))
    expect(screen.queryByRole('list', { name: 'Fotos para enviar' })).not.toBeInTheDocument()
  })

  it('deletes an uploaded photo from storage when it is removed before sending', async () => {
    mocks.uploadChatPhoto.mockResolvedValue({ photo_path: 'user-1/p2.jpg', blob: new Blob(['jpg']) })
    await renderChat()
    const user = userEvent.setup()
    await user.upload(screen.getByLabelText('Elegir foto'), new File(['x'], 'x.png', { type: 'image/png' }))
    await user.click(await screen.findByRole('button', { name: 'Quitar foto' }))
    expect(mocks.removeMealPhotos).toHaveBeenCalledWith(['user-1/p2.jpg'])
  })
})
