/**
 * Builds public/data/ores.json: which ore is mined where, from the Star Citizen Wiki's public API.
 * Run `npm run data:ores` after the wiki moves to a new game version.
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const API = 'https://api.star-citizen.wiki/api'
const METHODS = { SpaceShip_Mineables: 'ship', GroundVehicle_Mineables: 'vehicle', FPS_Mineables: 'hand' }
const SYSTEMS = { 'Stanton System': 'stanton', 'Pyro System': 'pyro', 'Nyx System': 'nyx' }
const RINGS = new Set(['Keeger Belt', 'Glaciem Ring', 'Akiro Cluster'])

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const plain = (name) => name.replace(/\s*\((Ore|Raw|R)\)$/, '').replace(/^Raw /, '')
const word = (s) => s.toLowerCase().replace(/[^a-z]/g, '').replace('aluminium', 'aluminum')

export function oreTable(commodities) {
  const ores = []
  for (const c of commodities) {
    const name = plain(c.name)
    const places = []
    let cluster
    for (const l of c.locations) {
      const world = l.type === 'Planet' || l.type === 'Moon'
      const point = / L[1-5]$/.test(l.name) || RINGS.has(l.name) || l.type === 'Star'
      const system = SYSTEMS[l.system]
      if (!system || (!world && !point)) continue
      // The wiki also lists rocks that only hold a little of the ore, and asteroids filed under a planet.
      const rocks = l.resources.filter((r) =>
        METHODS[r.group_name] && r.relative_probability_max > 0 && word(r.label ?? '') === word(name) && !(world && /_Asteroid/.test(r.key)))
      if (!rocks.length) continue
      const best = rocks.reduce((a, b) => (b.relative_probability_max > a.relative_probability_max ? b : a))
      const own = best.materials?.find((m) => m.is_current) ?? best
      if (best.clustering) cluster ??= [best.clustering.min_size, best.clustering.max_size]
      places.push({
        id: l.type === 'Star' ? 'aaron-halo' : slug(l.name),
        name: l.type === 'Star' ? 'Aaron Halo' : l.name,
        system, world, method: METHODS[best.group_name],
        share: Math.round(best.relative_probability_max * 1000) / 10,
        quality: [own.quality_min, own.quality_max],
      })
    }
    if (places.length) ores.push({ name, ...(cluster && { cluster }), places: places.sort((a, b) => b.share - a.share || a.name.localeCompare(b.name)) })
  }
  return ores.sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Radar signature of each rock on a wiki location page, by ore. The API leaves these out:
 * its own `signature` field is for something else (4700 for Stileron, whose rocks read 3185).
 */
export function pageSignatures(html) {
  const text = html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
  return Object.fromEntries([...text.matchAll(/([A-Za-z]+) (?:Deposit )?Signature: ?(\d{4,5})\b/g)].map((m) => [word(m[1]), Number(m[2])]))
}

/** Adds each ore's signature, reading as few pages as will cover them all. */
export async function addSignatures(ores, readPage) {
  const found = {}
  const seen = new Set()
  for (const ore of ores) {
    for (const p of ore.places.filter((p) => p.id !== 'aaron-halo')) {
      if (found[word(ore.name)]) break
      if (seen.has(p.id)) continue
      seen.add(p.id)
      for (const [name, value] of Object.entries(pageSignatures(await readPage(p.id)))) {
        if (found[name] && found[name] !== value) throw new Error(`${name} has two signatures: ${found[name]} and ${value}`)
        found[name] = value
      }
    }
  }
  return ores.map(({ name, ...rest }) => ({ name, ...(found[word(name)] && { signature: found[word(name)] }), ...rest }))
}

async function get(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return res.json()
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { data: versions } = await get(`${API}/game-versions`)
  const list = []
  for (let page = 1; ; page++) {
    const d = await get(`${API}/commodities?page[size]=200&page[number]=${page}`)
    list.push(...d.data.filter((c) => c.has_ship_mineables || c.has_ground_vehicle_mineables || c.has_fps_mineables))
    if (!d.links.next) break
  }
  const full = []
  for (const c of list) full.push((await get(`${API}/commodities/${c.slug}`)).data)
  const out = {
    source: 'Star Citizen Wiki API (api.star-citizen.wiki)',
    version: versions.find((v) => v.is_default).code.split('-')[0],
    ores: await addSignatures(oreTable(full), async (id) => {
      const res = await fetch(`https://api.star-citizen.wiki/locations/${id}`)
      return res.ok ? res.text() : ''
    }),
  }
  if (out.ores.length < 20) throw new Error(`Only ${out.ores.length} ores found, so the old file was kept`)
  fs.writeFileSync(path.resolve(import.meta.dirname, '../public/data/ores.json'), JSON.stringify(out) + '\n')
  console.log(`${out.ores.length} ores, game version ${out.version}`)
  const blank = out.ores.filter((o) => !o.signature).map((o) => o.name)
  if (blank.length) console.warn(`No signature found for ${blank.join(', ')}`)
}
