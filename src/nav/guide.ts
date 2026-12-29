import { getBody } from '@/data/stanton'
import { isSystemId, type SystemId } from '@/data/systems'
import { isSpot, spotGlobal, type Spot, type Vec } from './flight'
import { globalToLocalKm, latLonOf } from './frames'
import type { Journal, Visited } from './journal'

/**
 * The field guide: what the player found, in their own words and photos. The journal knows where they have been, and
 * this says what was there. It stays on this computer: a position or a reading in it may come from the game's telemetry
 * (section 5 of its developer terms).
 */
export const GUIDE_FORMAT = 'citizen-navigator-field-guide'
export const GUIDE_VERSION = 1

/** The chapters of every world, in this order. `kinds` are only suggestions: the player may write anything. */
export const CATEGORIES = {
  geology: { name: 'Geological formations', color: '#d9a066', kinds: ['Arch', 'Canyon', 'Cave', 'Cliff', 'Crater', 'Dunes', 'Mesa', 'Mountain', 'Ravine', 'Rock spire', 'Valley', 'Volcanic ground'] },
  flora: { name: 'Flora', color: '#7fdc8a', kinds: ['Bush', 'Cactus', 'Coral-like plant', 'Flower', 'Fungus', 'Grass', 'Harvestable plant', 'Lichen or moss', 'Tree', 'Vine', 'Water plant'] },
  fauna: { name: 'Fauna', color: '#ff9e7a', kinds: ['Burrowing', 'Flying', 'Grazing', 'Predator', 'Scavenger', 'Swarm', 'Swimming', 'Tracks or remains'] },
  weather: { name: 'Weather', color: '#8ab8ff', kinds: ['Blizzard', 'Clear sky', 'Dust storm', 'Fog', 'Lightning', 'Overcast', 'Rain', 'Sandstorm', 'Snow', 'Strong wind'] },
  air: { name: 'Atmospheric conditions', color: '#a9e4ff', kinds: ['Breathable', 'Corrosive', 'Extreme cold', 'Extreme heat', 'High pressure', 'Thin air', 'Toxic', 'Vacuum'] },
  minerals: { name: 'Minerals', color: '#d5a1ff', kinds: [] as string[] },
  phenomena: { name: 'Unusual phenomena', color: '#ff8ad4', kinds: ['Electrical', 'Geyser', 'Glow', 'Light in the sky', 'Magnetic', 'Sound', 'Unexplained'] },
  ruins: { name: 'Archaeological sites', color: '#e6d08a', kinds: ['Artifact', 'Burial site', 'Carving', 'Monument', 'Ruin', 'Structure of unknown origin'] },
  derelicts: { name: 'Derelict structures', color: '#b7c4cf', kinds: ['Abandoned outpost', 'Abandoned vehicle', 'Bunker', 'Crashed ship', 'Debris field', 'Derelict settlement', 'Satellite'] },
  scenery: { name: 'Scenic locations', color: '#ffd36e', kinds: ['Coast', 'Night sky', 'Overlook', 'Panorama', 'Sunrise', 'Sunset', 'Waterfall'] },
} as const
export type Category = keyof typeof CATEGORIES
export const CATEGORY_IDS = Object.keys(CATEGORIES) as Category[]

/** Where a position came from. Only `showlocation` was measured. */
export const ORIGINS = { showlocation: 'Measured with /showlocation', map: 'Picked on the map', place: 'Taken from a place on the map', estimate: 'Estimated from telemetry' } as const
export type Origin = keyof typeof ORIGINS
/** `at` is when the position was right, which matters away from turning ground. */
export type Located = Spot & { at: number; by: Origin; /** How far out it may be, in metres. */ within?: number }

