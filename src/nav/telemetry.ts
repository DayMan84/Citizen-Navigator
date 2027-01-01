import type { Frame } from '../../electron/services/telemetry'
import type { PlayerFix } from '@/store/navStore'
import { getAllPlaces, getBody, getDataVersion, distanceMeters, type MapPlace } from '@/data/stanton'
import { SYSTEM_IDS } from '@/data/systems'
import { containerForPoint, currentGlobalPosition, globalToLocalKm, isSurfaceOffset, localKmToGlobal, surfaceBearingDeg } from './frames'

import { compassCourse } from './spaceNav'
import { groundHeight, TerrainMatch, type Grid } from './terrainMatch'

type Vec = [number, number, number]
type Place = Frame['locations'][number]
let version = -1
const index = new Map<string, MapPlace | null>()
const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
export function resolve(location?: Place) {
  if (!location) return
  if (version !== getDataVersion()) {
    version = getDataVersion()
    index.clear()
    for (const p of getAllPlaces()) {
      // The game leaves out the "R&R" our map puts before rest stops.
      for (const key of new Set(['id:' + p.id.toLowerCase(), normalize(p.name), normalize(p.name.replace(/^R&R /, ''))])) {
        if (key) index.set(key, index.has(key) ? null : p)
      }
    }
  }
  const found = index.get('id:' + location.id.toLowerCase()) ?? index.get(normalize(location.name))
  if (found) return found
  // The game names both ends, "Stanton-Pyro Jump Point". Our map names only the far one, and each map holds just its own side.
  const ends = location.name.match(/^(\w+)\s*-\s*(\w+) Jump Point$/i)?.slice(1) ?? []
  return ends.map((end) => index.get(normalize(end + ' Jump Point'))).find(Boolean) ?? undefined
}

/**
 * Whose air the game is measuring. In a sealed ship or building it reports the air in there: a steady 21 °C
 * and 1 atm, even with vacuum outside.
 */
export function airSource(f: Frame): 'cabin' | 'indoor' | 'outside' {
  const a = f.air
  if (a?.temperature == null || a.pressure == null) return 'outside'
  const supplied = Math.abs(a.temperature - 21) < 0.5 && Math.abs(a.pressure - 1) < 0.01
  if (f.flight) return supplied || (f.flight.density < 0.05 && a.pressure > 0.3) ? 'cabin' : 'outside'
  return supplied ? 'indoor' : 'outside'
}

/** Readout of the air around you, or null when the game sends none. */
export function conditions(f: Frame) {
  const a = f.air
  if (!a) return null
  const parts = [a.temperature == null ? 'No atmosphere' : a.temperature.toFixed(0) + ' °C']
  if (a.pressure != null) parts.push(a.pressure.toFixed(2) + ' atm')
  parts.push(a.breathable ? 'Breathable' : 'Not breathable')
  return parts.join(' · ')
}

/** Star system the player is in. The game names it like id "StantonSolarSystem", name "Stanton System". */
export function currentSystem(f: Frame) {
  const root = f.locations[0]
  if (!root) return
  const names = [root.id, root.name].map(s => normalize(s).replace(/(solar)?system$/, ''))
  return SYSTEM_IDS.find(id => names.includes(id))
}

type SystemView = {
  map: string
  /** Card mode, where the map cannot be browsed. */
  inGame: boolean
  hasRoute: boolean
}

/**
 * Keeps the map on the star system the player is in. Arriving somewhere new always moves it. Otherwise it only
 * moves on the flight card, so other systems can be browsed, and never drops a route planned in one of them.
 */
export class SystemFollower {
  private last?: string
  /** The system to change the map to, if any. */
  update(detected: ReturnType<typeof currentSystem>, { map, inGame, hasRoute }: SystemView) {
    if (!detected) return
    const arrived = detected !== this.last
    this.last = detected
    return detected !== map && (arrived || (inGame && !hasRoute)) ? detected : undefined
  }
}

