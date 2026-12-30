import { distanceMeters, getAllPlaces, getBodies, getBody, type MapPlace } from '@/data/stanton'
import type { Ore } from '@/data/ores'
import { findShip, type Ship } from '@/data/ships'
import { globalOf } from '@/nav/danger'
import { BRAKING_M, SLOP_M, closest } from '@/nav/dropOut'
import { currentGlobalPosition, isSurfaceOffset } from '@/nav/frames'
import { arrivalRadiusM } from '@/nav/liveNav'
import { firstObstruction, type QtHop, type QtRoutePlan } from '@/nav/qtRoute'
import { sunAt, type Sun } from '@/nav/sun'
import { RADIUS_KM, isLive, levelOf, type Area } from '../../server/rules'

type Vec3 = [number, number, number]

export const MODES = ['fastest', 'efficient', 'cautious', 'daylight', 'explorer', 'mining', 'stealth', 'custom'] as const
export type RouteMode = (typeof MODES)[number]
export const MODE_LABELS: Record<RouteMode, string> = { fastest: 'Fastest', efficient: 'Efficient', cautious: 'Cautious', daylight: 'Daylight', explorer: 'Explorer', mining: 'Mining', stealth: 'Stealth', custom: 'Custom' }
export const MODE_HINTS: Record<RouteMode, string> = {
  fastest: 'Shortest estimated travel time',
  efficient: 'Least quantum fuel',
  cautious: 'Keeps away from reported danger',
  daylight: 'Says when to leave to land in daylight',
  explorer: 'Stops at places worth seeing on the way',
  mining: 'Stops where the rocks are good',
  stealth: 'Keeps away from stations, rest stops and cities',
  custom: 'Your own mix',
}

/** 0 to 10 each. */
export type Mix = { time: number; fuel: number; safety: number; quiet: number; sights: number; ore: number; daylight: boolean }
export const DEFAULT_MIX: Mix = { time: 5, fuel: 3, safety: 5, quiet: 0, sights: 0, ore: 0, daylight: false }

/** What the plan costs, in seconds: a gigametre of fuel, one full danger, one busy place. */
type Weights = { time: number; fuel: number; risk: number; busy: number; sights: number; ore: number; daylight: boolean }
/** How many seconds of detour a full danger is worth to someone who wants to avoid it. */
const RISK_S = 1200
const BUSY_S = 600
export function weightsOf(mode: RouteMode, mix: Mix): Weights {
  const none = { time: 1, fuel: 0, risk: 0, busy: 0, sights: 0, ore: 0, daylight: false }
  switch (mode) {
    // A little time, so that nobody spends ten seconds to save a tenth of a gigametre.
    case 'efficient': return { ...none, time: 0.1, fuel: 10 }
    case 'cautious': return { ...none, risk: RISK_S }
    case 'daylight': return { ...none, daylight: true }
    case 'explorer': return { ...none, sights: 1 }
    case 'mining': return { ...none, ore: 1 }
    case 'stealth': return { ...none, busy: BUSY_S }
    case 'custom': return { time: Math.max(0.02, mix.time / 5), fuel: mix.fuel * 2, risk: (mix.safety / 5) * RISK_S, busy: (mix.quiet / 5) * BUSY_S, sights: mix.sights / 5, ore: mix.ore / 5, daylight: mix.daylight }
    default: return none
  }
}

export type Drive = {
  name?: string
  /** `measured` in the player's own jumps, from the `ship`'s stock drive, or a `typical` small ship. */
  from: 'measured' | 'ship' | 'typical'
  speed: number
  loss: number
  /** Spooling, lining up and calibrating before every jump. */
  readyS: number
  cruise: number
  /** Metres on a full tank, and with what is left in it. */
  fullM: number | null
  rangeM: number | null
}
export type Learned = { speed?: number; fullM?: number }
/** Lining up and calibrating. Provisional, as it depends on the pilot. */
const ALIGN_S = 12
/** Average share of the top speed when flying by hand, with the climb, the descent and the air. Provisional. */
const BY_HAND = 0.6

