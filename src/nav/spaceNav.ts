import type { Frame } from '../../electron/services/telemetry'
import type { MapPlace } from '@/data/stanton'
import { bearingTo, containerForPoint, currentGlobalPosition, directionToGlobal, globalToLocalKm, isSurfaceOffset } from './frames'
import { FIX_LIFE_S, arrivalRadiusM, distanceToPlace, goalOf, toSurfaceM, trackPointFor, type NavLeg, type NavTarget, type TrackPoint } from './liveNav'
import type { Mode } from './mode'
import { dropOutPlan } from './dropOut'
import { finder, sightsFrom, type Finder, type Sight } from './landmarks'
import { firstObstruction } from './qtRoute'
import type { SpaceWay } from './telemetry'

type Vec3 = [number, number, number]

/** The way the ship is travelling, with its right and up, as unit vectors on the system's own axes. */
export type Course = {
  right: Vec3
  up: Vec3
  forward: Vec3
  /**
   * `live` follows every turn. The others are from one moment: the line between two /showlocation readings, the
   * line of a jump, or a quantum target the nose was on.
   */
  source: 'live' | SpaceWay['by']
  at: number
  /** The ship has kept to this line up to now. */
  held?: boolean
  /** Decoupled, the nose need not point the way the ship is drifting. */
  rough?: boolean
  /** Standing still, only the compass tells where the nose points, not how far up or down. */
  level?: boolean
}

/** Slower than this, the climb rate says too little about where the ship is going. */
const MOVING_MPS = 5
/** Readings closer together than this give no dependable direction. */
const APART_M = 50
const ON_COURSE_DEG = 2
/** By now the ship may well point somewhere else. */
const OLD_MS = 45_000
/** Further than this, a place is jumped to. */
const JUMP_M = 1e8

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
 * `standing` also gives the compass heading of a ship that hovers, to line up with a place before leaving.
 */
export function compassCourse(here: Vec3, body: MapPlace, flight: { heading: number; speed: number; climb: number; coupled?: boolean }, at: number, standing = false): Course | null {
  const level = flight.speed < MOVING_MPS
  if (level && !standing) return null
  const radial = unit(globalToLocalKm(here, body, at))
  const east = radial && unit([-radial[1], radial[0], 0])
  if (!radial || !east) return null
  const north = cross(radial, east)
  const h = (flight.heading * Math.PI) / 180
  const flat = mix(north, Math.cos(h), east, Math.sin(h))
  const pitch = level ? 0 : Math.asin(Math.max(-1, Math.min(1, flight.climb / flight.speed)))
  const forward = mix(flat, Math.cos(pitch), radial, Math.sin(pitch))
  const up = mix(flat, -Math.sin(pitch), radial, Math.cos(pitch))
  const turn = (v: Vec3) => directionToGlobal(v, body, at)
  return { forward: turn(forward), up: turn(up), right: turn(cross(forward, up)), source: 'live', at, rough: !level && flight.coupled === false, level }
}

