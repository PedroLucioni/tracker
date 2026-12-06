import { readJson, object } from './io.js'

type FunctionTool = {
  type: 'function'
  name: string
  description: string
  parameters: Record<string, unknown>
  strict: false
}

type Operation = {
  method: 'GET' | 'POST' | 'DELETE'
  path: string
  definition: FunctionTool
}

export const namespace = 'tracker'

export function openApiTools(spec: unknown) {
  const operations = new Map<string, Operation>()
  for (const [path, rawPath] of Object.entries(object(object(spec).paths))) {
    if (!/^\/[a-z][a-z0-9_]{0,63}$/.test(path)) continue
    const methods = object(rawPath)
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      const raw = methods[method.toLowerCase()]
      if (!raw) continue
      const operation = object(raw)
      const name = operation.operationId
      if (typeof name !== 'string' || name !== path.slice(1) || operations.has(name)) {
        throw new Error('Operación ambigua en el OpenAPI de Tracker.')
      }
      let parameters: Record<string, unknown> = { type: 'object', properties: {}, additionalProperties: false }
      if (method === 'POST') {
        const media = object(object(object(operation.requestBody).content)['application/json'])
        parameters = object(structuredClone(media.schema))
        const properties = object(parameters.properties ?? {})
        // Actions file references are synthetic values supplied by a different ChatGPT integration.
        delete properties.openaiFileIdRefs
        if (Array.isArray(parameters.required)) {
          parameters.required = parameters.required.filter((field) => field !== 'openaiFileIdRefs')
        }
        parameters.properties = properties
      } else if (Array.isArray(operation.parameters)) {
        const fields = operation.parameters.map(object).filter((field) => field.in === 'query')
        parameters.properties = Object.fromEntries(fields.map((field) => [
          String(field.name),
          { ...object(field.schema), ...(field.description ? { description: field.description } : {}) },
        ]))
        parameters.required = fields.filter((field) => field.required === true).map((field) => field.name)
      }
      const description = typeof operation.description === 'string' ? operation.description : name
      operations.set(name, { method, path, definition: { name, description, parameters, type: 'function', strict: false } })
    }
  }
  if (!operations.size || !operations.has('get_overview') ||
      !Object.hasOwn(object(operations.get('log_meal')?.definition.parameters.properties ?? {}), 'photo_path')) {
    throw new Error('El OpenAPI de Tracker está incompleto o aún no admite fotos desde la app.')
  }
  return operations
}

export async function loadTools(agentUrl: string, fallback: unknown, http: typeof fetch = fetch) {
  try {
    const response = await http(`${agentUrl}/openapi.json`, { redirect: 'error', signal: AbortSignal.timeout(5_000) })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error('No se pudo cargar OpenAPI.')
    }
    return openApiTools(await readJson(response, 1_000_000))
  } catch {
    console.warn('El asistente usa la copia local del OpenAPI de Tracker.')
    return openApiTools(fallback)
  }
}

export type ToolCall = { type: 'function_call'; name: string; namespace?: string | null; call_id: string; arguments: string }
export type ToolSummary = { name: string; summary: string }
export type ToolEvent = ToolSummary & { id: string; status: 'start' | 'done' | 'error' }
export type Tools = ReturnType<typeof openApiTools>

const savedSummaries: Record<string, string> = {
  log_goal: 'Registré el avance del objetivo.',
  log_workout: 'Registré la sesión de entrenamiento.',
  upsert_training_plan: 'Guardé el plan de entrenamiento.',
  upsert_meal_plan: 'Guardé el plan de comidas.',
  save_weekly_review: 'Guardé la revisión semanal.',
  create_goal: 'Creé el objetivo.',
  delete_meal_log: 'Eliminé el registro de comida.',
  delete_workout: 'Eliminé la sesión de entrenamiento.',
}

function summaryFor(operation: Operation, input: Record<string, unknown>) {
  const name = operation.definition.name
  if (name === 'log_meal' && typeof input.description === 'string') {
    const kcal = typeof input.kcal === 'number' ? ` (${input.kcal} kcal)` : ''
    return `Registré: ${input.description.replace(/\s+/g, ' ').slice(0, 85)}${kcal}`
  }
  return (Object.hasOwn(savedSummaries, name) ? savedSummaries[name] : undefined) ?? 'Consulté los datos de Tracker.'
}

export async function callTool(options: {
  agentUrl: string
  token: string
  tools: Tools
  call: ToolCall
  photoPaths: Set<string>
  emit: (event: ToolEvent) => Promise<void>
  signal: AbortSignal
  http: typeof fetch
}) {
  const { call, emit, signal } = options
  const operation = (!call.namespace || call.namespace === namespace) ? options.tools.get(call.name) : undefined
  const name = operation?.definition.name ?? 'tracker'
  const event = { id: call.call_id, name }
  await emit({ ...event, status: 'start', summary: 'Consultando Tracker.' })

  const fail = async (summary: string, output: unknown) => {
    await emit({ ...event, status: 'error', summary })
    return { output, summary, name, failed: true }
  }

  if (!operation) return fail('La herramienta no está disponible.', { error: 'unknown_tool' })

  let input: Record<string, unknown>
  try {
    input = object(JSON.parse(call.arguments))
    const properties = object(operation.definition.parameters.properties ?? {})
    if (Object.keys(input).some((key) => !Object.hasOwn(properties, key))) throw new Error('Campo desconocido.')
  } catch {
    return fail('Tracker recibió datos inválidos.', { error: 'invalid_input', message: 'Revisá los parámetros de la herramienta.' })
  }
  if (name === 'log_meal' && input.photo_path !== undefined &&
      (typeof input.photo_path !== 'string' || !options.photoPaths.has(input.photo_path))) {
    return fail('La foto no está disponible para este registro.', {
      error: 'invalid_photo_path', message: 'Usá la ruta exacta de una foto adjunta disponible y sin usar.',
    })
  }

  signal.throwIfAborted()
  const url = new URL(`${options.agentUrl}${operation.path}`)
  const headers = new Headers({ Authorization: `Bearer ${options.token}` })
  let body: string | undefined
  if (operation.method === 'POST') {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(input)
  } else {
    for (const [key, value] of Object.entries(input)) {
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        return fail('Tracker recibió un filtro inválido.', { error: 'invalid_input', message: 'Revisá los filtros.' })
      }
      url.searchParams.set(key, String(value))
    }
  }

  let response: Response
  let output: unknown
  try {
    response = await options.http(url, {
      method: operation.method, headers, body, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    })
    output = await readJson(response)
  } catch {
    signal.throwIfAborted()
    return fail('Tracker no confirmó la operación.', {
      error: 'tracker_unavailable',
      message: 'Si era una escritura, consultá el historial antes de reintentar.',
    })
  }
  if (!response.ok) return fail('Tracker rechazó la operación.', output)
  if (name === 'log_meal' && typeof input.photo_path === 'string') options.photoPaths.delete(input.photo_path)
  const summary = summaryFor(operation, input)
  await emit({ ...event, status: 'done', summary })
  return { output, summary, name, failed: false }
}