export function driveFor(ships: Ship[], name: string | undefined, fuel: number | null | undefined, learned: Learned = {}): Drive {
  const ship = findShip(ships, name)
  const fullM = learned.fullM ?? (ship ? ship.rangeGm * 1e9 : null)
  return {
    name: ship?.name ?? name, from: learned.speed ? 'measured' : ship ? 'ship' : 'typical',
    speed: learned.speed ?? ship?.speed ?? 200e6, loss: ship?.loss ?? 18, readyS: (ship?.spool ?? 5) + ALIGN_S,
    cruise: (ship?.cruise ?? 1100) * BY_HAND, fullM, rangeM: fullM != null && fuel != null ? fullM * fuel : null,
  }
}

export function jumpS(metres: number, d: Drive) {
  const full = d.speed * d.loss
  // A short jump slows down again before it reaches full speed.
  return d.readyS + (metres >= full ? metres / d.speed + d.loss : 2 * Math.sqrt((metres * d.loss) / d.speed))
}

// ---------------------------------------------------------------- danger and people

/** Being pulled out on the way past is less likely than meeting someone where the jump ends. */
const PASSING = 0.35
/** Someone who comes out of a jump near an area can still be followed from it. */
const END_KM = RADIUS_KM + 25
/** Halves the weight of a report over its day. */
const weightOf = (a: Area, now: number) => (levelOf(a) === 'red' ? 1 : 0.4) * (1 - Math.min(1, Math.max(0, now - a.lastAt) / 86_400_000) / 2)

export type Leg = { from: Vec3; to: Vec3; kind: 'jump' | 'fly' }
type Placed = { area: Area; at: Vec3; weight: number }

/** Live areas of one system, where they are now. */
export function placeAreas(areas: Area[], system: string, now: number): Placed[] {
  return areas.flatMap((area) => {
    const at = area.system === system && isLive(area, now) ? globalOf(area, now) : null
    return at ? [{ area, at, weight: weightOf(area, now) }] : []
  })
}

function distanceToLine(a: Vec3, b: Vec3, p: Vec3) {
  const line = b.map((v, k) => v - a[k])
  const square = line.reduce((s, v) => s + v * v, 0)
  const t = square ? Math.max(0, Math.min(1, line.reduce((s, v, k) => s + v * (p[k] - a[k]), 0) / square)) : 0
  return Math.hypot(...p.map((v, k) => v - a[k] - line[k] * t))
}

export function legRisk(leg: Leg, placed: Placed[]) {
  let risk = 0
  const ids: string[] = []
  for (const { area, at, weight } of placed) {
    const end = distanceMeters(leg.to, at) <= END_KM * 1000
    const passing = !end && distanceToLine(leg.from, leg.to, at) <= RADIUS_KM * 1000
    if (!end && !passing) continue
    risk += weight * (end || leg.kind === 'fly' ? 1 : PASSING)
    ids.push(area.id)
  }
  return { risk: Math.min(3, risk), ids }
}
export type RiskLevel = 'none' | 'low' | 'moderate' | 'high'
export const riskLevel = (risk: number): RiskLevel => (risk <= 0 ? 'none' : risk < 0.4 ? 'low' : risk < 1 ? 'moderate' : 'high')

const BUSY = new Set(['Landing Zone', 'Orbital Station', 'RestStop', 'Spaceport', 'Distribution Center'])
const NEAR_BUSY_M = 1e6

/** How many people to expect where a jump ends, 0 to 1. */
function busyAt(place: MapPlace, at: Vec3, crowds: { place: MapPlace; at: Vec3 }[]) {
  if (place.kind === 'jumppoint' || crowds.some((c) => c.place.id === place.id)) return 1
  const city = (id?: string) => crowds.some((c) => c.place.containerId === id && c.place.poiType === 'Landing Zone')
  if (place.kind === 'planet' && city(place.id)) return 1
  if (crowds.some((c) => distanceMeters(c.at, at) < NEAR_BUSY_M)) return 1
  return place.kind === 'orbital-marker' && city(place.containerId) ? 0.4 : 0
}

// ---------------------------------------------------------------- the routes