/** World the player is on or near, from the game's own location list. */
export function currentWorld(f: Frame) {
  const places = [...f.locations].reverse().map(resolve)
  const world = places.find(p => p?.kind === 'planet' || p?.kind === 'moon')
  if (world) return world
  // Inside a city or outpost the game may leave its world out. Stations above one are not on it.
  for (const p of places) {
    const on = p?.localKm && p.containerId ? getBody(p.containerId) : undefined
    if (on && (on.kind === 'planet' || on.kind === 'moon') && isSurfaceOffset(p!.localKm!, on)) return on
  }
}

/** Live conditions for one world. Null for every world except the one the player is at. */
export function liveConditions(f: Frame | undefined, bodyId: string) {
  // Without an atmosphere reading the game may simply not have measured yet, so claim nothing.
  if (!f?.actor || f.air?.temperature == null || airSource(f) !== 'outside' || currentWorld(f)?.id !== bodyId) return null
  return conditions(f)
}

// Only suggest mapped ports, never assume every orbital structure offers fuel.
const ports = new Set(['Everus Harbor','Baijini Point','Port Tressler','Seraphim Station'])
export function fuelStop(start: Vec, end: Vec, range: number, fuel: number) {
  if (!(fuel > 0 && range > 0) || distanceMeters(start,end) <= range) return
  const full = range / fuel
  return getAllPlaces().filter(p => ports.has(p.name)).map(place => {
    const pos = currentGlobalPosition(place)
    const first = distanceMeters(start,pos), second = distanceMeters(pos,end)
    return { place, first, second }
  }).filter(p => p.first < range*0.9 && p.second < full*0.9 && p.first > 10000)
    .sort((a,b) => a.first+a.second-b.first-b.second)[0]?.place
}

// Rotate the unit radial vector toward compass north/east along a great circle.
// Local axes follow frames.ts (north pole +Z, positive longitude toward -X at OM-3).
export function advance(local: Vec, i: NonNullable<Frame['flight']>, dt: number): Vec {
  if (i.landed) return local
  const r = Math.hypot(...local)
  if (!r) return local
  const [x,y,z] = local.map(v => v/r)
  const xy = Math.hypot(x,y) || 1
  const east = [-y/xy, x/xy, 0]
  const north = [-z*x/xy, -z*y/xy, Math.hypot(x,y)]
  const h = i.heading * Math.PI / 180
  const vertical = Math.max(-i.speed, Math.min(i.speed, i.climb))
  const angle = Math.sqrt(Math.max(0, i.speed ** 2 - vertical ** 2)) * dt / (1000*r)
  return [x,y,z].map((v,k) => (r + vertical*dt/1000) * (v*Math.cos(angle) +
    (north[k]*Math.cos(h) + east[k]*Math.sin(h))*Math.sin(angle))) as Vec
}

export type Confidence = 'FIXED' | 'TRACKING' | 'ESTIMATED' | 'QUANTUM' | 'APPROXIMATE' | 'LOST'
export type Result = { course?: number; confidence: Confidence; pos?: Vec; progress?: number; drift?: number }

/** Which way the ship goes in open space, and how that was found. */
export type SpaceWay = { dir: Vec; at: number; by: 'fixes' | 'jump' | 'aligned' | 'climb'; /** Nothing has pushed the ship off this line up to now, so it still holds. */ until?: number }

/** Turned further than this, the line says too little about where the ship is going. */
const TURNED_RAD = (6 * Math.PI) / 180
const GRAVITY = 9.81
/** After a silence longer than this, the jump may be another one. */
const BROKEN_MS = 60_000
/** Slower than this, a small push turns the ship too far to keep count of. */
const STEADY_MPS = 100

/**
 * Direction of travel in open space, where the game reports a speed but no heading or altitude.
 * It comes from two fixes, and only if they are as far apart as the ship has flown between them.
 */
