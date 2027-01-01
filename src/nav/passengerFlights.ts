import type { Frame } from '../../electron/services/telemetry'
import { findShip } from '@/data/ships'
import { getAllPlaces, getBody, getDataVersion, distanceMeters, type MapPlace } from '@/data/stanton'
import { containerForPoint, currentGlobalPosition, globalToLocalKm } from './frames'
import { isHostile } from './hostile'
import { RANKS, gLimitFor, type Offer, type Spot, type Stop } from './passengers'
import { firstObstruction } from './qtRoute'
import { REFUEL_S, jumpS, type Drive } from './routePlan'
import { currentSystem, resolve } from './telemetry'

/** Virtual passenger flights, worked out from the map alone. The same place offers everyone the same routes for half an hour. */

/** Room on board (scripts/build-cabins.mjs). */
export type Cabin = { id: string; name: string; /** From 1 for a runabout to 6 for a capital ship. */ size?: number; /** Seats for passengers. */ room: number; from?: 'seats' | 'estimate'; /** A luxury, touring or exploration ship, which can fly tours. */ touring?: boolean }
let loading: Promise<Cabin[]> | null = null
export function loadCabins() {
  loading ??= fetch('/data/cabins.json')
    .then((res) => {
      if (!res.ok) throw new Error(`Cabin data: ${res.status}`)
      return res.json() as Promise<{ cabins: Cabin[] }>
    })
    .then((d) => d.cabins)
    .catch((err) => {
      loading = null
      throw err
    })
  return loading
}
/** A ship nobody has listed yet can still take a couple of people. */
const UNKNOWN_ROOM = 2
export const roomIn = (c: Cabin | undefined) => c?.room ?? UNKNOWN_ROOM

/** Room in a ship, by its code or its name. */
export const roomOf = (cabins: Cabin[], ship: { key: string; name: string }) => roomIn(findShip(cabins, ship.key) ?? findShip(cabins, ship.name))

/** The g its passengers put up with. Nothing for a ship nobody has listed. */
export function limitOf(cabins: Cabin[] | null, ship: { key: string; name: string }) {
  const c = cabins && (findShip(cabins, ship.key) ?? findShip(cabins, ship.name))
  return c ? gLimitFor(c.size) : undefined
}

