import { isCharted } from './charted'
import type { Frame } from '../../electron/services/telemetry'
import { distanceMeters, getAllPlaces, getBody, getBodyPois, type MapPlace } from '@/data/stanton'
import { isSystemId, type SystemId } from '@/data/systems'
import { isSpot, spotOf, type Spot, type Vec } from './flight'
import { currentGlobalPosition } from './frames'
import { CELL_BYTES, MOST_RADIUS_KM, areaKm2, markCells, newCells, reachKm, shareOf } from './ground'
import { sunAt } from './sun'
import { currentWorld, resolve } from './telemetry'

/**
 * The discovery journal: sums, records and firsts of one player. It is worked out while flying and never leaves this
 * PC, because most of it comes from the game's telemetry (section 5 of its developer terms). The one thing in it that
 * may be sent to others is `fix` of a place, which comes from /showlocation.
 */
export const JOURNAL_FORMAT = 'citizen-navigator-journal'
export const JOURNAL_VERSION = 1

type Mark = { m: number; at: number }
export type World = {
  /** `system/id`. */
  key: string; system: SystemId; id: string; name: string
  firstAt: number; lastAt: number; visits: number
  landings: number; firstLandingAt?: number; lastLandingAt?: number
  /** Highest and lowest ground under the ship, in metres above sea level. */
  high?: Mark; low?: Mark
  sunrises: number; sunsets: number
  /** Explored ground (see ground.ts) and its size. */
  cells?: Uint8Array; km2: number
  /** How this world turns is not known, so ground on it can't be recorded. */
  unturned?: true
}
export type Visited = {
  /** `system/id`, or `system/?name` for a place the game names that is not on the map. */
  key: string; system: SystemId; id?: string; name: string
  /** The world it is on. */
  world?: string
  firstAt: number; lastAt: number; visits: number
  /** Only for places that are not on the map, and only from /showlocation. */
  fix?: { at: number; spot: Spot }
}
export type Leg = { at: number; ms: number; flownM: number; quantumM: number; ship?: string; from?: string; to?: string }
export type Totals = {
  since: number
  flownM: number; drivenM: number; quantumM: number; flightMs: number
  landings: number; jumps: number; sunrises: number; sunsets: number
  /** The flight that went furthest, quantum travel included, and the one that took longest. */
  farthest?: Leg; longest?: Leg
}
/**
 * `marks` has the places that the player put on the map by hand (true), and those they were at without discovering them
 * (false). Every other place is discovered once it is in `places`. It is replaced when it changes, never changed in place.
 */
export type Journal = { totals: Totals; worlds: Record<string, World>; places: Record<string, Visited>; marks: Record<string, boolean> }

export const newTotals = (at: number): Totals => ({ since: at, flownM: 0, drivenM: 0, quantumM: 0, flightMs: 0, landings: 0, jumps: 0, sunrises: 0, sunsets: 0 })
export const newJournal = (at: number): Journal => ({ totals: newTotals(at), worlds: {}, places: {}, marks: {} })
export const legM = (l: Leg) => l.flownM + l.quantumM

/** The game names a place a little early, so it has to hold this long. */
const HOLD_MS = 6000
/** Being away for longer than this makes coming back another visit. */
const AWAY_MS = 10 * 60_000
/** Frames further apart than this say nothing about the time in between. */
const JOIN_MS = 1500
/** A flight goes on through a shorter silence than this. */
const LEG_GAP_MS = 60_000
const LEG_LEAST = { ms: 60_000, m: 1000 }
/** Higher ground than this does not exist. The radar has found a station or a ship in orbit then. */
const MOST_GROUND_M = 15_000
const RADAR_M = 5000
/** An estimate that may be further out than this does not say which ground is below. */
const MOST_DRIFT_M = 3000
const NEAR_GROUND_M = 1000
const NEAR_SPACE_M = 10_000
/** Sunrise and sunset need two looks at the same sky no further apart than this, and the new light has to last. */
const SKY_GAP_MS = 180_000
const SKY_HOLD_MS = 20_000
const SKY_APART_KM = 100

