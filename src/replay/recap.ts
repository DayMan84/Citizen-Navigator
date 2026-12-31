import { systemName } from '@/data/systems'
import { titleFor, TITLE_MS, type ArrivalTitle } from '@/nav/arrival'
import type { Frame } from '../../electron/services/telemetry'
import type { CameraKind } from './cameras'
import { distanceFlown, legAt, poseAt, readingAt, shipAt, spanAt, type Track } from './track'

/** One take of a film: a stretch of the flight, at a speed, through one camera. */
export type Scene = {
  from: number
  to: number
  /** Flight seconds for a second of film. */
  rate: number
  camera: CameraKind
  title?: ArrivalTitle
  caption?: string
  /** Metres to the camera, to see a long way at once. */
  reach?: number
  /** Stands still on `from` for this many milliseconds instead. */
  hold?: number
}
export type Film = { scenes: Scene[]; /** Where each scene starts, in film milliseconds. */ starts: number[]; length: number }

type Moment = Scene & { weight: number }

const MOST_SCENES = 16
const MOST_JOURNEYS = 5
/** Shorter takes are not worth a cut. */
const LEAST_MS = 2500
const HOLD_MS = 7000

export const sceneMs = (s: Scene) => s.hold ?? (s.to - s.from) / s.rate

/** The title card for a place, as in the game window. */
export function placeTitle(id: string, name: string, system: string): ArrivalTitle | null {
  const title = titleFor({ locations: [{ id, name }] } as unknown as Frame)
  return title && { ...title, where: title.where || (title.kicker === 'STAR SYSTEM' ? '' : system), detail: '' }
}

