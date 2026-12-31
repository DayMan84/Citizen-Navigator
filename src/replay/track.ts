import type { MapPlace } from '@/data/stanton'
import { containerForPoint, directionToGlobal, globalToLocalKm } from '@/nav/frames'
import { pathOf } from './path'
import { routeAt, spotGlobal, type FlightEvent, type RoutePoint, type SavedFlight, type Sample, type Vec } from '@/nav/flight'

/**
 * A saved flight made ready to be played. Everything here is worked out from the flight for a moment `t`, in
 * milliseconds from its start, and never from the moment before. So scrubbing, slow motion and movies all show the same.
 */

/** How sure the app is of a position. `unknown` means the flight says nothing about that time. */
export type Certainty = 'measured' | 'tracking' | 'estimated' | 'quantum' | 'pieced' | 'unknown'
export type Span = { from: number; to: number; kind: Certainty }
export type Mark = { t: number; type: FlightEvent['type'] | 'damage'; label: string; detail?: string }
/** A stretch in which nothing was recorded, as when the game or the app was closed. Not the same as an unknown position: the instruments may still run then. */
export type Pause = { from: number; to: number }
export type Leg = { from: number; to: number; target: string | null }
/** `null` ends a line, where nothing was recorded. */
export type Series = { t: number; v: number | null }[]

export type Track = {
  flight: SavedFlight
  route: RoutePoint[]
  duration: number
  spans: Span[]
  marks: Mark[]
  legs: Leg[]
  pauses: Pause[]
  /** Stretches in which the ship only stood there. */
  waits: Pause[]
  speed: Series
  altitude: Series
}

export type Pose = {
  t: number
  /** Date, for the turn of the worlds. */
  at: number
  /** Star metres. While `certainty` is `unknown`, the last place that was known. */
  global: Vec
  certainty: Certainty
  /** How far out the position may be, in metres. */
  drift: number
  body: MapPlace | null
  /** Unit vectors on the star's axes. */
  up: Vec
  forward: Vec
  /** Lean into a turn, in radians. Worked out from the path, as the game sends none. */
  bank: number
  /** Metres to the ground straight below, or null away from any. */
  height: number | null
  /** Kilometres from the middle of the world to the ground below. */
  groundKm: number | null
}

/** A fix is one moment. It is shown as measured this long, so that it can be seen. */
export const FIX_SHOWN_MS = 700
const HOLE_MS = 1500
const FRESH_MS = 12_000

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const len = (a: Vec) => Math.hypot(a[0], a[1], a[2])
export const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const unit = (a: Vec): Vec => { const l = len(a); return l ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1] }
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const smooth = (x: number, a: number, b: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k) }
const RAD = Math.PI / 180

/** Index of the last entry at or before `t`, or -1. */
export function lastAt(list: { t: number }[], t: number) {
  let lo = 0, hi = list.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].t <= t) lo = mid + 1; else hi = mid }
  return lo - 1
}

/** How long something took, in words. */
export function lengthOf(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000)), m = Math.floor(s / 60)
  return s < 60 ? `${s} s` : s < 3600 ? `${m} min${s % 60 ? ` ${s % 60} s` : ''}` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}

const pct = (n: number) => `${Math.round(n * 100)}%`

