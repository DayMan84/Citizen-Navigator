import { getBody } from '@/data/stanton'
import { isSystemId, type SystemId } from '@/data/systems'
import { LIMITS, MAX_GATES, SIZES, type LiveApproach, type Plan, type SharedApproach, type Size } from '../../server/approaches'
import { globalToLocalKm } from './frames'
import { isSpot, routeOf, spotGlobal, type Sample, type SavedFlight, type Spot, type Vec } from './flight'

/**
 * A way down to one landing spot: gates in the order they are flown, and the touchdown.
 *
 * `own` holds everything that came from the game's telemetry. It is for this player's own use and is dropped by
 * `shareable`, because the game's developer terms (section 5) don't let telemetry be pooled across players.
 */
export const APPROACH_FORMAT = 'citizen-navigator-approach'
export const APPROACH_VERSION = 1

/** `fix`: /showlocation. `map`: a place or click on the map. `typed`: worked out from what the player typed. `estimate`: tracked with telemetry. */
export type Origin = 'fix' | 'map' | 'typed' | 'estimate'
/**
 * Metres from the touchdown: east, north and up over a world, with `e` and `n` along the ground. In space and at an
 * asteroid they are the x, y and z of the map, as nothing there tells up from down.
 */
export type Offset = { e: number; n: number; u: number }
export type Gate = Offset & { from: Origin }
/** Shared with the service, so both check the same limits. */
export { LIMITS, MAX_GATES, SIZES, type Plan, type Size }

export type Approach = {
  format: typeof APPROACH_FORMAT
  version: number
  id: string; name: string; note: string
  system: SystemId
  at: number
  site: Spot
  siteFrom: Origin
  /** False when the touchdown was clicked on the smooth globe, so its height is not known. */
  siteHeight: boolean
  placeName?: string
  kind: 'straight' | 'recorded'
  plan: Plan
  /** Furthest first. The touchdown itself is not one of them. */
  gates: Gate[]
  /** Metres above the touchdown to climb to, and the compass heading to leave on. */
  missed: { climb: number; heading: number }
  /** Largest ship it suits, as chosen by the player. */
  size: Size | null
  own?: {
    ship?: string
    /** The game's own altitude at the touchdown. */
    altitude?: number
    /** Speed flown at each gate. */
    speeds?: (number | null)[]
    /** Least height over the ground between each gate and the next. */
    clear?: (number | null)[]
    /** Metres that the touchdown may be out by. */
    drift?: number
  }
}

export const DEFAULT_PLAN: Plan = { course: 0, slope: 10, length: 6000, hover: 40, speed: 130 }
/** Over the pad, and on the way straight down. */
const HOVER_MPS = 8
const DOWN_MPS = 3

const rad = Math.PI / 180
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: Vec) => { const r = Math.hypot(...a) || 1; return a.map((v) => v / r) as Vec }

/** Away from the ground of a round world there is no up, and no compass. */
export const isFlat = (site: Spot) => site.frame !== 'ground' || getBody(site.body ?? '')?.shape === 'asteroid'

/** East, north and up over a point of a world. */
export function axes(km: Vec): { east: Vec; north: Vec; up: Vec } {
  const up = unit(km)
  const flat = Math.hypot(up[0], up[1])
  const east: Vec = flat < 1e-9 ? [0, 1, 0] : [-up[1] / flat, up[0] / flat, 0]
  return { east, north: cross(up, east), up }
}

export function offsetFrom(site: Spot, km: Vec): Offset {
  if (isFlat(site)) { const [e, n, u] = km.map((v, i) => (v - site.km[i]) * 1000); return { e, n, u } }
  const { east, north, up } = axes(site.km)
  const to = unit(km)
  const [e, n] = [dot(to, east), dot(to, north)]
  const side = Math.hypot(e, n)
  const radius = Math.hypot(...site.km) * 1000
  const along = Math.atan2(side, dot(to, up)) * radius
  const k = side < 1e-15 ? 0 : along / side
  return { e: e * k, n: n * k, u: Math.hypot(...km) * 1000 - radius }
}

/** The other way round: a position in km, in the frame of the touchdown. */
export function positionAt(site: Spot, { e, n, u }: Offset): Vec {
  if (isFlat(site)) return [site.km[0] + e / 1000, site.km[1] + n / 1000, site.km[2] + u / 1000]
  const { east, north, up } = axes(site.km)
  const radius = Math.hypot(...site.km)
  const along = Math.hypot(e, n)
  const angle = along / (radius * 1000)
  const [a, b] = along ? [e / along, n / along] : [0, 0]
  return up.map((v, i) => (radius + u / 1000) * (v * Math.cos(angle) + (east[i] * a + north[i] * b) * Math.sin(angle))) as Vec
}

