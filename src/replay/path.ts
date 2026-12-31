import { getAllPlaces, type MapPlace } from '@/data/stanton'
import { containerForPoint, currentGlobalPosition, globalToLocalKm, isSurfaceOffset, localKmToGlobal } from '@/nav/frames'
import { routeOf, spotGlobal, spotOf, type RoutePoint, type SavedFlight, type Sample, type Vec } from '@/nav/flight'
import { advance, resolve } from '@/nav/telemetry'

/**
 * The game only gives a position through /showlocation, so most flights hold hardly any. This works out the rest once
 * the flight is over, when it is known where each stretch ended: from the places the ship stood at, where its jumps
 * went, and its speed, heading and altitude. It is a likely path, not a record, and is marked `PIECED`.
 */

type Point = { t: number; global: Vec; drift: number }
type Known = { spot: RoutePoint['spot']; drift: number }
type Part = {
  kind: 'known' | 'still' | 'fly' | 'jump' | 'pause' | 'blank'
  from: number; to: number
  target?: MapPlace
  site?: MapPlace
  samples: Sample[]
  /** Metres flown, by the speed. */
  flown: number
}

/** An estimate this vague, right after a jump, says little more than which place was near. */
const VAGUE_M = 5000
/** Speed says it moves, so an estimate that does not is only a last known spot. */
const MOVING_MPS = 2
/** A ship can come out of a jump this far from a station. A guess where the flight itself doesn't tell. */
const STANDOFF_M = 10_000
/** A silence this short does not hide much, if the ship was slow. */
const SHORT_PAUSE_MS = 30_000
const STEP_MS = 1000

const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const len = (a: Vec) => Math.hypot(...a)
const unit = (a: Vec): Vec => { const l = len(a); return l ? [a[0] / l, a[1] / l, a[2] / l] : [1, 0, 0] }
const mix = (a: Vec, b: Vec, k: number) => add(a, add(b, a, -1), k)
const isWorld = (p: MapPlace) => ['planet', 'moon', 'star'].includes(p.kind)
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** The station, city or outpost of this name. The game also names parts of one, such as its hangars. */
function siteOf(e: { id: string; name: string }): MapPlace | undefined {
  const found = resolve(e)
  if (found) return isWorld(found) ? undefined : found
  const name = plain(e.name)
  if (name.length < 5) return
  const alike = getAllPlaces().filter((p) => { const n = plain(p.name.replace(/^R&R /, '')); return !isWorld(p) && n.length >= 5 && (name.startsWith(n) || n.startsWith(name)) })
  return alike.length === 1 ? alike[0] : undefined
}

/** Leaves out estimates that stand still or are vague, while the ship itself was on its way. */
function firm(f: SavedFlight): SavedFlight {
  let before: Sample | undefined
  return {
    ...f,
    samples: f.samples.map((s) => {
      const last = before
      if (s.est) before = s
      if (!s.est || s.est.confidence === 'QUANTUM') return s
      const stuck = (s.speed ?? 0) > MOVING_MPS && last?.est && last.est.spot.km.every((v, i) => v === s.est!.spot.km[i])
      if (!stuck && (s.est.drift ?? 0) < VAGUE_M) return s
      const { est: _, ...rest } = s
      return rest
    }),
  }
}

