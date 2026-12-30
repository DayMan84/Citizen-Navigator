/**
 * Draws the Windows icon from the app's own mark (`.ark-brand-mark` in overlay.css):
 *   npm run icon   ->   public/app-icon.ico
 *
 * Each size is drawn by itself, with lines on whole pixels, so the bar stays sharp in the taskbar.
 * The inside is dark and solid, so the mark also reads on a light taskbar.
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
const LINE = '#3dd6ff', INSIDE = '#06263a'

function svg(size) {
  const mid = size / 2
  const stroke = Math.max(1.3, size * 0.05)
  // The middle of the outline, far enough in that the corners are not cut off.
  const r = mid - stroke * Math.SQRT1_2
  // An even height keeps both edges of the bar on whole pixels.
  const bar = 2 * Math.max(1, Math.round(size * 0.07))
  const diamond = `M${mid} ${mid - r}L${mid + r} ${mid}L${mid} ${mid + r}L${mid - r} ${mid}Z`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
    <clipPath id="c"><path d="${diamond}"/></clipPath>
    <path d="${diamond}" fill="${INSIDE}"/>
    <rect y="${mid - bar / 2}" width="${size}" height="${bar}" fill="${LINE}" clip-path="url(#c)"/>
    <path d="${diamond}" fill="none" stroke="${LINE}" stroke-width="${stroke}"/>
  </svg>`
}

/** A 32-bit bitmap as icon files hold it: bottom row first, then an empty 1-bit mask. */
function bitmap(rgba, size) {
  const head = Buffer.alloc(40)
  head.writeUInt32LE(40, 0)
  head.writeInt32LE(size, 4)
  head.writeInt32LE(size * 2, 8)
  head.writeUInt16LE(1, 12)
  head.writeUInt16LE(32, 14)
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4, to = ((size - 1 - y) * size + x) * 4
      pixels[to] = rgba[from + 2]
      pixels[to + 1] = rgba[from + 1]
      pixels[to + 2] = rgba[from]
      pixels[to + 3] = rgba[from + 3]
    }
  }
  return Buffer.concat([head, pixels, Buffer.alloc(Math.ceil(size / 32) * 4 * size)])
}

const images = await Promise.all(SIZES.map(async (size) => {
  const image = sharp(Buffer.from(svg(size))).ensureAlpha()
  // Windows expects the largest size as PNG. The small ones are bitmaps, which every part of Windows can read.
  return size === 256 ? image.png().toBuffer() : bitmap(await image.raw().toBuffer(), size)
}))

const head = Buffer.alloc(6 + 16 * SIZES.length)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(SIZES.length, 4)
let offset = head.length
SIZES.forEach((size, i) => {
  const at = 6 + 16 * i
  head[at] = head[at + 1] = size % 256
  head.writeUInt16LE(1, at + 4)
  head.writeUInt16LE(32, at + 6)
  head.writeUInt32LE(images[i].length, at + 8)
  head.writeUInt32LE(offset, at + 12)
  offset += images[i].length
})
writeFileSync(path.join(import.meta.dirname, '..', 'public', 'app-icon.ico'), Buffer.concat([head, ...images]))