class SpaceCourse {
  private from?: Vec
  private flown = 0
  private clock?: number
  private ship?: string
  way?: Vec
  by: SpaceWay['by'] = 'fixes'
  at = 0
  /** Share of the distance flown that the estimate may be out by. */
  error = 0
  /** How far the line flown may have bent since then, in radians. */
  turned = 0
  /** The last moment that was measured. */
  held?: number
  private speed?: number
  /** Slow since then. The nose can have gone anywhere without a push, and the ship after it. */
  private slowed = false
  /** Metres flown since the frame before, for every frame whether or not a position is known. */
  step(f: Frame) {
    const now = f.gameAt ?? f.at
    const dt = this.clock == null ? 0 : (now-this.clock)/1000
    this.clock = now
    if (!f.actor || f.reset || !f.flight || f.flight.speed < 0 || f.qt?.state === 4 || f.ship !== this.ship || dt < 0 || dt > 1.5) {
      this.ship = f.ship
      this.from = this.way = this.speed = undefined
      return 0
    }
    // Away from every world the g-force is all that pushes the ship. Near one it also holds the ship up. What does not change its speed bends its way, to no one knows which side.
    const { speed, g, density } = f.flight
    if (speed < STEADY_MPS) this.slowed = true
    if (g != null && !(density > 0) && !currentWorld(f) && this.speed != null && dt > 0 && !this.slowed) {
      const push = g*GRAVITY*0.95, along = (speed-this.speed)/dt
      if (this.way) this.turned += Math.min(Math.PI, Math.sqrt(Math.max(0, push**2-along**2))*dt/Math.max(speed, 1))
      this.held = f.at
    } else if (dt > 0) this.held = undefined
    this.speed = speed
    const metres = speed*dt
    this.flown += metres
    return metres
  }
  /** A direction found without fixes: the line of a jump, or a quantum target the nose is on. */
  aim(dir: Vec, by: SpaceWay['by'], at: number, error: number) {
    [this.way, this.by, this.at, this.error, this.turned] = [dir, by, at, error, 0]
    this.slowed = !(this.speed! >= STEADY_MPS)
    this.held = undefined
  }
  /** After a jump, no earlier fix is on the same line. */
  restart() {
    this.from = undefined
    this.flown = 0
  }
  fix(pos: Vec, speed: number, at: number) {
    const gap = this.from && pos.map((v,k) => v-this.from![k]) as Vec
    const apart = gap ? Math.hypot(...gap) : 0
    const miss = Math.abs(apart-this.flown)
    // Half a second of slack, as a fix and a frame are never taken at quite the same moment.
    const straight = gap && apart > 100 && miss < this.flown*0.1+speed*0.5
    if (straight) this.aim(gap.map(v => v/apart) as Vec, 'fixes', at, 0.05+miss/apart)
    // Hardly moved, or nothing to compare with, says nothing against a direction found another way.
    else if ((gap && this.flown > 100) || this.by === 'fixes') this.way = undefined
    this.from = pos
    this.flown = 0
  }
  move(pos: Vec, metres: number) {
    return this.way && pos.map((v,k) => v+this.way![k]*metres) as Vec
  }
}

/** Slower than this, a ship is hovering in place. */
export const HOVER_MPS = 2
/** Slower than this, a ship that could be going any way has not gone far, so its last spot still means something. */
const CREEP_MPS = 30
/** How far it may have gone before that spot is given up. */
const CREEP_M = 1000

/** A jump ends this close to where it should, at best. Provisional, not measured in the game. */
const JUMP_SPREAD_M = 5000
/** Coming out near a place, from who knows which side. */
const NEAR_SPREAD_M = 20_000
/**
 * A jump to a place on the ground ends this far from it in a straight line, with the nose turned to it.
 * Worked out from three jumps to two places on microTech, which were all within half a kilometre of it.
 */
