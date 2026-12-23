/**
 * Extract one VerseGuide albedo ZIP into a JPEG.
 * Runs in a separate Node process so the Electron window stays responsive.
 *
 *   node scripts/install-8k-body.mjs <zip> <dest.jpg> [width] [height]
 *
 * Defaults to 8192×4096. Pass 2048 1024 for the lighter 2K pack.
 * Source maps: https://verseguide.com/tools/textures
 */
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import AdmZip from 'adm-zip'
import sharp from 'sharp'

const [zipPath, dest, widthArg, heightArg] = process.argv.slice(2)
const width = Number(widthArg || 8192)
const height = Number(heightArg || 4096)
if (!zipPath || !dest || !Number.isFinite(width) || !Number.isFinite(height) || width < 16 || height < 16) {
  console.error('usage: install-8k-body.mjs <zip> <dest.jpg> [width] [height]')
  process.exit(2)
}

function pickAlbedo(zip) {
  const entries = zip.getEntries().filter((e) => !e.isDirectory)
  const score = (name) => {
    const n = name.toLowerCase()
    if (!/\.(png|jpg|jpeg|webp)$/.test(n)) return -1
    if (n.includes('readme')) return -1
    if (n.includes('albedo')) return 100
    if (n.includes('surface') && !n.includes('normal')) return 80
    return 10
  }
  let best = null
  let bestScore = -1
  for (const entry of entries) {
    const s = score(entry.entryName)
    if (s > bestScore) {
      bestScore = s
      best = entry
    }
  }
  return best
}

const zip = new AdmZip(zipPath)
const entry = pickAlbedo(zip)
if (!entry) {
  console.error('No albedo image in zip')
  process.exit(1)
}

mkdirSync(dirname(dest), { recursive: true })
const buf = entry.getData()
const quality = width > 4096 ? 80 : 86
await sharp(buf).resize(width, height, { fit: 'fill' }).jpeg({ quality, mozjpeg: true }).toFile(dest)
process.exit(0)