export type RouteHop = {
  id: string
  name: string
  position: Vec3
  kind: 'jump' | 'fly'
  /** Leave the jump to this place early: `beforeM` short of it. */
  drop?: { name: string; beforeM: number }
  metres: number
  seconds: number
  risk: number
  /** A place to be, not only to pass through. */
  stop?: 'waypoint' | 'sight' | 'ore' | 'fuel'
  note?: string
  qtMarker: boolean
  /** Reported areas this leg meets. */
  areas: string[]
  jumpM: number
  flyM: number
  busy: number
}
export type Route = {
  modes: RouteMode[]
  hops: RouteHop[]
  seconds: number
  jumpM: number
  flyM: number
  /** Percent of a full tank. Null while the ship's range is not known. */
  fuelPct: number | null
  /** The tank runs dry on the way. */
  dry: boolean
  risk: number
  areas: string[]
  busy: number
  /** Light where it ends, for a place on the ground. */
  sun: Sun | null
  /** Seconds to wait before leaving, to arrive in daylight. */
  waitS: number
}

export type Stop = { id: string; name: string; position: Vec3; place?: MapPlace; stop?: RouteHop['stop']; note?: string }
export type PlanInput = {
  from: Vec3
  stops: Stop[]
  system: string
  now: number
  drive: Drive
  areas: Area[]
  ores?: Ore[]
  /** Only look for this ore. */
  ore?: string
  /** Places seen before, which are no news to an explorer. */
  seen?: Set<string>
}

type Node = Stop & { busy: number }
type Edge = { kind: 'jump' | 'fly'; metres: number; flyM: number; seconds: number; risk: number; ids: string[]; drop?: { to: MapPlace; beforeM: number; at: Vec3 } }

/** Flying this far by hand is the most a pilot would put up with, unless nothing else is left. */
const FLY_M = 3e6
/** Whether a ship is already at a world, where its quantum marker leads nowhere new. */
const isAt = (from: Vec3, { place, position }: Pick<Stop, 'place' | 'position'>) =>
  (place?.kind === 'planet' || place?.kind === 'moon') && distanceMeters(from, position) < arrivalRadiusM(place)
/** Closer than this, a jump is not worth lining up. */
const NEAR_M = 1e5

/** Every way of going around in one star system at one moment. Shared by all preferences, so each leg is only worked out once. */
export class Planner {
  private crowds
  private placed
  private far: Node[]
  private markers: Vec3[]
  private edges = new Map<string, Edge | null>()
  constructor(private input: Omit<PlanInput, 'from' | 'stops'>) {
    const { now, system, areas } = input
    const at = (p: MapPlace) => currentGlobalPosition(p, now)
    this.placed = placeAreas(areas, system, now)
    this.crowds = getAllPlaces().filter((p) => BUSY.has(p.poiType ?? '')).map((place) => ({ place, at: at(place) }))
    const stations = getAllPlaces().filter((p) => p.qtMarker && ['Orbital Station', 'RestStop'].includes(p.poiType ?? '') && !grounded(p))
    this.far = [...getBodies().filter((b) => b.qtMarker && b.kind !== 'star'), ...stations].map((p) => this.node(p))
    this.markers = getAllPlaces().filter((p) => p.qtMarker).map(at)
  }

  private node(place: MapPlace, extra: Partial<Stop> = {}): Node {
    const position = currentGlobalPosition(place, this.input.now)
    return { id: place.id, name: place.name, place, ...extra, position, busy: busyAt(place, position, this.crowds) }
  }
  stop(place: MapPlace, stop: RouteHop['stop'], note?: string): Stop { return this.node(place, { stop, note }) }

  private orbit(ids: (string | undefined)[]) {
    const set = new Set(ids.filter(Boolean))
    return getAllPlaces().filter((p) => p.kind === 'orbital-marker' && set.has(p.containerId)).map((p) => this.node(p))
  }

  private edge(a: Node, b: Node, goal: boolean): Edge | null {
    const key = `${a.id}>${b.id}>${goal}`
    const known = this.edges.get(key)
    if (known !== undefined) return known
    const made = this.make(a, b, goal)
    this.edges.set(key, made)
    return made
  }
  private make(a: Node, b: Node, goal: boolean): Edge | null {
    const { drive } = this.input
    const metres = distanceMeters(a.position, b.position)
    const jumps = Boolean(b.place?.qtMarker) && metres > NEAR_M && !isAt(a.position, b)
    if (!jumps && !(goal && (metres < FLY_M || isAt(a.position, b)))) return null
    const blocker = firstObstruction(a.position, b.position)
    // A world is not in the way of itself.
    if (blocker && blocker.id !== b.id) return null
    const kind = jumps ? 'jump' : 'fly'
    const { risk, ids } = legRisk({ from: a.position, to: b.position, kind }, this.placed)
    return { kind, metres, flyM: jumps ? 0 : metres, seconds: jumps ? jumpS(metres, drive) : metres / drive.cruise, risk, ids }
  }

