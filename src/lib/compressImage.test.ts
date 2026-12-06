import { afterEach, describe, expect, it, vi } from 'vitest'
import { compressImage } from './meals'

function stubCanvas(blob: Blob | null) {
  const drawImage = vi.fn()
  const toBlob = vi.fn((callback: BlobCallback, type?: string, quality?: number) => { void type; void quality; callback(blob) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillStyle: '', fillRect: vi.fn(), drawImage } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(toBlob as never)
  return { drawImage, toBlob }
}

function stubBitmap(width: number, height: number) {
  const close = vi.fn()
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width, height, close })))
  return close
}

describe('compressImage', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('downsizes a large photo to 1280 px on the long side and encodes JPEG at ~0.8', async () => {
    const close = stubBitmap(4000, 3000)
    const out = new Blob(['jpeg'], { type: 'image/jpeg' })
    const { drawImage, toBlob } = stubCanvas(out)
    const created: HTMLCanvasElement[] = []
    const original = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => { const el = original(tag); if (tag === 'canvas') created.push(el as HTMLCanvasElement); return el }) as never)

    const result = await compressImage(new File(['raw'], 'foto.heic', { type: 'image/heic' }))
    expect(result).toBe(out)
    expect(created[0].width).toBe(1280)
    expect(created[0].height).toBe(960)
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1280, 960)
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.8)
    expect(close).toHaveBeenCalled()
  })

  it('rejects files that are not images', async () => {
    await expect(compressImage(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).rejects.toThrow('imagen')
  })

  it('explains when the image cannot be decoded', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('bad') }))
    vi.stubGlobal('Image', class { decoding = ''; set src(_value: string) {} decode() { return Promise.reject(new Error('bad')) } })
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    await expect(compressImage(new File(['x'], 'a.png', { type: 'image/png' }))).rejects.toThrow('No pudimos leer esa imagen')
  })

  it('fails clearly when the encoder returns nothing', async () => {
    stubBitmap(100, 100)
    stubCanvas(null)
    await expect(compressImage(new File(['x'], 'a.png', { type: 'image/png' }))).rejects.toThrow('comprimir')
  })

  it('refuses results that are still over 10 MB', async () => {
    stubBitmap(100, 100)
    stubCanvas({ size: 11 * 1024 * 1024 } as Blob)
    await expect(compressImage(new File(['x'], 'a.png', { type: 'image/png' }))).rejects.toThrow('10 MB')
  })
})