/** A star position in metres, in km in the frame of the touchdown. */
export function kmAt(site: Spot, global: Vec, at: number): Vec | null {
  if (site.frame !== 'ground') return global.map((v) => v / 1000) as Vec
  const body = getBody(site.body ?? '')
  return body ? globalToLocalKm(global, body, at) : null
}

/** Compass course from one point to another, both seen from the touchdown. */
export const courseOf = (from: Offset, to: Offset) => (Math.atan2(to.e - from.e, to.n - from.n) / rad + 360) % 360

const inside = (n: number, [min, max]: [number, number]) => Math.min(max, Math.max(min, n))
const tidyPlan = (p: Plan): Plan => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, inside(v, LIMITS[k as keyof Plan])])) as Plan

/** Gates of a straight way in: a slope down to a hover over the pad. */
export function straightGates(plan: Plan): Gate[] {
  const { course, slope, length, hover } = tidyPlan(plan)
  return [1, 0.75, 0.5, 0.25, 0].map((share) => {
    const d = length * share
    return { e: -Math.sin(course * rad) * d + 0, n: -Math.cos(course * rad) * d + 0, u: hover + d * Math.tan(slope * rad), from: 'typed' }
  })
}

type Start = Pick<Approach, 'name' | 'system' | 'site' | 'siteFrom' | 'siteHeight'> & Partial<Approach>
/** Why an approach can't be made there, or null. */
export function unusable(site: Spot): string | null {
  return site.frame === 'unturned' ? `The app does not know yet how ${getBody(site.body ?? '')?.name ?? 'this world'} turns, so a landing spot there would drift away.` : null
}

export function straightApproach(start: Start, plan: Plan): Approach {
  const p = tidyPlan(plan)
  return {
    note: '', at: Date.now(), size: null, missed: { climb: 500, heading: p.course }, id: crypto.randomUUID(), ...start,
    format: APPROACH_FORMAT, version: APPROACH_VERSION, kind: 'straight', plan: p, gates: straightGates(p),
  }
}

/** Speed at each gate and at the touchdown: as flown, or else slowing down evenly to the hover. */
export function speedsOf(a: Approach): number[] {
  const line = lengths(a)
  const total = line[0] || 1
  const hover = Math.min(HOVER_MPS, a.plan.speed)
  // A gate straight over the pad is where the ship stops.
  const last = line[a.gates.length - 1]
  const slow = steep(a) ? total - last : total
  const even = line.map((left, i) => (i >= a.gates.length ? DOWN_MPS : Math.sqrt(hover ** 2 + (a.plan.speed ** 2 - hover ** 2) * Math.max(0, (steep(a) ? left - last : left) / (slow || 1)))))
  return even.map((v, i) => a.own?.speeds?.[i] ?? v)
}

const flatLength = (a: Offset, b: Offset) => Math.hypot(a.e - b.e, a.n - b.n)
export const reach = (a: Offset, b: Offset) => Math.hypot(a.e - b.e, a.n - b.n, a.u - b.u)
export const TOUCHDOWN: Offset = { e: 0, n: 0, u: 0 }
/** The way from each gate, and from the touchdown, to the end. */
export function lengths(a: Pick<Approach, 'gates'>): number[] {
  const points = [...a.gates, TOUCHDOWN]
  const out = points.map(() => 0)
  for (let i = points.length - 2; i >= 0; i--) out[i] = out[i + 1] + reach(points[i], points[i + 1])
  return out
}
/** Whether it ends straight down over the pad. */
export function steep(a: Pick<Approach, 'gates' | 'site'>) {
  const last = a.gates.at(-1)
  return !!last && !isFlat(a.site) && flatLength(last, TOUCHDOWN) < Math.max(20, last.u * 0.4)
}

// ---------------------------------------------------------------- from a landing

type Point = Offset & { t: number; by: 'fix' | 'estimate' }

/** Leaves out points the line between their neighbours passes within `slack` metres of. */
function thin(points: Point[], slack: number): Point[] {
  if (points.length < 3) return points
  const [a, b] = [points[0], points.at(-1)!]
  const ab = [b.e - a.e, b.n - a.n, b.u - a.u] as Vec
  const size = dot(ab, ab) || 1
  let worst = 0, at = 0
  points.forEach((p, i) => {
    const ap = [p.e - a.e, p.n - a.n, p.u - a.u] as Vec
    const k = inside(dot(ap, ab) / size, [0, 1])
    const off = Math.hypot(...ap.map((v, j) => v - ab[j] * k))
    if (off > worst) [worst, at] = [off, i]
  })
  if (worst <= slack) return [a, b]
  return [...thin(points.slice(0, at + 1), slack).slice(0, -1), ...thin(points.slice(at), slack)]
}