const GROUND_EXIT_KM = 25.3
const GROUND_EXIT_SPREAD_M = 2000
/** Without a heading it can be on any side of the place. */
const GROUND_SPREAD_M = 26_000
/** A spot this vague is not worth keeping. */
const VAGUE_M = 1e8
/** After a jump the ship may go any way it likes for this long before the spot is given up. */
const ADRIFT_M = 50_000
/** The same, in open space. */
const OPEN_M = 1_000_000

/** Where a jump to a place comes out, and how far that may be off. */
function exitAt(place: MapPlace, f: Frame, at: number): { pos: Vec; spread: number } {
  const pos = currentGlobalPosition(place, at), host = place.containerId ? getBody(place.containerId) : undefined
  if (!host?.radiusKm || !place.localKm || !isSurfaceOffset(place.localKm, host)) return { pos, spread: NEAR_SPREAD_M }
  const i = f.flight, r = Math.hypot(...place.localKm)
  const up = i?.altitude == null ? Infinity : host.radiusKm + i.altitude/1000 - r
  const along = GROUND_EXIT_KM**2 - up**2
  if (!i || !(up > 0) || !(along > 0)) return { pos, spread: GROUND_SPREAD_M }
  // Step back from the place until the ship's heading leads to it. North turns a little on the way.
  let back = i.heading + 180, km = place.localKm
  for (let n = 0; n < 3; n++) {
    km = advance(place.localKm, { ...i, landed: false, heading: back, speed: Math.sqrt(along)*1000, climb: 0 }, 1)
    back += i.heading - surfaceBearingDeg(km, place.localKm)
  }
  const size = Math.hypot(...km)
  return { pos: localKmToGlobal(km.map(v => v*(r+up)/size) as Vec, host, at), spread: GROUND_EXIT_SPREAD_M }
}

