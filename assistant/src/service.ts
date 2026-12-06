import { readFile } from 'node:fs/promises'
import { Agent, type AgentEvent } from './agent.js'
import type { Message } from './chat-input.js'
import type { Config } from './config.js'
import { Credentials, type Registration } from './credentials.js'
import { AssistantError, invalid, notConnected } from './errors.js'
import { withFileLock } from './files.js'
import { OpenAIOAuth } from './oauth.js'
import { Responses } from './responses.js'
import { localDate, nextReview, StateStore } from './state.js'
import { loadTools } from './tools.js'

const weeklyPrompt = new URL('../assets/WEEKLY_TASK_PROMPT.md', import.meta.url)

export async function createService(config: Config, http: typeof fetch = fetch, now = () => new Date()) {
  const fallback: unknown = JSON.parse(await readFile(new URL('../assets/tracker-openapi.json', import.meta.url), 'utf8'))
  const tools = await loadTools(config.agentUrl, fallback, http)
  const credentials = new Credentials(config.dataDir, config.key)
  const stateStore = new StateStore(config.dataDir)
  const oauth = new OpenAIOAuth(http, () => now().getTime())
  const responses = new Responses(http, () => now().getTime())
  const agent = new Agent(config, responses, tools, http)
  // La revisión semanal corre sin nadie mirando: sin herramientas de borrado, para que
  // un texto malicioso en notas o resultados de herramientas no pueda eliminar registros.
  const reviewTools: typeof tools = new Map([...tools].filter(([name]) => !name.startsWith('delete_')))
  const reviewAgent = new Agent(config, responses, reviewTools, http)

  const token = (registration: Registration) => {
    if (!registration.tokens) throw notConnected()
    return registration.tokens.accessToken
  }

  function selectModel(models: string[], preferred?: string) {
    return models.find((model) => model === preferred) ?? models[0] ?? null
  }

  async function status() {
    const date = now()
    const state = await stateStore.read()
    let registration = await credentials.read()
    let models: string[] = []
    if (registration?.tokens) {
      try {
        registration = await oauth.session(credentials)
        models = await responses.models(token(registration))
      } catch (error) {
        if (error instanceof AssistantError && error.code === 'not_connected') registration = await credentials.read()
        // A transient catalog failure does not remove the saved connection.
      }
    }
    return {
      connected: Boolean(registration?.tokens),
      account: registration?.email ? { email: registration.email } : undefined,
      model: selectModel(models, state.model),
      models,
      daily: { used: state.usage?.day === localDate(date) ? state.usage.used : 0, cap: state.daily_cap },
      weekly_review: {
        next_run: nextReview(date).toISOString(),
        last_run: state.review.last_run,
        last_status: state.review.last_status,
      },
    }
  }

  async function settings(update: { model?: string; daily_cap?: number }) {
    const { model, daily_cap } = update
    if (model !== undefined) {
      const registration = await oauth.session(credentials)
      const models = await responses.models(token(registration))
      if (!models.includes(model)) throw invalid('Elegí un modelo disponible en tu cuenta de ChatGPT.')
    }
    await stateStore.update((state) => {
      if (model !== undefined) state.model = model
      if (daily_cap !== undefined) state.daily_cap = daily_cap
    })
    return status()
  }

  async function run(messages: Message[], emit: (event: AgentEvent) => Promise<void>, signal: AbortSignal, runner: Agent = agent) {
    const registration = await oauth.session(credentials)
    responses.assertAvailable(token(registration))
    const { model: preferred } = await stateStore.read()
    const model = selectModel(await responses.models(token(registration)), preferred)
    if (!model) throw new AssistantError('upstream', 'Tu cuenta no ofrece modelos para el asistente en este momento.')
    const prepared = await runner.prepare(messages, signal)
    signal.throwIfAborted()
    const date = now()
    await stateStore.consume(date)
    return runner.run({
      prepared, model, now: date, signal, emit,
      accessToken: async () => {
        const current = await oauth.session(credentials)
        if (current.clientId !== registration.clientId || current.subject !== registration.subject) throw notConnected()
        return token(current)
      },
    })
  }

  async function review(slot?: string) {
    try {
      return await withFileLock(config.dataDir, 'weekly-review', async () => {
        const state = await stateStore.read()
        if (slot && state.review.scheduled_day === slot) return
        if (slot) await stateStore.update((current) => { current.review.scheduled_day = slot })
        const started = now().toISOString()
        let result: 'ok' | 'error' = 'error'
        try {
          const content = await readFile(weeklyPrompt, 'utf8')
          const response = await run(
            [{ role: 'user', content }],
            async () => undefined,
            AbortSignal.timeout(10 * 60_000),
            reviewAgent,
          )
          if (!response.toolFailed) result = 'ok'
          return response.done
        } finally {
          await stateStore.update((current) => {
            current.review.last_run = started
            current.review.last_status = result
          })
        }
      }, false)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ELOCKED') {
        if (slot) return
        throw new AssistantError('upstream', 'Ya hay una revisión semanal en curso. Esperá a que termine.', 409)
      }
      throw error
    }
  }

  return { status, settings, run, review }
}

export type Service = Awaited<ReturnType<typeof createService>>
