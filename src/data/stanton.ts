import type { MapPlace, StantonDump } from './types'

export type { MapPlace, StantonDump }

/**
 * Scene scale: 1 unit = 1e9 meters (1 Gm).
 * Body centers and radii use true Stanton values so moons sit outside their parents.
 */
export const SCENE_METERS_PER_UNIT = 1_000_000_000
export const SCENE_KM_PER_UNIT = SCENE_METERS_PER_UNIT / 1000

export type CelestialBody = MapPlace
export type SearchablePlace = MapPlace

let dump: StantonDump | null = null
let allPlaces: MapPlace[] = []
let bodies: MapPlace[] = []
let pois: MapPlace[] = []
let byId = new Map<string, MapPlace>()
/** Approved places from players. Kept out of getAllPlaces, which matches names from the game to the shipped map. */
let playerPlaces: MapPlace[] = []

export function toScene(meters: [number, number, number]): [number, number, number] {
  return [
    meters[0] / SCENE_METERS_PER_UNIT,
    meters[2] / SCENE_METERS_PER_UNIT,
    -meters[1] / SCENE_METERS_PER_UNIT,
  ]
}

export function fromScene(units: [number, number, number]): [number, number, number] {
  return [
    units[0] * SCENE_METERS_PER_UNIT,
    -units[2] * SCENE_METERS_PER_UNIT,
    units[1] * SCENE_METERS_PER_UNIT,
  ]
}

export function toSceneVisual(place: MapPlace): [number, number, number] {
  return toScene(place.position)
}

/** True body radius in scene units (Gm). */
export function physicalRadius(place: MapPlace): number {
  if (place.kind === 'star') return (place.radiusKm ?? 696_000) / SCENE_KM_PER_UNIT
  if (place.kind === 'lagrange' || place.kind === 'jumppoint') return 0.02
  const fallback = place.kind === 'moon' ? 250 : 1000
  return (place.radiusKm ?? fallback) / SCENE_KM_PER_UNIT
}

/** Click/hover helper radius — larger than the true sphere so tiny bodies stay pickable. */
export function pickRadius(place: MapPlace): number {
  const r = physicalRadius(place)
  if (place.kind === 'star') return Math.max(r * 1.2, 0.8)
  if (place.kind === 'planet') return Math.max(r * 8, 0.35)
  if (place.kind === 'moon') return Math.max(r * 10, 0.18)
  return Math.max(r * 4, 0.12)
}

function applyTrueRadii() {
  for (const b of bodies) {
    b.visualRadius = physicalRadius(b)
  }
}

/**
 * Place a POI using true offset from its container.
 * Ground sites land on the physical surface; orbital sites keep true altitude.
 */
export function poiScenePosition(poi: MapPlace): [number, number, number] {
  const container = poi.containerId ? byId.get(poi.containerId) : undefined
  if (!container) return toScene(poi.position)

  const [cx, cy, cz] = toScene(container.position)
  const [px, py, pz] = toScene(poi.position)
  let dx = px - cx
  let dy = py - cy
  let dz = pz - cz
  let len = Math.hypot(dx, dy, dz)
  const surface = physicalRadius(container) * 1.001

  if (len < 1e-12) {
    return [cx, cy + surface, cz]
  }

  dx /= len
  dy /= len
  dz /= len

  // If the dump local offset is inside/near the body, pin to surface.
  // Otherwise keep true orbital radius (stations, OMs, etc.).
  const radius = len < surface * 1.05 ? surface : len
  return [cx + dx * radius, cy + dy * radius, cz + dz * radius]
}

let dataVersion = 0

/** Load one system's dump (public/data/systems/{id}.json) and make it the active data set. */
export async function loadSystemDump(systemId: string): Promise<StantonDump> {
  // Always rebuild from JSON so radius fixes apply after HMR.
  const res = await fetch(`/data/systems/${systemId}.json?t=${Date.now()}`)
  if (!res.ok) throw new Error(`Failed to load ${systemId} map data (${res.status})`)
  dump = (await res.json()) as StantonDump
  bodies = dump.bodies
  pois = dump.pois
  allPlaces = [...bodies, ...pois]
  playerPlaces = []
  byId = new Map(allPlaces.map((p) => [p.id, p]))
  applyTrueRadii()
  dataVersion++
  return dump
}

