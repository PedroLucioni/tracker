import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import type { Context } from './data.ts'
import { AgentError, reportedError } from './errors.ts'
import { toolNames, tools } from './tools.ts'

export async function handleMcp(ctx: Context, request: Request, parsedBody: unknown) {
  const server = new McpServer({ name: 'Tracker', version: '1.0.0' })
  for (const name of toolNames) {
    const tool = tools[name]
    // Only GPT Actions supplies authenticated temporary image references.
    const inputSchema = name === 'log_meal'
      ? tools.log_meal.schema.omit({ openaiFileIdRefs: true })
      : tool.schema
    // The registry enforces cross-field checks after the SDK validates the advertised shape.
    server.registerTool(name, {
      description: name === 'log_meal' ? 'Registra una comida y sus macros estimados.' : tool.description,
      inputSchema: z.strictObject(inputSchema.shape),
      annotations: {
        readOnlyHint: tool.method === 'GET',
        destructiveHint: tool.destructive ?? false,
        idempotentHint: tool.method === 'GET' || tool.idempotent === true,
        openWorldHint: false,
      },
      _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['openid'] }] },
    }, async (input: unknown) => {
      try {
        const text = JSON.stringify(await tool.execute(ctx, input))
        if (new TextEncoder().encode(text).byteLength > 100_000) {
          throw new AgentError(413, 'response_too_large', 'Elegí un límite o un rango menor.')
        }
        return { content: [{ type: 'text' as const, text }] }
      } catch (error) {
        const failure = reportedError(error)
        return { isError: true, content: [{ type: 'text' as const, text: failure.message }] }
      }
    })
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
  try {
    await server.connect(transport)
    return await transport.handleRequest(request, { parsedBody })
  } finally {
    await server.close()
  }
}