const isWorld = (p?: MapPlace) => p?.kind === 'planet' || p?.kind === 'moon'
const tidyName = (name: string) => name.normalize('NFKC').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 80)
const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

export type Position = { global: Vec; at: number; by: 'fix' | 'estimate'; drift?: number }

/** Turns what the game and /showlocation say into journal entries. */
export class Recorder {
  /** Whether being at a place puts it on the map. */
  auto = true
  /** Keys of the entries that changed, for saving: `totals`, `marks`, `w:` and a world, `p:` and a place. */
  readonly changed = new Set<string>()
  private last?: { f: Frame; clock: number }
  private hold = { key: '', since: 0 }
  private here = new Set<string>()
  private landed?: boolean
  private ground: number[] = []
  private leg?: Leg & { seen: number }
  private jump?: { left?: number; metres: number }
  private sky?: { world: string; km: Vec; at: number; up: boolean; since?: number }

  constructor(readonly journal: Journal) {}

  /** Forgets what is going on, but not what was recorded. */
  pause() {
    this.endLeg()
    this.last = this.landed = this.jump = this.sky = undefined
    this.hold = { key: '', since: 0 }
    this.here.clear()
    this.ground = []
  }

  private touch(key: string) { this.changed.add(key) }

  private world(system: SystemId, body: MapPlace, at: number): World {
    const key = `${system}/${body.id}`
    let w = this.journal.worlds[key]
    if (!w) w = this.journal.worlds[key] = { key, system, id: body.id, name: body.name, firstAt: at, lastAt: at, visits: 1, landings: 0, sunrises: 0, sunsets: 0, km2: 0 }
    else {
      if (at - w.lastAt > AWAY_MS) w.visits++
      w.lastAt = Math.max(w.lastAt, at)
    }
    this.touch('w:' + key)
    return w
  }

  private place(system: SystemId, p: Pick<Visited, 'key' | 'id' | 'name' | 'world'>, at: number): Visited {
    let v = this.journal.places[p.key]
    const { marks } = this.journal
    if (this.auto ? marks[p.key] === false : !v && p.id && !Object.hasOwn(marks, p.key)) {
      const { [p.key]: _, ...rest } = marks
      this.journal.marks = this.auto ? rest : { ...marks, [p.key]: false }
      this.touch('marks')
    }
    if (!v) v = this.journal.places[p.key] = { ...p, system, firstAt: at, lastAt: at, visits: 1 }
    else {
      if (at - v.lastAt > AWAY_MS) v.visits++
      v.lastAt = Math.max(v.lastAt, at)
    }
    this.touch('p:' + p.key)
    return v
  }

  /** The places a frame names: worlds, places on the map, and the innermost one when the map does not have it. */
  private named(system: SystemId, f: Frame) {
    const world = currentWorld(f)
    const chain = f.locations.map((l) => {
      const place = resolve(l)
      // A name that several worlds use, such as a kind of cave or outpost, is on the map all the same.
      const same = place ? [] : getAllPlaces().filter((p) => plain(p.name) === plain(l.name))
      const here = same.filter((p) => p.containerId === world?.id)
      return { l, place: place ?? (here.length === 1 ? here[0] : undefined), shared: same.length > 0 }
    })
    const mapped = chain.flatMap(({ place }) => (place && !isWorld(place) && !['star', 'orbital-marker'].includes(place.kind) ? [place] : []))
    const last = chain.at(-1)
    // A room of a mapped city is no discovery, and codes are not names.
    const unknown = last && !last.place && !last.shared && !mapped.length && chain.length > 1 && last.l.name.trim().length > 1 && !/[<>=@_]| system$/i.test(last.l.name) ? tidyName(last.l.name) : undefined
    return { world, places: [
      ...mapped.map((p) => ({ key: `${system}/${p.id}`, id: p.id, name: p.name, world: p.containerName })),
      ...(unknown && plain(unknown) ? [{ key: `${system}/?${plain(unknown)}`, id: undefined, name: unknown, world: world?.name }] : []),
    ] }
  }

