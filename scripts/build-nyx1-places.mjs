/**
 * Adds the places on Nyx I to public/data/systems/nyx.json and moves the planet to its Alpha 5.0 position.
 *
 *   npm run data:nyx1 [game_bodies.json]
 *
 * starmap.space has no places on Nyx I. These come from game_bodies.json in github.com/Sammmy1036/Quantum,
 * which reads them from the game's own files. Run this again after `npm run data:build`, which rewrites nyx.json.
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const SOURCE = 'https://raw.githubusercontent.com/Sammmy1036/Quantum/main/game_bodies.json'
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** The game's name for the kind of place → the type shown in the app. */
const TYPES = {
  science: 'Research Station',
  securitypost: 'Security Outpost',
  compound: 'Fort',
  outlaw: 'Supply Cache',
  campsite: 'Campsite',
  communications: 'Survey Site',
  surveyance: 'Survey Site',
  construction: 'Construction Site',
  extraction: 'Mining Outpost',
  habitation: 'Settlement',
  logistics: 'Logistics Hub',
  agriculture: 'Farm',
  moisture: 'Farm',
  cave: 'Cave',
}

export function placeType(container) {
  if (container.startsWith('cluster_')) return 'Settlement'
  const kind = /^location_ht_a_([a-z]+)/.exec(container)?.[1]
  if (!TYPES[kind]) throw new Error(`Unknown kind of place: ${container}`)
  return TYPES[kind]
}

/** Returns a new Nyx dump. Nothing is estimated: a place without a full position stops the build. */
export function addNyx1(dump, source) {
  const from = source.bodies['Nyx I']
  const centre = from.center
  const body = { ...dump.bodies.find((b) => b.id === 'nyx-i'), position: centre, radiusKm: from.radius_m / 1000 }
  const at = (km) => km.map((v, i) => Math.round((centre[i] + v * 1000) * 1000) / 1000)

  const kept = dump.pois
    .filter((p) => p.containerId !== 'nyx-i' || p.kind === 'orbital-marker')
    .map((p) => (p.containerId === 'nyx-i' ? { ...p, position: at(p.localKm) } : p))
  const used = new Set(kept.map((p) => p.id))
  const places = source.places.filter((p) => p.body === 'Nyx I').map((p) => {
    if (p.local?.length !== 3 || !p.local.every(Number.isFinite)) throw new Error(`No position for ${p.name}`)
    const id = `nyx-i__${slug(p.name)}`
    if (used.has(id)) throw new Error(`Two places share the id ${id}`)
    used.add(id)
    const localKm = p.local.map((m) => m / 1000)
    const type = placeType(p.container)
    return {
      id,
      name: p.name,
      kind: p.qt ? 'qt' : 'poi',
      containerId: 'nyx-i',
      containerName: 'Nyx I',
      position: at(localKm),
      localKm,
      qtMarker: p.qt,
      visualRadius: p.qt ? 0.16 : 0.1,
      color: p.qt ? '#7ec8ff' : '#e8c46a',
      poiType: type,
      meta: { type, description: p.where || undefined },
      tags: [slug(type), 'nyx-i', p.qt ? 'qt' : 'no-qt'],
    }
  })
  const bodies = dump.bodies.map((b) => (b.id === 'nyx-i' ? body : b))
  const pois = [...kept, ...places]
  return {
    ...dump,
    meta: {
      ...dump.meta,
      nyx1Source: `github.com/Sammmy1036/Quantum game_bodies.json, game version ${source.builds['Nyx I'].Version}`,
      poiCount: pois.length,
      qtCount: [...pois, ...bodies].filter((p) => p.qtMarker).length,
    },
    bodies,
    pois,
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = process.argv[2]
  const source = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : await fetch(SOURCE).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return r.json()
  })
  const out = path.resolve(import.meta.dirname, '../public/data/systems/nyx.json')
  const dump = addNyx1(JSON.parse(fs.readFileSync(out, 'utf8')), source)
  fs.writeFileSync(out, JSON.stringify(dump))
  console.log(`Nyx I: ${dump.pois.filter((p) => p.containerId === 'nyx-i' && p.kind !== 'orbital-marker').length} places`)
}
