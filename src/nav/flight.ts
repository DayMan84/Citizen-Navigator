import type { Frame } from '../../electron/services/telemetry'
import type { PlayerFix } from '@/store/navStore'
import { getBody } from '@/data/stanton'
import { isSystemId, type SystemId } from '@/data/systems'
import { containerForPoint, globalToLocalKm, isSurfaceOffset, localKmToGlobal } from './frames'
import type { Result } from './telemetry'

/**
 * A saved flight, for approaches, the discovery journal, flight replay and ship profiles.
 *
 * What was measured and what was worked out are kept in separate lists, so neither can pass for the other:
 * - `fixes`: positions the game gave through /showlocation, or that the player typed in.
 * - `samples` and `events`: the game's telemetry, and the positions this app estimated with it.
 *
 * The game's developer terms (section 5) keep telemetry on the player's own device. So a flight stays on this PC.
 * Only what `measuredOnly` gives back may be the source of anything that is sent to other players.
 */
export const FLIGHT_FORMAT = 'citizen-navigator-flight'
export const FLIGHT_VERSION = 1

export type Vec = [number, number, number]
/**
 * What `km` is measured from, as for submitted places (`server/places.ts`):
 * - `ground`: the ground of `body`, and it turns with it.
 * - `space`: the star, and it stays put.
 * - `unturned`: the star at that moment, but near the ground of `body`, whose rotation the app did not know.
 */
export type Spot = { frame: 'ground' | 'space' | 'unturned'; body: string | null; km: Vec }

/** A measured position. Times (`t`) are milliseconds from `startedAt`. */
export type Fix = { t: number; spot: Spot; source: 'showlocation' | 'manual' }

/** A position the app worked out. `drift` is how far out it may be, in metres: a guess, not a guarantee. */
export type Estimate = { spot: Spot; confidence: 'TRACKING' | 'ESTIMATED' | 'QUANTUM'; drift?: number }

/** One reading of the ship's instruments. Left out: whatever the game did not send. */
export type Sample = {
  t: number
  /** Missing when the app had no estimate. A fix is never repeated here. */
  est?: Estimate
  /** Metres a second. */
  speed?: number; climb?: number
  /** Metres above sea level, and above the ground below. */
  altitude?: number; radar?: number
  /** Compass heading in degrees. The game sends no pitch or roll. */
  heading?: number
  landed?: true; gear?: number; coupled?: boolean
  /** Fuel as the game sends it, hull, acceleration and the density of the air outside. */
  hydrogen?: number; quantum?: number; hull?: number; g?: number; density?: number
}

export type FlightEvent = { t: number } & (
  | { type: 'ship'; name: string | null }
  | { type: 'place'; id: string; name: string }
  | { type: 'takeoff' | 'landing' }
  | { type: 'jump-start'; to: string | null }
  | { type: 'jump-end' }
  /** No telemetry for `ms` up to here. Nothing is known of that time. */
  | { type: 'gap'; ms: number }
)

export type SavedFlight = {
  format: typeof FLIGHT_FORMAT
  version: number
  id: string
  name?: string
  system: SystemId
  /** Milliseconds since 1970. */
  startedAt: number
  endedAt: number
  /** The flight just before, when this one carries on from it, as after a jump to another system. */
  after?: string
  /** The start was dropped because the flight was too long. */
  trimmed?: true
  /** Kept by the app and not by the player, so it may be dropped again to make room. */
  auto?: true
  fixes: Fix[]
  samples: Sample[]
  events: FlightEvent[]
}

const round = (n: number, digits: number) => { const k = 10 ** digits; return Math.round(n * k) / k }
/** To the centimetre. */
const tidy = (v: Vec) => v.map((n) => round(n, 5)) as Vec

export function spotOf(global: Vec, at: number): Spot {
  const body = containerForPoint(global)
  const km = tidy(global.map((v) => v / 1000) as Vec)
  if (!body || !isSurfaceOffset(global.map((v, i) => (v - body.position[i]) / 1000) as Vec, body)) return { frame: 'space', body: null, km }
  if (!body.rotationSpeedHours && body.shape !== 'asteroid') return { frame: 'unturned', body: body.id, km }
  return { frame: 'ground', body: body.id, km: tidy(globalToLocalKm(global, body, at)) }
}

/** Star coordinates in metres of a spot at a moment. Null when its world is not loaded. */
export function spotGlobal(spot: Spot, at: number): Vec | null {
  if (spot.frame !== 'ground') return spot.km.map((v) => v * 1000) as Vec
  const body = spot.body ? getBody(spot.body) : undefined
  return body ? localKmToGlobal(spot.km, body, at) : null
}

// ---------------------------------------------------------------- writing

