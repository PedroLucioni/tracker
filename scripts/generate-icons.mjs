import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'

const publicDir = new URL('../public/', import.meta.url)
const source = await readFile(new URL('icons/icon.svg', publicDir), 'utf8')
// Keep the glyph in the centered safe circle and extend the tile to every edge.
const fullBleed = source.replace(/(<rect\b[^>]*?) rx="[^"]+"/, '$1')

for (const [file, size, svg] of [
  ['icons/icon-192.png', 192, source],
  ['icons/icon-512.png', 512, source],
  ['icons/icon-maskable-512.png', 512, fullBleed],
  ['apple-touch-icon.png', 180, fullBleed],
]) {
  const raster = sharp(Buffer.from(svg), { density: 144 }).resize(size, size)
  if (svg === fullBleed) raster.removeAlpha()
  await writeFile(new URL(file, publicDir), await raster.png().toBuffer())
}

await writeFile(new URL('favicon.svg', publicDir), source)