function marksOf(f: SavedFlight): Mark[] {
  const out: Mark[] = []
  for (const e of f.events) {
    if (e.type === 'ship') out.push({ t: e.t, type: e.type, label: e.name ? `Aboard ${e.name}` : 'Left the ship' })
    else if (e.type === 'place') out.push({ t: e.t, type: e.type, label: e.name })
    else if (e.type === 'takeoff') out.push({ t: e.t, type: e.type, label: 'Takeoff' })
    else if (e.type === 'landing') out.push({ t: e.t, type: e.type, label: 'Landing' })
    else if (e.type === 'jump-start') out.push({ t: e.t, type: e.type, label: 'Quantum travel', detail: e.to ? `to ${e.to}` : undefined })
    else if (e.type === 'jump-end') out.push({ t: e.t, type: e.type, label: 'Quantum travel ends' })
    else if (e.type === 'gap') out.push({ t: e.t, type: e.type, label: 'Recording resumes', detail: `${lengthOf(e.ms)} missing` })
  }
  // One knock can take several readings to show in full.
  let whole: Sample | undefined, hit: Mark | undefined, from = 1
  for (const s of f.samples) {
    if (s.hull == null) continue
    if (whole && s.hull < whole.hull! - 0.005) {
      if (hit && s.t - hit.t < 2000) hit.detail = `hull ${pct(from)} to ${pct(s.hull)}`
      else { from = whole.hull!; out.push(hit = { t: s.t, type: 'damage', label: 'Damage', detail: `hull ${pct(from)} to ${pct(s.hull)}` }) }
    }
    whole = s
  }
  return out.sort((a, b) => a.t - b.t)
}

function spansOf(route: RoutePoint[], duration: number): Span[] {
  const out: Span[] = []
  const put = (from: number, to: number, kind: Certainty) => {
    if (to <= from) return
    const last = out.at(-1)
    if (last?.kind === kind && last.to === from) last.to = to
    else out.push({ from, to, kind })
  }
  let end = 0
  route.forEach((p, i) => {
    if (i && p.joined) {
      const sure = p.confidence ?? route[i - 1].confidence
      put(end, p.t, sure === 'QUANTUM' ? 'quantum' : sure === 'PIECED' ? 'pieced' : sure === 'ESTIMATED' ? 'estimated' : 'tracking')
    } else put(end, p.t, 'unknown')
    end = p.t
  })
  put(end, duration, 'unknown')
  return out
}

function pausesOf(f: SavedFlight, duration: number): Pause[] {
  // The recorder notes to the moment when it heard nothing.
  const out: Pause[] = f.events.flatMap((e) => (e.type === 'gap' ? [{ from: Math.max(0, e.t - e.ms), to: Math.min(duration, e.t) }] : []))
  // Silences it could not note: before the first reading, after the last, and in flights that only have positions.
  let t = 0, most = HOLE_MS * 2
  const hear = (at: number) => {
    const from = t
    if (at - from > most && !out.some((p) => p.from < at && p.to > from)) out.push({ from, to: at })
    t = Math.max(t, at)
  }
  const heard = [...f.samples.map((s) => ({ t: s.t, slow: s.speed == null || s.speed < 0.5 })), ...f.fixes.map((x) => ({ t: x.t, slow: null }))].sort((a, b) => a.t - b.t)
  for (const h of heard) {
    hear(h.t)
    // Standing still, or without instruments, it only writes every ten seconds.
    if (h.slow != null) most = h.slow ? FRESH_MS : HOLE_MS * 2
  }
  hear(duration)
  return out.filter((p) => p.to > p.from).sort((a, b) => a.from - b.from)
}

/** Landed, on foot or hanging still, with nothing happening. */
function waitsOf(f: SavedFlight, legs: Leg[], pauses: Pause[], duration: number): Pause[] {
  const stops = [...legs.flatMap((l) => [l.from, l.to]), ...pauses.flatMap((p) => [p.from, p.to]), ...marksOf(f).map((m) => m.t), duration].sort((a, b) => a - b)
  const out: Pause[] = []
  let from: number | null = null
  const end = (to: number) => {
    if (from == null) return
    for (const stop of stops) if (stop > from && stop <= to) { out.push({ from, to: stop }); from = stop }
    if (to > from) out.push({ from, to })
    from = null
  }
  for (const s of f.samples) {
    if ((s.landed || (s.speed ?? 0) < 0.5) && !legs.some((l) => s.t >= l.from && s.t < l.to)) from ??= s.t
    else end(s.t)
  }
  end(duration)
  return out.filter((w) => w.to - w.from > WAIT_MS && !pauses.some((p) => p.from < w.to && p.to > w.from))
}
/** Standing still longer than this is a wait. */
const WAIT_MS = 15_000