/** One time that the player saw it, or looked for it and it was gone. */
export type Sighting = {
  id: string
  at: number
  /** Version of the game, such as 5.0.205.51942. */
  build?: string
  spot?: Located
  /** Air, weather and surroundings at the time. */
  environment: string
  note: string
  gone?: true
}
export type Photo = { id: string; caption: string; /** When the picture was taken, if the file says. */ at?: number }
export type Entry = {
  id: string
  system: SystemId
  /** Null for something in open space. The name is kept, because only the map of one system is loaded at a time. */
  world: { id: string; name: string } | null
  category: Category
  title: string
  /** Classification, in the player's words. */
  kind: string
  text: string
  /** The place on the map or in the journal that it belongs to, with the journal's key. */
  place?: { key: string; name: string }
  /** Oldest first, and never empty. The first is the discovery. */
  sightings: Sighting[]
  /** The first one is the cover. */
  photos: Photo[]
  createdAt: number
  changedAt: number
}

export const MOST = { title: 100, kind: 80, text: 10_000, environment: 1000, note: 2000, caption: 200, build: 40, photos: 24, sightings: 500 }

export const discovery = (e: Entry) => e.sightings[0]
export const inOrder = (list: Sighting[]) => [...list].sort((a, b) => a.at - b.at)
export const worldKey = (system: string, world: { id: string } | null) => `${system}/${world?.id ?? ''}`
export const keyOf = (e: Entry) => worldKey(e.system, e.world)

// ---------------------------------------------------------------- positions

/** Where a spot is on the ground of its world. Null in space, and on a world whose rotation is still unknown. */
export function groundKm(spot: Located): Vec | null {
  if (spot.frame === 'ground') return spot.km
  const body = spot.frame === 'unturned' && spot.body ? getBody(spot.body) : undefined
  return body?.rotationSpeedHours ? globalToLocalKm(spot.km.map((v) => v * 1000) as Vec, body, spot.at) : null
}

export function coordinates(spot: Located): string {
  const km = groundKm(spot)
  if (!km) return `XYZ ${spot.km.map((v) => v.toFixed(1)).join(' / ')} km`
  const { lat, lon } = latLonOf(km)
  return `${lat.toFixed(4)}° / ${lon.toFixed(4)}°`
}

/** Where to draw a sighting now. Null when its world is not on this map, or the app can't tell where on it. */
export function markAt(spot: Located, now: number): { position: Vec; containerId?: string; containerName?: string; localKm?: Vec } | null {
  if (spot.frame === 'space') return { position: spot.km.map((v) => v * 1000) as Vec }
  const body = spot.body ? getBody(spot.body) : undefined, km = groundKm(spot)
  const position = body && km && spotGlobal({ frame: 'ground', body: body.id, km }, now)
  return position ? { position, containerId: body.id, containerName: body.name, localKm: km } : null
}

// ---------------------------------------------------------------- reading the guide

export type Chapter = { category: Category; entries: Entry[] }
export type WorldPage = {
  key: string; system: SystemId; id: string | null; name: string
  entries: Entry[]; categories: number; photos: number
  /** Id of the picture for the contents page. */
  cover?: string
  /** What the journal knows, when the player has been there. */
  visits: number; lastAt: number
}

/** Every world with entries, and every world the journal says the player was on. Those with the most to read come first. */
export function contents(entries: Entry[], journal: Pick<Journal, 'worlds'>): WorldPage[] {
  const pages = new Map<string, WorldPage>()
  for (const w of Object.values(journal.worlds)) pages.set(w.key, { key: w.key, system: w.system, id: w.id, name: w.name, entries: [], categories: 0, photos: 0, visits: w.visits, lastAt: w.lastAt })
  for (const e of entries) {
    const key = keyOf(e)
    let page = pages.get(key)
    if (!page) pages.set(key, (page = { key, system: e.system, id: e.world?.id ?? null, name: e.world?.name ?? 'Open space', entries: [], categories: 0, photos: 0, visits: 0, lastAt: 0 }))
    page.entries.push(e)
  }
  for (const page of pages.values()) {
    page.categories = new Set(page.entries.map((e) => e.category)).size
    page.photos = page.entries.reduce((n, e) => n + e.photos.length, 0)
    page.cover = [...page.entries].sort((a, b) => b.createdAt - a.createdAt).find((e) => e.photos.length)?.photos[0].id
  }
  return [...pages.values()].sort((a, b) => b.entries.length - a.entries.length || b.lastAt - a.lastAt || a.name.localeCompare(b.name))
}

