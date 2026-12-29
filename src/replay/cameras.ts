import { localKmToGlobal, globalToLocalKm } from '@/nav/frames'
import type { Vec } from '@/nav/flight'
import { add, cross, dot, len, poseAt, readingAt, smooth, unit, type Pose, type Track } from './track'

export type CameraKind = 'chase' | 'orbit' | 'ground' | 'cockpit'
export const CAMERAS: [CameraKind, string, string][] = [
  ['chase', 'Chase', 'Behind the ship'],
  ['orbit', 'Orbit', 'Around the ship. Drag to turn, scroll to move away.'],
  ['ground', 'Ground', 'From a place on the ground, watching the ship pass'],
  ['cockpit', 'Cockpit', 'From the nose, looking ahead. Drag to look around.'],
]

/** What the player adds by dragging and scrolling. */
export type Aim = { yaw: number; pitch: number; zoom: number }
export const NO_AIM: Aim = { yaw: 0, pitch: 0, zoom: 1 }

/** Metres from the ship, on the star's axes. */
export type Shot = { eye: Vec; look: Vec; up: Vec; fov: number; /** The camera really used, when the chosen one has nothing to stand on. */ kind: CameraKind }

/** Turns `v` around the unit vector `axis`. */
export function turn(v: Vec, axis: Vec, angle: number): Vec {
  const c = Math.cos(angle), s = Math.sin(angle)
  return add(add([v[0] * c, v[1] * c, v[2] * c], cross(axis, v), s), axis, dot(axis, v) * (1 - c))
}
const level = (v: Vec, up: Vec): Vec => {
  const flat = add(v, up, -dot(v, up))
  return len(flat) > 1e-3 ? unit(flat) : unit(cross(up, Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))
}

/** The ground camera moves on to a new place this often. */
const STAND_MS = 14_000
/** Higher than this there is no ground to stand on that would show the ship. */
const STAND_HEIGHT = 30_000
/** Eye height, in metres. */
const EYE = 3

/** The way the ship faces, evened out over the last moments so that the camera swings after it. */
function trailing(track: Track, pose: Pose): Vec {
  let sum: Vec = [0, 0, 0]
  for (const [ago, weight] of [[0, 1], [350, 2], [700, 3], [1050, 2], [1400, 1]]) {
    const p = ago ? poseAt(track, pose.t - ago) : pose
    if (p) sum = add(sum, p.forward, weight)
  }
  return len(sum) > 0.5 ? unit(sum) : pose.forward
}

function groundShot(track: Track, pose: Pose, size: number, aim: Aim): Shot | null {
  if (pose.certainty === 'unknown' && !pose.body) return null
  const mid = (Math.floor(pose.t / STAND_MS) + 0.45) * STAND_MS
  const stand = poseAt(track, Math.min(track.duration, mid))
  if (!stand?.body || !pose.body || stand.body.id !== pose.body.id || pose.height == null || pose.height > STAND_HEIGHT || (stand.height ?? Infinity) > STAND_HEIGHT) return null
  const speed = readingAt(track.flight, stand.t, 'speed') ?? 0
  const side = cross(level(stand.forward, stand.up), stand.up)
  const turnTo = Math.floor(pose.t / STAND_MS) % 2 ? 1 : -1
  // Far enough aside that a fast ship does not flash past.
  const aside = Math.max(size * 3.5, Math.min(2500, speed * 1.6 + (stand.height ?? 0) * 0.5)) * aim.zoom
  const at = add(add(stand.global, side, turnTo * aside), level(stand.forward, stand.up), size)
  const out = unit(add(at, stand.body.position, -1))
  const ground = (stand.groundKm ?? stand.body.radiusKm ?? 1) * 1000 + EYE
  const place = globalToLocalKm(add(stand.body.position, out, ground), stand.body, stand.at)
  const eye = add(localKmToGlobal(place, stand.body, pose.at), pose.global, -1)
  const distance = Math.max(len(eye), 1)
  // Zooms in like a long lens on a ship far away.
  const fov = Math.min(58, Math.max(3, (2 * Math.atan((size * 4.5) / distance) * 180) / Math.PI))
  return { eye, look: [0, 0, 0], up: pose.up, fov, kind: 'ground' }
}

/** `size` is the length of the ship in metres. `ms` is time on screen, for slow turns that go on while the flight stands still. */
export function shotOf(track: Track, pose: Pose, kind: CameraKind, size: number, aim: Aim, ms: number, reach = 0): Shot {
  const { up } = pose
  if (kind === 'ground') {
    const shot = groundShot(track, pose, size, aim)
    if (shot) return shot
  }
  if (kind === 'cockpit' && pose.certainty !== 'unknown') {
    const right = unit(cross(pose.forward, up))
    const roof = turn(cross(right, pose.forward), pose.forward, pose.bank)
    const ahead = turn(turn(pose.forward, roof, -aim.yaw), unit(cross(pose.forward, roof)), -aim.pitch)
    const eye = add(add([0, 0, 0], pose.forward, size * 0.3), roof, size * 0.06)
    return { eye, look: add(eye, ahead, 1000), up: roof, fov: Math.min(90, Math.max(20, 64 * aim.zoom)), kind: 'cockpit' }
  }
  const behind = level(trailing(track, pose), up)
  if (kind === 'orbit' || kind === 'cockpit') {
    const around = turn(behind, up, 2.4 + ms * 0.00005 - aim.yaw)
    const tilt = Math.max(-1.45, Math.min(1.45, 0.3 + aim.pitch))
    const distance = Math.max(size * 4, reach) * aim.zoom
    return aboveGround({ eye: add(add([0, 0, 0], around, Math.cos(tilt) * distance), up, Math.sin(tilt) * distance), look: [0, 0, 0], up, fov: 45, kind: 'orbit' }, pose)
  }
  const back = turn(behind, up, -aim.yaw)
  const tilt = Math.max(-1.4, Math.min(1.4, 0.3 + aim.pitch))
  const distance = size * 3.1 * aim.zoom
  const eye = add(add([0, 0, 0], back, -Math.cos(tilt) * distance), up, Math.sin(tilt) * distance)
  return aboveGround({ eye, look: add([0, 0, 0], back, size * 0.9), up, fov: 52, kind: 'chase' }, pose)
}

/** Keeps a camera out of the ground. */
function aboveGround(shot: Shot, pose: Pose): Shot {
  if (!pose.body || pose.height == null) return shot
  const at = add(add(pose.global, shot.eye), pose.body.position, -1)
  const floor = (pose.groundKm ?? pose.body.radiusKm ?? 0) * 1000 + EYE
  const low = floor - len(at)
  return low > 0 ? { ...shot, eye: add(shot.eye, unit(at), low) } : shot
}

/** 0 to 1: how much of the ground under the ship is drawn at the height the game gave. High up the plain ball will do. */
export const nearGround = (height: number | null) => (height == null ? 0 : 1 - smooth(height, 8000, 45_000))
