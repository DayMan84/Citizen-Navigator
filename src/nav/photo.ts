import { getBodies, type MapPlace } from '@/data/stanton'
import { globalToLocalKm, surfaceBearingDeg } from './frames'
import { sunAt, sunPosition, UNSURE } from './sun'

/**
 * Light and sky for planning photos: where the sun and the other worlds stand, seen from a spot on the ground.
 *
 * On our maps the worlds keep their places and only turn, as in the game so far. So everything a camera sees from one
 * spot comes back after one turn of its world, and one turn is all that has to be worked out.
 */
export type Vec3 = [number, number, number]
export type Sight = { /** Compass degrees. */ az: number; /** Degrees above a level line. */ el: number; km: number }
export type Light = 'night' | 'blue' | 'golden' | 'day'

const RAD = Math.PI / 180
/** Degrees above the visible horizon that photographers count as blue and golden hour. */
export const BLUE_DEG = -6
export const GOLDEN_DEG = -4
export const DAY_DEG = 6
const STEPS = 360
/** Smaller than this from middle to edge, in degrees, a world looks like a star. */
const SEEN_DEG = 0.04
/** Worlds that turn at a known pace, but whose angle at any moment is not known. */
const PACE_ONLY: Record<string, number> = { 'nyx-i': 2.48 }

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a: Vec3) => Math.hypot(...a)
const unit = (a: Vec3) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l] as Vec3 }
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180
const asin = (v: number) => Math.asin(Math.max(-1, Math.min(1, v))) / RAD

/**
 * The world as the planner can use it. `timed` is false when its pace is known but not its angle: then lengths and
 * directions by local solar time hold, but no clock time does. Null when nothing is known about its turn.
 */
export function turning(body: MapPlace): { body: MapPlace; timed: boolean } | null {
  if ((body.kind !== 'planet' && body.kind !== 'moon') || !body.radiusKm || body.shape === 'asteroid' || body.texture === 'gas') return null
  if (body.rotationSpeedHours) return { body, timed: true }
  const hours = PACE_ONLY[body.id]
  return hours ? { body: { ...body, rotationSpeedHours: hours, rotationAdjustDeg: 0 }, timed: false } : null
}
export const turnMs = (body: MapPlace) => (body.rotationSpeedHours ?? 0) * 3_600_000

/** East, north and up at a spot, in its world's own turning frame. */
export function axes(km: Vec3): { east: Vec3; north: Vec3; up: Vec3 } {
  const up = unit(km), flat = Math.hypot(up[0], up[1])
  const east: Vec3 = flat > 1e-9 ? [-up[1] / flat, up[0] / flat, 0] : [1, 0, 0]
  return { up, east, north: [up[1] * east[2] - up[2] * east[1], up[2] * east[0] - up[0] * east[2], up[0] * east[1] - up[1] * east[0]] }
}

function towards(km: Vec3, point: Vec3): Sight {
  const d = minus(point, km), { east, north, up } = axes(km), l = len(d)
  return { az: ((Math.atan2(dot(d, east), dot(d, north)) / RAD) + 360) % 360, el: asin(dot(d, up) / l), km: l }
}
/** Where something in space stands in the sky, by its star position in metres. */
export const sight = (km: Vec3, body: MapPlace, global: Vec3, at: number) => towards(km, globalToLocalKm(global, body, at))
export const sunSight = (km: Vec3, body: MapPlace, at: number) => sight(km, body, sunPosition(), at)

/** How far the horizon drops below level for a spot that lies above the round ground. */
export const dip = (km: Vec3, body: MapPlace) => Math.acos(Math.min(1, (body.radiusKm ?? 1) / len(km))) / RAD
const wide = (radiusKm: number, km: number) => asin(radiusKm / km)
export function sunDisc(body: MapPlace) {
  const star = getBodies().find((b) => b.kind === 'star')
  return wide(star?.radiusKm ?? 0, len(minus(sunPosition(), body.position)) / 1000)
}

export const lightOf = (above: number): Light => (above < BLUE_DEG ? 'night' : above < GOLDEN_DEG ? 'blue' : above < DAY_DEG ? 'golden' : 'day')
/** Degrees of the middle of the sun above the horizon that is seen from there. */
export const sunHeight = (km: Vec3, body: MapPlace, at: number) => sunSight(km, body, at).el + dip(km, body)

