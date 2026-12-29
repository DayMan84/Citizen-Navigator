import { plain } from './places'
import { isId, type Km, type Spot } from './rules'

/** A planned group operation. It holds what the commander wrote and drew, and never where any player is. */

export const ROLES = {
  Commander: 'Coordinates the operation', Scout: 'Reports locations and hazards', Escort: 'Protects assigned vessels', Miner: 'Records deposits',
  Hauler: 'Coordinates collection', Medic: 'Receives recovery requests', Surveyor: 'Maps assigned territory',
} as const
export type Role = keyof typeof ROLES
export const POINTS = { rally: 'Rally point', destination: 'Destination', hazard: 'Hazard', deposit: 'Deposit', note: 'Note' } as const
export type PointKind = keyof typeof POINTS
export const SHAPES = ['Line abreast', 'Column', 'Wedge', 'Loose'] as const

export type Point = Spot & { id: string; kind: PointKind; name: string; note: string }
/** Part of a world between two latitudes and two longitudes, in degrees. East is always above west, and can pass 180. */
export type Sector = { id: string; name: string; system: string; body: string; south: number; north: number; west: number; east: number }
/** Points of the plan in the order to visit them, and the members who fly it. */
export type Route = { id: string; name: string; stops: string[]; members: string[] }
export type Member = { id: string; callsign: string; role: Role; task: string; sectors: string[] }
export type Zone = Spot & { radiusKm: number }
export type Plan = {
  id: string
  name: string
  briefing: string
  startsAt: number | null
  members: Member[]
  points: Point[]
  sectors: Sector[]
  routes: Route[]
  /** Where the operation takes place. Members are told when they leave it. */
  zone: Zone | null
  formation: { shape: (typeof SHAPES)[number]; spacingM: number } | null
  savedAt: number
}

export const MOST = { members: 100, points: 200, sectors: 60, routes: 40, stops: 40, name: 60, text: 300, briefing: 4000 }
/** A file with every list full stays well under this. */
export const MAX_FILE = 1_000_000
/** Files with routes. Older versions of the app would drop those without a word, so they must refuse the file. */
const FORMAT = 2

const SYSTEMS = ['stanton', 'pyro', 'nyx']
export const isNumber = (v: unknown, low: number, high: number): v is number => typeof v === 'number' && v >= low && v <= high
export const isBody = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v)
export const line = (v: unknown, most: number) => (typeof v === 'string' ? plain(v).slice(0, most) : null)
/** Plain text that keeps its lines. */
export const lines = (v: unknown, most: number) => (typeof v === 'string' ? v.slice(0, most * 2).split(/\r?\n/).map(plain).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, most) : null)

export function readSpot(v: Spot): Spot | null {
  if (!SYSTEMS.includes(v.system) || (v.body !== null && !isBody(v.body))) return null
  if (!Array.isArray(v.km) || v.km.length !== 3 || !v.km.every((n) => isNumber(n, -1e9, 1e9))) return null
  return { system: v.system, body: v.body, km: [v.km[0], v.km[1], v.km[2]] }
}
export function readPoint(v: Point): Point | null {
  const spot = readSpot(v), name = line(v.name, MOST.name), note = line(v.note, MOST.text)
  return spot && isId(v.id) && Object.hasOwn(POINTS, v.kind) && name !== null && note !== null ? { id: v.id, kind: v.kind, name, note, ...spot } : null
}
function readSector(v: Sector): Sector | null {
  const name = line(v.name, MOST.name)
  if (!isId(v.id) || name === null || !SYSTEMS.includes(v.system) || !isBody(v.body)) return null
  if (!isNumber(v.south, -90, 90) || !isNumber(v.north, v.south, 90) || !isNumber(v.west, -180, 180) || !isNumber(v.east, v.west, v.west + 360)) return null
  return { id: v.id, name, system: v.system, body: v.body, south: v.south, north: v.north, west: v.west, east: v.east }
}
function readMember(v: Member, sectors: Set<string>): Member | null {
  const callsign = line(v.callsign, MOST.name), task = line(v.task, MOST.text)
  if (!isId(v.id) || callsign === null || task === null || !Object.hasOwn(ROLES, v.role) || !Array.isArray(v.sectors)) return null
  return { id: v.id, callsign, role: v.role, task, sectors: [...new Set(v.sectors)].filter((id) => sectors.has(id)) }
}
/** Leaves out stops that are gone, and a stop right after itself. */
export const tidyStops = (stops: string[], known: Set<string>) => stops.filter((id) => known.has(id)).filter((id, i, all) => id !== all[i - 1])
function readRoute(v: Route, points: Set<string>, members: Set<string>): Route | null {
  const name = line(v.name, MOST.name)
  if (!isId(v.id) || name === null || !Array.isArray(v.stops) || v.stops.length > MOST.stops || !Array.isArray(v.members)) return null
  return { id: v.id, name, stops: tidyStops(v.stops, points), members: [...new Set(v.members)].filter((id) => members.has(id)) }
}
/** Every entry, or null when one is wrong, comes twice, or there are too many. */
export function readAll<T extends { id: string }>(v: unknown, most: number, read: (item: T) => T | null): T[] | null {
  if (!Array.isArray(v) || v.length > most) return null
  const list = v.map((item) => (item && typeof item === 'object' ? read(item as T) : null))
  return list.every((item) => item !== null) && new Set(list.map((item) => item!.id)).size === list.length ? (list as T[]) : null
}

