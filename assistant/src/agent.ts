import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { prepareMessages, type Message } from './chat-input.js'
import type { Config } from './config.js'
import { AssistantError } from './errors.js'
import { object } from './io.js'
import { namespace, callTool, type ToolEvent, type ToolSummary, type Tools } from './tools.js'
import type { Responses } from './responses.js'
import { timeZone } from './state.js'

const instructionsText = readFile(new URL('../assets/INSTRUCTIONS.md', import.meta.url), 'utf8')
const localTime = new Intl.DateTimeFormat('es-AR', {
  timeZone, dateStyle: 'full', timeStyle: 'long', hour12: false,
})
const callSchema = z.object({
  type: z.literal('function_call'),
  name: z.string(),
  namespace: z.string().nullish(),
  call_id: z.string().min(1),
  arguments: z.string(),
})

export type Done = { message: { role: 'assistant'; content: string }; tools: ToolSummary[] }
export type AgentEvent = { event: 'delta'; data: { text: string } } | { event: 'tool'; data: ToolEvent }

export class Agent {
  constructor(
    private readonly config: Pick<Config, 'ownerId' | 'supabaseOrigin' | 'agentUrl' | 'agentToken'>,
    private readonly responses: Responses,
    private readonly tools: Tools,
    private readonly http: typeof fetch = fetch,
  ) {}

  prepare(messages: Message[], signal: AbortSignal) {
    return prepareMessages(messages, this.config, this.http, signal)
  }

  async run(options: {
    prepared: Awaited<ReturnType<typeof prepareMessages>>
    model: string
    accessToken: () => Promise<string>
    now: Date
    signal: AbortSignal
    emit: (event: AgentEvent) => Promise<void>
  }): Promise<{ done: Done; toolFailed: boolean }> {
    const { prepared, model, signal, emit, now } = options
    const { input, photoPaths } = prepared
    const instructions = `${await instructionsText}\nFecha y hora actual en Buenos Aires: ${localTime.format(now)}.`
    const tools = [{
      type: 'namespace',
      name: namespace,
      description: 'Herramientas para consultar y actualizar los registros de Tracker.',
      tools: [...this.tools.values()].map(({ definition }) => definition),
    }]
    const summaries: ToolSummary[] = []
    const seenCalls = new Set<string>()
    let text = ''
    let toolFailed = false
    for (let round = 0; round <= 8; round++) {
      let output: Record<string, unknown>[] | undefined
      let deltas = ''
      const accessToken = await options.accessToken()
      signal.throwIfAborted()
      for await (const event of this.responses.stream(accessToken, {
        // store:false only returns reusable reasoning when its encrypted content is requested.
        model, instructions, input, tools, store: false, stream: true, include: ['reasoning.encrypted_content'],
      }, signal)) {
        if (event.type === 'response.output_text.delta' || event.type === 'response.refusal.delta') {
          if (typeof event.delta !== 'string') continue
          deltas += event.delta
          await emit({ event: 'delta', data: { text: event.delta } })
        } else if (event.type === 'response.completed') {
          const items = object(event.response).output
          if (Array.isArray(items)) output = items.map(object)
        }
      }
      if (!output) throw new AssistantError('upstream', 'ChatGPT no devolvió una respuesta completa.')
      const completedText = output.flatMap((item) => item.type === 'message' && Array.isArray(item.content) ? item.content : [])
        .map(object).map((part) => part.type === 'refusal' ? part.refusal : part.text)
        .filter((part): part is string => typeof part === 'string').join('')
      if (!deltas && completedText) await emit({ event: 'delta', data: { text: completedText } })
      text += deltas || completedText
      const calls = output.filter(({ type }) => type === 'function_call').map((item) => callSchema.parse(item))
      if (!calls.length) {
        if (!text.trim()) throw new AssistantError('upstream', 'ChatGPT terminó el pedido sin devolver texto.')
        return { done: { message: { role: 'assistant', content: text }, tools: summaries }, toolFailed }
      }

      if (round === 8 || seenCalls.size + calls.length > 40) {
        throw new AssistantError('upstream', 'El pedido alcanzó el límite de consultas a Tracker. Probá dividirlo en partes.')
      }

      // With store:false the next request needs the exact output items in order, including reasoning.
      // A reasoning item without encrypted_content refers to server state that store:false never kept.
      input.push(...output.filter((item) => item.type !== 'reasoning' || typeof item.encrypted_content === 'string'))
      for (const call of calls) {
        if (seenCalls.has(call.call_id)) throw new AssistantError('upstream', 'ChatGPT repitió una operación. Revisá Tracker antes de reintentar.')
        seenCalls.add(call.call_id)
        const result = await callTool({
          agentUrl: this.config.agentUrl,
          token: this.config.agentToken,
          tools: this.tools,
          call, photoPaths, signal,
          emit: (data) => emit({ event: 'tool', data }),
          http: this.http,
        })
        toolFailed ||= result.failed
        summaries.push({ name: result.name, summary: result.summary })
        input.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result.output) })
      }
    }
    throw new Error('Se agotaron las rondas del asistente.')
  }
}
