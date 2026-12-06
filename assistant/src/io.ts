export async function readBytes(response: Response, maxBytes: number) {
  if (!response.body) throw new Error('Respuesta vacía.')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    if (Number(response.headers.get('content-length')) > maxBytes) throw new Error('Límite de descarga.')
    while (true) {
      const { done, value } = await reader.read()
      if (done) return Buffer.concat(chunks, size)
      size += value.length
      if (size > maxBytes) throw new Error('Límite de descarga.')
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

export async function readJson(response: Response, maxBytes = 256_000): Promise<unknown> {
  return JSON.parse((await readBytes(response, maxBytes)).toString('utf8'))
}

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Se esperaba un objeto JSON.')
  return value as Record<string, unknown>
}
