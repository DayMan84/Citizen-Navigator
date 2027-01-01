import type { Frame } from '../../electron/services/telemetry'
import { findShip } from '@/data/ships'
import { getAllPlaces, getBody, getDataVersion, getJumpPoints, distanceMeters, inSystem, type MapPlace } from '@/data/stanton'
import { SYSTEM_IDS } from '@/data/systems'
import { containerForPoint, currentGlobalPosition, globalToLocalKm } from './frames'
import { isHostile } from './hostile'
import { GATE_RANK, RANKS, gLimitFor, stopsLeft, type Gate, type Offer, type Spot, type Stop, type Trip } from './passengers'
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
/** For each map that is loaded. */
const maps = new Map<number, { ports: Port[]; made: Map<string, { count: number; queue: Route[] }> }>()
function onMap() {
  let map = maps.get(getDataVersion())
  if (!map) {
    map = { made: new Map(), ports: getAllPlaces().flatMap((place) => {
      const kind = portKind(place)
      return kind && !isHostile(place) ? [{ place, kind }] : []
    }) }
    if (maps.size > 8) maps.clear()
    maps.set(getDataVersion(), map)
  }
  return map
}
/** Where flights leave and land. Never in hostile territory, not even when the player is on the way there. */
export const getPorts = (): Port[] => onMap().ports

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
  const id = `${port.place.id}|${slot}`, { made } = onMap()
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

// ---------------------------------------------------------------- jump gates

/** In the tunnel. The recorded jump from Stanton to Pyro took 95 seconds from going in to coming out. */
export const TUNNEL_S = 95
/** From the end of the quantum jump into the gate: flying up to it, lining up and opening it. A guess. */
export const GATE_S = 120
/** The share of a full tank that the recorded jump through the tunnel used. */
const TUNNEL_FUEL = 0.2
/** Ours to choose: each gate on the way pays this much more, as a share of the same flight without one. */
export const GATE_PAY = 0.5
export const gatePay = (gates: number) => 1 + GATE_PAY * gates

/** The jump point on the loaded map that leads to another system. */
export const gateTo = (system: string) => getJumpPoints().find((p) => p.linkSystem === system)
/** A small craft without a quantum drive of its own can't go through a gate. The list has every ship with one. */
export const canJump = (drive: Drive) => drive.from !== 'typical'

/** Where a flight has to go next while it is in `system`: the gate, when its next stop is in another one. Null when it is not, or while that map is not loaded. */
export function gateFor(t: Pick<Trip, 'offer' | 'sights'>, system: string): Gate | null {
  const to = stopsLeft(t)[0].system
  const gate = to === system ? undefined : inSystem(system, () => gateTo(to))
  return gate ? { id: gate.id, name: gate.name, system, to } : null
}
/** What a flight still passes in `system`: its stops there, up to the gate when it goes on in another one. */
export function stretchIn(t: Pick<Trip, 'offer' | 'sights'>, system: string): Stop[] {
  const left = stopsLeft(t), end = left.findIndex((s) => s.system !== system)
  if (end < 0) return left
  const gate = inSystem(system, () => gateTo(left[end].system))
  return [...left.slice(0, end), ...(gate ? [{ id: gate.id, name: gate.name, system }] : [])]
}

export type Node = { system: string; place: MapPlace; /** Metres left to fly by hand after the jump there. */ handM?: number }
/** A way past places in one system or several, through the gates between them. Null while a map is missing. */
export function pathOf(nodes: Node[], drive: Drive, at: number): { metres: number; s: number; gates: number } | null {
  let metres = 0, s = 0, gates = 0
  const hop = (system: string, a: MapPlace, b: MapPlace, handM = 0) => inSystem(system, () => {
    const from = currentGlobalPosition(a, at), to = currentGlobalPosition(b, at)
    metres += distanceMeters(from, to)
    s += hopS(from, to, drive, handM)
  })
  for (const [i, b] of nodes.entries()) {
    const a = nodes[i - 1]
    if (!a) continue
    if (a.system === b.system) {
      hop(a.system, a.place, b.place, b.handM)
      continue
    }
    const out = inSystem(a.system, () => gateTo(b.system)), back = inSystem(b.system, () => gateTo(a.system))
    if (!out || !back) return null
    hop(a.system, a.place, out)
    s += GATE_S + TUNNEL_S
    gates++
    hop(b.system, back, b.place, b.handM)
  }
  return { metres, s, gates }
}
/** Seconds lost on the way to fill up again. */
export const fuelStopsS = (metres: number, drive: Drive, gates = 0) => (drive.fullM ? Math.floor(metres / drive.fullM + gates * TUNNEL_FUEL) * (REFUEL_S + drive.readyS + drive.loss) : 0)