type Crossing = { t: number; up: boolean }
/** Moments in which `f` changes its sign, to the tenth of a second. */
function crossings(f: (t: number) => number, from: number, to: number, jump = Infinity): Crossing[] {
  const out: Crossing[] = [], step = (to - from) / STEPS
  let a = f(from)
  for (let i = 1; i <= STEPS; i++) {
    const end = from + i * step, b = f(end)
    if (a < 0 !== b < 0 && Math.abs(a - b) < jump) {
      let lo = end - step, hi = end
      while (hi - lo > 100) { const mid = (lo + hi) / 2; if (f(mid) < 0 === a < 0) lo = mid; else hi = mid }
      out.push({ t: hi, up: b >= 0 })
    }
    a = b
  }
  return out
}
/** The highest moment of `f`, for something with one top in the range. */
function highest(f: (t: number) => number, from: number, to: number) {
  const step = (to - from) / STEPS
  let best = from
  for (let i = 1; i <= STEPS; i++) if (f(from + i * step) > f(best)) best = from + i * step
  let lo = best - step, hi = best + step
  while (hi - lo > 100) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (f(a) < f(b)) lo = a; else hi = b }
  return (lo + hi) / 2
}

/** `from` and `to` are times. `rising` is before local noon. */
export type Stretch = { from: number; to: number; light: Light; rising: boolean }
export type Day = {
  from: number; to: number
  stretches: Stretch[]
  /** Null where the sun doesn't cross the horizon in a whole turn. */
  sunrise: number | null
  sunset: number | null
  noon: number
  noonHeight: number
  /** Milliseconds with any part of the sun above the horizon. */
  daylight: number
  /** Minutes by which one degree of hill moves the sunset. */
  perDegree: number | null
}

/** The local day around `at`: from one solar midnight to the next. */
export function dayAround(km: Vec3, body: MapPlace, at: number): Day {
  const turn = turnMs(body)
  const from = Math.round((at - (sunAt(km, body, at)!.clock / 24) * turn) / 100) * 100, to = from + turn
  const height = (t: number) => sunHeight(km, body, t)
  const edges = [BLUE_DEG, GOLDEN_DEG, DAY_DEG].flatMap((deg) => crossings((t) => height(t) - deg, from, to)).map((c) => c.t).sort((a, b) => a - b)
  const stretches: Stretch[] = []
  for (const [i, start] of [from, ...edges].entries()) {
    const end = edges[i] ?? to, mid = (start + end) / 2
    if (end - start < 200) continue
    stretches.push({ from: start, to: end, light: lightOf(height(mid)), rising: mid < from + turn / 2 })
  }
  const disc = sunDisc(body), seen = (t: number) => height(t) + disc
  const change = crossings(seen, from, to)
  const sunrise = change.find((c) => c.up)?.t ?? null, sunset = change.find((c) => !c.up)?.t ?? null
  const noon = highest(height, from + turn * 0.25, from + turn * 0.75), noonHeight = height(noon)
  const daylight = sunrise != null && sunset != null ? (sunset > sunrise ? sunset - sunrise : turn - (sunrise - sunset)) : seen(noon) > 0 ? turn : 0
  const speed = sunset == null ? 0 : Math.abs(height(sunset - 30_000) - height(sunset + 30_000))
  return { from, to, stretches, sunrise, sunset, noon, noonHeight, daylight, perDegree: speed > 1e-3 ? 1 / speed : null }
}

// ---------------------------------------------------------------- other worlds in the sky

export type Riser = {
  id: string; name: string; color: string
  /** From middle to edge, in degrees. */
  size: number
  /** Null for a world that stays up or down for the whole turn. */
  rise: number | null
  set: number | null
  /** True when any of it is above the horizon the whole turn. */
  always: boolean
  top: number
  topEl: number
  /** How much of its lit side shows, 0 to 1. It stays about the same, as the worlds keep their places. */
  lit: number
}

/** The part of a round world that is lit, seen from `km`. */
export function litShare(km: Vec3, body: MapPlace, world: MapPlace, at: number) {
  const there = globalToLocalKm(world.position, body, at), sun = globalToLocalKm(sunPosition(), body, at)
  return (1 + dot(unit(minus(km, there)), unit(minus(sun, there)))) / 2
}
export const othersThan = (body: MapPlace) => getBodies().filter((b) => (b.kind === 'planet' || b.kind === 'moon') && b.id !== body.id && b.radiusKm)
export const sizeOf = (km: Vec3, body: MapPlace, world: MapPlace, at: number) => wide(world.radiusKm!, sight(km, body, world.position, at).km)