/** A plan with only the fields it should have, or null when something is wrong with it. */
export function readPlan(v: unknown): Plan | null {
  const p = v as Plan
  if (!p || typeof p !== 'object' || !isId(p.id) || !isNumber(p.savedAt, 0, 1e14)) return null
  const name = line(p.name, MOST.name), briefing = lines(p.briefing, MOST.briefing)
  if (name === null || briefing === null || !(p.startsAt === null || isNumber(p.startsAt, 0, 1e14))) return null
  const sectors = readAll<Sector>(p.sectors, MOST.sectors, readSector), points = readAll<Point>(p.points, MOST.points, readPoint)
  if (!sectors || !points) return null
  const known = new Set(sectors.map((s) => s.id))
  const members = readAll<Member>(p.members, MOST.members, (m) => readMember(m, known))
  if (!members) return null
  // Plans from before there were routes have none.
  const at = new Set(points.map((v) => v.id)), who = new Set(members.map((m) => m.id))
  const routes = p.routes === undefined ? [] : readAll<Route>(p.routes, MOST.routes, (r) => readRoute(r, at, who))
  if (!routes) return null
  let zone: Zone | null = null
  if (p.zone !== null) {
    const spot = p.zone && typeof p.zone === 'object' ? readSpot(p.zone) : null
    if (!spot || !isNumber(p.zone.radiusKm, 0.1, 1e8)) return null
    zone = { ...spot, radiusKm: p.zone.radiusKm }
  }
  let formation: Plan['formation'] = null
  if (p.formation !== null) {
    if (!SHAPES.includes(p.formation?.shape) || !isNumber(p.formation.spacingM, 1, 1e6)) return null
    formation = { shape: p.formation.shape, spacingM: p.formation.spacingM }
  }
  return { id: p.id, name: name || 'Operation', briefing, startsAt: p.startsAt, members, points, sectors, routes: routes.filter((r) => r.stops.length > 1), zone, formation, savedAt: p.savedAt }
}

export const writeFile = (plan: Plan) => JSON.stringify({ app: 'citizen-navigator', kind: 'operation', format: plan.routes.length ? FORMAT : 1, plan: readPlan(plan) }, null, 1)
/** The plan in a file, or what is wrong with the file. */
export function readFile(text: string): Plan | string {
  if (text.length > MAX_FILE) return 'This file is too large to be an operation.'
  let v: { kind?: unknown; format?: unknown; plan?: unknown } | null
  try { v = JSON.parse(text) } catch { return 'This file is not an operation.' }
  if (v?.kind !== 'operation') return 'This file is not an operation.'
  if (typeof v.format === 'number' && v.format > FORMAT) return 'This operation needs a newer version of the app.'
  return readPlan(v.plan) ?? 'This operation file is damaged.'
}

// ---------------------------------------------------------------- sectors

const DEG = 180 / Math.PI
/** Splits a whole world into this many parts of exactly the same area, in bands from north to south. */
export function divide(count: number): Pick<Sector, 'south' | 'north' | 'west' | 'east'>[] {
  const bands = Math.max(1, Math.round(Math.sqrt(Math.PI * count) / 2))
  const upTo = Array.from({ length: bands + 1 }, (_, i) => Math.round((count * (1 - Math.cos((Math.PI * i) / bands))) / 2))
  // The share of a sphere above a latitude is (1 - sin) / 2.
  const lat = (cells: number) => Math.asin(1 - (2 * cells) / count) * DEG
  return upTo.slice(1).flatMap((end, i) => {
    const across = end - upTo[i]
    return Array.from({ length: across }, (_, c) => ({ north: lat(upTo[i]), south: lat(end), west: -180 + (360 * c) / across, east: -180 + (360 * (c + 1)) / across }))
  })
}
/** Degrees of a place on the ground, measured like a sector's edges. */
export const degreesOf = ([x, y, z]: Km) => ({ lat: Math.asin(z / Math.hypot(x, y, z)) * DEG, lon: Math.atan2(y, x) * DEG })
/** A place on the edge between two sectors belongs to the eastern one. */
export function inSector(s: Sector, km: Km) {
  const { lat, lon } = degreesOf(km)
  return lat >= s.south && lat <= s.north && [lon - 360, lon, lon + 360].some((l) => l >= s.west && l < s.east)
}
/** A point on the ground of a world of this radius. */
export function atDegrees(lat: number, lon: number, radiusKm: number): Km {
  const a = lat / DEG, o = lon / DEG
  return [radiusKm * Math.cos(a) * Math.cos(o), radiusKm * Math.cos(a) * Math.sin(o), radiusKm * Math.sin(a)]
}
/** The middle of a sector. One that goes all the way round a pole has its middle at that pole. */
export function middleOf(s: Sector, radiusKm: number): Km {
  const round = s.east - s.west >= 360
  if (round && s.north === 90 && s.south > -90) return atDegrees(90, 0, radiusKm)
  if (round && s.south === -90 && s.north < 90) return atDegrees(-90, 0, radiusKm)
  const up = (Math.sin(s.south / DEG) + Math.sin(s.north / DEG)) / 2
  return atDegrees(Math.asin(up) * DEG, (s.west + s.east) / 2, radiusKm)
}
