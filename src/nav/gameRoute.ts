import { placeFromCode } from '@/data/gameCodes'
import { currentGlobalPosition } from '@/nav/frames'
import type { Vec3 } from '@/nav/photo'
import { distanceMeters, getAllPlaces, getBody, type MapPlace } from '@/data/stanton'
import { resolve } from '@/nav/telemetry'

/** A route as Game.log tells of it. The place is often only a number, which is different on every server. */
export type GameRoute = {
  place: string
  hops: string[]
  /** What the log calls the place with that number, or the last place the route was led round something to. */
  name?: string
  /** Where the route starts. The name of the star stands for open space. */
  start?: string
  /** What the game thinks the quantum drive will use. */
  fuel?: number
  /** The ship the route is for. */
  ship?: string
}

/** Each drive uses a whole number of these for each metre. */
const FUEL_UNIT = 1e-6
/** What the drives seen so far use. Tried for a ship that has not shown its own yet. */
const USUAL = [21, 22].map((n) => n * FUEL_UNIT)
/** How far the length of a route may be off: jumps end above a world and start beside its centre. */
const slackM = (far: number) => 2e6 + far * 1e-5
/** Closer by, too many places are about as far away. */
const SHORT_M = 1e8
const SAVED = 'sc-nav-quantum-use'

const known = new Map<string, string>()
let uses: Record<string, number> | undefined
const use = () => {
  if (!uses) try { uses = JSON.parse(globalThis.localStorage?.getItem(SAVED) ?? '{}') as Record<string, number> } catch { uses = {} }
  return uses!
}

/** The place a name or code from the log stands for. */
export const placeOf = (name: string | undefined) => (name && !/^\d+$/.test(name) ? resolve({ id: name, name }) ?? placeFromCode(name) : undefined)

/** The world, Lagrange point or gate that a place belongs to. */
function rootOf(place: MapPlace): MapPlace {
  const host = place.containerId ? getBody(place.containerId) : undefined
  return host && host.id !== place.id ? rootOf(host) : place
}

/** Where a jump to a place ends. On a world the route is as long as the one to the world itself. */
function endOf(place: MapPlace) {
  const root = rootOf(place)
  return root.kind === 'lagrange' ? place : root
}

function startOf(route: GameRoute, player: Vec3 | null, at: number): Vec3 | null {
  const from = placeOf(route.start)
  return from && from.kind !== 'star' ? currentGlobalPosition(from, at) : player
}

/** Finds the one place that is as far away as the fuel estimate says. */
function byFuel(route: GameRoute, player: Vec3 | null, at: number) {
  const own = route.ship && use()[route.ship], from = startOf(route, player, at)
  if (!route.fuel || !from) return
  const lengths = (own ? [own] : USUAL).map((perM) => route.fuel! / perM).filter((far) => far >= SHORT_M)
  const roots = new Set<MapPlace>()
  for (const place of getAllPlaces()) {
    if (place.kind === 'star' || place.kind === 'orbital-marker') continue
    const root = endOf(place)
    const gap = distanceMeters(from, currentGlobalPosition(root, at))
    if (lengths.some((far) => Math.abs(gap - far) <= slackM(far))) roots.add(rootOf(root))
  }
  if (roots.size !== 1) return
  const [root] = roots
  const there = root.kind === 'lagrange' ? getAllPlaces().filter((p) => p.containerId === root.id) : []
  return there.length === 1 ? there[0] : root
}

/** Where a route of the game goes, or nothing when the log does not give it away. */
export function routePlace(route: GameRoute, player: Vec3 | null, at: number): MapPlace | undefined {
  const learned = known.get(route.place)
  return placeOf(route.place) ?? (learned ? getBody(learned) : undefined) ?? placeOf(route.name) ?? byFuel(route, player, at)
}

/** Keeps what a drive uses, once it is clear where its route went. Later routes are then recognised by their length. */
export function learnUse(route: GameRoute, place: MapPlace, player: Vec3 | null, at: number) {
  const from = startOf(route, player, at)
  if (!route.ship || !route.fuel || !from) return
  const far = distanceMeters(from, currentGlobalPosition(endOf(place), at))
  if (far < 3e9) return
  const units = route.fuel / far / FUEL_UNIT, whole = Math.round(units)
  // Anything else went by way of somewhere else, so its length says nothing.
  if (whole < 1 || Math.abs(units / whole - 1) > 5e-4 || use()[route.ship] === whole * FUEL_UNIT) return
  use()[route.ship] = whole * FUEL_UNIT
  try { globalThis.localStorage?.setItem(SAVED, JSON.stringify(uses)) } catch { /* Kept until the app closes. */ }
}

let latest: { place?: MapPlace; route: GameRoute; player: Vec3 | null; at: number; goal?: MapPlace } | undefined
/** The game has told of a route. `place` is where it goes, when that is known. */
export function routeSet(route: GameRoute, place: MapPlace | undefined, player: Vec3 | null, at: number) {
  latest = { route, place, player, at }
  if (place) learnUse(route, place, player, at)
}
/** On a jump the game names where it goes. */
export function routeJump(target: MapPlace) {
  if (!latest || latest.goal === target) return
  latest.goal = target
  learnUse(latest.route, target, latest.player, latest.at)
}
/** The last jump of the route is over, so its number belongs to the place that was jumped to. */
export function routeDone() {
  if (latest?.goal && /^\d+$/.test(latest.route.place)) known.set(latest.route.place, latest.goal.id)
  latest = undefined
}

/** The distance goes blank near the end of a jump, and the first leg round a world is short too. */
const LONG_M = 1e8
type Target = { id: string; name: string }
type Qt = { state: number; target?: Target; remaining?: number }
/** The game now and then leaves out where a jump goes, such as after a short freeze. It can't change on the way. */
export class JumpTarget {
  private held?: { target: Target; left: number; at: number }
  /** The target of this moment, given back from before or from the route that was set. */
  update(qt: Qt | undefined, at: number): Target | undefined {
    if (qt?.state !== 4) { this.held = undefined; return qt?.target }
    const left = qt.remaining, was = this.held
    if (was && (at - was.at > 60_000 || (left != null && left > was.left + 1e6))) this.held = undefined
    const goal = latest?.place
    const target = qt.target ?? this.held?.target ?? (goal && left != null && left > LONG_M && fits(left, goal) ? { id: goal.id, name: goal.name } : undefined)
    if (target) this.held = { target, left: left ?? this.held?.left ?? Infinity, at }
    return target
  }
}
/** Whether a jump with this much left can be the way to that place. */
function fits(left: number, goal: MapPlace) {
  const from = latest && startOf(latest.route, latest.player, latest.at)
  if (!from) return true
  const far = distanceMeters(from, currentGlobalPosition(endOf(goal), latest!.at))
  return left <= far * 1.001 + slackM(far)
}
