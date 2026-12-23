/**
 * Download Stanton / Pyro / Nyx planet and moon albedo maps from VerseGuide and write
 * equirectangular JPGs into public/textures/bodies/{id}.jpg
 *
 * Source: https://verseguide.com/tools/textures
 * Raw ZIPs are ~120–280 MB each; this script keeps only a 2K albedo JPEG.
 *
 * Usage:
 *   node scripts/fetch-verseguide-textures.mjs
 *   node scripts/fetch-verseguide-textures.mjs hurston crusader
 *   node scripts/fetch-verseguide-textures.mjs --8k
 *   node scripts/fetch-verseguide-textures.mjs --force
 *
 * Default output is a 2048×1024 JPEG. `--8k` also writes an optional
 * 8192×4096 JPEG under public/textures/bodies/8k/ (gitignored). The app
 * keeps using the smaller maps unless 8K surface maps are turned on.
 */
import { createWriteStream, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const OUT_DIR = join(ROOT, 'public', 'textures', 'bodies')
const CACHE_DIR = join(ROOT, '.cache', 'verseguide')

/** VerseGuide ZIP name → our Stanton dump body id */
const STANTON_BODIES = [
  { id: 'hurston', zip: 'Hurston-raw_textures.zip' },
  { id: 'arial', zip: 'Arial-raw_textures.zip' },
  { id: 'aberdeen', zip: 'Aberdeen-raw_textures.zip' },
  { id: 'magda', zip: 'Magda-raw_textures.zip' },
  { id: 'ita', zip: 'Ita-raw_textures.zip' },
  { id: 'crusader', zip: 'Crusader-raw_textures.zip' },
  { id: 'cellin', zip: 'Cellin-raw_textures.zip' },
  { id: 'daymar', zip: 'Daymar-raw_textures.zip' },
  { id: 'yela', zip: 'Yela-raw_textures.zip' },
  { id: 'arccorp', zip: 'ArcCorp-raw_textures.zip' },
  { id: 'lyria', zip: 'Lyria-raw_textures.zip' },
  { id: 'wala', zip: 'Wala-raw_textures.zip' },
  { id: 'microtech', zip: 'microTech-raw_textures.zip' },
  { id: 'calliope', zip: 'Calliope-raw_textures.zip' },
  { id: 'clio', zip: 'Clio-raw_textures.zip' },
  { id: 'euterpe', zip: 'Euterpe-raw_textures.zip' },
  // Pyro
  { id: 'pyro-i', zip: 'Pyro_I-raw_textures.zip' },
  { id: 'monox', zip: 'Monox-raw_textures.zip' },
  { id: 'bloom', zip: 'Bloom-raw_textures.zip' },
  { id: 'pyro-iv', zip: 'Pyro_IV-raw_textures.zip' },
  { id: 'pyro-v', zip: 'Pyro_V-raw_textures.zip' },
  { id: 'terminus', zip: 'Terminus-raw_textures.zip' },
  { id: 'ignis', zip: 'Ignis-raw_textures.zip' },
  { id: 'vatra', zip: 'Vatra-raw_textures.zip' },
  { id: 'adir', zip: 'Adir-raw_textures.zip' },
  { id: 'fairo', zip: 'Fairo-raw_textures.zip' },
  { id: 'fuego', zip: 'Fuego-raw_textures.zip' },
  { id: 'vuur', zip: 'Vuur-raw_textures.zip' },
  // Nyx
  { id: 'nyx-i', zip: 'Nyx_I-raw_textures.zip' },
]

const WIDTH = 2048
const HEIGHT = 1024
const HI_WIDTH = 8192
const HI_HEIGHT = 4096
const HI_DIR = join(OUT_DIR, '8k')

function zipUrl(zipName) {
  return `https://firebasestorage.googleapis.com/v0/b/verseguide-systems/o/downloads%2F${encodeURIComponent(zipName)}?alt=media`
}

async function download(url, dest) {
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`)
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest))
}

function pickTextureEntry(entries) {
  const names = entries.map((e) => e.entryName.replace(/\\/g, '/'))
  const score = (name) => {
    const n = name.toLowerCase()
    if (!/\.(png|jpg|jpeg|tif|tiff|webp)$/.test(n)) return -1
    if (n.includes('readme')) return -1
    if (n.includes('albedo')) return 100
    if (n.includes('surface') && !n.includes('normal')) return 80
    return 10
  }
  let best = null
  let bestScore = -1
  for (const e of entries) {
    const s = score(e.entryName)
    if (s > bestScore) {
      bestScore = s
      best = e
    }
  }
  return best
}

async function writeJpeg(buf, outPath, width, height) {
  const sharp = (await import('sharp')).default
  await sharp(buf)
    .resize(width, height, { fit: 'fill' })
    .jpeg({ quality: width > WIDTH ? 80 : 86, mozjpeg: true })
    .toFile(outPath)
  const mb = (statSync(outPath).size / 1024 / 1024).toFixed(2)
  console.log(`wrote ${outPath.replace(ROOT, '').replace(/\\/g, '/')} (${mb} MB)`)
}

async function processBody(body, { force, hiRes }) {
  const outPath = join(OUT_DIR, `${body.id}.jpg`)
  const hiPath = join(HI_DIR, `${body.id}.jpg`)
  const needStandard = force || !existsSync(outPath) || statSync(outPath).size <= 50_000
  const needHi = hiRes && (force || !existsSync(hiPath) || statSync(hiPath).size <= 50_000)
  if (!needStandard && !needHi) {
    console.log(`skip  ${body.id} (exists)`)
    return
  }

  mkdirSync(CACHE_DIR, { recursive: true })
  mkdirSync(OUT_DIR, { recursive: true })
  if (needHi) mkdirSync(HI_DIR, { recursive: true })

  const zipPath = join(CACHE_DIR, body.zip)
  if (!existsSync(zipPath) || force) {
    console.log(`dl    ${body.zip}`)
    await download(zipUrl(body.zip), zipPath)
  } else {
    console.log(`cache ${body.zip}`)
  }

  const AdmZip = (await import('adm-zip')).default
  const zip = new AdmZip(zipPath)
  const entry = pickTextureEntry(zip.getEntries().filter((e) => !e.isDirectory))
  if (!entry) throw new Error(`No texture entry in ${body.zip}`)

  console.log(`extract ${body.id} ← ${entry.entryName}`)
  const buf = entry.getData()
  if (needStandard) await writeJpeg(buf, outPath, WIDTH, HEIGHT)
  if (needHi) await writeJpeg(buf, hiPath, HI_WIDTH, HI_HEIGHT)
}

async function main() {
  const args = process.argv.slice(2)
  const force = args.includes('--force')
  const hiRes = args.includes('--8k')
  const ids = args.filter((a) => !a.startsWith('--')).map((a) => a.toLowerCase())
  const list = ids.length
    ? STANTON_BODIES.filter((b) => ids.includes(b.id))
    : STANTON_BODIES

  if (list.length === 0) {
    console.error('No matching bodies. Known ids:', STANTON_BODIES.map((b) => b.id).join(', '))
    process.exit(1)
  }

  console.log(`Fetching ${list.length} VerseGuide albedo map(s) → ${OUT_DIR}`)
  if (hiRes) console.log(`Also writing optional 8K maps → ${HI_DIR}`)
  console.log('Credit: https://verseguide.com/tools/textures\n')

  for (const body of list) {
    try {
      await processBody(body, { force, hiRes })
    } catch (err) {
      console.error(`FAIL  ${body.id}:`, err.message || err)
    }
  }

  // Keep zips in .cache for re-runs; optional cleanup:
  if (args.includes('--clean-cache')) {
    rmSync(CACHE_DIR, { recursive: true, force: true })
    console.log('cleared .cache/verseguide')
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