  /** Leaving a jump on its way past a place in open space, when that leaves far less to fly than any marker does. */
  private dropEdge(a: Node, goal: Node): Edge | null {
    const nearest = Math.min(...this.markers.map((m) => distanceMeters(m, goal.position)))
    const limit = nearest * 0.5 - SLOP_M
    if (limit <= 0) return null
    const best = this.far.filter((m) => m.id !== a.id && m.place?.kind !== 'station').map((m) => ({ m, ...closest(a.position, m.position, goal.position) }))
      .filter((c) => c.along > BRAKING_M && c.before > BRAKING_M && c.miss < limit).sort((x, y) => x.miss - y.miss)
      .find(({ m }) => { const hit = firstObstruction(a.position, m.position); return !hit || hit.id === m.id })
    if (!best) return null
    const share = best.along / (best.along + best.before)
    const at = a.position.map((v, k) => v + (best.m.position[k] - v) * share) as Vec3
    const jump = legRisk({ from: a.position, to: at, kind: 'jump' }, this.placed)
    const fly = legRisk({ from: at, to: goal.position, kind: 'fly' }, this.placed)
    return {
      kind: 'jump', metres: best.along, flyM: best.miss, seconds: jumpS(best.along, this.input.drive) + best.miss / this.input.drive.cruise,
      risk: Math.max(jump.risk, fly.risk), ids: [...new Set([...jump.ids, ...fly.ids])], drop: { to: best.m.place!, beforeM: best.before, at },
    }
  }

  /** The cheapest way from one place to the next (Dijkstra). */
  private leg(from: Node, goal: Node, w: Weights): RouteHop[] {
    const world = (p?: MapPlace) => (p?.kind === 'planet' || p?.kind === 'moon' ? p.id : p?.containerId)
    const around = getBodies().filter((b) => (b.kind === 'planet' || b.kind === 'moon') && distanceMeters(b.position, from.position) < (b.radiusKm ?? 0) * 3000).map((b) => b.id)
    const nodes = new Map<string, Node>([from, ...this.far, ...this.orbit([...around, world(from.place), world(goal.place)]), goal].map((n) => [n.id, n]))
    nodes.set(from.id, from)
    const cost = new Map<string, number>([[from.id, 0]])
    const came = new Map<string, { node: Node; edge: Edge }>()
    const open = new Set([from.id])
    const done = new Set<string>()
    while (open.size) {
      const id = [...open].reduce((a, b) => (cost.get(a)! <= cost.get(b)! ? a : b))
      if (id === goal.id) break
      open.delete(id)
      done.add(id)
      const a = nodes.get(id)!
      for (const b of nodes.values()) {
        if (done.has(b.id)) continue
        const options = [this.edge(a, b, b.id === goal.id), b.id === goal.id && !goal.place?.qtMarker ? this.dropEdge(a, goal) : null]
        for (const e of options) {
          if (!e) continue
          const c = cost.get(id)! + e.seconds * w.time + ((e.kind === 'jump' ? e.metres : 0) / 1e9) * w.fuel + e.risk * w.risk + (b.id === goal.id ? 0 : b.busy * w.busy)
          if (c >= (cost.get(b.id) ?? Infinity)) continue
          cost.set(b.id, c)
          came.set(b.id, { node: a, edge: e })
          open.add(b.id)
        }
      }
    }
    const hops: RouteHop[] = []
    if (!came.has(goal.id)) return this.byHand(from, goal, nodes, w)
    for (let n = goal; n.id !== from.id;) {
      const { node, edge } = came.get(n.id)!
      hops.unshift(this.hop(n, edge))
      n = node
    }
    return hops
  }