/** Hours of flying, at about 150 bytes a sample. */
const MOST_SAMPLES = 40_000
const FAST_MS = 250
const STEADY_MS = 1000
const STILL_MS = 10_000
/** Under this height every quarter second counts. */
const LOW_M = 2000
const GAP_MS = 1500
const TURNING = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

/** Turns live frames, or those of a Flight Lab recording, into a saved flight. */
export class FlightWriter {
  readonly flight: SavedFlight
  private last?: Sample
  private seenAt?: number
  private ship?: string | null
  private place = ''
  private landed?: boolean
  private jumping = false

  constructor(system: SystemId, at: number, after?: string, id: string = crypto.randomUUID()) {
    this.flight = { format: FLIGHT_FORMAT, version: FLIGHT_VERSION, id, system, startedAt: at, endedAt: at, ...(after ? { after } : {}), fixes: [], samples: [], events: [] }
  }

  /** `player` is the position the tracker was given. Only one that was measured is kept from it. */
  add(f: Frame, result: Result, player: PlayerFix | null) {
    const { flight } = this
    const t = Math.max(0, f.at - flight.startedAt)
    if (this.seenAt != null && f.at - this.seenAt > GAP_MS) flight.events.push({ t, type: 'gap', ms: f.at - this.seenAt })
    this.seenAt = flight.endedAt = Math.max(f.at, flight.endedAt)
    if (player) this.fix(player)
    const changed = this.note(f, t)

    const i = f.flight
    const last = this.last
    const still = !i || (i.landed && i.speed < 0.5)
    const busy = i && last && ((i.radar >= 0 && i.radar < LOW_M) || Math.abs(i.speed - (last.speed ?? 0)) > 2 || TURNING(i.heading, last.heading ?? i.heading) > 3)
    if (last && !changed && t - last.t < (still ? STILL_MS : busy ? FAST_MS : STEADY_MS)) return
    const sample: Sample = { t }
    const { confidence, pos, drift } = result
    if (pos && (confidence === 'TRACKING' || confidence === 'ESTIMATED' || confidence === 'QUANTUM')) {
      sample.est = { spot: spotOf(pos, f.at), confidence, ...(drift != null ? { drift: round(drift, 1) } : {}) }
    }
    if (i) {
      const put = (key: 'speed' | 'climb' | 'altitude' | 'heading' | 'hydrogen' | 'quantum' | 'g' | 'density', n: number | undefined, digits: number) => {
        if (n != null && Number.isFinite(n)) sample[key] = round(n, digits)
      }
      put('speed', i.speed >= 0 ? i.speed : undefined, 2)
      put('climb', i.climb, 2)
      put('altitude', i.altitude, 1)
      if (i.radar >= 0) sample.radar = round(i.radar, 1)
      // Away from any world the game sends 0 for a heading it doesn't have.
      if (i.altitude != null) put('heading', i.heading, 1)
      put('hydrogen', i.hydrogen, 4)
      put('quantum', i.quantum, 4)
      put('g', i.g, 3)
      put('density', i.density, 5)
      if (i.landed) sample.landed = true
      if (i.gear != null) sample.gear = i.gear
      if (i.coupled != null) sample.coupled = i.coupled
      if (f.hull != null) sample.hull = round(f.hull, 4)
    }
    flight.samples.push(sample)
    this.last = sample
    if (flight.samples.length >= MOST_SAMPLES) this.trim()
  }

  /** Keeps a measured position once, whether or not telemetry is running. */
  fix(p: PlayerFix) {
    const { flight } = this
    if ((p.source !== 'clipboard' && p.source !== 'manual') || p.at < flight.startedAt) return
    const t = p.at - flight.startedAt
    // The app keeps showing the same fix, with another label once it is old.
    if (t <= (flight.fixes.at(-1)?.t ?? -1)) return
    flight.endedAt = Math.max(flight.endedAt, p.at)
    flight.fixes.push({ t, spot: spotOf([p.x, p.y, p.z], p.at), source: p.source === 'clipboard' ? 'showlocation' : 'manual' })
  }

  private note(f: Frame, t: number) {
    const { events } = this.flight
    const before = events.length
    const ship = f.flight ? f.ship ?? null : null
    if (ship !== (this.ship ?? null)) events.push({ t, type: 'ship', name: ship })
    this.ship = ship
    const at = f.locations.at(-1)
    const key = at ? at.id || at.name : ''
    if (at && key !== this.place) events.push({ t, type: 'place', id: at.id, name: at.name })
    if (key) this.place = key
    const landed = f.flight?.landed
    if (landed != null && this.landed != null && landed !== this.landed) events.push({ t, type: landed ? 'landing' : 'takeoff' })
    this.landed = landed
    const jumping = f.qt?.state === 4
    if (jumping !== this.jumping) events.push(jumping ? { t, type: 'jump-start', to: f.qt?.target?.name || null } : { t, type: 'jump-end' })
    this.jumping = jumping
    return events.length > before
  }

