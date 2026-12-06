import { z } from 'zod'
import { AgentError } from './errors.ts'
import { toolNames, tools } from './tools.ts'

function schemaFor(schema: z.ZodObject) {
  const { $schema: _meta, ...result } = z.toJSONSchema(schema, { io: 'input' })
  // Only the Actions schema uses synthetic file IDs; the POST receives reference objects.
  if (result.properties?.openaiFileIdRefs) {
    result.properties.openaiFileIdRefs = {
      type: 'array',
      minItems: 1,
      maxItems: 1,
      items: { type: 'string' },
      description: 'Adjuntá una foto JPEG de la comida, de hasta 10 MB.',
    }
  }
  return result
}

export function queryInput(schema: z.ZodObject, params: URLSearchParams) {
  const fields = schemaFor(schema).properties ?? {}
  const input: Record<string, unknown> = Object.create(null)
  for (const [key, value] of params) {
    if (Object.hasOwn(input, key)) throw new AgentError(400, 'invalid_input', 'Repetiste un parámetro.')
    const field = Object.hasOwn(fields, key) ? fields[key] : undefined
    const type = typeof field === 'object' ? field.type : undefined
    if ((type === 'integer' || type === 'number') && /^\d+$/.test(value)) input[key] = Number(value)
    else if (type === 'boolean' && (value === 'true' || value === 'false')) input[key] = value === 'true'
    else input[key] = value
  }
  return input
}

export function openApi(baseUrl: string) {
  const paths = Object.fromEntries(toolNames.map((name) => {
    const tool = tools[name]
    const schema = schemaFor(tool.schema)
    const input = tool.method === 'POST'
      ? { requestBody: { required: true, content: { 'application/json': { schema } } } }
      : {
        parameters: Object.entries(schema.properties ?? {}).map(([name, property]) => {
          const { description, ...schemaProperty } = typeof property === 'object' ? property : {}
          return {
            name,
            in: 'query',
            required: schema.required?.includes(name) ?? false,
            description,
            schema: schemaProperty,
          }
        }),
      }
    const operation = {
      operationId: name,
      summary: tool.description,
      description: tool.description,
      'x-openai-isConsequential': tool.method !== 'GET',
      ...input,
      responses: {
        '200': {
          description: 'Resultado de Tracker.',
          content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } },
        },
        default: {
          description: 'Error de Tracker.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['error', 'message'],
                properties: { error: { type: 'string' }, message: { type: 'string' } },
              },
            },
          },
        },
      },
    }
    return [`/${name}`, { [tool.method.toLowerCase()]: operation }]
  }))
  return {
    openapi: '3.1.0',
    info: {
      title: 'Tracker',
      description: 'Consulta y registra objetivos, entrenamiento y comidas.',
      version: '1.0.0',
    },
    servers: [{ url: baseUrl }],
    components: { securitySchemes: { personalToken: { type: 'http', scheme: 'bearer' } } },
    security: [{ personalToken: [] }],
    paths,
  }
}