/** Worlds large enough to be more than a point of light, with their rise and set in the given turn. Largest first. */
export function risers(km: Vec3, body: MapPlace, from: number, to: number): Riser[] {
  const low = dip(km, body)
  return othersThan(body).map((w) => ({ w, size: sizeOf(km, body, w, from) })).filter((x) => x.size >= SEEN_DEG).sort((a, b) => b.size - a.size).map(({ w, size }) => {
    const height = (t: number) => sight(km, body, w.position, t).el + low
    const change = crossings((t) => height(t) + size, from, to)
    const top = highest(height, from, to)
    return { id: w.id, name: w.name, color: w.color, size, rise: change.find((c) => c.up)?.t ?? null, set: change.find((c) => !c.up)?.t ?? null, always: !change.length && height(top) + size > 0, top, topEl: height(top), lit: litShare(km, body, w, top) }
  })
}

export type Alignment = { t: number; kind: 'behind' | 'eclipse' | 'golden'; what: string; el: number; note: string }

/**
 * Moments in the given turn that are worth being there for: the sun or a world right behind the subject, a world rising
 * or setting in golden or blue light, and a world in front of the sun. All of them come back every turn.
 */
export function alignments(km: Vec3, body: MapPlace, from: number, to: number, bearing: number | null, worlds = risers(km, body, from, to)): Alignment[] {
  const out: Alignment[] = [], low = dip(km, body)
  const sun = (t: number) => sunSight(km, body, t), all = getBodies()
  const things = [{ name: 'The sun', at: sun, size: sunDisc(body), sun: true }, ...worlds.map((w) => { const place = all.find((b) => b.id === w.id)!; return { name: w.name, at: (t: number) => sight(km, body, place.position, t), size: w.size, sun: false } })]
  for (const x of things) {
    if (bearing != null) {
      for (const c of crossings((t) => wrap(x.at(t).az - bearing), from, to, 180)) {
        const el = x.at(c.t).el + low
        if (el + x.size > 0 && el < 35) out.push({ t: c.t, kind: 'behind', what: x.name, el, note: '' })
      }
    }
    if (x.sun) continue
    for (const c of crossings((t) => x.at(t).el + low + x.size, from, to)) {
      const light = lightOf(sun(c.t).el + low)
      if (light === 'golden' || light === 'blue') out.push({ t: c.t, kind: 'golden', what: x.name, el: 0, note: `${c.up ? 'rises' : 'sets'} in ${light} hour` })
    }
    const apart = (t: number) => { const a = x.at(t), b = sun(t); return Math.acos(Math.max(-1, Math.min(1, Math.sin(a.el * RAD) * Math.sin(b.el * RAD) + Math.cos(a.el * RAD) * Math.cos(b.el * RAD) * Math.cos((a.az - b.az) * RAD)))) / RAD }
    const disc = things[0].size, closest = highest((t) => -apart(t), from, to), gap = apart(closest)
    // A moon in front has to be nearer than the sun, and every world is.
    if (gap < x.size + disc && sun(closest).el + low > 0) out.push({ t: closest, kind: 'eclipse', what: x.name, el: sun(closest).el + low, note: gap + disc <= x.size ? 'covers the sun completely' : 'covers part of the sun' })
  }
  return out.sort((a, b) => a.t - b.t)
}

/** The next time after `now` that a moment comes back. */
export const again = (t: number, body: MapPlace, now: number) => { const turn = turnMs(body); return t + Math.ceil((now - t) / turn) * turn }

// ---------------------------------------------------------------- where to stand

export type Style = 'back' | 'side' | 'front'
export const lightFrom = (sunAz: number, bearing: number): Style => { const d = Math.abs(wrap(sunAz - bearing)); return d < 50 ? 'back' : d > 130 ? 'front' : 'side' }