  private trim() {
    const { flight } = this
    flight.samples.splice(0, MOST_SAMPLES / 10)
    const from = flight.samples[0].t
    flight.fixes = flight.fixes.filter((x) => x.t >= from)
    flight.events = flight.events.filter((x) => x.t >= from)
    flight.trimmed = true
  }
}

// ---------------------------------------------------------------- reading

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const maybe = (n: unknown) => n === undefined || finite(n)
export const isSpot = (s: unknown): s is Spot => {
  const { frame, body, km } = (s ?? {}) as Spot
  return Array.isArray(km) && km.length === 3 && km.every(finite) && (frame === 'space' ? body === null : (frame === 'ground' || frame === 'unturned') && typeof body === 'string')
}
const inOrder = (list: { t: number }[]) => list.every((x, i) => x && finite(x.t) && x.t >= (i ? list[i - 1].t : 0))
const NUMBERS = ['speed', 'climb', 'altitude', 'radar', 'heading', 'gear', 'hydrogen', 'quantum', 'hull', 'g', 'density'] as const

/** Checks a flight from a file or the database. Throws with a reason the player can read. */
export function parseFlight(v: unknown): SavedFlight {
  const f = v as SavedFlight
  if (f?.format !== FLIGHT_FORMAT) throw Error('This is not a saved flight')
  if (!Number.isInteger(f.version) || f.version < 1) throw Error('This saved flight is damaged')
  if (f.version > FLIGHT_VERSION) throw Error('This flight is from a newer version of the app')
  const good = typeof f.id === 'string' && isSystemId(f.system) && finite(f.startedAt) && finite(f.endedAt) &&
    Array.isArray(f.fixes) && Array.isArray(f.samples) && Array.isArray(f.events) && f.samples.length <= MOST_SAMPLES &&
    inOrder(f.fixes) && inOrder(f.samples) && inOrder(f.events) &&
    f.fixes.every((x) => isSpot(x.spot) && (x.source === 'showlocation' || x.source === 'manual')) &&
    f.samples.every((s) => NUMBERS.every((k) => maybe(s[k])) && (!s.est || (isSpot(s.est.spot) && maybe(s.est.drift) && ['TRACKING', 'ESTIMATED', 'QUANTUM'].includes(s.est.confidence)))) &&
    f.events.every((e) => typeof e.type === 'string')
  if (!good) throw Error('This saved flight is damaged')
  return f
}

/** The part of a flight that is not telemetry. Anything for other players starts from this. */
export function measuredOnly(f: SavedFlight): Pick<SavedFlight, 'system' | 'startedAt' | 'fixes'> {
  return { system: f.system, startedAt: f.startedAt, fixes: f.fixes.filter((x) => x.source === 'showlocation') }
}

export type FlightSummary = {
  id: string; name?: string; system: SystemId; startedAt: number; endedAt: number
  ships: string[]; fixes: number; samples: number; landings: number; places: string[]
  auto?: true
}
export function summarize(f: SavedFlight): FlightSummary {
  const unique = (list: (string | null)[]) => [...new Set(list.filter((n): n is string => !!n))]
  return {
    id: f.id, name: f.name, system: f.system, startedAt: f.startedAt, endedAt: f.endedAt, fixes: f.fixes.length, samples: f.samples.length,
    ships: unique(f.events.map((e) => (e.type === 'ship' ? e.name : null))),
    places: unique(f.events.map((e) => (e.type === 'place' ? e.name : null))),
    landings: f.events.filter((e) => e.type === 'landing').length,
    ...(f.auto ? { auto: true as const } : {}),
  }
}

/** A point of the route. `fix` was measured. `estimate` was worked out, and may be out by `drift` metres. */
export type RoutePoint = { t: number; spot: Spot; by: 'fix' | 'estimate'; drift: number; /** `PIECED`: worked out after the flight, by `src/replay/path.ts`. */ confidence?: Estimate['confidence'] | 'PIECED'; /** Joined to the point before, with nothing missing in between. */ joined: boolean }

/** Moving, a longer silence than this breaks the line. */
const JOIN_MS = 3000

