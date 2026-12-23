/**
 * Floating scene origin for continuous zoom.
 * Focused body sits near (0,0,0) so float32 keeps moon/surface precision.
 */
import { SCENE_METERS_PER_UNIT, toScene } from '@/data/stanton'

export type OriginMeters = [number, number, number]

const ZERO: OriginMeters = [0, 0, 0]

let originMeters: OriginMeters = ZERO
let originScene: [number, number, number] = [0, 0, 0]
let originVersion = 0
const listeners = new Set<() => void>()

export function getSceneOriginMeters(): OriginMeters {
  return originMeters
}

export function getSceneOriginScene(): [number, number, number] {
  return originScene
}

export function getSceneOriginVersion(): number {
  return originVersion
}

export function subscribeSceneOrigin(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function notify() {
  for (const fn of listeners) fn()
}

/** Scene units for a world meter position relative to the current origin. */
export function toSceneRelative(meters: [number, number, number]): [number, number, number] {
  const [ox, oy, oz] = originMeters
  return toScene([meters[0] - ox, meters[1] - oy, meters[2] - oz])
}

/** Absolute scene position (star-centered) from meters — ignores floating origin. */
export function toSceneAbsolute(meters: [number, number, number]): [number, number, number] {
  return toScene(meters)
}

/**
 * Move the origin to `meters`. Returns the previous origin's scene position so
 * the caller can re-base camera/controls (Jokers Gambit pattern).
 */
export function setSceneOriginMeters(meters: OriginMeters | null): {
  prevOriginScene: [number, number, number]
  nextOriginScene: [number, number, number]
} {
  const prevOriginScene = originScene
  if (!meters) {
    originMeters = ZERO
    originScene = [0, 0, 0]
  } else {
    originMeters = [meters[0], meters[1], meters[2]]
    originScene = toScene(meters)
  }
  originVersion++
  notify()
  return { prevOriginScene, nextOriginScene: originScene }
}

/** Re-base a camera/control vector after origin change (world-stable). */
export function rebaseAfterOriginChange(
  v: { x: number; y: number; z: number },
  prevOriginScene: [number, number, number],
  nextOriginScene: [number, number, number],
): void {
  v.x += prevOriginScene[0] - nextOriginScene[0]
  v.y += prevOriginScene[1] - nextOriginScene[1]
  v.z += prevOriginScene[2] - nextOriginScene[2]
}

/** Convert absolute Gm scene coords to relative (for code that already called toScene). */
export function absoluteSceneToRelative(abs: [number, number, number]): [number, number, number] {
  const [ox, oy, oz] = originScene
  return [abs[0] - ox, abs[1] - oy, abs[2] - oz]
}

export function sceneOriginOffsetGm(): number {
  return Math.hypot(...originScene) * SCENE_METERS_PER_UNIT
}