  /** A telemetry frame, while the map shows the system the player is in. */
  frame(system: SystemId, f: Frame) {
    const clock = f.gameAt ?? f.at
    const before = this.last
    const dt = before ? clock - before.clock : 0
    const joined = !!before && dt > 0 && dt <= JOIN_MS && f.at - before.f.at <= JOIN_MS * 2 && !f.reset && f.actor
    if (before && dt === 0 && !f.reset) return
    this.last = { f, clock }
    if (!joined) { this.jump = undefined; this.landed = undefined; this.ground = [] }
    if (f.reset || f.died || !f.actor || (this.leg && f.at - this.leg.seen > LEG_GAP_MS)) this.endLeg()
    if (f.reset || !f.actor) { this.hold = { key: '', since: 0 }; this.here.clear(); this.sky = undefined; return }

    const jumping = f.qt?.state === 4
    this.arrive(system, f, jumping)
    if (joined) this.travel(f, dt, jumping)
    this.fly(system, f, joined ? dt : 0, jumping)
    if (!jumping) this.heights(system, f)
  }

  private arrive(system: SystemId, f: Frame, jumping: boolean) {
    // Worlds passed during a jump were not visited.
    if (jumping || !f.locations.length) { this.hold = { key: '', since: 0 }; this.here.clear(); return }
    const key = f.locations.map((l) => l.id || l.name).join('|')
    if (key !== this.hold.key) { this.hold = { key, since: f.at }; this.here.clear() }
    if (f.at - this.hold.since < HOLD_MS) return
    const { world, places } = this.named(system, f)
    // Often enough to know when the player left, without saving at every frame.
    const fresh = (e?: { lastAt: number }) => !!e && f.at - e.lastAt < 5000 && f.at >= e.lastAt
    if (world && !fresh(this.journal.worlds[`${system}/${world.id}`])) this.world(system, world, f.at)
    for (const p of places) {
      if (!fresh(this.journal.places[p.key])) this.place(system, p, f.at)
      this.here.add(p.key)
    }
  }

  private travel(f: Frame, dt: number, jumping: boolean) {
    const { totals } = this.journal
    if (jumping) {
      const left = f.qt?.remaining
      this.jump ??= { metres: 0 }
      const gone = left != null && this.jump.left != null ? this.jump.left - left : 0
      if (left != null) this.jump.left = left
      // A new target makes the distance grow.
      if (gone > 0) {
        this.jump.metres += gone
        totals.quantumM += gone
        if (this.leg) this.leg.quantumM += gone
        this.touch('totals')
      }
      return
    }
    if (this.jump) {
      if (this.jump.metres > 1e6) { totals.jumps++; this.touch('totals') }
      this.jump = undefined
    }
    const i = f.flight
    if (!i || i.landed || !(i.speed > 0.5) || i.speed > 1e5) return
    const metres = (i.speed * dt) / 1000
    const ground = f.vehicle != null && f.vehicle >= 2
    totals[ground ? 'drivenM' : 'flownM'] += metres
    if (this.leg && !ground) this.leg.flownM += metres
    this.touch('totals')
  }

  private fly(system: SystemId, f: Frame, dt: number, jumping: boolean) {
    const i = f.flight
    const { totals } = this.journal
    if (!i || (f.vehicle != null && f.vehicle >= 2)) { this.landed = undefined; if (!jumping) this.endLeg(f); return }
    if (i.landed) {
      if (this.landed === false) {
        totals.landings++
        this.touch('totals')
        const world = currentWorld(f)
        if (world) {
          const w = this.world(system, world, f.at)
          w.landings++
          w.firstLandingAt ??= f.at
          w.lastLandingAt = f.at
        }
      }
      this.landed = true
      this.endLeg(f)
      return
    }
    this.landed = false
    this.leg ??= { at: f.at, ms: 0, flownM: 0, quantumM: 0, ship: f.ship, from: f.locations.at(-1)?.name, seen: f.at }
    this.leg.seen = f.at
    this.leg.ms += dt
    totals.flightMs += dt
    this.keepLeg()
  }

  private endLeg(f?: Frame) {
    if (!this.leg) return
    this.leg.to = (f ?? this.last?.f)?.locations.at(-1)?.name
    this.keepLeg()
    this.leg = undefined
  }