/** The time of the last landing in a flight, and how long the ship stayed there. */
export function lastLanding(f: SavedFlight): { t: number; until: number } | null {
  const at = f.events.map((e) => e.type).lastIndexOf('landing')
  if (at < 0) return null
  const leave = f.events.slice(at + 1).find((e) => e.type === 'takeoff' || e.type === 'ship' || e.type === 'gap')
  return { t: f.events[at].t, until: leave?.t ?? f.endedAt - f.startedAt }
}

const LOOK_BACK_MS = 15 * 60_000
const FURTHEST_M = 20_000
const HIGHEST_M = 8000
/** Lower than this over the pad, the ship is landing. It is above the 30 m at which the card warns. */
const LANDING_M = 40
const PAD_SLOPE_M = 8
/** The touchdown has to be known this well. */
const SITE_DRIFT_M = 50

/** Turns the last landing of a flight into an approach. Throws with what the player can do about it. */
export function approachFromFlight(f: SavedFlight, words: Pick<Approach, 'name'> & Partial<Approach>): Approach {
  const landing = lastLanding(f)
  if (!landing) throw Error('No landing in this flight yet.')
  const parked = f.fixes.filter((x) => x.source === 'showlocation' && x.t >= landing.t && x.t <= landing.until).at(-1)
  const near = !parked && routeOf(f).filter((p) => Math.abs(p.t - landing.t) < 5000).sort((a, b) => Math.abs(a.t - landing.t) - Math.abs(b.t - landing.t))[0]
  if (!parked && !(near && near.drift <= SITE_DRIFT_M)) throw Error('Use /showlocation while parked in the ship where you landed, then try again.')
  const site = (parked || near as { spot: Spot }).spot
  const problem = unusable(site)
  if (problem) throw Error(problem)

  // The ship has not moved since it landed, so that reading holds for the moment of landing too. This bends the way in to end there.
  const fixes = [...f.fixes.filter((x) => x.t < landing.t), { t: landing.t, spot: site, source: 'showlocation' as const }]
  const route = routeOf({ ...f, fixes, samples: f.samples.filter((s) => s.t < landing.t) })
  const samples = new Map(f.samples.map((s) => [s.t, s]))
  const altitude = f.samples.filter((s) => s.landed && s.altitude != null && s.t >= landing.t && s.t <= landing.until).at(0)?.altitude
  const all: Point[] = []
  let furthest = 0
  // A jump or an earlier takeoff is where another part of the flight begins.
  const begins = Math.max(landing.t - LOOK_BACK_MS, ...f.events.filter((e) => e.t < landing.t && (e.type === 'takeoff' || e.type === 'jump-end' || e.type === 'ship')).map((e) => e.t))
  for (let i = route.length - 1; i >= 0; i--) {
    const p = route[i]
    if (p.t < begins) break
    const global = spotGlobal(p.spot, f.startedAt + p.t)
    const km = global && kmAt(site, global, f.startedAt + p.t)
    if (!km) break
    const o = offsetFrom(site, km)
    // The game's altitude does not drift, unlike the height of an estimate.
    const high = samples.get(p.t)?.altitude
    if (p.by === 'estimate' && altitude != null && high != null) o.u = high - altitude
    const d = flatLength(o, TOUCHDOWN)
    if (d > FURTHEST_M || o.u > HIGHEST_M) break
    // Closer again, further back in time: a circle, or an earlier try.
    if (d < furthest - Math.max(300, furthest * 0.1)) break
    furthest = Math.max(furthest, d)
    all.push({ ...o, t: p.t, by: p.by })
    if (!p.joined && p.by === 'estimate') break
  }
  // Going back in time, the ship was nearer again after the furthest point.
  const start = all.findIndex((p) => flatLength(p, TOUCHDOWN) === furthest)
  const way = all.slice(0, start + 1).reverse()
  if (furthest < 200 || way.length < 2) throw Error('Too little of the way in is known. Use /showlocation once on the way in as well, or set up a straight approach here.')

  let slack = 10
  let kept = thin(way, slack)
  while (kept.length > 9) kept = thin(way, (slack *= 1.5))
  // Long legs get gates in between, so that there is always one ahead.
  const full = kept[0] ? reach(kept[0], TOUCHDOWN) : 0
  kept = kept.flatMap((p, i) => {
    const next = kept[i + 1]
    if (!next || kept.length > 6 || reach(p, next) < Math.max(400, full * 0.4)) return [p]
    const mid = way.filter((w) => w.t > p.t && w.t < next.t).sort((a, b) => Math.abs(reach(a, p) - reach(a, next)) - Math.abs(reach(b, p) - reach(b, next)))[0]
    return mid ? [p, mid] : [p]
  })
  // Measured points matter most: they are all that can be shared.
  for (const p of way.filter((w) => w.by === 'fix' && w.t < landing.t)) {
    if (kept.includes(p)) continue
    kept = [...kept.filter((k) => k.by === 'fix' || k.t >= landing.t || reach(k, p) > 150), p]
  }
  kept = kept.filter((p) => p.t < landing.t && reach(p, TOUCHDOWN) > 10).sort((a, b) => a.t - b.t)
  while (kept.length > MAX_GATES) kept.splice(kept.findIndex((p, i) => i > 0 && p.by === 'estimate') >= 0 ? kept.findIndex((p, i) => i > 0 && p.by === 'estimate') : 1, 1)
  if (!kept.length) throw Error('Too little of the way in is known. Set up a straight approach here instead.')

  const times = [...kept.map((p) => p.t), landing.t]
  const speedAt = (t: number) => f.samples.filter((s) => s.speed != null && Math.abs(s.t - t) <= 1500).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0]?.speed ?? null
  // Every landing ends close to the ground, which says nothing about obstacles. Low down, only ground higher than the pad counts.
  const heights = new Map(all.map((p) => [p.t, p.u]))
  const isPad = (s: Sample) => {
    const u = altitude != null && s.altitude != null ? s.altitude - altitude : heights.get(s.t)
    return u != null && u < LANDING_M && s.radar! >= u - PAD_SLOPE_M
  }
  const clear = kept.map((_, i) => {
    const under = f.samples.flatMap((s) => (s.radar != null && !s.landed && s.t >= times[i] && s.t <= times[i + 1] && !isPad(s) ? [s.radar] : []))
    return under.length ? Math.min(...under) : null
  })
  const gates: Gate[] = kept.map(({ e, n, u, by }) => ({ e: Math.round(e), n: Math.round(n), u: Math.round(u), from: by }))
  const ship = f.events.filter((e) => e.type === 'ship' && e.t <= landing.t).at(-1)
  return {
    note: '', size: null, id: crypto.randomUUID(), system: f.system, at: f.startedAt + landing.t, siteHeight: true, ...words,
    format: APPROACH_FORMAT, version: APPROACH_VERSION, kind: 'recorded', site, siteFrom: parked ? 'fix' : 'estimate', gates,
    ...shapeOf(gates, speedAt(times[0]) ?? undefined),
    own: {
      ...(ship?.type === 'ship' && ship.name ? { ship: ship.name } : {}), ...(altitude != null ? { altitude } : {}),
      speeds: kept.map((p) => speedAt(p.t)), clear, ...(near ? { drift: near.drift } : {}),
    },
  }
}