function partsOf(f: SavedFlight, base: RoutePoint[], duration: number): Part[] {
  const known: { from: number; to: number }[] = []
  for (const p of base) {
    if (p.joined && known.length) known[known.length - 1].to = p.t
    else known.push({ from: p.t, to: p.t })
  }
  /** Every world has an OM-1, so the world the ship was at has to tell which. */
  const goal = (e: { t: number; to: string | null }) => {
    if (!e.to) return
    const found = resolve({ id: '', name: e.to })
    if (found) return found
    const world = f.events.filter((x) => x.type === 'place' && x.t < e.t + 60_000).flatMap((x) => (x.type === 'place' ? resolve(x) ?? [] : [])).filter((x) => x.kind === 'planet' || x.kind === 'moon').at(-1)
    return getAllPlaces().find((x) => x.name === e.to && x.containerId === world?.id)
  }
  const jumps: { from: number; to: number; target?: MapPlace }[] = []
  let going: (typeof jumps)[number] | undefined
  for (const e of f.events) {
    if (e.type === 'jump-start') jumps.push(going = { from: e.t, to: duration, target: goal(e) })
    if (e.type === 'jump-end') { if (going) going.to = e.t; else jumps.push({ from: 0, to: e.t }); going = undefined }
  }
  const pauses = f.events.flatMap((e) => (e.type === 'gap' ? [{ from: Math.max(0, e.t - e.ms), to: e.t }] : []))
  // Aboard a ship but away from its controls the game sends no speed. Then it stands only if it did before or does after.
  const seated = (s: Sample) => s.speed != null
  const cuts = new Set([0, duration])
  for (const x of [...known, ...jumps, ...pauses]) { cuts.add(x.from); cuts.add(x.to) }
  f.samples.forEach((s, i) => { const b = f.samples[i - 1]; if (b && (!!b.landed !== !!s.landed || seated(b) !== seated(s))) cuts.add(s.t) })
  const times = [...cuts].filter((t) => t >= 0 && t <= duration).sort((a, b) => a - b)

  const places = f.events.flatMap((e) => (e.type === 'place' ? [{ t: e.t, site: siteOf(e) }] : []))
  const parts: Part[] = []
  let n = 0
  for (let i = 1; i < times.length; i++) {
    const from = times[i - 1], to = times[i], mid = (from + to) / 2
    const inside = (list: { from: number; to: number }[]) => list.find((x) => x.from <= mid && x.to >= mid && x.to > x.from)
    while (n < f.samples.length && f.samples[n].t < from) n++
    const samples: Sample[] = []
    for (let k = n; k < f.samples.length && f.samples[k].t < to; k++) samples.push(f.samples[k])
    const first = samples[0] ?? f.samples[n - 1]
    const jump = jumps.find((x) => x.from <= mid && x.to >= mid)
    const kind: Part['kind'] = inside(known) ? 'known' : inside(pauses) ? 'pause' : jump ? 'jump' : !first ? 'blank' : first.landed || !seated(first) ? 'still' : 'fly'
    let flown = 0
    if (kind === 'fly' || kind === 'pause') samples.forEach((s, k) => { flown += ((s.speed ?? 0) * ((samples[k + 1]?.t ?? to) - s.t)) / 1000 })
    const now = places.filter((p) => p.t <= from).at(-1)
    const site = kind === 'still' ? now?.site ?? places.find((p) => p.site && p.t > from && p.t < to)?.site : undefined
    parts.push({ kind, from, to, samples, flown, target: jump?.target, site })
  }
  // On foot in a ship that flies on: nothing tells how far.
  parts.forEach((p, i) => {
    if (p.kind !== 'still' || p.samples[0]?.landed || p.site) return
    if ((parts[i - 1]?.kind === 'fly' && (parts[i - 1].samples.at(-1)?.speed ?? 0) > MOVING_MPS) || (parts[i + 1]?.kind === 'fly' && (parts[i + 1].samples[0]?.speed ?? 0) > MOVING_MPS)) p.kind = 'blank'
  })
  return parts
}