const words = (e: Entry) => [e.title, e.kind, e.text, CATEGORIES[e.category].name, e.world?.name ?? 'open space', e.place?.name, ...e.sightings.flatMap((s) => [s.environment, s.note, s.build]), ...e.photos.map((p) => p.caption)].join('\n').toLowerCase()
/** Entries that have every word somewhere, by title. */
export function search(entries: Entry[], query: string, category?: Category | null): Entry[] {
  const wanted = query.toLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter((e) => (!category || e.category === category) && (!wanted.length || ((text) => wanted.every((w) => text.includes(w)))(words(e)))).sort((a, b) => a.title.localeCompare(b.title))
}

/** Places of a world that the player was at and has not written about. Newest first. */
export function unwritten(entries: Entry[], journal: Pick<Journal, 'places'>, page: Pick<WorldPage, 'system' | 'id' | 'name'>): Visited[] {
  const written = new Set(entries.flatMap((e) => e.place?.key ?? []))
  return Object.values(journal.places).filter((p) => p.system === page.system && (page.id ? p.world === page.name : !p.world) && !written.has(p.key)).sort((a, b) => b.lastAt - a.lastAt)
}

/** 5.0 of 5.0.205.51942. Smaller changes seldom touch a world. */
export const patchOf = (build: string | undefined) => /^\s*(\d+\.\d+)/.exec(build ?? '')?.[1]
/** What the history says about whether it is still there: gone, or not looked at in the version being played. */
export function standing(e: Entry, build: string | null): { gone: Sighting } | { unchecked: string } | null {
  const last = e.sightings[e.sightings.length - 1]
  if (last.gone) return { gone: last }
  const now = patchOf(build ?? undefined), seen = patchOf(last.build)
  return now && seen && now !== seen ? { unchecked: seen } : null
}

// ---------------------------------------------------------------- checking what is read

const text = (v: unknown, most: number, least = 0): v is string => typeof v === 'string' && v.length >= least && v.length <= most
const time = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e14
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v)
const maybe = (ok: (v: unknown) => boolean, v: unknown) => v === undefined || ok(v)
const isLocated = (v: unknown) => isSpot(v) && time((v as Located).at) && Object.hasOwn(ORIGINS, (v as Located).by) && maybe(time, (v as Located).within)
const isSighting = (v: unknown) => { const s = (v ?? {}) as Sighting; return isId(s.id) && time(s.at) && maybe((b) => text(b, MOST.build), s.build) && maybe(isLocated, s.spot) && text(s.environment, MOST.environment) && text(s.note, MOST.note) && maybe((g) => g === true, s.gone) }
const isPhoto = (v: unknown) => { const p = (v ?? {}) as Photo; return isId(p.id) && text(p.caption, MOST.caption) && maybe(time, p.at) }

export function isEntry(v: unknown): v is Entry {
  const e = (v ?? {}) as Entry
  return isId(e.id) && isSystemId(e.system) && (e.world === null || (text(e.world?.id, 120, 1) && text(e.world.name, 120, 1))) && Object.hasOwn(CATEGORIES, e.category ?? '') &&
    text(e.title, MOST.title, 1) && text(e.kind, MOST.kind) && text(e.text, MOST.text) && maybe((p) => text((p as Entry['place'])?.key, 200, 1) && text((p as Entry['place'])!.name, 120, 1), e.place) &&
    Array.isArray(e.sightings) && e.sightings.length > 0 && e.sightings.length <= MOST.sightings && e.sightings.every(isSighting) && e.sightings.every((s, i, all) => !i || all[i - 1].at <= s.at) &&
    Array.isArray(e.photos) && e.photos.length <= MOST.photos && e.photos.every(isPhoto) && time(e.createdAt) && time(e.changedAt)
}

/** What is wrong with an entry the player wants to save, in words for them. */
export function problemOf(e: Entry, now: number): string | null {
  if (!e.title.trim()) return 'Give the entry a name.'
  if (e.sightings.some((s) => !time(s.at))) return 'Give the date you saw it.'
  if (e.sightings.some((s) => s.at > now + 60_000)) return 'The date is in the future.'
  return isEntry(e) ? null : 'Something in this entry can’t be saved. Shorten the text and try again.'
}