type DataSet = { dump: StantonDump; bodies: MapPlace[]; pois: MapPlace[]; allPlaces: MapPlace[]; byId: Map<string, MapPlace>; version: number }
/** The maps of the systems that are not on screen, for flights that lead there. */
const others = new Map<string, DataSet>()
const onTheWay = new Map<string, Promise<void>>()
/** Counts down, so it never meets the number of a map on screen. */
let otherVersion = -2

async function loadOther(id: string) {
  const res = await fetch(`/data/systems/${id}.json`)
  if (!res.ok) throw new Error(`Failed to load ${id} map data (${res.status})`)
  const d = (await res.json()) as StantonDump, all = [...d.bodies, ...d.pois]
  others.set(id, { dump: d, bodies: d.bodies, pois: d.pois, allPlaces: all, byId: new Map(all.map((p) => [p.id, p])), version: otherVersion-- })
}
/** Loads the maps of other systems beside the one on screen. Each is loaded once, however often it is asked for. */
export async function loadOthers(systemIds: string[]) {
  await Promise.all(systemIds.filter((id) => !others.has(id)).map((id) => {
    const load = onTheWay.get(id) ?? loadOther(id).finally(() => onTheWay.delete(id))
    onTheWay.set(id, load)
    return load
  }))
}

/**
 * Runs `look` with the map of another system in place of the one on screen, so positions, obstacles and hostile places
 * are worked out there as they are here. It must not wait for anything. Undefined while that map is not loaded.
 */
export function inSystem<T>(systemId: string, look: () => T): T | undefined {
  if (dump?.meta.systemId === systemId) return look()
  const there = others.get(systemId)
  if (!there) return undefined
  const here = { dump, bodies, pois, allPlaces, byId, playerPlaces, dataVersion }
  ;({ dump, bodies, pois, allPlaces, byId, version: dataVersion } = there)
  playerPlaces = []
  try {
    return look()
  } finally {
    ;({ dump, bodies, pois, allPlaces, byId, playerPlaces, dataVersion } = here)
  }
}

/** Bumped on every system load; lets derived layout caches invalidate. */
export function getDataVersion() {
  return dataVersion
}

export function getDumpMeta() {
  return dump?.meta ?? null
}

export function getBodies() {
  return bodies
}

export function getPois() {
  return playerPlaces.length ? [...pois, ...playerPlaces] : pois
}

/** Puts players' places on the loaded map, instead of the ones that were there. */
export function setPlayerPlaces(places: MapPlace[]) {
  for (const p of playerPlaces) byId.delete(p.id)
  playerPlaces = places
  for (const p of places) byId.set(p.id, p)
}

export function getAllPlaces() {
  return allPlaces
}

export function getQtMarkers() {
  return allPlaces.filter((p) => p.qtMarker)
}

// Personal targets participate in focus and routing, never in the public QT catalog.
type Lookup = (id: string) => MapPlace | undefined
const personalLookups = new Map<string, Lookup>()
/** Finds places whose id starts with `prefix`, which itself starts with `pin:`. The longest prefix wins. */
export function registerPersonalLookup(prefix: string, lookup: Lookup) {
  personalLookups.set(prefix, lookup)
}
function personalPlace(id: string) {
  const prefix = [...personalLookups.keys()].filter((p) => id.startsWith(p)).sort((a, b) => b.length - a.length)[0]
  return prefix === undefined ? undefined : personalLookups.get(prefix)!(id)
}

export function getBody(id: string) {
  return id.startsWith("pin:") ? personalPlace(id) : byId.get(id)
}

