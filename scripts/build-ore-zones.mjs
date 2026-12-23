/**
 * Mark the acidic ground on Arial and Hurston, where several ores never spawn.
 * The zones are estimated from the colours of the VerseGuide surface maps, so edges are approximate.
 *
 *   node scripts/build-ore-zones.mjs <folder with arial.jpg and hurston.jpg>
 *
 * Writes public/data/ore-zones/<id>.png: white where those ores are absent, laid out like the surface maps.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'

/** Is this surface colour acidic ground? */
export const ACIDIC = {
  // Yellow and orange flats, against brown and grey rock.
  arial: (r, g, b) => r - b > 104,
  // Yellow, olive and green ground, against purple rock.
  hurston: (r, g, b) => g - b > 10,
}

export async function zoneMask(file, acidic) {
  const width = 2048
  const height = 1024
  const rgb = await sharp(file, { limitInputPixels: false }).resize(width, height, { fit: 'fill' }).removeAlpha().raw().toBuffer()
  const mask = Buffer.alloc(width * height)
  for (let i = 0; i < mask.length; i++) mask[i] = acidic(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]) ? 255 : 0
  return sharp(mask, { raw: { width, height, channels: 1 } })
    .median(5)
    .resize(1024, 512)
    .toColourspace('b-w')
    .png({ compressionLevel: 9, palette: true, colours: 16 })
    .toBuffer()
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const from = process.argv[2]
  if (!from) {
    console.error('usage: build-ore-zones.mjs <folder with arial.jpg and hurston.jpg>')
    process.exit(2)
  }
  const to = path.resolve(import.meta.dirname, '../public/data/ore-zones')
  mkdirSync(to, { recursive: true })
  for (const [id, acidic] of Object.entries(ACIDIC)) {
    const png = await zoneMask(path.join(from, `${id}.jpg`), acidic)
    writeFileSync(path.join(to, `${id}.png`), png)
    console.log(id, png.length, 'bytes')
  }
}