export type PortKind = 'city' | 'station' | 'stop' | 'outpost'
export const PORT_NAMES: Record<PortKind, string> = { city: 'Landing zone', station: 'Station', stop: 'Rest stop', outpost: 'Outpost' }
const STATIONS = new Set(['Everus Harbor', 'Baijini Point', 'Port Tressler', 'Seraphim Station', 'Orbituary', 'Ruin Station'])
const OUTPOSTS = new Set(['Outpost', 'Underground Facility', 'Distribution Center', 'Settlement'])
/** Kinds of outpost that are not much of a place to land with passengers. */
const NOT_A_PORT = /shelter|moraine base|MIC-L1-A |jumptown|abandoned|derelict|event|\[/i

export function portKind(p: Pick<MapPlace, 'name' | 'kind' | 'poiType' | 'qtMarker'>): PortKind | null {
  if (NOT_A_PORT.test(p.name) || (p.kind !== 'qt' && p.kind !== 'poi' && p.kind !== 'station')) return null
  if (STATIONS.has(p.name) || /^grim ?hex$/i.test(p.name)) return 'station'
  if (p.poiType === 'Landing Zone' && p.kind === 'qt') return 'city'
  if (p.poiType === 'RestStop' || p.name.startsWith('R&R ')) return 'stop'
  // Only outposts with their own quantum marker, which leaves out ruins and event sites.
  return p.kind === 'qt' && OUTPOSTS.has(p.poiType ?? '') ? 'outpost' : null
}

export type Port = { place: MapPlace; kind: PortKind }
let version = -1
let list: Port[] = []
let made = new Map<string, { count: number; queue: Route[] }>()
/** Where flights leave and land. Never in hostile territory, not even when the player is on the way there. */
export function getPorts(): Port[] {
  if (version !== getDataVersion()) {
    version = getDataVersion()
    made = new Map()
    list = getAllPlaces().flatMap((place) => {
      const kind = portKind(place)
      return kind && !isHostile(place) ? [{ place, kind }] : []
    })
  }
  return list
}

const plain = (s: string) => s.toLowerCase().replace(/^r&r /, '').replace(/[^a-z0-9]/g, '')
/** Counts as being at a port when only a position says so. */
const NEAR_M = 5000
type Where = { system: string; pos: [number, number, number] | null; at: number }

/** The port the player is at, or null. */
export function portHere(f: Frame | undefined, where: Where): Port | null {
  const ports = getPorts()
  if (f?.actor && f.qt?.state !== 4) {
    for (const l of [...f.locations].reverse()) {
      const place = resolve(l)
      if (place?.kind === 'planet' || place?.kind === 'moon') break
      const port = place && ports.find((p) => p.place.id === place.id)
      if (port) return port
    }
  }
  if (!where.pos || f?.qt?.state === 4) return null
  let best: Port | null = null, least = NEAR_M
  for (const p of ports) {
    const d = distanceMeters(where.pos, currentGlobalPosition(p.place, where.at))
    if (d < least) [best, least] = [p, d]
  }
  return best
}

/** Close enough on open ground for people to walk from one ship to the other. */
const WALK_M = 1000
/** Where the ship under the player stands, to find it again once the world has turned. */
export function spotHere(f: Frame, where: Where): Spot | null {
  const port = portHere(f, where)
  if (port) return { port: stopOf(port, where.system) }
  const body = where.pos && f.flight?.landed ? containerForPoint(where.pos) : null
  return body ? { ground: { body: body.id, km: globalToLocalKm(where.pos!, body, where.at) } } : null
}
export function isBeside(spot: Spot, f: Frame, where: Where) {
  if (spot.port) return isAt(spot.port, f, where)
  const body = spot.ground && where.pos && f.flight?.landed ? getBody(spot.ground.body) : undefined
  if (!body) return false
  const km = globalToLocalKm(where.pos!, body, where.at)
  return Math.hypot(...km.map((v, i) => v - spot.ground!.km[i])) * 1000 < WALK_M
}

/** Whether the player is at one stop, even while the map shows another system. */
export function isAt(stop: Stop, f: Frame | undefined, where: Where) {
  const system = f && currentSystem(f)
  if (f?.qt?.state === 4 || (system && system !== stop.system)) return false
  if (f?.locations.some((l) => l.id === stop.id || plain(l.name) === plain(stop.name) || resolve(l)?.id === stop.id)) return true
  const place = where.system === stop.system ? getBody(stop.id) : undefined
  return !!(place && where.pos && distanceMeters(where.pos, currentGlobalPosition(place, where.at)) < NEAR_M)
}

/** Repeatable random numbers from 0 to 1 for a text. */
export function dice(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const SLOT_MS = 30 * 60_000
export const slotAt = (now: number) => Math.floor(now / SLOT_MS)
/** Fewest and most flights leaving each kind of port, and how much each draws people. */
const FLIGHTS: Record<PortKind, [number, number]> = { city: [6, 9], station: [4, 7], stop: [2, 5], outpost: [1, 2] }
const PULL: Record<PortKind, number> = { city: 12, station: 6, stop: 2, outpost: 0.4 }
/** From an outpost people go to town, and rarely on to another outpost. */
const PULL_FROM_OUTPOST: Record<PortKind, number> = { city: 12, station: 8, stop: 2, outpost: 0.1 }
const FAR_M = 10e9
/** How many flights carry a party group, and how many people make one. */
const PARTY_CHANCE = 0.25
const PARTY_LEAST = 4
/** Getting off takes at least as long as the attendant's goodbye. */
const UNLOAD_LEAST_S = 30
export const OUTPOST_MOST = 6

export type Route = { id: string; from: Port; to: Port; /** Share of the seats asked for. */ share: number }

/** Which places the player may hear of. The fog hides the others, on the board as on the map. */
export type Shown = (p: MapPlace) => boolean

/**
 * Flights leaving a port, before any ship is known. Every other port gets a place in the queue by chance and by how
 * much it draws, and the first ones fly. So a place that comes out of the fog joins without mixing up the others.
 */
export function routesFrom(port: Port, slot: number, shown: Shown = () => true): Route[] {
  const id = `${port.place.id}|${slot}`
  let known = made.get(id)
  if (!known) {
    const pull = port.kind === 'outpost' ? PULL_FROM_OUTPOST : PULL
    const [low, high] = FLIGHTS[port.kind]
    known = {
      count: low + Math.floor(dice(id)() * (high - low + 1)),
      queue: getPorts().filter((p) => p !== port).map((to) => {
        const next = dice(`${id}|${to.place.id}`)
        const weight = pull[to.kind] / (1 + distanceMeters(port.place.position, to.place.position) / FAR_M)
        return { turn: -Math.log(1 - next()) / weight, id: `${id}|${to.place.id}`, from: port, to, share: 0.25 + 0.75 * next() }
      }).sort((x, y) => x.turn - y.turn),
    }
    // Older half hours are of no use any more.
    if (made.size > 2000) made.clear()
    made.set(id, known)
  }
  return known.queue.filter((r) => shown(r.to.place)).slice(0, known.count)
}

export const seatsFor = (room: number, rank: number) => Math.min(room, RANKS[rank].most)

export const stopOf = (p: Port, system: string): Stop => ({ id: p.place.id, name: p.place.name.replace(/^R&R /, ''), system })
/** Seconds from take-off to the jump, and from the end of the jump to standing still, for a typical ship. Ours to choose. */
export const LEAVE_S: Record<PortKind, number> = { city: 180, station: 60, stop: 60, outpost: 120 }
export const LAND_S: Record<PortKind, number> = { city: 240, station: 120, stop: 120, outpost: 180 }
/** What a typical ship averages by hand, in metres a second. */
export const TYPICAL_CRUISE = 660
/** John's: a minute to speed up and slow down without throwing anyone about, or two on a long flight. Where long begins is ours. */
const LONG_S = 600
export const gentleS = (s: number) => (s < LONG_S ? 60 : 120)
/** Seconds from one place to the next, by quantum or by hand. `handM` is what is left to fly after the jump. */
export function hopS(a: [number, number, number], b: [number, number, number], drive: Drive, handM = 0, stopsS = 0) {
  const metres = distanceMeters(a, b)
  let jump = jumpS(metres, drive) + handM / drive.cruise + stopsS
  // With a world in the way it takes another jump, around it.
  const body = firstObstruction(a, b)
  if (body) jump += jumpS(2 * (body.radiusKm ?? 0) * 1000, drive)
  return Math.min(jump, metres / drive.cruise)
}
/** How long a flight should take from take-off to landing, to the next ten seconds. */
export function expectedS(r: Pick<Route, 'from' | 'to'>, drive: Drive, at: number) {
  const a = currentGlobalPosition(r.from.place, at), b = currentGlobalPosition(r.to.place, at)
  const fuelStops = drive.fullM ? Math.floor(distanceMeters(a, b) / drive.fullM) * (REFUEL_S + drive.readyS + drive.loss) : 0
  const ends = (LEAVE_S[r.from.kind] + LAND_S[r.to.kind]) * (TYPICAL_CRUISE / drive.cruise)
  const plain = ends + hopS(a, b, drive, 0, fuelStops)
  return Math.ceil((plain + gentleS(plain)) / 10) * 10
}

/** The flight time of a flight already taken, in another ship. */
export function etaIn(o: Offer, drive: Drive, at: number) {
  const [from, to] = [o.from, o.to].map((s) => getPorts().find((p) => p.place.id === s.id))
  return from && to ? expectedS({ from, to }, drive, at) : undefined
}

export const loadS = (passengers: number) => 15 + 3 * passengers
export const unloadS = (passengers: number) => Math.max(UNLOAD_LEAST_S, Math.round(loadS(passengers) * 0.6))
/** Ours to choose. A Cadet needs about ten good flights for the next rank, and Captain takes a few hundred. */
export const pointsFor = (passengers: number, metres: number) => (8 + 8 * Math.sqrt(passengers)) * (1 + 0.8 * Math.min(1, Math.sqrt(metres / 60e9)))

/** A flight for this ship and pilot. Null when there is no room for anyone. */
export function offerFor(r: Route, { room, rank, system, slot, drive }: { room: number; rank: number; system: string; slot: number; drive: Drive }): Offer | null {
  const small = r.from.kind === 'outpost' || r.to.kind === 'outpost'
  const limit = Math.min(seatsFor(room, rank), small ? OUTPOST_MOST : Infinity)
  if (limit < 1) return null
  const passengers = Math.max(1, Math.round(limit * r.share))
  const at = slot * SLOT_MS
  const metres = distanceMeters(currentGlobalPosition(r.from.place, at), currentGlobalPosition(r.to.place, at))
  return {
    id: r.id, from: stopOf(r.from, system), to: stopOf(r.to, system), passengers, metres,
    loadS: loadS(passengers), unloadS: unloadS(passengers), party: passengers >= PARTY_LEAST && dice(`${r.id}|party`)() < PARTY_CHANCE, etaS: expectedS(r, drive, at),
    points: Math.round(pointsFor(passengers, metres)),
  }
}

/** Where the player is already going: the set destination, the next stops, and the places a tracked contract names. */
export type Goals = { route: string[]; contract?: { title: string; objective: string } }
export type Match = 'route' | 'contract'
export type Listed = Offer & { match?: Match; kind: PortKind }

export function matchOf(p: MapPlace, goals: Goals): Match | undefined {
  if (goals.route.includes(p.id)) return 'route'
  const text = goals.contract && plain(`${goals.contract.objective} ${goals.contract.title}`)
  if (!text) return
  // A rest stop goes by its code or its own name.
  const [, code, name] = p.name.replace(/^R&R /, '').match(/^([A-Z]{3}\d?-L\d)(?:-[A-Z])? (.+)$/) ?? [undefined, undefined, p.name]
  return [code, name].some((n) => n && plain(n).length >= 5 && text.includes(plain(n))) ? 'contract' : undefined
}

/** The flights on the board at a port, those going the player's way first. */
export function offersAt(port: Port, o: { room: number; rank: number; system: string; now: number; drive: Drive; goals: Goals; taken?: string[]; shown?: Shown }): Listed[] {
  const slot = slotAt(o.now)
  const routes: Route[] = routesFrom(port, slot, o.shown)
  // Someone always wants to go where the player is going anyway.
  for (const p of getPorts()) {
    if (p !== port && (o.shown?.(p.place) ?? true) && matchOf(p.place, o.goals) && !routes.some((r) => r.to === p)) {
      const id = `${port.place.id}|${slot}|${p.place.id}`
      routes.push({ id, from: port, to: p, share: 0.25 + 0.75 * dice(id)() })
    }
  }
  const order = { route: 0, contract: 1 }
  return routes.flatMap((r) => {
    const offer = o.taken?.includes(r.id) ? null : offerFor(r, { ...o, slot })
    return offer ? [{ ...offer, match: matchOf(r.to.place, o.goals), kind: r.to.kind }] : []
  }).sort((a, b) => (a.match ? order[a.match] : 2) - (b.match ? order[b.match] : 2) || b.points - a.points)
}

/** How many people each kind of port sends, compared with the others. */
const CROWD: Record<PortKind, number> = { city: 1, station: 0.8, stop: 0.5, outpost: 0.2 }
/** Everything leaving every port right now, for the traffic map. */
export function traffic(now: number, shown: Shown = () => true) {
  const slot = slotAt(now)
  return getPorts().filter((p) => shown(p.place)).map((port) => {
    const routes = routesFrom(port, slot, shown)
    return { port, flights: routes.length, routes: routes.map((r) => ({ to: r.to, weight: r.share * Math.min(CROWD[port.kind], CROWD[r.to.kind]) })) }
  })
}