function legsOf(f: SavedFlight, duration: number): Leg[] {
  const out: Leg[] = []
  let open: Leg | null = null
  for (const e of f.events) {
    if (e.type === 'jump-start') { if (open) { open.to = e.t; out.push(open) } open = { from: e.t, to: duration, target: e.to } }
    // The recording can begin half way.
    if (e.type === 'jump-end') { out.push({ ...(open ?? { from: 0, target: null }), to: e.t }); open = null }
  }
  if (open) out.push(open)
  return out.filter((l) => l.to > l.from)
}

function seriesOf(f: SavedFlight, key: 'speed' | 'altitude', legs: Leg[]): Series {
  const out: Series = []
  for (const [i, s] of f.samples.entries()) {
    const before = f.samples[i - 1]
    // Quantum travel is millions of times faster, and would press everything else flat.
    const v = legs.some((l) => s.t >= l.from && s.t < l.to) ? null : s[key] ?? null
    if (before && s.t - before.t > (before.landed ? FRESH_MS : HOLE_MS * 2) && out.at(-1)?.v != null) out.push({ t: before.t + 1, v: null })
    if (v != null || out.at(-1)?.v != null) out.push({ t: s.t, v })
  }
  return out
}

export function trackOf(flight: SavedFlight): Track {
  const duration = Math.max(1, flight.endedAt - flight.startedAt, flight.samples.at(-1)?.t ?? 0, flight.fixes.at(-1)?.t ?? 0)
  const route = pathOf(flight)
  const legs = legsOf(flight, duration)
  const pauses = pausesOf(flight, duration)
  return { flight, route, duration, spans: spansOf(route, duration), marks: marksOf(flight), legs, pauses, waits: waitsOf(flight, legs, pauses, duration), speed: seriesOf(flight, 'speed', legs), altitude: seriesOf(flight, 'altitude', legs) }
}

export const legAt = (track: Track, t: number) => track.legs.find((l) => t >= l.from && t < l.to) ?? null
export const waitAt = (track: Track, t: number) => track.waits.find((w) => t >= w.from && t < w.to) ?? null
export const pauseAt = (track: Track, t: number) => track.pauses.find((p) => t >= p.from && t < p.to) ?? null
export const spanAt = (track: Track, t: number) => track.spans.find((s) => t >= s.from && t < s.to) ?? track.spans.at(-1) ?? null

/** A number between two readings. Null when either is missing or too old. */
export function readingAt(f: SavedFlight, t: number, key: 'speed' | 'climb' | 'altitude' | 'radar' | 'heading' | 'hull' | 'hydrogen' | 'quantum'): number | null {
  const i = lastAt(f.samples, t)
  const a = f.samples[i], b = f.samples[i + 1]
  const from = a?.[key]
  if (from == null || t - a.t > FRESH_MS) return null
  const to = b?.[key]
  if (to == null || b.t - a.t > FRESH_MS) return from
  const k = (t - a.t) / (b.t - a.t)
  if (key === 'heading') return (from + (((to - from + 540) % 360) - 180) * k + 360) % 360
  return from + (to - from) * k
}

/** Where the ship was, or the nearest place that is known. */
function placeAt(track: Track, t: number): { global: Vec; known: boolean; drift: number } | null {
  const { flight, route } = track
  const here = routeAt(flight, route, t)
  if (here) return { global: here.global, known: true, drift: here.drift }
  const near = route[Math.max(0, lastAt(route, t))]
  const global = near && spotGlobal(near.spot, flight.startedAt + t)
  return global ? { global, known: false, drift: near.drift } : null
}