/** Course, slope and length that describe these gates, and a way out that follows from them. */
function shapeOf(gates: Gate[], speed?: number): Pick<Approach, 'plan' | 'missed'> {
  const first = gates[0]
  // The last stretch long enough to have a direction.
  const last = [...gates].reverse().find((g) => flatLength(g, TOUCHDOWN) > 100) ?? first
  const over = gates.at(-1)!
  const hover = flatLength(over, TOUCHDOWN) < 50 ? over.u : 5
  const course = Math.round(courseOf(last, TOUCHDOWN)) % 360
  const length = flatLength(first, TOUCHDOWN)
  const plan = tidyPlan({ course, slope: Math.round(Math.atan2(first.u - hover, length) / rad), length: Math.round(length), hover: Math.round(hover), speed: Math.round(speed ?? Math.min(150, Math.sqrt(3 * length))) })
  return { plan, missed: { climb: Math.round(inside(first.u, [300, 2000])), heading: course } }
}

// ---------------------------------------------------------------- sharing and reading

/**
 * A copy for other players, without anything from telemetry: the touchdown and every gate were measured with
 * /showlocation, picked on the map or typed. Gives the reason instead when too little is left.
 */
export function shareable(a: Approach): Approach | string {
  if (a.siteFrom === 'estimate') return 'The landing spot is an estimate. Use /showlocation while parked there and save the landing again.'
  // Only the day, as nobody needs to know when a player was there.
  const day = 24 * 3600_000, at = Math.floor(a.at / day) * day
  if (a.kind === 'recorded') {
    // An imported one has no telemetry in it, but the same rule for its gates.
    const gates = a.gates.filter((g) => g.from !== 'estimate')
    if (!gates.some((g) => flatLength(g, TOUCHDOWN) > 200)) return 'Only positions from /showlocation can be shared. Use it at least once on the way in, or share a straight approach.'
    const { own: _own, ...rest } = a
    return { ...rest, at, gates, ...shapeOf(gates) }
  }
  const { own: _own, ...rest } = a
  return { ...rest, at }
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max
const ORIGINS = ['fix', 'map', 'typed', 'estimate']
const numbers = (v: unknown, max: number) => v === undefined || (Array.isArray(v) && v.length <= max && v.every((n) => n === null || finite(n)))

/** Checks an approach from a file or from storage, and keeps only the fields it should have. Throws with a reason. */
export function parseApproach(v: unknown): Approach {
  const a = v as Approach
  if (a?.format !== APPROACH_FORMAT) throw Error('This is not a saved approach.')
  if (finite(a.version) && a.version > APPROACH_VERSION) throw Error('This approach is from a newer version of the app.')
  const good = text(a.id, 64) && a.id.length > 0 && text(a.name, 80) && a.name.trim() && text(a.note, 500) && isSystemId(a.system) && finite(a.at) &&
    isSpot(a.site) && a.site.frame !== 'unturned' && a.site.km.every((n) => Math.abs(n) < 1e9) && ORIGINS.includes(a.siteFrom) && typeof a.siteHeight === 'boolean' &&
    (a.placeName === undefined || text(a.placeName, 80)) && (a.kind === 'straight' || a.kind === 'recorded') &&
    a.plan && (Object.keys(LIMITS) as (keyof Plan)[]).every((k) => finite(a.plan[k])) &&
    a.missed && finite(a.missed.climb) && a.missed.climb > 0 && a.missed.climb <= 20_000 && finite(a.missed.heading) &&
    (a.size === null || SIZES.includes(a.size)) &&
    Array.isArray(a.gates) && a.gates.length > 0 && a.gates.length <= MAX_GATES && a.gates.every((g) => g && [g.e, g.n, g.u].every((n) => finite(n) && Math.abs(n) < 100_000) && ORIGINS.includes(g.from)) &&
    (!a.own || (numbers(a.own.speeds, MAX_GATES) && numbers(a.own.clear, MAX_GATES) && (a.own.altitude === undefined || finite(a.own.altitude)) && (a.own.drift === undefined || finite(a.own.drift)) && (a.own.ship === undefined || text(a.own.ship, 120))))
  if (!good) throw Error('This approach is damaged.')
  const { id, name, note, system, at, site, siteFrom, siteHeight, placeName, kind, missed, size, own } = a
  const plan = tidyPlan(a.plan)
  return {
    format: APPROACH_FORMAT, version: APPROACH_VERSION, id, name: name.trim(), note, system, at, siteFrom, siteHeight, ...(placeName ? { placeName } : {}), kind, plan, size,
    site: { frame: site.frame, body: site.body, km: [site.km[0], site.km[1], site.km[2]] },
    gates: kind === 'straight' ? straightGates(plan) : a.gates.map(({ e, n, u, from }) => ({ e, n, u, from })),
    missed: { climb: missed.climb, heading: ((missed.heading % 360) + 360) % 360 },
    ...(own ? { own: Object.fromEntries((['ship', 'altitude', 'speeds', 'clear', 'drift'] as const).flatMap((k) => (own[k] === undefined ? [] : [[k, own[k]]]))) } : {}),
  }
}

/** What is sent to the community, under an id of its own. Gives the reason instead when it can't be shared. */
export function toShared(a: Approach): SharedApproach | string {
  const copy = shareable(a)
  if (typeof copy === 'string') return copy
  const { name, note, system, placeName = '', site, siteFrom, siteHeight, kind, plan, gates, missed, size } = copy
  return {
    id: crypto.randomUUID(), name, note, system, placeName, site: site as SharedApproach['site'], siteFrom: siteFrom as SharedApproach['siteFrom'], siteHeight,
    kind, plan, gates: kind === 'straight' ? [] : (gates as SharedApproach['gates']), missed, size,
  }
}

/** A community approach as one to fly. Throws when it is damaged. */
export function fromShared(s: SharedApproach | LiveApproach, at = Date.now()): Approach {
  const { placeName, gates, ...rest } = s
  return parseApproach({ ...rest, format: APPROACH_FORMAT, version: APPROACH_VERSION, at, ...(placeName ? { placeName } : {}), gates: s.kind === 'straight' ? straightGates(s.plan) : gates })
}