/** In open space only the line flown is known, never the ship's roll, so up is the system's north. */
export function lineCourse(way: Vec3, at: number, source: Course['source'] = 'fixes'): Course | null {
  const forward = unit(way)
  if (!forward) return null
  const right = unit(cross(forward, Math.abs(forward[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1]))!
  return { forward, right, up: cross(right, forward), source, at }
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

/** In a low orbit, below the orbital markers, a place on the ground is found over the map. Seen from there it is often behind the world itself. */
const orbitKm = ({ radiusKm = 0, omRadiusKm }: MapPlace) => (omRadiusKm ?? radiusKm * 1.45) - radiusKm

/** Above the air the game gives no heading, so there the way over the ground comes from the direction flown, in degrees. Null once that is old. */
export function wayHeading(here: Vec3, body: MapPlace, way: SpaceWay | undefined, now: number): number | null {
  return way && now - way.at <= OLD_MS ? bearingTo(here, mix(here, 1, way.dir, 10_000), body, now) : null
}

/** Tells space from the air or ground of a world. It takes a clear change to switch back, so skimming the edge doesn't flicker. */
export class SkyGate {
  private down?: boolean
  /** True while the top-down view of the world fits best. `grounded` is on the way to a place on the ground of this world. */
  update(f: Frame | undefined, world: MapPlace | null, here: Vec3, grounded = false): boolean {
    const flight = f?.flight
    const density = flight?.density ?? 0
    const heightKm = flight && (flight.altitude != null || !grounded)
      ? flight.altitude == null ? Infinity : flight.altitude / 1000
      : world ? Math.hypot(...here.map((v, k) => v - world.position[k])) / 1000 - (world.radiusKm ?? 0) : Infinity
    const low = world?.radiusKm ? grounded ? orbitKm(world) : lowKm(world.radiusKm) : 0
    if (density >= 0.002 || heightKm < low) this.down = true
    else if (this.down === undefined || (density < 0.0005 && heightKm > low * 1.2)) this.down = false
    return this.down
  }
}

/** Being on foot, landed or driving has views of its own. Null is flying without telemetry. */
export const flying = (mode: Mode | null) => mode === null || mode === 'space' || mode === 'flight' || mode === 'eva'

const distance = (m: number) => m < 1e9 ? `${Math.round(m / 1000).toLocaleString('en-US')} km` : `${(m / 1e9).toFixed(1)} Gm`

function jumpText(to: string, beforeM: number | null, leftM: number, again = false) {
  const lines = [`JUMP TO ${to}`.toUpperCase()]
  if (beforeM != null) lines.push(`DROP OUT ${distance(beforeM)} BEFORE IT`)
  else if (again) lines.push('THEN JUMP AGAIN')
  else if (leftM > 1000) lines.push(`THEN FLY ${distance(leftM)}`)
  return lines
}

export type Steer = {
  leg: NavLeg
  /** What the leg is for: the next stop the player chose, or the destination. */
  goal: NavLeg
  blocker: MapPlace | null
  /** Quantum directions, while the leg is far enough to jump. */
  jump: string[]
}

/**
 * The stop to lead to over the map: a place on the ground of the world the player is over, below its orbital markers.
 * The stops of a jump hang in the sky, so over the map they would lead the wrong way.
 */
export function groundStop<T extends NavTarget>(stops: T[], here: Vec3 | null | undefined): T | null {
  const stop = goalOf(stops), world = here && containerForPoint(here)
  if (!stop?.place?.localKm || !world?.radiusKm || stop.place.containerId !== world.id || !isSurfaceOffset(stop.place.localKm, world)) return null
  const heightKm = Math.hypot(...here!.map((v, k) => v - world.position[k])) / 1000 - world.radiusKm
  return heightKm < orbitKm(world) ? stop : null
}

/** The leg to a place without the stops in between. */
export const straightTo = (goal: NavLeg, here: Vec3, now: number): NavLeg =>
  ({ ...goal, distanceM: toSurfaceM(goal.place, distanceToPlace(trackPointFor(here, now), goal.place, goal.position)) })

/**
 * What to steer for. Quantum stops lead the way, until the destination is at the world you are at and nothing
 * is in between. Then it can be flown to directly.
 */
export function steerLeg(legs: NavLeg[], here: Vec3, now: number, chosen = false): Steer | null {
  const first = legs[0]
  if (!first) return null
  const point = (leg: NavLeg) => (leg.place ? currentGlobalPosition(leg.place, now) : leg.position)
  const goal = goalOf(legs)!
  // Far from every marker, the best way may be to leave a jump on its way past.
  // A route picked by the player already says where to go first.
  const plan = goal.place?.qtMarker || (chosen && first !== goal) ? null : dropOutPlan(here, point(goal))
  if (plan) {
    const { to } = plan
    const distanceM = toSurfaceM(to, distanceToPlace(trackPointFor(here, now), to, to.position))
    const leg: NavLeg = { id: to.id, name: to.name, place: to, position: to.position, role: 'qt', distanceM }
    return { leg, goal, blocker: null, jump: jumpText(to.name, plan.beforeM, plan.leftM, plan.beforeM == null) }
  }
  if (goal !== first) {
    const world = containerForPoint(here)
    const there = goal.place && (goal.place.id === world?.id || goal.place.containerId === world?.id)
    if (world && there && !firstObstruction(here, point(goal))) {
      return { leg: straightTo(goal, here, now), goal, blocker: null, jump: [] }
    }
  }
  const far = first.distanceM > JUMP_M
  const leftM = goal === first ? 0 : Math.hypot(...mix(point(goal), 1, point(first), -1))
  return { leg: first, goal, blocker: firstObstruction(here, point(first)), jump: far ? jumpText(first.name, null, leftM, leftM > JUMP_M) : [] }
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
  jump: string[]
  sights: Sight[]
  /** Where to look by two landmarks. Set while it is not known which way the ship points. */
  finder: Finder | null
  /** Metres it is away at most. Set when the position is too rough to say in which direction, so nothing points to it. */
  near: number | null
}

/** `spreadM` is how far out the position may be. */
export function spaceNav(here: Vec3, steer: Steer, course: Course | null, now: number, spreadM = 0): SpaceNav | null {
  const { leg, blocker, jump } = steer
  if (course && course.source !== 'live' && !course.held && now - course.at > OLD_MS) course = null
  const goal = leg.place ? currentGlobalPosition(leg.place, now) : leg.position
  const gap = mix(goal, 1, here, -1)
  const toward = unit(gap)
  const via = steer.goal.id === leg.id ? null : steer.goal.name
  // After a jump the ship is somewhere around where it came out. A place inside that area can be on any side.
  if (spreadM > 0 && Math.hypot(...gap) <= spreadM) {
    return { name: leg.name, via, toward: toward ?? [0, 1, 0], course: null, off: null, onCourse: false, blocker: null, jump: [], sights: [], finder: null, near: Math.hypot(...gap) + spreadM }
  }
  if (!toward) return null
  const sights = sightsFrom(here).filter((s) => s.id !== leg.id)
  const off = course && (Math.acos(Math.max(-1, Math.min(1, dot(toward, course.forward)))) * 180) / Math.PI
  // Heading for any part of a large target counts, but not flying right past it.
  const reach = Math.min(10, (Math.atan2(arrivalRadiusM(leg.place), Math.hypot(...gap)) * 180) / Math.PI)
  return {
    name: leg.name, via, toward, course, off, near: null,
    onCourse: off != null && off <= Math.max(ON_COURSE_DEG, reach),
    blocker: blocker?.name ?? null, jump, sights,
    finder: course ? null : finder(toward, sights),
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