/** How long a flight should take from take-off to landing, to the next ten seconds. */
export function expectedS(r: Pick<Route, 'from' | 'to'>, drive: Drive, at: number) {
  const a = currentGlobalPosition(r.from.place, at), b = currentGlobalPosition(r.to.place, at)
  return roundedS(r, drive, hopS(a, b, drive, 0, fuelStopsS(distanceMeters(a, b), drive)))
}
function roundedS(r: Pick<Route, 'from' | 'to'>, drive: Drive, wayS: number) {
  const plain = (LEAVE_S[r.from.kind] + LAND_S[r.to.kind]) * (TYPICAL_CRUISE / drive.cruise) + wayS
  return Math.ceil((plain + gentleS(plain)) / 10) * 10
}

/** The flight time of a flight already taken, in another ship. */
export function etaIn(o: Offer, drive: Drive, at: number) {
  const [from, to] = [o.from, o.to].map((s) => inSystem(s.system, () => getPorts().find((p) => p.place.id === s.id)))
  if (!from || !to) return undefined
  if (o.from.system === o.to.system) return inSystem(o.from.system, () => expectedS({ from, to }, drive, at))
  const way = pathOf([{ system: o.from.system, place: from.place }, { system: o.to.system, place: to.place }], drive, at)
  return way ? roundedS({ from, to }, drive, way.s + fuelStopsS(way.metres, drive, way.gates)) : undefined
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

/** Flights to each of the other systems. Ours to choose. People fly that far to a city or a station, not to an outpost. */
const GATE_FLIGHTS: Record<PortKind, [number, number]> = { city: [1, 2], station: [1, 2], stop: [1, 1], outpost: [0, 1] }
/** The flights from a port through the jump gates, for a pilot and a ship that may take them. Needs the maps of the other systems. */
export function gateOffersAt(port: Port, o: Omit<Parameters<typeof offersAt>[1], 'shown'> & { /** Asked with the map of that system in place. */ shownIn?: (system: string, p: MapPlace) => boolean }): Listed[] {
  if (o.rank < GATE_RANK || !canJump(o.drive)) return []
  const slot = slotAt(o.now), at = slot * SLOT_MS, limit = Math.min(seatsFor(o.room, o.rank), port.kind === 'outpost' ? OUTPOST_MOST : Infinity)
  if (limit < 1) return []
  return SYSTEM_IDS.filter((s) => s !== o.system).flatMap((system) => {
    const id = `${port.place.id}|${slot}|${system}`, [low, high] = GATE_FLIGHTS[port.kind]
    const count = low + Math.floor(dice(id)() * (high - low + 1))
    const bound = inSystem(system, () => getPorts().filter((p) => p.kind !== 'outpost' && (o.shownIn?.(system, p.place) ?? true)).map((to) => {
      const next = dice(`${id}|${to.place.id}`)
      // Where the route of the player leads says nothing here: it never leaves the system.
      return { turn: -Math.log(1 - next()) / PULL[to.kind], to, share: 0.25 + 0.75 * next(), match: matchOf(to.place, { route: [], contract: o.goals.contract }) }
    }).sort((x, y) => x.turn - y.turn)) ?? []
    return bound.filter((b, i) => i < count || b.match).flatMap(({ to, share, match }): Listed[] => {
      const flight = `${id}|${to.place.id}`, passengers = Math.max(1, Math.round(limit * share))
      const way = o.taken?.includes(flight) ? null : pathOf([{ system: o.system, place: port.place }, { system, place: to.place }], o.drive, at)
      return way ? [{
        id: flight, from: stopOf(port, o.system), to: stopOf(to, system), passengers, metres: way.metres, gates: way.gates, kind: to.kind, match,
        loadS: loadS(passengers), unloadS: unloadS(passengers), party: passengers >= PARTY_LEAST && dice(`${flight}|party`)() < PARTY_CHANCE,
        etaS: roundedS({ from: port, to }, o.drive, way.s + fuelStopsS(way.metres, o.drive, way.gates)),
        points: Math.round(pointsFor(passengers, way.metres) * gatePay(way.gates)),
      }] : []
    })
  }).sort((a, b) => Number(Boolean(b.match)) - Number(Boolean(a.match)) || b.points - a.points)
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
