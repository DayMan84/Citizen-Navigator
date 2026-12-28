import type { Frame } from '../../electron/services/telemetry'
import type { MapPlace } from '@/data/stanton'
import { containerForPoint, currentGlobalPosition, directionToGlobal, globalToLocalKm, isSurfaceOffset } from './frames'
import { FIX_LIFE_S, arrivalRadiusM, distanceToPlace, toSurfaceM, trackPointFor, type NavLeg, type TrackPoint } from './liveNav'
import type { Mode } from './mode'
import { firstObstruction } from './qtRoute'

type Vec3 = [number, number, number]

/** The way the ship is travelling, with its right and up, as unit vectors on the system's own axes. */
export type Course = {
  right: Vec3
  up: Vec3
  forward: Vec3
  /** `live` follows every turn. `fixes` only knows the line between the last two /showlocation readings. */
  source: 'live' | 'fixes'
  at: number
  /** Decoupled, the nose need not point the way the ship is drifting. */
  rough?: boolean
}

/** Slower than this, the climb rate says too little about where the ship is going. */
const MOVING_MPS = 5
/** Readings closer together than this give no dependable direction. */
const APART_M = 50
const ON_COURSE_DEG = 2

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const mix = (a: Vec3, p: number, b: Vec3, q: number) => a.map((v, k) => v * p + b[k] * q) as Vec3
function unit(v: Vec3): Vec3 | null {
  const length = Math.hypot(...v)
  return length > 1e-9 ? v.map((n) => n / length) as Vec3 : null
}

/**
 * Near a world the game gives a compass heading and a climb rate, which together are a direction in all three
 * dimensions. Up is away from the ground, so it matches the view of a pilot whose wings are level.
 */
export function compassCourse(here: Vec3, body: MapPlace, flight: { heading: number; speed: number; climb: number; coupled?: boolean }, at: number): Course | null {
  if (flight.speed < MOVING_MPS) return null
  const radial = unit(globalToLocalKm(here, body, at))
  const east = radial && unit([-radial[1], radial[0], 0])
  if (!radial || !east) return null
  const north = cross(radial, east)
  const h = (flight.heading * Math.PI) / 180
  const level = mix(north, Math.cos(h), east, Math.sin(h))
  const pitch = Math.asin(Math.max(-1, Math.min(1, flight.climb / flight.speed)))
  const forward = mix(level, Math.cos(pitch), radial, Math.sin(pitch))
  const up = mix(level, -Math.sin(pitch), radial, Math.cos(pitch))
  const turn = (v: Vec3) => directionToGlobal(v, body, at)
  return { forward: turn(forward), up: turn(up), right: turn(cross(forward, up)), source: 'live', at, rough: flight.coupled === false }
}