  /** Already counts while it is going on, so that closing the app does not lose it. */
  private keepLeg() {
    if (!this.leg) return
    const { seen: _seen, ...leg } = this.leg
    if (leg.ms < LEG_LEAST.ms || legM(leg) < LEG_LEAST.m) return
    const { totals } = this.journal
    if (!totals.farthest || totals.farthest.at === leg.at || legM(leg) > legM(totals.farthest)) totals.farthest = leg
    if (!totals.longest || totals.longest.at === leg.at || leg.ms > totals.longest.ms) totals.longest = leg
    this.touch('totals')
  }

  private heights(system: SystemId, f: Frame) {
    const i = f.flight
    const height = i?.altitude != null && i.radar > 0 && i.radar < RADAR_M ? i.altitude - i.radar : undefined
    const world = height != null ? currentWorld(f) : undefined
    if (height == null || !world || Math.abs(height) > MOST_GROUND_M) { this.ground = []; return }
    // One odd radar reading is no mountain, so three in a row have to agree.
    this.ground = [...this.ground, height].slice(-3)
    const w = this.journal.worlds[`${system}/${world.id}`]
    if (!w || this.ground.length < 3) return
    const top = Math.min(...this.ground), bottom = Math.max(...this.ground)
    if (!w.high || top > w.high.m) { w.high = { m: Math.round(top), at: f.at }; this.touch('w:' + w.key) }
    if (!w.low || bottom < w.low.m) { w.low = { m: Math.round(bottom), at: f.at }; this.touch('w:' + w.key) }
  }

  /** A position, measured or estimated. Works without telemetry too. `heightM` is the height above the ground, if the game gave it. */
  position(system: SystemId, p: Position, heightM?: number) {
    const spot = spotOf(p.global, p.at)
    if (p.by === 'fix') this.fix(system, p, spot)
    if (spot.frame === 'space' || !spot.body) { this.sky = undefined; return }
    const body = getBody(spot.body)
    if (!body?.radiusKm) return
    const w = this.journal.worlds[`${system}/${body.id}`] ?? (p.by === 'fix' ? this.world(system, body, p.at) : undefined)
    if (!w) return
    if (spot.frame === 'unturned') { if (!w.unturned) { w.unturned = true; this.touch('w:' + w.key) } return }
    if (body.shape === 'asteroid') return
    this.light(w, body, spot.km, p.at)
    if (body.radiusKm > MOST_RADIUS_KM || (p.drift ?? 0) > MOST_DRIFT_M) return
    const reach = reachKm(heightM != null ? heightM / 1000 : Math.max(0, Math.hypot(...spot.km) - body.radiusKm))
    if (reach == null) return
    w.cells ??= newCells()
    if (markCells(w.cells, spot.km, reach / body.radiusKm) > 0) {
      w.km2 = areaKm2(shareOf(w.cells), body.radiusKm)
      this.touch('w:' + w.key)
    }
  }

  /** What only a measured position can tell. */
  private fix(system: SystemId, { global, at }: Position, spot: Spot) {
    if (spot.frame !== 'space' && spot.body) {
      const body = getBody(spot.body)
      if (body) this.world(system, body, at)
    }
    if (spot.frame === 'ground') {
      for (const p of getBodyPois(spot.body!)) {
        if (!p.localKm || p.fromPlayers || p.kind === 'orbital-marker') continue
        if (1000 * Math.hypot(...p.localKm.map((v, i) => v - spot.km[i])) < NEAR_GROUND_M) this.place(system, { key: `${system}/${p.id}`, id: p.id, name: p.name, world: p.containerName }, at)
      }
    } else if (spot.frame === 'space') {
      for (const p of getAllPlaces()) {
        if (p.kind !== 'station' && p.kind !== 'poi') continue
        if (distanceMeters(currentGlobalPosition(p, at), global) < NEAR_SPACE_M) this.place(system, { key: `${system}/${p.id}`, id: p.id, name: p.name, world: p.containerName }, at)
      }
    }
    // The place the game names right now that the map does not have. This is where it is.
    if (!this.last || Math.abs(this.last.f.at - at) > 10_000) return
    for (const key of this.here) {
      const v = this.journal.places[key]
      if (v && !v.id) { v.fix = { at, spot }; this.touch('p:' + key) }
    }
  }