export class Tracker {
  private space = new SpaceCourse()
  private pos?: Vec
  private last = 0
  private anchor = 0
  private distance = 0
  private jump?: { place: MapPlace; start: Vec; dir: Vec; id: string; total: number; left: number; step: number; spread: number }
  /** Where a jump from an unknown place is going. */
  private bound?: { place: MapPlace; left: number; total: number }
  /** Roughly where the ship was before a jump: the last position, or the world the game named. */
  private origin?: Vec
  /** The spot comes from a jump, not from a measurement. */
  private jumped = false
  private broken?: { jump: Tracker['jump']; bound: Tracker['bound']; ship?: string; at: number }
  /** The last real measurement, which a jump leaves as it was. */
  private measured?: number
  private calibrated = 0
  private blockedAt = 0
  private clock?: number
  private verticalVariance = 0
  private verticalResidual = 0
  private altitude?: number
  private heading?: number
  /** The last direction flown while the game still gave a heading. */
  private climbing?: { dir: Vec; at: number }
  private uncertainty = 0
  /** Milliseconds spent moving since the fix. Hovering does not wear a position out. */
  private moving = 0
  // Only the latest correction and a smoothed fractional error survive between fixes.
  private errorRate = 0.025
  private correction?: number
  private canCompare = false
  get lastCorrection() { return this.correction }
  get spaceWay(): SpaceWay | undefined {
    const { way, at, by, turned, held } = this.space
    return way && turned < TURNED_RAD ? { dir: way, at, by, ...(held != null ? { until: held } : {}) } : undefined
  }
  get measuredAt() { return this.jumped ? this.measured : this.anchor || undefined }
  private forgetCalibration() {
    this.errorRate = 0.025
    this.correction = undefined
    this.canCompare = false
  }
  private match?: TerrainMatch
  private lastCoursePoint?: Vec
  private terrainOnly = false
  private parked = false
  private world?: string
  private sessionShip?: string
  private held?: Vec
  private grid?: Grid
  setGrid(grid?: Grid) {
    this.grid = grid
    this.match = undefined
  }
  reset(at: number) {
    this.pos = this.jump = this.bound = undefined
    this.jumped = false
    this.broken = undefined
    this.clock = this.heading = this.altitude = this.climbing = undefined
    this.match = this.held = this.lastCoursePoint = undefined
    this.terrainOnly = this.parked = false
    this.forgetCalibration()
    this.anchor = this.moving = 0
    this.blockedAt = at
    this.last = 0
  }
  /** The telemetry fell silent, as in a short freeze of the game. A jump under way is kept, as the distance left still tells where on its line the ship is. */
  lose(at: number) {
    const { jump, bound, sessionShip, broken } = this
    this.reset(at)
    this.broken = broken
    if (jump || bound) this.broken = { jump, bound, ship: sessionShip, at }
  }
  private resume(f: Frame, target?: MapPlace) {
    const b = this.broken, left = f.qt?.remaining
    if (!b || (f.qt?.state === 4 && (!target || left == null) && f.at - b.at < BROKEN_MS)) return
    this.broken = undefined
    const was = b.jump ?? b.bound!
    if (f.qt?.state !== 4 || !target || was.place.id !== target.id || left == null || left < 0 || left > was.left || f.at - b.at > BROKEN_MS) return
    if (!b.jump) return void (this.bound = b.bound)
    this.jump = b.jump
    this.pos = b.jump.start
    this.sessionShip = b.ship
    this.uncertainty = b.jump.spread
    this.anchor = this.last = f.at
  }
  /** Carries on from where a jump came out. */
  private emerge(pos: Vec, spread: number, dir: Vec | undefined, f: Frame): Result {
    const measured = this.measuredAt
    this.reset(f.at)
    if (spread > VAGUE_M) return { confidence: 'APPROXIMATE' }
    this.pos = pos
    this.anchor = this.last = f.at
    this.clock = f.gameAt
    this.uncertainty = spread
    this.sessionShip = f.ship
    this.world = containerForPoint(pos)?.id
    this.jumped = true
    this.measured = measured
    this.space.restart()
    if (dir) this.space.aim(dir, 'jump', f.at, 1)
    return { pos, drift: spread, confidence: 'ESTIMATED' }
  }
  update(f: Frame, fix: PlayerFix | null, target?: MapPlace): Result {
    const now = f.at
    const flown = this.space.step(f)
    const fallback: Result = { confidence: f.locations.length ? 'APPROXIMATE' : 'LOST' }
    // A fix taken while the game stood still is newer than anything known before, so it counts.
    const quiet = this.last && now - this.last > 1500
    if (!f.actor || f.reset) this.reset(now)
    else if (quiet) this.lose(this.last)
    if (!f.actor || f.reset) {
      this.origin = undefined
      return fallback
    }
    if (f.qt?.state !== 4 && !this.bound && !this.jump) this.origin = this.pos ?? currentWorld(f)?.position ?? this.origin
    const fresh = fix && (fix.source === 'clipboard' || fix.source === 'manual') &&
      fix.label !== 'LAST KNOWN' && fix.at > this.blockedAt && fix.at > this.anchor && now - fix.at < 10000
    const gameDelta = f.gameAt != null && this.clock != null ? f.gameAt - this.clock : undefined
    if (gameDelta != null && (gameDelta < 0 || gameDelta > 1500)) {
      if (gameDelta > 0) this.lose(this.last || now)
      else this.reset(now)
      return fallback
    }
    this.clock = f.gameAt
    if (fresh) {
      const measured: Vec = [fix.x,fix.y,fix.z]
      const world = containerForPoint(measured)
      const flight = f.flight
      const interval = (fix.at-this.last)/1000
      const usable = fix.source === 'clipboard' && world && flight?.coupled === true &&
        !flight.landed && flight.altitude != null && f.qt?.state !== 4
      if (!usable || this.world !== world.id || this.sessionShip !== f.ship ||
          this.terrainOnly || this.jump || this.parked) {
        this.forgetCalibration()
      } else if (this.canCompare && this.held && this.distance >= 500 && interval >= 0 && interval <= 0.5) {
        const predicted = advance(this.held,flight,interval)
        const actual = globalToLocalKm(measured,world,fix.at)
        const miss = 1000*Math.hypot(...actual.map((v,k)=>v-predicted[k]))
        // A teleport or unrelated fix cannot teach us about flight drift.
        if (miss > this.distance*1.5+500) this.forgetCalibration()
        else {
          this.correction = miss
          const rate = Math.min(0.5, Math.max(0.01,miss/this.distance))
          // React quickly to bad predictions and recover gradually.
          this.errorRate += (rate-this.errorRate)*(rate>this.errorRate ? 0.75 : 0.2)
        }
      }
      this.canCompare = Boolean(usable)
      this.space.fix(measured,flight?.speed ?? 0,fix.at)
      this.pos = measured
      this.jumped = false
      this.anchor = fix.at
      this.last = now
      this.moving = this.distance = this.uncertainty = this.verticalVariance = this.verticalResidual = 0
      this.sessionShip = f.ship
      this.world = world?.id
      this.held = this.lastCoursePoint = undefined
      this.heading = f.flight?.heading
      this.altitude = f.flight?.altitude
      this.match = undefined
      this.terrainOnly = this.parked = false
      this.jump = undefined
    }
    this.resume(f, target)
    const previous = this.last
    const dt = Math.max(0, (gameDelta ?? (now - previous))/1000)
    this.last = now
    const q = f.qt
    const bound = this.bound
    if (bound && q?.state !== 4) {
      this.bound = undefined
      if (!this.pos && bound.left < 1e6) {
        const { pos, spread } = exitAt(bound.place, f, now)
        // Across the system, even the world it came from is enough to tell the line of the jump.
        const gap = this.origin && pos.map((v,k) => v-this.origin![k]), far = gap ? Math.hypot(...gap) : 0
        const line = far > 1e9 && Math.abs(far-bound.total) < far*0.05 ? gap!.map(v => v/far) as Vec : undefined
        return this.emerge(pos, spread, line, f)
      }
    }
    if (!this.pos) {
      // A world is far too large for its middle to stand in for the player.
      if (q?.state === 4 && target && q.remaining != null && !['planet','moon','star'].includes(target.kind)) {
        this.bound = { place: target, left: q.remaining, total: bound?.place.id === target.id ? Math.max(bound.total, q.remaining) : q.remaining }
      }
      return fallback
    }
    if (q?.state === 4) {
      const left = q.remaining
      if (target && left != null && left >= 0) {
        const end = currentGlobalPosition(target, now)
        if (!this.jump && left > 0) {
          const d = Math.hypot(...end.map((v,k) => v - this.pos![k]))
          // A curved or unrelated leg cannot be inferred safely from remaining distance.
          if (Math.abs(d-left) <= Math.max(d*0.1, (target.radiusKm ?? 0)*3000, 5000))
            this.jump = { place: target, start: this.pos, dir: end.map((v,k) => (v-this.pos![k])/d) as Vec, total: left, left, id: target.id, step: 0, spread: this.uncertainty }
        }
        const j = this.jump
        if (j && j.id === target.id && left <= j.left) {
          if (left < j.left) j.step = j.left-left
          j.left = left
          const progress = 1-left/j.total
          // The distance left ends where the ship comes out, which is short of the middle of the place.
          this.pos = j.start.map((v,k) => v + j.dir[k]*(j.total-left)) as Vec
          return { confidence: 'QUANTUM', pos: this.pos, progress }
        }
      }
      // The distance goes blank a moment early when a jump is cut short.
      if (this.jump && left == null && (!target || target.id === this.jump.id)) {
        return { confidence: 'QUANTUM', pos: this.pos, progress: 1-this.jump.left/this.jump.total }
      }
      this.reset(now)
      if (target && left != null && !['planet','moon','star'].includes(target.kind)) this.bound = { place: target, left, total: left }
      return fallback
    }
    if (this.jump) {
      const j = this.jump
      const arrived = j.left < 1e6
      const ground = arrived && exitAt(j.place, f, now)
      if (ground && ground.spread === GROUND_EXIT_SPREAD_M) return this.emerge(ground.pos, ground.spread, undefined, f)
      const run = arrived ? j.total : j.total-j.left
      return this.emerge(j.start.map((v,k) => v+j.dir[k]*run) as Vec,
        Math.max(JUMP_SPREAD_M, j.spread, arrived ? 0 : j.step*2), j.dir, f)
    }
    // The drive only calibrates while the nose is on its target, which shows where the ship points.
    const calibration = q?.state === 3 ? q.calibration : 0
    if (target && calibration > this.calibrated) {
      const gap = currentGlobalPosition(target, now).map((v,k) => v-this.pos![k])
      const d = Math.hypot(...gap)
      if (d > Math.max(1e5, this.uncertainty*20)) this.space.aim(gap.map(v => v/d) as Vec, 'aligned', now, f.flight?.coupled ? 0.25 : 1)
    }
    this.calibrated = calibration
    const i = f.flight
    const hovering = !!i && !i.landed && i.speed >= 0 && i.speed < HOVER_MPS
    if (!fresh && !hovering) this.moving += dt*1000
    // Which way a creeping ship goes is not always known, but how far it can have gone is.
    const creeping = !!i && !i.landed && i.speed >= 0 && i.speed < CREEP_MPS && this.uncertainty+flown < CREEP_M
    // Climbing out of reach of the ground, the ship goes on the way it was going.
    if (i?.altitude != null) {
      const from = i.coupled === true && !i.landed && !this.terrainOnly && containerForPoint(this.pos)
      const course = from && compassCourse(this.pos, from, i, now)
      this.climbing = course ? { dir: course.forward, at: now } : undefined
    } else if (this.climbing) {
      if (i && !i.landed && now-this.climbing.at < 1500) this.space.aim(this.climbing.dir, 'climb', now, 0.25)
      this.climbing = undefined
    }
    // Between the worlds a few hundred kilometres hardly change the way to anything.
    const open = !containerForPoint(this.pos)
    const adrift = (this.jumped || open) && this.uncertainty+flown < (open ? OPEN_M : ADRIFT_M)
    if (!fresh && i && i.altitude == null && !i.landed && (open ? this.uncertainty < OPEN_M : this.moving < 120000) && this.sessionShip === f.ship) {
      const course = hovering ? undefined : this.space.move(this.pos,flown)
      const next = course ?? (hovering || creeping || adrift ? this.pos : undefined)
      if (next) {
        this.pos = next
        this.uncertainty += course ? flown*Math.min(1, this.space.error+this.space.turned) + dt*0.5 : flown
        // Ready to carry on over the ground once the game reports an altitude.
        this.world = containerForPoint(next)?.id
        this.held = this.heading = this.altitude = this.match = undefined
        return { pos:next, drift:this.uncertainty, confidence:hovering && this.uncertainty <= 250 ? 'TRACKING' : 'ESTIMATED' }
      }
    }
    const body = containerForPoint(this.pos)
    const named = currentWorld(f)
    if (!body || !i || body.id !== this.world || (named && named.id !== body.id) ||
        this.sessionShip !== f.ship || i.altitude == null || i.speed < 0) {
      if (fresh || (!this.jumped && !this.distance && now-this.anchor < 1500 && !this.parked)) return { confidence: 'FIXED' }
      if (!body && i && q?.state === 3 && now-this.anchor < 15000) return fallback
      this.reset(now)
      return fallback
    }
    const local = this.held ?? globalToLocalKm(this.pos, body, fresh ? fix.at : previous)
    const ground = groundHeight(i)
    if (fresh) {
      if (this.grid?.body === body.id && ground != null)
        this.match = new TerrainMatch(this.grid,local,ground)
      return { confidence: 'FIXED' }
    }

    // Preserve a stationary surface fix in the rotating body frame. A ship
    // aboard a moving carrier or high in orbit cannot use this shortcut.
    const stationary = Math.abs(i.altitude-(this.altitude ?? i.altitude)) < 3 && i.landed && i.speed < 0.5 && Math.abs(i.climb) < 0.5 &&
      i.radar >= 0 && i.radar < 100 && !this.terrainOnly &&
      Math.abs(Math.hypot(...local)-(body.radiusKm ?? 0)) < (body.radiusKm ?? 0)*0.03
    if (stationary) {
      this.parked = true
      this.match = undefined
      this.held = local
      this.pos = localKmToGlobal(local,body,now)
      return { pos:this.pos, drift:this.uncertainty, confidence:this.uncertainty>250?'ESTIMATED':'TRACKING' }
    }
    // Mining is minutes of hovering, often decoupled. Hold the spot over the turning ground.
    if (!this.parked && !this.match && !this.terrainOnly && (hovering || (creeping && i.coupled !== true))) {
      const rise = i.altitude-(this.altitude ?? i.altitude)
      if (Math.abs(rise) <= flown+40) {
        const r = Math.hypot(...local)
        this.held = local.map(v => v*(r+rise/1000)/r) as Vec
        this.altitude = i.altitude
        this.heading = i.heading
        this.distance += flown
        this.uncertainty += flown
        this.pos = localKmToGlobal(this.held,body,now)
        return { pos:this.pos, drift:this.uncertainty, confidence:this.uncertainty>250?'ESTIMATED':'TRACKING' }
      }
    }
    if (this.parked || i.landed || this.moving > 120000 || this.distance > 50000) {
      this.reset(now)
      return fallback
    }
    const match = this.match?.step(i,dt)
    const vertical = i.altitude - (this.altitude ?? i.altitude)
    this.altitude = i.altitude
    if (Math.abs(vertical) > i.speed*dt+40) { this.reset(now); return fallback }
    const angle = ((i.heading-(this.heading ?? i.heading)+540)%360)-180
    this.heading = i.heading
    const travelled = dt*i.speed
    this.distance += travelled
    // Fuse the climb prediction with relative ASL. Absolute game and map
    // radii can have different zero points. Variances are provisional (m²).
    const predicted = Math.max(-i.speed, Math.min(i.speed,i.climb))*dt
    this.verticalVariance += 4*dt + (vertical-predicted)**2
    const gain = this.verticalVariance/(this.verticalVariance+1)
    this.verticalVariance *= 1-gain
    const innovation = this.verticalResidual+vertical-predicted
    this.verticalResidual = (1-gain)*innovation
    const radius = Math.hypot(...local) + (predicted + gain*innovation)/1000
    const blind = i.coupled !== true || this.terrainOnly
    if (blind) {
      this.terrainOnly = true
      if (!match) {
        if (!this.match || now-this.anchor > 15000) this.reset(now)
        else this.held = local.map(v=>v*radius/Math.hypot(...local)) as Vec
        return fallback
      }
    }
    const moved = blind && match
      ? match.local === this.lastCoursePoint ? advance(local,{...i,heading:match.course},dt) : match.local
      : advance(local,{...i, heading:i.heading-angle/2},dt)
    this.lastCoursePoint = match?.local
    this.held = moved.map(v=>v*radius/Math.hypot(...moved)) as Vec
    this.pos = localKmToGlobal(this.held,body,now)
    // Uncalibrated risk budget, not a statistical accuracy guarantee.
    this.uncertainty += travelled*(this.errorRate + Math.min(0.6,Math.abs(angle)/Math.max(1,dt*90))) +
      Math.abs(vertical-i.climb*dt)*0.2 + dt*0.5
    const drift = blind ? Math.max(50,this.distance*0.35) : this.uncertainty
    return { pos:this.pos, drift, course:blind ? match?.course : undefined,
      confidence:blind || drift > 250 || this.moving > 30000 ? 'ESTIMATED' : 'TRACKING' }
  }
}
