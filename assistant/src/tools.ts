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

// Qué está haciendo y qué hizo cada herramienta, en palabras de la app. El detalle va después de " · ".
const labels: Record<string, [running: string, done: string]> = {
  get_overview: ['Mirando tu resumen general', 'Revisé tu resumen general'],
  list_goals: ['Revisando tus objetivos', 'Revisé tus objetivos'],
  get_goal_history: ['Buscando el historial del objetivo', 'Revisé el historial del objetivo'],
  get_metrics: ['Calculando tu cumplimiento', 'Calculé tu cumplimiento'],
  get_training_plan: ['Buscando tu plan de entrenamiento', 'Revisé tu plan de entrenamiento'],
  list_workouts: ['Buscando tus entrenamientos', 'Revisé tus entrenamientos'],
  get_meal_plan: ['Buscando tu plan de comidas', 'Revisé tu plan de comidas'],
  list_meals: ['Buscando tus comidas', 'Revisé tus comidas'],
  get_weekly_review: ['Leyendo la revisión semanal', 'Leí la revisión semanal'],
  log_goal: ['Registrando el avance del objetivo', 'Registré el avance del objetivo'],
  create_goal: ['Creando el objetivo', 'Creé el objetivo'],
  log_workout: ['Registrando el entrenamiento', 'Registré el entrenamiento'],
  log_meal: ['Registrando la comida', 'Registré la comida'],
  upsert_training_plan: ['Guardando el plan de entrenamiento', 'Guardé el plan de entrenamiento'],
  upsert_meal_plan: ['Guardando el plan de comidas', 'Guardé el plan de comidas'],
  save_weekly_review: ['Guardando la revisión semanal', 'Guardé la revisión semanal'],
  delete_meal_log: ['Borrando el registro de comida', 'Eliminé el registro de comida'],
  delete_workout: ['Borrando el entrenamiento', 'Eliminé el entrenamiento'],
}

const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** "2026-12-07" → [7, "dic"]. */
function day(value: unknown): [number, string] | undefined {
  const match = typeof value === 'string' ? /^\d{4}-(\d{2})-(\d{2})$/.exec(value) : null
  const month = match ? months[Number(match[1]) - 1] : undefined
  return match && month ? [Number(match[2]), month] : undefined
}

function range(from: unknown, to: unknown) {
  const [start, end] = [day(from), day(to)]
  if (start && end) {
    if (start[0] === end[0] && start[1] === end[1]) return `el ${start[0]} ${start[1]}`
    return start[1] === end[1] ? `del ${start[0]} al ${end[0]} ${end[1]}` : `del ${start.join(' ')} al ${end.join(' ')}`
  }
  if (start) return `desde el ${start.join(' ')}`
  if (end) return `hasta el ${end.join(' ')}`
}

const clip = (value: string, size = 70) => {
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > size ? `${text.slice(0, size - 1)}…` : text
}

function detailFor(name: string, input: Record<string, unknown>) {
  const text = (key: string) => typeof input[key] === 'string' && input[key] ? clip(input[key] as string) : undefined
  const week = day(input.week_start)
  switch (name) {
    case 'list_workouts': case 'list_meals': return range(input.from, input.to)
    case 'get_training_plan': case 'get_meal_plan': case 'get_weekly_review': case 'upsert_training_plan':
    case 'upsert_meal_plan': case 'save_weekly_review':
      return week ? `semana del ${week.join(' ')}` : undefined
    case 'get_goal_history': case 'create_goal': case 'log_goal': return text('title')
    case 'log_meal': {
      const kcal = typeof input.kcal === 'number' ? ` (${Math.round(input.kcal)} kcal)` : ''
      const description = text('description')
      return description ? `${description}${kcal}` : undefined
    }
  }
}

/** Texto de la acción: "Revisé tus comidas · del 1 al 7 dic". */
export function toolLabel(name: string, input: Record<string, unknown>, state: 'running' | 'done') {
  const [running, done] = labels[name] ?? ['Consultando Tracker', 'Consulté Tracker']
  const detail = detailFor(name, input)
  return detail ? `${state === 'running' ? running : done} · ${detail}` : state === 'running' ? running : done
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
  let input: Record<string, unknown> = {}
  try { input = object(JSON.parse(call.arguments)) } catch { /* se valida abajo */ }
  await emit({ ...event, status: 'start', summary: toolLabel(name, input, 'running') })

  const fail = async (summary: string, output: unknown) => {
    await emit({ ...event, status: 'error', summary })
    return { output, summary, name, failed: true }
  }

  if (!operation) return fail('La herramienta no está disponible.', { error: 'unknown_tool' })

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
  const summary = toolLabel(name, input, 'done')
  await emit({ ...event, status: 'done', summary })
  return { output, summary, name, failed: false }
}