/** The route with its holes filled as far as the flight allows. Where nothing helps, they stay. */
export function pathOf(f: SavedFlight): RoutePoint[] {
  const whole = routeOf(f)
  const steady = firm(f)
  const base = routeOf(steady)
  const duration = Math.max(f.endedAt - f.startedAt, f.samples.at(-1)?.t ?? 0, f.fixes.at(-1)?.t ?? 0)
  if (!f.samples.length || !(duration > 0)) return whole
  const parts = partsOf(steady, base, duration)
  const at = (t: number) => f.startedAt + t
  const globalOf = (k: Known, t: number) => spotGlobal(k.spot, at(t))
  const placed = (global: Vec, t: number, drift: number): Known => ({ spot: spotOf(global, at(t)), drift })

  /** What is known of the position at the start of part `i`, which is the end of the one before. */
  const nodes: (Known | undefined)[] = Array(parts.length + 1).fill(undefined)
  const near = new Map(base.map((p) => [p.t, p]))
  const set = (i: number, k: Known | undefined) => { if (!k || nodes[i]) return false; nodes[i] = k; return true }
  parts.forEach((p, i) => { for (const [k, t] of [[i, p.from], [i + 1, p.to]]) { const b = near.get(t); if (b) nodes[k] ??= { spot: b.spot, drift: b.drift } } })
  parts.forEach((p, i) => {
    if (p.kind !== 'still' || !p.site) return
    const spot = placed(currentGlobalPosition(p.site, at(p.from)), p.from, 500)
    set(i, spot); set(i + 1, spot)
  })

  /** Where a jump came out, on the line from where it started. */
  const arrival = (i: number): Known | undefined => {
    const { target, to } = parts[i]
    if (!target) return
    const middle = currentGlobalPosition(target, at(to))
    const from = nodes[i] && globalOf(nodes[i]!, parts[i].from)
    // Without a start, the side it came from is unknown.
    const side = unit(from ? add(from, middle, -1) : add(middle, containerForPoint(middle)?.position ?? [0, 0, 0], -1))
    const next = parts[i + 1]
    const high = next?.samples.find((s) => s.altitude != null && s.t - to < 5000)?.altitude
    let off = 0, drift = from ? 3000 : STANDOFF_M
    if (isWorld(target)) {
      if (target.kind === 'star') return
      off = (target.radiusKm ?? 0) * 1000 + (high ?? (target.radiusKm ?? 0) * 600)
      drift = from ? Math.max(20_000, (high == null ? target.radiusKm ?? 0 : 0) * 300) : off * 1.4
    } else if (target.kind !== 'orbital-marker') {
      // The flight from there to the landing tells how far away it came out.
      const end = parts.findIndex((p, k) => k > i && p.kind !== 'fly' && p.kind !== 'pause')
      const there = parts[end]?.kind === 'still' && parts[end].site?.id === target.id
      const flown = parts.slice(i + 1, Math.max(i + 1, end)).reduce((sum, p) => sum + p.flown, 0)
      off = there && flown < 80_000 ? flown : STANDOFF_M
      drift = there ? 3000 + flown * 0.3 : STANDOFF_M
    }
    if (from && off > len(add(from, middle, -1))) off = 0
    return placed(add(middle, side, off), to, drift)
  }

  /** The way a ship in open space went, as far as the jumps around it tell. */
  const wayOf = (i: number, from: Vec): Vec | null => {
    const link = (p?: Part) => p && ['fly', 'pause', 'known'].includes(p.kind)
    for (let k = i + 1; ; k++) {
      if (parts[k]?.kind === 'jump' && parts[k].target) return unit(add(currentGlobalPosition(parts[k].target!, at(parts[k].from)), from, -1))
      if (!link(parts[k])) break
    }
    for (let k = i - 1; ; k--) {
      const a = parts[k]?.kind === 'jump' && nodes[k] && nodes[k + 1] ? [globalOf(nodes[k]!, parts[k].from), globalOf(nodes[k + 1]!, parts[k].to)] : null
      if (a?.[0] && a[1]) return unit(add(a[1], a[0], -1))
      if (!link(parts[k])) break
    }
    return null
  }

  /** Follows the instruments from one end. Over a world heading and altitude lead, in space `way` does. */
  const march = (i: number, from: Known, back: boolean, way: Vec | null): Point[] | null => {
    const { samples, from: start, to: stop } = parts[i]
    if (!samples.length) return null
    const inner = samples.filter((s) => s.t > start)
    const list = [{ ...samples[0], t: start }, ...inner, { ...samples.at(-1)!, t: stop }]
    if (back) list.reverse()
    let here = globalOf(from, list[0].t), drift = from.drift
    if (!here) return null
    const out: Point[] = [{ t: list[0].t, global: here, drift }]
    for (let k = 1; k < list.length; k++) {
      const a = list[k - 1], b = list[k], dt = (b.t - a.t) / 1000
      const i = back ? b : a
      const body = containerForPoint(here), speed = i.speed ?? 0
      // Low over a world the ground carries it along. Higher up, as at a station, the map stands still.
      const turning = !!body && isSurfaceOffset(add(here, body.position, -1).map((v) => v / 1000) as Vec, body)
      const then = at(turning ? b.t : a.t)
      let next: Vec
      if (body && i.altitude != null && i.heading != null) {
        const local = globalToLocalKm(here, body, at(a.t))
        // Heights are steadier than the climb rate, so they set how high it goes.
        const moved = advance(local, { ...i, speed, climb: i.climb ?? 0, heading: i.heading, landed: false } as never, dt)
        const r = len(local) + ((b.altitude ?? i.altitude) - (a.altitude ?? i.altitude)) / 1000
        next = localKmToGlobal(unit(moved).map((v) => v * r) as Vec, body, then)
      } else {
        if (!way && speed > MOVING_MPS) return null
        const held = turning ? localKmToGlobal(globalToLocalKm(here, body, at(a.t)), body, then) : here
        next = way ? add(held, way, speed * dt) : held
      }
      drift += Math.abs(speed * dt) * 0.3
      here = next
      out.push({ t: b.t, global: here, drift })
    }
    return back ? out.reverse() : out
  }

  // Ends lead to other ends until nothing new turns up. What was flown forward is worth more than backward.
  for (let more = true; more;) {
    more = false
    for (const [i, p] of parts.entries()) {
      const a = nodes[i], b = nodes[i + 1]
      if (p.kind === 'still') more = set(i + 1, a) || set(i, b) || more
      else if (p.kind === 'pause') {
        const slow = Math.max(f.samples.filter((s) => s.t < p.to && s.t >= p.from - 3000).at(-1)?.speed ?? 0, 0) * (p.to - p.from) / 1000
        if (p.to - p.from < SHORT_PAUSE_MS && slow < 5000) more = set(i + 1, a && { ...a, drift: a.drift + slow }) || set(i, b && { ...b, drift: b.drift + slow }) || more
      } else if (p.kind === 'jump' && a) more = set(i + 1, arrival(i)) || more
      else if (p.kind === 'fly' && a && !b) {
        const from = globalOf(a, p.from), end = march(i, a, false, from && wayOf(i, from))?.at(-1)
        // The landing at the far side of a short silence says more than flying on blindly.
        const wait = parts[i + 1]?.kind === 'pause' && nodes[i + 2]
        if (end && !wait) more = set(i + 1, placed(end.global, p.to, end.drift)) || more
      }
    }
    if (more) continue
    for (let i = parts.length - 1; i >= 0 && !more; i--) {
      const p = parts[i], a = nodes[i], b = nodes[i + 1]
      if (a || p.kind === 'known') continue
      if (p.kind === 'fly' && b) {
        const to = globalOf(b, p.to), first = march(i, b, true, to && wayOf(i, to))?.[0]
        if (first) more = set(i, placed(first.global, p.from, first.drift))
      }
    }
    // A jump from an unknown place still ends somewhere.
    for (let i = 0; i < parts.length && !more; i++) if (parts[i].kind === 'jump' && !nodes[i]) more = set(i + 1, arrival(i))
  }

  const out: RoutePoint[] = []
  const put = (p: Point, joined: boolean, confidence: RoutePoint['confidence']) => {
    const last = out.at(-1)
    if (last && last.t >= p.t) return
    out.push({ t: p.t, spot: spotOf(p.global, at(p.t)), by: 'estimate', drift: Math.round(p.drift), confidence, joined: joined && !!last })
  }
  const fill = (points: Point[], confidence: RoutePoint['confidence']) => points.forEach((p, k) => put(p, k > 0, confidence))
  let kept = 0
  /** Keeps what the flight itself had up to `t`. */
  const keep = (t: number) => { for (; kept < base.length && base[kept].t <= t; kept++) { const last = out.at(-1); if (last?.t === base[kept].t) out[out.length - 1] = { ...base[kept], joined: last.joined || base[kept].joined }; else out.push(base[kept]) } }
  parts.forEach((p, i) => {
    keep(p.from)
    const a = nodes[i], b = nodes[i + 1]
    const from = a && globalOf(a, p.from), to = b && globalOf(b, p.to)
    if (p.kind === 'known') { keep(p.to); return }
    if (p.kind === 'still' && a) fill([{ t: p.from, global: from!, drift: a.drift }, { t: p.to, global: globalOf(a, p.to)!, drift: a.drift }], 'PIECED')
    if (p.kind === 'jump' && from && to) {
      const steps = Math.max(60, Math.min(600, Math.ceil((p.to - p.from) / 250)))
      fill(Array.from({ length: steps + 1 }, (_, n) => {
        const k = n / steps
        // It gathers speed and brakes again. How fast exactly was not recorded.
        return { t: p.from + (p.to - p.from) * k, global: around(mix(from, to, k * k * (3 - 2 * k)), from, to), drift: Math.max(a!.drift, b!.drift) + Math.sin(k * Math.PI) * len(add(to, from, -1)) * 0.2 }
      }), 'QUANTUM')
    }
    if (p.kind === 'fly' && (a || b)) {
      const gap = from && to ? len(add(to, from, -1)) : 0
      const aim = from && to && gap > 1 ? unit(add(to, from, -1)) : from || to ? wayOf(i, (from ?? to)!) : null
      const points = a ? march(i, a, false, aim) : march(i, b!, true, aim)
      if (points && from && to) bend(points, to, b!.drift, p)
      if (points) fill(points, 'PIECED')
    }
    keep(p.to)
  })
  keep(Infinity)
  // Something is better than nothing: what was left out as too vague comes back where no path was found.
  const holes = out.length ? whole.filter((p) => { const k = after(out, p.t); return !(out[k] && out[k].joined) && out[k - 1]?.t !== p.t }) : whole
  if (!holes.length) return out
  const all = [...out, ...holes].sort((x, y) => x.t - y.t)
  const own = new Set(holes)
  return all.map((p, k) => (own.has(p) && k && !own.has(all[k - 1]) ? { ...p, joined: false } : p))
}

