import { AgentError } from './errors.ts'

const maxPhotoBytes = 10 * 1024 * 1024
const photoHosts = new Set(['files.oaiusercontent.com'])

export async function readBytes(stream: ReadableStream<Uint8Array> | null, limit: number) {
  if (!stream) return new Uint8Array()
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        throw new AgentError(413, 'payload_too_large', 'El archivo o pedido supera el tamaño permitido.')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

export async function downloadPhoto(link: string, fetchPhoto = fetch) {
  const url = new URL(link)
  if (
    url.protocol !== 'https:' || !photoHosts.has(url.hostname) || url.username || url.password || url.port
  ) {
    throw new AgentError(400, 'invalid_photo_url', 'Adjuntá la foto desde ChatGPT para poder guardarla.')
  }
  try {
    const response = await fetchPhoto(url, { redirect: 'error', signal: AbortSignal.timeout(8_000) })
    if (!response.ok) {
      await response.body?.cancel()
      throw new AgentError(
        422,
        'photo_unavailable',
        'Volvé a adjuntar la foto; el enlace temporal puede haber vencido.',
      )
    }
    const bytes = await readBytes(response.body, maxPhotoBytes)
    if (bytes.length < 5 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      throw new AgentError(422, 'invalid_photo', 'La foto debe estar en formato JPEG.')
    }
    return bytes
  } catch (error) {
    if (error instanceof AgentError) throw error
    throw new AgentError(422, 'photo_unavailable', 'Volvé a adjuntar la foto en formato JPEG.')
  }
}