  private light(w: World, body: MapPlace, km: Vec, at: number) {
    const sun = sunAt(km, body, at)
    if (!sun) return
    const s = this.sky
    if (s && at <= s.at) return
    const same = s && s.world === w.key && at - s.at < SKY_GAP_MS && Math.hypot(...km.map((v, i) => v - s.km[i])) < SKY_APART_KM
    if (!same) { this.sky = { world: w.key, km, at, up: sun.up }; return }
    if (sun.up === s.up) s.since = undefined
    else if (s.since == null) s.since = at
    else if (at - s.since >= SKY_HOLD_MS) {
      const kind = sun.up ? 'sunrises' : 'sunsets'
      w[kind]++
      this.journal.totals[kind]++
      this.touch('w:' + w.key)
      this.touch('totals')
      s.up = sun.up
      s.since = undefined
    }
    s.km = km
    s.at = at
  }
}

// ---------------------------------------------------------------- reading

export type Entry = { at: number; kind: 'world' | 'landing' | 'place' | 'unmapped' | 'expedition'; key: string; title: string; detail: string }

/** The firsts, newest first. */
export function firsts(j: Journal): Entry[] {
  const out: Entry[] = []
  for (const w of Object.values(j.worlds)) {
    out.push({ at: w.firstAt, kind: 'world', key: w.key, title: w.name, detail: 'First visit' })
    if (w.firstLandingAt) out.push({ at: w.firstLandingAt, kind: 'landing', key: w.key, title: w.name, detail: 'First landing' })
  }
  for (const p of Object.values(j.places)) out.push({ at: p.firstAt, kind: p.id ? 'place' : 'unmapped', key: p.key, title: p.name, detail: [p.id ? 'First arrival' : 'Not on the map', p.world].filter(Boolean).join(' · ') })
  return out.sort((a, b) => b.at - a.at)
}

export type Sums = {
  worlds: number; landedOn: number; places: number; unmapped: number; km2: number
  high?: Mark & { world: string }; low?: Mark & { world: string }
}
export function sums(j: Journal): Sums {
  const worlds = Object.values(j.worlds), places = Object.values(j.places)
  const best = (of: 'high' | 'low', sign: number) => worlds.flatMap((w) => (w[of] ? [{ ...w[of]!, world: w.name }] : [])).sort((a, b) => sign * (b.m - a.m))[0]
  return {
    worlds: worlds.length, landedOn: worlds.filter((w) => w.landings).length, places: places.filter((p) => p.id).length, unmapped: places.filter((p) => !p.id).length,
    km2: worlds.reduce((s, w) => s + w.km2, 0), high: best('high', 1), low: best('low', -1),
  }
}

// ---------------------------------------------------------------- files