/** The way the ship moves over the ground, or through space. Null while it stands still. */
function courseAt(track: Track, t: number, body: MapPlace | null, wide: number): Vec | null {
  const { flight, route } = track
  const a = routeAt(flight, route, t - wide) ?? routeAt(flight, route, t)
  const b = routeAt(flight, route, t + wide) ?? routeAt(flight, route, t)
  if (!a || !b) return null
  if (!body) { const d = sub(b.global, a.global); return len(d) > 0.5 ? unit(d) : null }
  const at = flight.startedAt + t
  const d = sub(globalToLocalKm(b.global, body, at + wide), globalToLocalKm(a.global, body, at - wide))
  return len(d) > 0.0005 ? unit(directionToGlobal(d, body, at)) : null
}

const memo = new WeakMap<Track, Map<number, Vec | null>>()
/** The last way it moved before `t`, or the next, for a ship that hangs still in space. */
function lastCourse(track: Track, t: number): Vec {
  let known = memo.get(track)
  if (!known) memo.set(track, known = new Map())
  const here = Math.max(0, lastAt(track.route, t))
  if (!known.has(here)) {
    let found: Vec | null = null
    const legs = [...track.route.keys()].slice(Math.max(1, here - 400), here + 1).reverse().concat([...track.route.keys()].slice(here + 1, here + 400))
    for (const i of legs) {
      const p = track.route[i]
      if (!p.joined) continue
      const at = track.flight.startedAt + p.t
      const a = spotGlobal(track.route[i - 1].spot, at), b = spotGlobal(p.spot, at)
      if (a && b && len(sub(a, b)) > 5) { found = unit(sub(b, a)); break }
    }
    known.set(here, found)
  }
  return known.get(here) ?? [1, 0, 0]
}

/** Kilometres from the middle of a world to its ground under the ship, evened out so that cliffs do not shake the view. */
function groundAt(track: Track, t: number, body: MapPlace, radiusKm: number): number | null {
  if (!body.radiusKm) return null
  let sum = 0, weight = 0
  for (let i = -3; i <= 3; i++) {
    const at = t + i * 400
    const radar = readingAt(track.flight, at, 'radar')
    const here = radar != null && routeAt(track.flight, track.route, at)
    if (!here || radar == null) continue
    const w = 4 - Math.abs(i)
    sum += w * (len(sub(here.global, body.position)) / 1000 - radar / 1000)
    weight += w
  }
  if (!weight) return null
  // Nothing of the game's ground is further from the sphere than this. More means the estimate has gone wrong.
  const most = body.radiusKm * 0.03
  return Math.min(Math.max(body.radiusKm - most, Math.min(body.radiusKm + most, sum / weight)), radiusKm - 0.001)
}

/** Compass heading as a direction on the star's axes. Every world turns around the same axis, so its spin does not matter. */
export function compass(up: Vec, heading: number): Vec {
  const flat = Math.hypot(up[0], up[1])
  const east: Vec = flat > 1e-6 ? [-up[1] / flat, up[0] / flat, 0] : [1, 0, 0]
  const a = heading * RAD
  return unit(add(add([0, 0, 0], east, Math.sin(a)), cross(up, east), Math.cos(a)))
}

/** How steeply it climbs, in radians. Rising straight up on its lift engines does not point the nose up. */
function pitchAt(f: SavedFlight, t: number) {
  let sum = 0, n = 0
  for (const dt of [-600, -300, 0, 300, 600]) {
    const speed = readingAt(f, t + dt, 'speed'), climb = readingAt(f, t + dt, 'climb')
    if (speed == null || climb == null) continue
    sum += Math.asin(Math.max(-0.9, Math.min(0.9, climb / Math.max(speed, 70))))
    n++
  }
  return n ? sum / n : 0
}

function bankAt(f: SavedFlight, t: number) {
  const a = readingAt(f, t - 900, 'heading'), b = readingAt(f, t + 900, 'heading'), speed = readingAt(f, t, 'speed') ?? 0
  if (a == null || b == null) return 0
  const rate = (((b - a + 540) % 360) - 180) / 1.8
  return Math.max(-0.7, Math.min(0.7, rate * 0.045)) * smooth(speed, 15, 60)
}

