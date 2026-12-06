import { z } from 'zod'
import type { Config } from './config.js'
import { invalid } from './errors.js'
import { readBytes } from './io.js'

const image = z.object({ url: z.string().max(8_000), photo_path: z.string().max(200) })
export const chatInput = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string(),
    images: z.array(image).optional(),
  })).min(1).max(30),
  client_time: z.iso.datetime({ offset: true }).optional(),
}).refine(({ messages }) => messages.at(-1)?.role === 'user' &&
  Boolean(messages.at(-1)?.content.trim() || messages.at(-1)?.images?.length))

export type Message = z.infer<typeof chatInput>['messages'][number]
const maxPhotoBytes = 10 * 1024 * 1024
const maxTotalBytes = 3 * maxPhotoBytes
const filename = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.jpg$/

function signedPhotoUrl(
  { url, photo_path }: z.infer<typeof image>,
  { ownerId, supabaseOrigin }: Pick<Config, 'ownerId' | 'supabaseOrigin'>,
) {
  try {
    const link = new URL(url)
    const [owner, file, ...extra] = photo_path.split('/')
    if (owner !== ownerId || !filename.test(file ?? '') || extra.length) throw new Error()
    if (link.origin !== supabaseOrigin || link.username || link.password || link.hash || !link.searchParams.get('token') ||
        decodeURIComponent(link.pathname) !== `/storage/v1/object/sign/meal-photos/${photo_path}`) throw new Error()
    return link
  } catch {
    throw invalid('Adjuntá una foto JPEG de tu carpeta de Tracker.')
  }
}

export async function prepareMessages(
  messages: Message[],
  config: Pick<Config, 'ownerId' | 'supabaseOrigin'>,
  http: typeof fetch,
  signal: AbortSignal,
) {
  const input: unknown[] = []
  const photoPaths = new Set<string>()
  let remaining = maxTotalBytes
  for (const message of messages) {
    if (!message.images?.length) {
      input.push({ role: message.role, content: message.content })
      continue
    }
    const content: unknown[] = []
    if (message.role === 'assistant') input.push({ role: 'assistant', content: message.content })
    else if (message.content) content.push({ type: 'input_text', text: message.content })
    for (const photo of message.images) {
      const url = signedPhotoUrl(photo, config)
      let bytes: Buffer
      try {
        const response = await http(url, {
          redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
        })
        const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
        if (!response.ok || contentType !== 'image/jpeg') {
          await response.body?.cancel()
          throw new Error()
        }
        bytes = await readBytes(response, Math.min(maxPhotoBytes, remaining))
        if (bytes.length < 5 || !bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) throw new Error()
      } catch {
        signal.throwIfAborted()
        throw invalid('No pude cargar una foto. Volvé a adjuntarla en JPEG, de hasta 10 MB por foto y 30 MB en total.')
      }
      remaining -= bytes.length
      photoPaths.add(photo.photo_path)
      content.push({ type: 'input_text', text: `Ruta de la foto adjunta en Tracker (photo_path): ${photo.photo_path}` })
      content.push({ type: 'input_image', image_url: `data:image/jpeg;base64,${bytes.toString('base64')}`, detail: 'auto' })
    }
    input.push({ role: 'user', content })
  }
  return { input, photoPaths }
}