/** No jump goes through a world. When the line does, an end of it is a little off, so it is led around. */
function around(g: Vec, from: Vec, to: Vec): Vec {
  const body = containerForPoint(g)
  const out = body && add(g, body.position, -1), clear = body ? Math.min((body.radiusKm ?? 0) * 1100, len(add(from, body.position, -1)), len(add(to, body.position, -1))) : 0
  return body && out && len(out) < clear ? add(body.position, unit(out), clear) : g
}

/** Index of the first point later than `t`. */
function after(list: { t: number }[], t: number) {
  let lo = 0, hi = list.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].t <= t) lo = mid + 1; else hi = mid }
  return lo
}

/** Shares out what a path misses its end by, over the distance flown. Its height over a world stays as it was measured. */
function bend(points: Point[], to: Vec, drift: number, part: Part) {
  const end = points.at(-1)!
  const miss = add(to, end.global, -1)
  const from = points[0].global
  const lengths = points.map((p, k) => (k ? len(add(p.global, points[k - 1].global, -1)) : 0))
  const total = lengths.reduce((a, b) => a + b, 0)
  const body = containerForPoint(to)
  const over = body && part.samples.some((s) => s.altitude != null)
  const high = (g: Vec) => len(add(g, body!.position, -1))
  const lift = over ? high(to) - high(end.global) : 0
  // It flew further than the straight way, but not where: a bow has the right length, if not the right side.
  const straight = len(add(to, from, -1))
  const extra = !over && part.flown > straight * 1.1 + 200 ? Math.sqrt(part.flown ** 2 - straight ** 2) * 0.45 : 0
  const along = straight > 1 ? unit(add(to, from, -1)) : unit(miss)
  const out = body ? unit(add(from, body.position, -1)) : ([0, 0, 1] as Vec)
  const flat = add(out, along, -(out[0] * along[0] + out[1] * along[1] + out[2] * along[2]))
  const side = len(flat) > 0.1 ? unit(flat) : unit(add([along[1], -along[0], 0], [0, 0, 0]))
  let gone = 0
  points.forEach((p, k) => {
    gone += lengths[k]
    const share = total ? gone / total : k / Math.max(1, points.length - 1)
    const r = over ? high(p.global) + lift * share : 0
    p.global = extra ? add(mix(from, to, share), side, Math.sin(share * Math.PI) * extra) : add(p.global, miss, share)
    if (over) p.global = add(body!.position, unit(add(p.global, body!.position, -1)), r)
    p.drift = Math.max(extra * Math.sin(share * Math.PI), Math.min(p.drift, drift + (total - gone) * 0.3))
  })
}