  /** Nothing jumps close enough, so go to the nearest marker that can be reached and fly the rest. */
  private byHand(from: Node, goal: Node, nodes: Map<string, Node>, w: Weights): RouteHop[] {
    const fly = (a: Node): Edge => {
      const metres = distanceMeters(a.position, goal.position)
      return { kind: 'fly', metres, flyM: metres, seconds: metres / this.input.drive.cruise, ...legRisk({ from: a.position, to: goal.position, kind: 'fly' }, this.placed) }
    }
    const near = [...nodes.values()].filter((n) => n.place?.qtMarker && n.id !== goal.id && n.id !== from.id).sort((a, b) => distanceMeters(a.position, goal.position) - distanceMeters(b.position, goal.position))[0]
    if (!near || distanceMeters(near.position, goal.position) > distanceMeters(from.position, goal.position) * 0.9) return [this.hop(goal, fly(from))]
    return [...this.leg(from, near, w), this.hop(goal, fly(near))]
  }

  private hop(n: Node, e: Edge): RouteHop {
    return {
      id: n.id, name: n.name, position: n.position, kind: e.kind, metres: e.metres + (e.drop ? e.flyM : 0),
      seconds: e.seconds, risk: e.risk, areas: e.ids, flyM: e.flyM, jumpM: e.kind === 'jump' ? e.metres : 0,
      ...(e.drop ? { drop: { name: e.drop.to.name, beforeM: e.drop.beforeM } } : {}),
      ...(n.stop ? { stop: n.stop } : {}), ...(n.note ? { note: n.note } : {}), qtMarker: Boolean(n.place?.qtMarker), busy: n.busy,
    }
  }

  /** A whole trip through every stop. */
  trip(from: Vec3, stops: Stop[], w: Weights): Route {
    const { drive, now } = this.input
    let at: Node = { id: 'you', name: 'You', position: from, busy: 0 }
    const hops: RouteHop[] = []
    for (const s of stops) {
      const next: Node = { ...s, busy: s.place ? busyAt(s.place, s.position, this.crowds) : 0 }
      // Already there.
      if (next.id !== at.id) hops.push(...this.leg(at, next, w))
      at = next
    }
    const sum = (f: (h: RouteHop) => number) => hops.reduce((s, h) => s + f(h), 0)
    const seconds = sum((h) => h.seconds) + hops.filter((h) => h.stop === 'fuel').length * REFUEL_S
    const jumpM = sum((h) => h.jumpM)
    const goal = stops.at(-1)?.place
    const light = (wait: number) => {
      const body = goal?.localKm && goal.containerId ? getBody(goal.containerId) : undefined
      return body && grounded(goal) ? sunAt(goal!.localKm!, body, now + (seconds + wait) * 1000) : null
    }
    const waitS = w.daylight ? waitForLight(light) : 0
    return {
      modes: [], hops, seconds, jumpM, flyM: sum((h) => h.flyM),
      fuelPct: drive.fullM ? (jumpM / drive.fullM) * 100 : null, dry: runsDry(hops, drive),
      risk: sum((h) => h.risk), areas: [...new Set(hops.flatMap((h) => h.areas))],
      busy: hops.slice(0, -1).reduce((s, h) => s + h.busy, 0), sun: light(waitS), waitS,
    }
  }
}

/** Time at a pump. Provisional. */
export const REFUEL_S = 180
/** Leaves something in the tank. */
const RESERVE = 0.95
function runsDry(hops: RouteHop[], { fullM, rangeM }: Drive) {
  let left = rangeM ?? fullM
  if (left == null) return false
  for (const h of hops) {
    left -= h.jumpM
    if (left < 0) return true
    if (h.stop === 'fuel') left = fullM!
  }
  return false
}

const grounded = (p?: MapPlace) => {
  const body = p?.containerId ? getBody(p.containerId) : undefined
  return Boolean(p?.localKm && body && isSurfaceOffset(p.localKm, body))
}

/** Enough light left to land in. */
const LIGHT_S = 600
const STEP_S = 120
function waitForLight(sun: (wait: number) => Sun | null) {
  const good = (s: Sun | null) => s && s.up && (s.changeS == null || s.changeS > LIGHT_S)
  if (!sun(0)) return 0
  for (let wait = 0; wait <= 24 * 3600; wait += STEP_S) if (good(sun(wait))) return wait
  return 0
}

// ---------------------------------------------------------------- stops worth making