export function poseAt(track: Track, time: number): Pose | null {
  const t = Math.min(track.duration, Math.max(0, time))
  const here = placeAt(track, t)
  if (!here) return null
  const { flight } = track
  const at = flight.startedAt + t
  const { global } = here
  const body = containerForPoint(global)
  const out = body ? sub(global, body.position) : null
  const fix = nearestFix(flight, t)
  const kind = spanAt(track, t)?.kind
  const certainty: Certainty = fix != null && Math.abs(fix - t) <= FIX_SHOWN_MS && (here.known || fix <= t) ? 'measured'
    : !here.known ? 'unknown' : !kind || kind === 'unknown' ? 'estimated' : kind
  let up: Vec = [0, 0, 1], height: number | null = null, groundKm: number | null = null
  if (body && out) {
    const r = len(out) / 1000
    const radius = body.radiusKm ?? 1
    // The ground is down near a world. Out in space the star's own axis takes over.
    const near = 1 - smooth(r / radius, 1.6, 4)
    up = unit(add([0, 0, 1 - near], unit(out), near))
    // Far out the radar measures the deck of a station and not the ground.
    if (r < radius * 1.3) {
      groundKm = groundAt(track, t, body, r)
      height = readingAt(flight, t, 'radar') ?? Math.max(0, (r - radius) * 1000)
    }
  }
  const heading = body ? readingAt(flight, t, 'heading') : null
  const leg = legAt(track, t)
  let forward: Vec
  if (heading != null && body && !leg) {
    const pitch = pitchAt(flight, t)
    forward = unit(add(add([0, 0, 0], compass(up, heading), Math.cos(pitch)), up, Math.sin(pitch)))
  } else forward = courseAt(track, t, body && height != null ? body : null, 400) ?? lastCourse(track, t)
  // In space no way is up, so the roof only has to be square to the nose. Flying along the axis, it would be seen from above.
  if (height == null) {
    const flat = (v: Vec) => add(v, forward, -dot(v, forward))
    const steep = smooth(Math.abs(dot(up, forward)), 0.85, 0.98)
    const other = flat(Math.abs(forward[0]) < 0.7 ? [1, 0, 0] : [0, 1, 0])
    up = unit(add(add([0, 0, 0], flat(up), 1 - steep), unit(other), steep))
  }
  return { t, at, global, certainty, drift: here.drift, body, up, forward, bank: bankAt(flight, t), height, groundKm }
}

function nearestFix(f: SavedFlight, t: number) {
  const i = lastAt(f.fixes, t)
  const a = f.fixes[i]?.t, b = f.fixes[i + 1]?.t
  if (a == null) return b
  return b == null || t - a <= b - t ? a : b
}

/** The hull the player was in at `t`. Null on foot, undefined before the flight says. */
export function shipAt(f: SavedFlight, t: number): string | null | undefined {
  let name: string | null | undefined
  for (const e of f.events) { if (e.t > t) break; if (e.type === 'ship') name = e.name }
  return name
}

/** Metres flown where the path is known. Quantum travel is counted apart. */
export function distanceFlown(track: Track) {
  let flown = 0, jumped = 0
  for (const [i, p] of track.route.entries()) {
    if (!i || !p.joined) continue
    const a = track.route[i - 1], at = track.flight.startedAt + p.t
    const from = a.spot.frame === p.spot.frame && a.spot.body === p.spot.body ? a.spot.km : null
    const [x, y] = from ? [from, p.spot.km] : [spotGlobal(a.spot, at)?.map((v) => v / 1000) as Vec | undefined, spotGlobal(p.spot, at)?.map((v) => v / 1000) as Vec | undefined]
    if (!x || !y) continue
    const d = len(sub(x, y)) * 1000
    if (p.confidence === 'QUANTUM' || a.confidence === 'QUANTUM' || legAt(track, (a.t + p.t) / 2)) jumped += d
    else flown += d
  }
  return { flown, jumped }
}