/** A spot in the frame of another one, so that the two can be compared. */
function inFrame(spot: Spot, like: Spot, at: number): Vec | null {
  if (spot.frame === like.frame && spot.body === like.body) return spot.km
  const global = spotGlobal(spot, at)
  if (!global) return null
  if (like.frame !== 'ground') return global.map((v) => v / 1000) as Vec
  const body = getBody(like.body!)
  return body ? globalToLocalKm(global, body, at) : null
}
const apart = (a: Vec, b: Vec) => 1000 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/**
 * The route in order of time, with each stretch of estimates bent to end at the fix that follows it. How far the
 * estimate had gone wrong only shows at that fix, so the miss is shared out over the distance flown since the last one.
 * Bent points are still estimates.
 */
export function routeOf(f: SavedFlight): RoutePoint[] {
  const gaps = f.events.filter((e) => e.type === 'gap').map((e) => e.t)
  const out: RoutePoint[] = []
  let run: RoutePoint[] = []
  let lastSpeed = 0
  const put = (p: Omit<RoutePoint, 'joined'>, speed: number) => {
    const before = out.at(-1)
    const wait = before ? p.t - before.t : Infinity
    const joined = !!before && (wait <= JOIN_MS || (wait <= STILL_MS * 1.2 && lastSpeed < 0.5)) && !gaps.some((g) => g > before.t && g <= p.t)
    if (!joined) run = []
    const point = { ...p, joined }
    out.push(point)
    lastSpeed = speed
    return point
  }
  const bend = (fix: Fix) => {
    const end = run.at(-1)
    const still = lastSpeed < 0.5
    if (!end || fix.t - end.t > (still ? STILL_MS * 1.2 : JOIN_MS)) return
    const spots = run.map((p) => inFrame(p.spot, fix.spot, f.startedAt + p.t))
    if (spots.some((s) => !s)) return
    const line = spots as Vec[]
    const lengths = line.map((p, i) => (i ? apart(p, line[i - 1]) : 0))
    const total = lengths.reduce((a, b) => a + b, 0)
    // Carry the last estimate on to the moment of the fix.
    const [a, b] = [line.at(-2), line.at(-1)!]
    const step = run.length > 1 ? end.t - run.at(-2)!.t : 0
    const ahead = a && step > 0 && !still ? (fix.t - end.t) / step : 0
    const miss = fix.spot.km.map((v, k) => v - (b[k] + (a ? (b[k] - a[k]) * ahead : 0))) as Vec
    // A miss larger than the whole flight is another place, not drift.
    if (!total || 1000 * Math.hypot(...miss) > total * 1.5 + 500) return
    let gone = 0
    run.forEach((p, i) => {
      gone += lengths[i]
      const share = gone / total
      p.spot = { ...fix.spot, km: tidy(line[i].map((v, k) => v + miss[k] * share) as Vec) }
      p.drift = round(p.drift * (1 - share), 1)
    })
  }
  let n = 0
  for (const s of [...f.samples, null]) {
    for (; n < f.fixes.length && (!s || f.fixes[n].t <= s.t); n++) {
      const fix = f.fixes[n]
      bend(fix)
      put({ t: fix.t, spot: fix.spot, by: 'fix', drift: 0 }, s?.speed ?? 0)
      run = []
    }
    if (!s) break
    if (!s.est) { lastSpeed = s.speed ?? 0; continue }
    // First, as it starts a new run after a hole.
    const point = put({ t: s.t, spot: s.est.spot, by: 'estimate', drift: s.est.drift ?? 0, confidence: s.est.confidence }, s.speed ?? 0)
    run.push(point)
  }
  return out
}

/** Where the flight was at `t`, in star metres. Null where the route has a hole. Only the very moment of a fix counts as measured. */
export function routeAt(f: SavedFlight, route: RoutePoint[], t: number): { global: Vec; by: 'fix' | 'estimate'; drift: number } | null {
  let lo = 0, hi = route.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (route[mid].t <= t) lo = mid + 1; else hi = mid }
  const a = route[lo - 1], b = route[lo]
  if (!a) return null
  if (a.t === t) { const global = spotGlobal(a.spot, f.startedAt + t); return global && { global, by: a.by, drift: a.drift } }
  if (!b?.joined) return null
  const from = inFrame(a.spot, b.spot, f.startedAt + a.t)
  if (!from) return null
  const k = (t - a.t) / (b.t - a.t)
  const global = spotGlobal({ ...b.spot, km: from.map((v, i) => v + (b.spot.km[i] - v) * k) as Vec }, f.startedAt + t)
  return global && { global, by: 'estimate', drift: a.drift + (b.drift - a.drift) * k }
}

/** The instruments at `t`: the last reading, unless it is too old to mean anything. */
export function sampleAt(f: SavedFlight, t: number): Sample | null {
  let lo = 0, hi = f.samples.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (f.samples[mid].t <= t) lo = mid + 1; else hi = mid }
  const s = f.samples[lo - 1]
  return s && t - s.t <= STILL_MS * 1.2 ? s : null
}