/** In open space only the line flown is known, never the ship's roll, so up is the system's north. */
export function lineCourse(way: Vec3, at: number): Course | null {
  const forward = unit(way)
  if (!forward) return null
  const right = unit(cross(forward, Math.abs(forward[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1]))!
  return { forward, right, up: cross(right, forward), source: 'fixes', at }
}

/** Without telemetry the course is the line between the last two /showlocation readings. */
export function fixCourse(fixes: TrackPoint[], target: MapPlace | undefined, now: number): Course | null {
  const [a, b] = fixes.slice(-2)
  if (!a || !b || now - b.at > FIX_LIFE_S * 1000) return null
  const seconds = (b.at - a.at) / 1000
  if (seconds < 0.5 || seconds > 180) return null
  const world = containerForPoint(b.global)
  // Flying to a place on the ground, what counts is the movement over that ground as it turns.
  const turning = world && target?.containerId === world.id && target.localKm && isSurfaceOffset(target.localKm, world) &&
    containerForPoint(a.global)?.id === world.id
  let way = mix(b.global, 1, a.global, -1)
  if (turning) {
    const local = mix(globalToLocalKm(b.global, world, b.at), 1000, globalToLocalKm(a.global, world, a.at), -1000)
    way = directionToGlobal(local, world, now)
  }
  const apart = Math.hypot(...way)
  return apart < APART_M || apart / seconds < 1 ? null : lineCourse(way, b.at)
}

/** Below this the ground matters more than the sky, also on worlds without air. */
const lowKm = (radiusKm: number) => Math.min(30, radiusKm * 0.03)

/** Tells space from the air or ground of a world. It takes a clear change to switch back, so skimming the edge doesn't flicker. */
export class SkyGate {
  private down?: boolean
  /** True while the top-down view of the world fits best. */
  update(f: Frame | undefined, world: MapPlace | null, here: Vec3): boolean {
    const flight = f?.flight
    const density = flight?.density ?? 0
    const heightKm = flight
      ? flight.altitude == null ? Infinity : flight.altitude / 1000
      : world ? Math.hypot(...here.map((v, k) => v - world.position[k])) / 1000 - (world.radiusKm ?? 0) : Infinity
    const low = world?.radiusKm ? lowKm(world.radiusKm) : 0
    if (density >= 0.002 || heightKm < low) this.down = true
    else if (this.down === undefined || (density < 0.0005 && heightKm > low * 1.2)) this.down = false
    return this.down
  }
}

/** Being on foot, landed or driving has views of its own. Null is flying without telemetry. */
export const flying = (mode: Mode | null) => mode === null || mode === 'space' || mode === 'flight' || mode === 'eva'

/**
 * What to steer for. Quantum stops lead the way, until the destination is at the world you are at and nothing
 * is in between. Then it can be flown to directly.
 */
export function steerLeg(legs: NavLeg[], here: Vec3, now: number): { leg: NavLeg; blocker: MapPlace | null } | null {
  const first = legs[0]
  if (!first) return null
  const point = (leg: NavLeg) => (leg.place ? currentGlobalPosition(leg.place, now) : leg.position)
  const last = legs[legs.length - 1]
  if (last !== first && first.role !== 'waypoint') {
    const world = containerForPoint(here)
    const there = last.place && (last.place.id === world?.id || last.place.containerId === world?.id)
    if (world && there && !firstObstruction(here, point(last))) {
      const metres = distanceToPlace(trackPointFor(here, now), last.place, last.position)
      return { leg: { ...last, distanceM: toSurfaceM(last.place, metres) }, blocker: null }
    }
  }
  return { leg: first, blocker: firstObstruction(here, point(first)) }
}

export type SpaceNav = {
  name: string
  /** The final destination, when a stop on the way is being steered for. */
  via: string | null
  /** Unit vector to the waypoint, on the system's axes. */
  toward: Vec3
  course: Course | null
  /** Angle between the course and the waypoint, in degrees. */
  off: number | null
  onCourse: boolean
  blocker: string | null
}

export function spaceNav(here: Vec3, steer: NonNullable<ReturnType<typeof steerLeg>>, last: NavLeg, course: Course | null, now: number): SpaceNav | null {
  const { leg, blocker } = steer
  const goal = leg.place ? currentGlobalPosition(leg.place, now) : leg.position
  const gap = mix(goal, 1, here, -1)
  const toward = unit(gap)
  if (!toward) return null
  const off = course && (Math.acos(Math.max(-1, Math.min(1, dot(toward, course.forward)))) * 180) / Math.PI
  // Heading for any part of a large target counts, but not flying right past it.
  const reach = Math.min(10, (Math.atan2(arrivalRadiusM(leg.place), Math.hypot(...gap)) * 180) / Math.PI)
  return {
    name: leg.name, via: last.id === leg.id ? null : last.name, toward, course, off,
    onCourse: off != null && off <= Math.max(ON_COURSE_DEG, reach),
    blocker: blocker?.name ?? null,
  }
}

/** Finer towards the middle, where small corrections matter, with a quarter turn at the rim. */
const spread = (degrees: number) => Math.min(1, degrees / 90) ** 0.65

/** Where a direction lies in the round view, from -1 to 1 with y down. Anything behind the ship is held at the rim. */
export function skyPoint(toward: Vec3, view: Pick<Course, 'right' | 'up' | 'forward'>) {
  const x = dot(toward, view.right), y = dot(toward, view.up)
  const degrees = (Math.atan2(Math.hypot(x, y), dot(toward, view.forward)) * 180) / Math.PI
  const side = Math.hypot(x, y)
  const r = spread(degrees)
  // Straight behind has no side of its own, so pick one.
  return { x: side < 1e-9 ? (degrees > 90 ? r : 0) : (x / side) * r, y: side < 1e-9 ? 0 : (-y / side) * r, behind: degrees >= 90 }
}

/** The same stars every time, spread evenly over the sky with enough scatter to look natural. */
export const STARS: { at: Vec3; bright: boolean }[] = Array.from({ length: 340 }, (_, i) => {
  const noise = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s) }
  const z = 2 * noise(i + 1) - 1, a = 2 * Math.PI * noise(i + 500.5), flat = Math.sqrt(1 - z * z)
  return { at: [flat * Math.cos(a), flat * Math.sin(a), z], bright: i % 6 === 0 }
})