/** A point some way over the ground, at the same height above the middle of the world. */
export function moved(km: Vec3, bearing: number, wayKm: number): Vec3 {
  const { east, north, up } = axes(km), r = len(km), a = wayKm / r, b = bearing * RAD
  return up.map((v, i) => r * (v * Math.cos(a) + (Math.sin(b) * east[i] + Math.cos(b) * north[i]) * Math.sin(a))) as Vec3
}
/** Metres of a subject that the curve of the world hides from someone who stands `wayKm` away. */
export const hiddenM = (wayKm: number, radiusKm: number) => { const far = wayKm - Math.sqrt(2 * radiusKm * 0.002); return far > 0 ? (far * far * 1000) / (2 * radiusKm) : 0 }
/** Degrees that the top of a subject stands above the horizon. Null while its height is not known, 0 when it is out of sight. */
export const topDeg = (heightM: number | null, wayKm: number, radiusKm: number) => (heightM ? Math.max(0, Math.atan((heightM - hiddenM(wayKm, radiusKm)) / (wayKm * 1000)) / RAD) : null)

export type Stand = { km: Vec3; bearing: number; t: number; rising: boolean; style: Style; sunEl: number }

/** Places to stand for a subject, for the golden light after sunrise and before sunset of the day around `at`. */
export function stands(subject: Vec3, body: MapPlace, at: number, style: Style, wayKm: number, heightM: number | null): Stand[] {
  const top = topDeg(heightM, wayKm, body.radiusKm!) ?? 0
  // Against the light the sun should just clear the top. Otherwise it should be low, but well up.
  const want = style === 'back' ? Math.max(1.5, top + sunDisc(body)) : 3
  const turn = turnMs(body), out: Stand[] = []
  for (const rising of [true, false]) {
    for (const aside of style === 'back' ? [0] : style === 'front' ? [180] : [90, -90]) {
      let km = subject, bearing = 0, t: number | null = null
      // The light is a little different where the camera stands, so close in on it.
      for (let i = 0; i < 4; i++) {
        const day = dayAround(km, body, at)
        const found = crossings((x) => sunHeight(km, body, x) - want, day.from, day.to).find((c) => c.up === rising)
        if (!found) { t = null; break }
        t = found.t
        bearing = (sunSight(km, body, t).az + aside + 360) % 360
        const back = (surfaceBearingDeg(subject, km) + 360) % 360
        km = moved(subject, i ? back + wrap(bearing - surfaceBearingDeg(km, subject)) : bearing + 180, wayKm)
      }
      if (t == null) continue
      out.push({ km, bearing: surfaceBearingDeg(km, subject), t: t < at ? t + turn : t, rising, style, sunEl: want })
    }
  }
  return out.sort((a, b) => a.t - b.t)
}

// ---------------------------------------------------------------- what is not known

export type Gap = { stops: boolean; title: string; text: string }
/** What this world's predictions lack. The first ones matter most. */
export function gapsOf(world: MapPlace, day: Day | null): Gap[] {
  const out: Gap[] = [], known = turning(world)
  if (!known) {
    const why = world.shape === 'asteroid' ? 'It is a cluster of rock without a horizon, and its rotation is not known.' : world.texture === 'gas' ? 'It has no ground to stand on.' : 'Its rotation is not known, so the app can’t say where the sun stands.'
    return [{ stops: true, title: `No predictions for ${world.name}`, text: why }]
  }
  if (!known.timed) out.push({ stops: true, title: 'Rotation: angle unknown', text: `${world.name} turns once in about ${known.body.rotationSpeedHours} hours, but nobody has measured its angle at a known time. Lengths and directions by local time hold. Clock times can’t be given.` })
  if (UNSURE.has(world.id)) out.push({ stops: false, title: 'Rotation: sources disagree', text: `The published angles of ${world.name} differ by more than a few degrees. Every time here can be well off, so check one sunrise in the game first.` })
  else if (known.timed) out.push({ stops: false, title: 'Rotation: community data', text: 'From published measurements. The method agrees with VerseTime, but the times have not been checked in the game world by world.' })
  out.push({ stops: false, title: 'Terrain: no heights', text: `The app has no height data, so it takes the horizon as level. Hills there hide the sun sooner.${day?.perDegree ? ` Each degree of hill moves sunrise or sunset by about ${day.perDegree < 1 ? `${Math.round(day.perDegree * 60)} seconds` : `${day.perDegree.toFixed(1)} minutes`}.` : ''}` })
  out.push({ stops: false, title: 'Orbits: worlds keep their places', text: 'On the map the worlds only turn and don’t move around their star. So the same sky returns every turn, and alignments between worlds never change. If the game starts moving them, this no longer holds.' })
  out.push({ stops: false, title: 'Air and weather: not known', text: 'Golden and blue hour go by the height of the sun alone. How the air of this world colors the light, and clouds or storms, are not in the data.' })
  return out
}