const SIGHTS: Record<string, string> = {
  Wreck: 'wreck', 'Derelict Settlement': 'abandoned settlement', 'Derelict Outpost': 'abandoned outpost', Racetrack: 'racetrack', 'Racetrack (Community)': 'racetrack',
  Scrapyard: 'scrapyard', Cave: 'cave', River: 'river', Easteregg: 'curiosity', 'Colonial Bunker': 'colonial bunker', 'Orbital Laser Platform': 'laser platform',
}
const EXTRA_SHARE = 0.6
const EXTRA_S = 420

type Idea = { place: MapPlace; stop: 'sight' | 'ore'; worth: number; note: string }

function sights(seen?: Set<string>): Idea[] {
  return getAllPlaces().flatMap((place): Idea[] => {
    if (!place.qtMarker || seen?.has(place.id)) return []
    if (place.kind === 'planet' || place.kind === 'moon') return [{ place, stop: 'sight', worth: 0.7, note: place.kind }]
    // The map data files some mining outposts under caves.
    const note = place.name.startsWith('HDMS') ? undefined : SIGHTS[place.poiType ?? '']
    return note ? [{ place, stop: 'sight', worth: 1, note }] : []
  })
}
function rocks(ores: Ore[], system: string, wanted?: string): Idea[] {
  const best = new Map<string, Idea>()
  for (const ore of ores) {
    if (wanted && ore.name !== wanted) continue
    for (const p of ore.places) {
      const place = p.system === system && p.method === 'ship' ? getBody(p.id) : undefined
      if (!place?.qtMarker || !(p.share > (best.get(p.id)?.worth ?? 0))) continue
      best.set(p.id, { place, stop: 'ore', worth: p.share, note: `${ore.name} ${p.share}%` })
    }
  }
  return [...best.values()]
}

/** Adds the ideas that are worth most for the time they take. */
function enrich(planner: Planner, input: PlanInput, ideas: Idea[], w: Weights, count: number, eager: number): Stop[] {
  let stops = input.stops
  const { from, now, drive } = input
  const base = planner.trip(from, stops, w).seconds
  const budget = (base * EXTRA_SHARE + EXTRA_S) * eager
  const used = new Set(stops.map((s) => s.id))
  const kinds = new Set<string>()
  for (let n = 0; n < count; n++) {
    const line = [from, ...stops.map((s) => s.position)]
    const rough = ideas.filter((i) => !used.has(i.place.id) && !kinds.has(i.note)).map((idea) => {
      const p = currentGlobalPosition(idea.place, now)
      // Where in the order it costs least.
      const spots = line.slice(0, -1).map((a, i) => ({ i, extra: jumpS(distanceMeters(a, p), drive) + jumpS(distanceMeters(p, line[i + 1]), drive) - jumpS(distanceMeters(a, line[i + 1]), drive) }))
      const { i, extra } = spots.reduce((a, b) => (b.extra < a.extra ? b : a))
      return { idea, i, score: idea.worth / (120 + Math.max(0, extra)), there: distanceMeters(from, p) < Math.max(1e6, arrivalRadiusM(idea.place)) }
    }).filter((r) => !r.there).sort((a, b) => b.score - a.score).slice(0, 6)
    const found = rough.map((r) => {
      const next = [...stops.slice(0, r.i), planner.stop(r.idea.place, r.idea.stop, r.idea.note), ...stops.slice(r.i)]
      const extra = planner.trip(from, next, w).seconds - base
      return { next, idea: r.idea, extra, score: r.idea.worth / (120 + Math.max(0, extra)) }
    }).filter((r) => r.extra <= budget).sort((a, b) => b.score - a.score)[0]
    if (!found) break
    stops = found.next
    used.add(found.idea.place.id)
    kinds.add(found.idea.note)
  }
  return stops
}

