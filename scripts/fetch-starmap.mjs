/**
 * Attempts to refresh data from starmap.space. Falls back gracefully on failure.
 * Usage: node scripts/fetch-starmap.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rawDir = path.join(__dirname, '..', 'data', 'raw')
fs.mkdirSync(rawDir, { recursive: true })

const endpoints = [
  ['oc.json', 'https://starmap.space/api/v2/oc/index.php'],
  ['pois.json', 'https://starmap.space/api/v2/pois/index.php'],
]

async function pull(name, url) {
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'sc-nav-overlay/0.1' },
    })
    const text = await res.text()
    const dest = path.join(rawDir, name)
    fs.writeFileSync(dest, text)
    console.log(`${name}: HTTP ${res.status}, ${text.length} bytes`)
    return res.ok && text.length > 2
  } catch (err) {
    console.warn(`${name}: ${err.message}`)
    return false
  }
}

let ok = 0
for (const [name, url] of endpoints) {
  if (await pull(name, url)) ok++
}

if (ok === 0) {
  console.log('starmap.space unavailable — keep using bundled Valalol dump via build-system-dumps.mjs')
  process.exitCode = 2
} else {
  console.log('Fetched starmap payloads. Adapt build-system-dumps.mjs if schema differs.')
}