const toText = (b: Uint8Array) => { let s = ''; for (const v of b) s += String.fromCharCode(v); return btoa(s) }
const fromText = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export function journalFile(j: Journal, expeditions: unknown[]) {
  return JSON.stringify({
    format: JOURNAL_FORMAT, version: JOURNAL_VERSION, totals: j.totals, places: Object.values(j.places), marks: j.marks, expeditions,
    worlds: Object.values(j.worlds).map(({ cells, ...w }) => ({ ...w, ...(cells ? { cells: toText(cells) } : {}) })),
  })
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const count = (n: unknown): n is number => finite(n) && n >= 0
const text = (s: unknown, most = 120): s is string => typeof s === 'string' && s.length > 0 && s.length <= most
const maybe = (ok: (v: unknown) => boolean, v: unknown) => v === undefined || ok(v)
const isMark = (v: unknown) => finite((v as Mark)?.m) && count((v as Mark)?.at)
const isLeg = (v: unknown) => { const l = (v ?? {}) as Leg; return [l.at, l.ms, l.flownM, l.quantumM].every(count) && [l.ship, l.from, l.to].every((s) => maybe((x) => typeof x === 'string' && x.length < 200, s)) }

export function isWorldEntry(v: unknown): v is World {
  const w = (v ?? {}) as World
  return isSystemId(w.system) && text(w.id) && w.key === `${w.system}/${w.id}` && text(w.name) && [w.firstAt, w.lastAt, w.visits, w.landings, w.sunrises, w.sunsets, w.km2].every(count) &&
    maybe(count, w.firstLandingAt) && maybe(count, w.lastLandingAt) && maybe(isMark, w.high) && maybe(isMark, w.low) && (w.cells === undefined || (w.cells instanceof Uint8Array && w.cells.length === CELL_BYTES))
}
export function isPlaceEntry(v: unknown): v is Visited {
  const p = (v ?? {}) as Visited
  return isSystemId(p.system) && text(p.key, 200) && p.key.startsWith(p.system + '/') && maybe(text, p.id) && text(p.name) && maybe(text, p.world) && [p.firstAt, p.lastAt, p.visits].every(count) &&
    maybe((f) => count((f as { at: number })?.at) && isSpot((f as { spot: Spot }).spot), p.fix)
}
export const isMarks = (v: unknown): v is Journal['marks'] =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([key, on]) => text(key, 200) && typeof on === 'boolean')
export function isTotals(v: unknown): v is Totals {
  const t = (v ?? {}) as Totals
  return [t.since, t.flownM, t.drivenM, t.quantumM, t.flightMs, t.landings, t.jumps, t.sunrises, t.sunsets].every(count) && maybe(isLeg, t.farthest) && maybe(isLeg, t.longest)
}

/** Reads a journal file. Throws with a reason the player can read. */
export function parseJournal(source: string): { journal: Journal; expeditions: unknown[] } {
  let v: { format?: string; version?: number; totals?: unknown; worlds?: unknown[]; places?: unknown[]; marks?: unknown; expeditions?: unknown[] }
  try { v = JSON.parse(source) } catch { throw Error('This is not a journal file') }
  if (v?.format !== JOURNAL_FORMAT) throw Error('This is not a journal file')
  if (!finite(v.version) || v.version > JOURNAL_VERSION) throw Error('This journal is from a newer version of the app')
  const damaged = () => Error('This journal file is damaged')
  if (!Array.isArray(v.worlds) || !Array.isArray(v.places) || !isTotals(v.totals) || !maybe(isMarks, v.marks)) throw damaged()
  const journal: Journal = { totals: v.totals, worlds: {}, places: {}, marks: (v.marks as Journal['marks'] | undefined) ?? {} }
  for (const raw of v.worlds) {
    const w = { ...(raw as object) } as World & { cells?: unknown }
    if (typeof w.cells === 'string') { try { w.cells = fromText(w.cells) } catch { throw damaged() } }
    if (!isWorldEntry(w)) throw damaged()
    journal.worlds[w.key] = w
  }
  for (const p of v.places) {
    if (!isPlaceEntry(p)) throw damaged()
    journal.places[p.key] = p
  }
  return { journal, expeditions: Array.isArray(v.expeditions) ? v.expeditions : [] }
}

type Seen = {
  journal: Pick<Journal, 'places' | 'marks'>
  system: string
  /** Places the player picked, put on their route or submitted. */
  own: ReadonlySet<string>
}

/** Whether the player discovered a place, by being there or by marking it themselves. */
export const discovered = (key: string, { places, marks }: Pick<Journal, 'places' | 'marks'>) =>
  Object.hasOwn(marks, key) ? marks[key] : Object.hasOwn(places, key)

/** Whether the fog leaves a place on the map: worlds, what the game's map shows in space, discovered places and the player's own choices. */
export const inTheOpen = (p: Pick<MapPlace, 'id' | 'name' | 'kind' | 'poiType' | 'qtMarker'>, inSpace: boolean, { journal, system, own }: Seen) =>
  p.kind === 'star' || p.kind === 'planet' || p.kind === 'moon' || p.kind === 'orbital-marker' || (inSpace && isCharted(p)) || own.has(p.id) || discovered(`${system}/${p.id}`, journal)