const FUEL = new Set(['Everus Harbor', 'Baijini Point', 'Port Tressler', 'Seraphim Station'])
/** The same trip with a stop at a pump, when the tank can't take it otherwise. */
function refuelled(planner: Planner, { from, now, drive }: PlanInput, stops: Stop[], w: Weights): Route | null {
  const pumps = getAllPlaces().filter((p) => p.qtMarker && (p.poiType === 'RestStop' || FUEL.has(p.name)))
  const line = [from, ...stops.map((s) => s.position)]
  const extra = (p: MapPlace, i: number) => { const at = currentGlobalPosition(p, now); return distanceMeters(line[i], at) + distanceMeters(at, line[i + 1]) - distanceMeters(line[i], line[i + 1]) }
  const tries = pumps.flatMap((p) => stops.map((_, i) => ({ p, i, extra: extra(p, i) }))).sort((a, b) => a.extra - b.extra)
  let left = 12
  for (const { p, i } of tries) {
    // The tank has to reach the pump first.
    if (distanceMeters(from, currentGlobalPosition(p, now)) > (drive.rangeM ?? drive.fullM ?? Infinity) * RESERVE) continue
    if (left-- === 0) break
    const route = planner.trip(from, [...stops.slice(0, i), planner.stop(p, 'fuel', 'Refuel'), ...stops.slice(i)], w)
    if (!route.dry) return route
  }
  return null
}

/** One route for one set of wishes. */
function solve(planner: Planner, input: PlanInput, w: Weights): Route {
  let stops = input.stops
  if (w.sights > 0) stops = enrich(planner, { ...input, stops }, sights(input.seen), w, 2, w.sights)
  if (w.ore > 0) stops = enrich(planner, { ...input, stops }, rocks(input.ores ?? [], input.system, input.ore), w, 1, w.ore)
  const route = planner.trip(input.from, stops, w)
  return route.dry ? refuelled(planner, input, stops, w) ?? route : route
}

const keyOf = (r: Route) => [...r.hops.map((h) => h.id + (h.drop?.name ?? '')), Math.round(r.waitS)].join('>')

/** One route for each preference, with equal ones joined. The first is the one asked for. */
export function planRoutes(input: PlanInput, prefer: RouteMode, mix: Mix, modes: readonly RouteMode[] = MODES): Route[] {
  if (!input.stops.length) return []
  const planner = new Planner(input)
  const found = new Map<string, Route>()
  for (const mode of [prefer, ...modes.filter((m) => m !== prefer && m !== 'custom')]) {
    const route = solve(planner, input, weightsOf(mode, mix))
    // Without anything to stop for or a ground to land on, these say nothing of their own.
    if (mode !== prefer && ((mode === 'explorer' && !route.hops.some((h) => h.stop === 'sight')) || (mode === 'mining' && !route.hops.some((h) => h.stop === 'ore')) || (mode === 'daylight' && !route.sun))) continue
    const key = keyOf(route)
    const same = found.get(key)
    if (same) same.modes.push(mode)
    else found.set(key, { ...route, modes: [mode] })
  }
  const routes = [...found.values()]
  return routes.some((r) => !r.dry) ? routes.filter((r) => !r.dry || r.modes.includes(prefer)) : routes
}

/** The safest way on from here through the same stops. */
export const saferRoute = (input: PlanInput) => ({ ...solve(new Planner(input), input, weightsOf('cautious', DEFAULT_MIX)), modes: ['cautious' as RouteMode] })

/** A route as the plan that the map and the flight card follow. */
export function toPlan(from: Vec3, route: Route, now: number): QtRoutePlan {
  const hops: QtHop[] = route.hops.map((h, i) => ({
    id: h.id, name: h.name, position: h.position, distanceFromPrev: h.metres, qtMarker: h.qtMarker,
    role: i === route.hops.length - 1 ? (h.qtMarker ? 'qt' : 'final') : h.stop ? 'waypoint' : 'qt',
    ...(h.stop ? { stop: h.stop } : {}),
    note: h.drop ? `Jump toward ${h.drop.name}, drop out ${(h.drop.beforeM / 1e9).toFixed(1)} Gm before it` : h.stop === 'fuel' ? 'Refuel here' : h.stop === 'waypoint' ? undefined : h.note,
  }))
  return {
    hops: [{ id: 'you', name: 'You', position: from, role: 'start', distanceFromPrev: 0, qtMarker: false }, ...hops],
    totalDistance: route.jumpM + route.flyM, needsFinalApproach: !hops.at(-1)?.qtMarker,
    summary: `${route.modes.map((m) => MODE_LABELS[m]).join(', ')} route`, obstructions: [], computedAt: now, chosen: true,
  }
}
