import { getBodies, getQtMarkers, getDataVersion, type MapPlace } from '@/data/stanton'
import { currentGlobalPosition } from './frames'
import { firstObstruction } from './qtRoute'

type Vec3 = [number, number, number]

/** A quantum ship covers this much between deciding to stop and stopping, so closer plans mean nothing. Provisional. */
export const SLOP_M = 5e7
/** A jump can only be cut short before it starts to slow down. Provisional, as the game gives no figure. */
export const BRAKING_M = 1e8

export type DropOut = {
  /** Where to set the quantum drive. */
  to: MapPlace
  /** Leave the jump this far before that place, or ride it to the end when null. */
  beforeM: number | null
  /** What is left to fly from there. */
  leftM: number
}

/** Where the straight line from `a` to `b` passes closest to `p`. */
export function closest(a: Vec3, b: Vec3, p: Vec3) {
  const line = b.map((v, k) => v - a[k]) as Vec3
  const length = Math.hypot(...line)
  const along = line.reduce((s, v, k) => s + v * (p[k] - a[k]), 0) / length
  const miss = Math.hypot(...p.map((v, k) => v - a[k] - (line[k] * along) / length))
  return { along, miss, before: length - along }
}

const onLine = (c: ReturnType<typeof closest>) => c.along > BRAKING_M && c.before > BRAKING_M

function plan(from: Vec3, goal: Vec3): DropOut | null {
  const markers = getQtMarkers()
  const nearest = Math.min(...markers.map((m) => Math.hypot(...currentGlobalPosition(m).map((v, k) => v - goal[k]))))
  const direct = Math.hypot(...goal.map((v, k) => v - from[k]))
  // Leaving a jump early has to save more than half of what jumping to the end would leave.
  const limit = Math.min(nearest, direct) * 0.5 - SLOP_M
  if (limit <= 0) return null
  const far = getBodies().filter((b) => b.qtMarker && ['planet', 'moon', 'lagrange', 'jumppoint'].includes(b.kind))
  const clear = (a: Vec3, b: MapPlace) => { const hit = firstObstruction(a, b.position); return !hit || hit.id === b.id }
  const reachable = far.filter((b) => Math.hypot(...b.position.map((v, k) => v - from[k])) > BRAKING_M && clear(from, b))
  const one = reachable.map((to) => ({ to, ...closest(from, to.position, goal) })).filter(onLine).sort((a, b) => a.miss - b.miss)[0]
  const two = reachable.flatMap((via) => far.filter((to) => to !== via).map((to) => ({ via, to, ...closest(via.position, to.position, goal) })))
    .filter((c) => onLine(c) && c.miss < limit).sort((a, b) => a.miss - b.miss).find((c) => clear(c.via.position, c.to))
  // A second jump has to be worth the time.
  if (one && one.miss < limit && !(two && two.miss + SLOP_M < one.miss * 0.5)) return { to: one.to, beforeM: one.before, leftM: one.miss }
  return two ? { to: two.via, beforeM: null, leftM: two.miss } : null
}

let last: { key: string; from: Vec3; plan: DropOut | null } | null = null

/** A jump to leave early for a place in open space that no quantum marker is near. Null when jumping to a marker is as good. */
export function dropOutPlan(from: Vec3, goal: Vec3): DropOut | null {
  const key = [getDataVersion(), ...goal.map((v) => Math.round(v / 1e4))].join()
  if (!last || last.key !== key || Math.hypot(...from.map((v, k) => v - last!.from[k])) > 1e6) last = { key, from, plan: plan(from, goal) }
  return last.plan
}

/** Seconds until the ship passes closest to the goal, while travelling. Null when it is behind, or the jump is to be ridden out. */
export function dropOutIn(here: Vec3, to: Vec3, goal: Vec3, speed: number | null): number | null {
  if (!speed) return null
  const c = closest(here, to, goal)
  const leaveEarly = c.before > BRAKING_M && c.miss + SLOP_M < Math.hypot(...goal.map((v, k) => v - to[k])) * 0.5
  return leaveEarly && c.along > -speed ? Math.max(0, c.along / speed) : null
}