/** Whole kilometres: short enough for a title, and no more exact than an estimate can be. */
const far = (m: number) => (m >= 1e9 ? `${(m / 1e9).toFixed(1)} million km` : m >= 1e4 ? `${Math.round(m / 1000).toLocaleString('en-US')} km` : `${(m / 1000).toFixed(1)} km`)
const span = (ms: number) => {
  const m = Math.round(ms / 60_000)
  return m < 1 ? `${Math.max(1, Math.round(ms / 1000))} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}

/** Picks the moments worth seeing again, and how to look at each one. */
export function recapOf(track: Track): Film {
  const { flight, duration } = track
  const system = systemName(flight.system)
  const moments: Moment[] = []
  const put = (m: Moment) => moments.push({ ...m, from: Math.max(0, m.from), to: Math.min(duration, m.to) })

  const seen = new Map<string, number>()
  for (const e of flight.events) {
    if (e.type === 'takeoff') put({ from: e.t - 2000, to: e.t + 7000, rate: 1, camera: 'ground', caption: 'Takeoff', weight: 5 })
    else if (e.type === 'landing') put({ from: e.t - 8000, to: e.t + 3000, rate: 1, camera: 'ground', caption: 'Landing', weight: 7 })
    else if (e.type === 'place' && !legAt(track, e.t)) {
      const title = placeTitle(e.id, e.name, system)
      // Where it starts is on the opening title, and places passed again are no news.
      if (!title || e.t < 5000 || e.t - (seen.get(title.title) ?? -Infinity) < 10 * 60_000) continue
      seen.set(title.title, e.t)
      put({ from: e.t - 500, to: e.t + 6000, rate: 1, camera: 'orbit', title, weight: 6 })
    }
  }
  for (const leg of track.legs) {
    const where = leg.target ? `to ${leg.target}` : ''
    if (leg.to - leg.from < 9000) { put({ from: leg.from - 2500, to: leg.to + 3000, rate: 1, camera: 'chase', caption: `Quantum travel ${where}`.trim(), weight: 6 }); continue }
    put({ from: leg.from - 2500, to: leg.from + 3000, rate: 1, camera: 'chase', caption: `Quantum travel ${where}`.trim(), weight: 6 })
    put({ from: leg.to - 2500, to: leg.to + 4000, rate: 1, camera: 'chase', caption: 'Arrival', weight: 5 })
  }
  for (const m of track.marks) {
    if (m.type === 'damage') put({ from: m.t - 5000, to: m.t + 4000, rate: 1, camera: 'orbit', caption: `Damage: ${m.detail}`, weight: 10 })
  }
  let fast: { t: number; v: number } | null = null, low: { t: number; v: number } | null = null
  for (const s of flight.samples) {
    if (s.landed || s.speed == null || legAt(track, s.t) || spanAt(track, s.t)?.kind === 'unknown') continue
    if (s.speed > 60 && s.speed > (fast?.v ?? 0)) fast = { t: s.t, v: s.speed }
    if (s.speed > 60 && s.radar != null && s.radar < Math.min(400, low?.v ?? Infinity)) low = { t: s.t, v: s.radar }
  }
  if (fast) put({ from: fast.t - 3000, to: fast.t + 3500, rate: 1, camera: 'cockpit', caption: `Top speed: ${Math.round(fast.v)} m/s`, weight: 4 })
  if (low) put({ from: low.t - 3500, to: low.t + 3500, rate: 1, camera: 'chase', caption: `Low pass: ${Math.round(low.v)} m above the ground`, weight: 4 })

  // The best ones, and never the same time twice: the better moment keeps its take.
  const taken: Moment[] = []
  for (const m of moments.sort((a, b) => b.weight - a.weight || a.from - b.from)) {
    if (taken.length >= MOST_SCENES) break
    let { from, to } = m
    for (const o of taken) {
      if (from >= o.to || to <= o.from) continue
      if (from >= o.from && to <= o.to) to = from
      else if (from < o.from) to = o.from
      else from = o.to
    }
    // Nothing to see where nothing was recorded, except the quantum tunnel.
    for (const hole of track.spans) {
      if (hole.kind !== 'unknown' || hole.from >= to || hole.to <= from || legAt(track, (hole.from + hole.to) / 2)) continue
      if (hole.from > from) to = hole.from - 1
      else from = hole.to
    }
    if (to - from < LEAST_MS) {
      // Its title still belongs on the take that covers it.
      const cover = m.title && taken.find((o) => !o.title && o.to - o.from > 5000 && m.from < o.to && m.to > o.from)
      if (cover) cover.title = m.title
      continue
    }
    taken.push({ ...m, from, to })
  }
  taken.sort((a, b) => a.from - b.from)

  const first = track.route[0]?.t ?? 0, last = track.route.at(-1)?.t ?? 0
  // Long ways between two takes pass in a few seconds, seen from far away.
  const scenes: Scene[] = []
  const journeys = [first, ...taken.map((m) => m.to)].map((from, i) => ({ from: Math.max(from, first), to: taken[i]?.from ?? last }))
    .filter((j) => j.to - j.from > 40_000 && !track.legs.some((l) => l.from < j.to && l.to > j.from))
    .flatMap((j) => track.spans.filter((s) => s.kind !== 'unknown' && s.from < j.to && s.to > j.from)
      .reduce<{ from: number; to: number }[]>((all, s) => {
        const from = Math.max(s.from, j.from), to = Math.min(s.to - 1, j.to), end = all.at(-1)
        if (end && from - end.to <= 1) end.to = to
        else all.push({ from, to })
        return all
      }, []))
    .filter((j) => j.to - j.from > 40_000)
    .map((j) => {
      const a = poseAt(track, j.from), b = poseAt(track, j.to)
      return { ...j, far: a && b ? Math.hypot(...a.global.map((v, i) => v - b.global[i])) : 0 }
    })
    .filter((j) => j.far > 1500)
    .sort((a, b) => b.far - a.far).slice(0, MOST_JOURNEYS)
  for (const m of [...taken, ...journeys.map((j) => ({ from: j.from, to: j.to, rate: (j.to - j.from) / 5000, camera: 'orbit' as const, reach: Math.min(j.far * 0.9, 3e6), caption: `${span(j.to - j.from)} in 5 seconds` }))].sort((a, b) => a.from - b.from)) {
    const { weight: _, ...scene } = m as Moment
    scenes.push(scene)
  }

  const ship = track.flight.events.find((e) => e.type === 'ship' && e.name)
  const start = flight.events.find((e) => e.type === 'place')
  scenes.unshift({
    from: first, to: first, rate: 1, hold: HOLD_MS, camera: 'orbit',
    title: {
      kicker: 'FLIGHT RECAP', title: flight.name ?? (ship?.type === 'ship' ? ship.name! : system),
      where: [start?.type === 'place' ? start.name : '', system].filter((n, i, all) => n && all.indexOf(n) === i).join('  ·  '),
      detail: `${new Date(flight.startedAt).toLocaleDateString(undefined, { dateStyle: 'long' })}  ·  ${span(duration)}`,
    },
  })
  const { flown, jumped } = distanceFlown(track)
  const landings = flight.events.filter((e) => e.type === 'landing').length
  scenes.push({
    from: last, to: last, rate: 1, hold: HOLD_MS, camera: 'orbit',
    title: {
      kicker: 'END OF FLIGHT', title: `${far(flown)} flown`,
      where: [jumped > 1000 ? `${far(jumped)} in quantum travel` : '', fast ? `top speed ${Math.round(fast.v)} m/s` : '', landings ? `${landings} ${landings === 1 ? 'landing' : 'landings'}` : ''].filter(Boolean).join('  ·  '),
      detail: `Distances are estimated. ${flight.fixes.length} measured ${flight.fixes.length === 1 ? 'position' : 'positions'}.`,
    },
  })
  return filmOf(scenes)
}

export function filmOf(scenes: Scene[]): Film {
  let length = 0
  const starts = scenes.map((s) => { const at = length; length += sceneMs(s); return at })
  return { scenes, starts, length }
}

/** What a film shows at a moment. `gone` and `left` are film milliseconds within the scene. */
export function filmAt(film: Film, ms: number) {
  let i = film.starts.length - 1
  while (i > 0 && film.starts[i] > ms) i--
  const scene = film.scenes[i]
  const whole = sceneMs(scene)
  const gone = Math.min(whole, Math.max(0, ms - film.starts[i]))
  return { index: i, scene, gone, left: whole - gone, t: scene.hold ? scene.from : Math.min(scene.to, scene.from + gone * scene.rate) }
}

/** The place title showing at a moment of the plain replay. */
export function titleAt(track: Track, t: number, rate: number): { title: ArrivalTitle; ms: number } | null {
  if (rate > 4) return null
  const system = systemName(track.flight.system)
  for (const e of track.flight.events) {
    if (e.t > t) break
    if (e.type !== 'place' || t - e.t >= TITLE_MS * rate || legAt(track, t)) continue
    const title = placeTitle(e.id, e.name, system)
    if (title) return { title, ms: (t - e.t) / rate }
  }
  return null
}

/** Ship and instruments, for the readout. */
export const statusAt = (track: Track, t: number) => ({
  ship: shipAt(track.flight, t), speed: legAt(track, t) ? null : readingAt(track.flight, t, 'speed'), climb: readingAt(track.flight, t, 'climb'),
  altitude: readingAt(track.flight, t, 'altitude'), radar: readingAt(track.flight, t, 'radar'), heading: readingAt(track.flight, t, 'heading'), hull: readingAt(track.flight, t, 'hull'),
})