export function findPlace(query: string): MapPlace[] {
  const q = query.trim().toLowerCase()
  if (!q || allPlaces.length === 0) return []
  const scored = [...allPlaces, ...playerPlaces]
    .map((b) => {
      const name = b.name.toLowerCase()
      let score = 0
      if (name === q) score = 100
      else if (name.startsWith(q)) score = 80
      else if (name.includes(q)) score = 60
      else if (b.id.includes(q)) score = 40
      else if (b.poiType?.toLowerCase().includes(q)) score = 35
      else if (b.tags?.some((t) => t.includes(q))) score = 30
      else if (b.containerName?.toLowerCase().includes(q)) score = 20
      else return null
      if (b.kind === 'planet') score += 5
      if (b.qtMarker) score += 2
      return { b, score }
    })
    .filter(Boolean) as { b: MapPlace; score: number }[]

  return scored
    .sort((a, b) => b.score - a.score || a.b.name.localeCompare(b.b.name))
    .slice(0, 40)
    .map((s) => s.b)
}

export function distanceMeters(a: [number, number, number], b: [number, number, number]) {
  const dx = a[0] - b[0]
  const dy = a[1] - b[1]
  const dz = a[2] - b[2]
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

export function formatDistance(meters: number) {
  const km = meters / 1000
  if (km < 1) return `${meters.toFixed(0)} m`
  if (km < 1000) return `${km.toFixed(1)} km`
  if (km < 1_000_000) return `${(km / 1000).toFixed(2)} Mm`
  return `${(km / 1_000_000).toFixed(2)} Gm`
}

export function resolvePlaceName(name: string): MapPlace | undefined {
  const raw = name.trim()
  if (!raw) return undefined
  // Game.log often uses InternalName-style tokens: Port_Tressler, Stanton1, etc.
  const n = raw
    .toLowerCase()
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const compact = n.replace(/\s+/g, '')
  const scored = allPlaces
    .map((b) => {
      const bn = b.name.toLowerCase()
      const bid = b.id.toLowerCase().replace(/-/g, ' ')
      const bCompact = bn.replace(/\s+/g, '')
      let score = 0
      if (bn === n || bid === n || bCompact === compact) score = 100
      else if (bn.startsWith(n) || n.startsWith(bn)) score = 80
      else if (bn.includes(n) || n.includes(bn) || bid.includes(n) || n.includes(bid)) score = 60
      else if (bCompact.includes(compact) || compact.includes(bCompact)) score = 50
      else return null
      if (b.qtMarker) score += 2
      if (b.kind === 'planet' || b.kind === 'moon' || b.kind === 'station') score += 1
      return { b, score }
    })
    .filter(Boolean) as { b: MapPlace; score: number }[]
  scored.sort((a, b) => b.score - a.score)
  return scored[0]?.b
}

export function getRenderableBodies() {
  return bodies.filter((b) => ['star', 'planet', 'moon'].includes(b.kind))
}

export function getLagrangeBodies() {
  return bodies.filter((b) => b.kind === 'lagrange')
}

export function getJumpPoints() {
  return bodies.filter((b) => b.kind === 'jumppoint')
}

/** Deep-space POIs with no container (e.g. Wikelo Emporium stations). */
export function getSpacePois() {
  return getPois().filter((p) => !p.containerId)
}

const MAJOR_POI =
  /lorville|orison|area\s*18|area18|new babbage|grim\s*hex|port olisar|everus|baijini|port tressler|levski|green glade|melodic|amrath|shallow frontier|comm array|hdms |settlement|outpost|shelter|bunker|rayari|shubin|mining|racetrack|wreck/i

export function getSystemMarkers() {
  // System overview: major QT destinations + notable orbital/surface sites.
  return pois.filter(
    (p) =>
      p.kind !== 'orbital-marker' &&
      (MAJOR_POI.test(p.name) ||
        (/station|harbor|port /i.test(p.name) && Boolean(p.qtMarker))),
  )
}

export function getBodyPois(bodyId: string) {
  const body = byId.get(bodyId)
  if (!body) return []
  return getPois().filter((p) => {
    if (p.containerId === bodyId) return true
    if (p.containerName && p.containerName.toLowerCase() === body.name.toLowerCase()) return true
    return false
  })
}

export function getMapMarkers() {
  return getSystemMarkers()
}

