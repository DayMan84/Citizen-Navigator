/**
 * Downloads the starmap.space community POI database (embedded in its map page as
 * `var allPois = [...]` / `var allContainers = [...]`) into data/raw/.
 * The JSON API (api/v2/pois) has been returning HTTP 500, so the page is the source.
 *
 * Usage: npm run data:starmap   (then npm run data:build)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const outDir = path.join(root, 'data', 'raw')
const PAGE = 'https://starmap.space/maps/index.php?planet=Arial'
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 sc-nav-overlay'

/** Extract a `var name = [...]` JSON array literal by bracket matching (strings aware). */
function extractArray(html, name) {
  const marker = `var ${name} = `
  const start = html.indexOf(marker)
  if (start < 0) throw new Error(`${name} not found in page`)
  let i = html.indexOf('[', start)
  const begin = i
  let depth = 0
  let inStr = false
  for (; i < html.length; i++) {
    const ch = html[i]
    if (inStr) {
      if (ch === '\\') i++
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '[' || ch === '{') depth++
    else if (ch === ']' || ch === '}') {
      depth--
      if (depth === 0) return JSON.parse(html.slice(begin, i + 1))
    }
  }
  throw new Error(`${name}: unterminated array`)
}

const res = await fetch(PAGE, { headers: { 'User-Agent': UA } })
if (!res.ok) throw new Error(`starmap.space page HTTP ${res.status}`)
const html = await res.text()
const pois = extractArray(html, 'allPois')
const containers = extractArray(html, 'allContainers')

fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(
  path.join(outDir, 'starmap-space.json'),
  JSON.stringify({ fetchedAt: new Date().toISOString(), source: PAGE, containers, pois }),
)
console.log(`starmap.space: ${pois.length} POIs, ${containers.length} containers → data/raw/starmap-space.json`)
