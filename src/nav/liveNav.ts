import { distanceMeters, getBody, type MapPlace } from '@/data/stanton'
import {
  containerForPoint,
  currentGlobalPosition,
  mapOffsetKm,
  isSurfaceOffset,
  latLonOf,
  localKmToGlobal,
  surfaceBearingDeg,
  surfaceDistanceM,
} from '@/nav/frames'
import type { QtRoutePlan } from '@/nav/qtRoute'

type Vec3 = [number, number, number]

/** How long a position stays in use without a new one. Matches the maximum adaptive interval. */
export const FIX_LIFE_S = 90

/** An estimate refreshes its own timestamp, never the age of the last measurement. */
export function fixReadout(now: number, player: import('@/store/navStore').PlayerFix | null,
  confidence?: import('./telemetry').Confidence, measuredAt?: number) {
  const measured = player?.source === 'manual' || player?.source === 'clipboard'
  const anchor = measured ? player.at : measuredAt
  const age = anchor == null ? null : Math.max(0, Math.floor((now-anchor)/1000))
  const state = player?.label === 'LAST KNOWN' ? 'LAST KNOWN' :
    player?.label === 'APPROXIMATE' || player?.source === 'log' ? 'APPROXIMATE' :
    confidence ?? (!measured ? 'LOST' : (age ?? Infinity) < 10 ? 'FIXED' : 'LAST KNOWN')
  const color = { FIXED:'#66efaa', TRACKING:'#65e3ff', ESTIMATED:'#ffc469', QUANTUM:'#c8a4ff',
    APPROXIMATE:'#ffc469', 'LAST KNOWN':'#afc3d0', LOST:'#ff8680' }[state]
  const time = age == null || state === 'APPROXIMATE' || state === 'LOST' ? '' :
    age < 60 ? age+'s' : Math.floor(age/60)+'m '+age%60+'s'
  return { state, color, text: time ? state+' · FIX '+time : state }
}

export type TrackPoint = {
  estimated?: boolean
  at: number
  global: Vec3
  containerId: string | null
  /** Position in the container's rotating frame (km) when inside one. */
  localKm: Vec3 | null
}

export type Motion = {
  speedMps: number
  /** Velocity in the frame of `containerId` (m/s); global frame when null. */
  velocity: Vec3
  containerId: string | null
}

export type NavTarget = {
  id: string
  name: string
  place?: MapPlace
  /** Global position when no place is known (e.g. computed hop). */
  position: Vec3
  role: 'waypoint' | 'qt' | 'approach' | 'detour' | 'final' | 'destination'
}

export type NavLeg = NavTarget & {
  /** To the surface of a planet or moon, and to the place itself for anything else. */
  distanceM: number
}

/** What the first leg is for: the next stop the player chose, or the destination. */
export const goalOf = <T extends NavTarget>(legs: T[]): T | undefined => legs.find((l) => l.role === 'waypoint') ?? legs.at(-1)

export type NavStatus = {
  legs: NavLeg[]
  active: NavLeg | null
  totalRemainingM: number
  motion: Motion | null
  etaSeconds: number | null
  fixAgeSeconds: number
  container: MapPlace | null
  /** Position in the container's turning frame, near its surface. */
  localKm: Vec3 | null
  altitudeKm: number | null
  lat: number | null
  lon: number | null
  /** Same-body surface guidance to the active target. */
  bearingDeg: number | null
  groundDistanceM: number | null
  arrivalRadiusM: number
  withinArrival: boolean
}

export function trackPointFor(global: Vec3, at: number): TrackPoint {
  const container = containerForPoint(global)
  const offset = container && mapOffsetKm(global, container, at)
  return {
    at,
    global,
    containerId: container?.id ?? null,
    localKm: container && offset && isSurfaceOffset(offset, container) ? offset : null,
  }
}

/** Velocity from recent fixes in a shared frame (so planet spin is not counted as speed). */
export function estimateMotion(track: TrackPoint[]): Motion | null {
  if (track.length < 2) return null
  const last = track[track.length - 1]
  let sum: Vec3 = [0, 0, 0]
  let weight = 0
  for (let i = track.length - 1; i > 0 && weight < 3; i--) {
    const b = track[i]
    const a = track[i - 1]
    if (!!a.localKm !== !!last.localKm || !!b.localKm !== !!last.localKm) break
    if (a.containerId !== last.containerId || b.containerId !== last.containerId) break
    const dt = (b.at - a.at) / 1000
    if (dt < (b.estimated ? 0.05 : 0.5) || dt > 900) break
    const pa = a.localKm ? a.localKm.map((v) => v * 1000) : a.global
    const pb = b.localKm ? b.localKm.map((v) => v * 1000) : b.global
    sum = [
      sum[0] + (pb[0] - pa[0]) / dt,
      sum[1] + (pb[1] - pa[1]) / dt,
      sum[2] + (pb[2] - pa[2]) / dt,
    ]
    weight++
  }
  if (!weight) return null
  const velocity: Vec3 = [sum[0] / weight, sum[1] / weight, sum[2] / weight]
  return {
    velocity,
    speedMps: Math.hypot(...velocity),
    containerId: last.containerId,
  }
}

/** Dead-reckoned global position between /showlocation fixes (capped so stale fixes don't drift). */
export function extrapolate(
  last: TrackPoint,
  motion: Motion | null,
  now: number,
  maxSeconds = last.estimated ? 0.25 : 60,
): Vec3 {

  const dt = Math.min(Math.max((now - last.at) / 1000, 0), maxSeconds)
  const container = last.containerId ? getBody(last.containerId) : undefined
  if (container && last.localKm) {
    const v = motion && motion.containerId === last.containerId ? motion.velocity : [0, 0, 0]
    const localKm: Vec3 = [
      last.localKm[0] + (v[0] * dt) / 1000,
      last.localKm[1] + (v[1] * dt) / 1000,
      last.localKm[2] + (v[2] * dt) / 1000,
    ]
    return localKmToGlobal(localKm, container, now)
  }
  if (!motion || motion.containerId !== last.containerId) return last.global
  return [
    last.global[0] + motion.velocity[0] * dt,
    last.global[1] + motion.velocity[1] * dt,
    last.global[2] + motion.velocity[2] * dt,
  ]
}

export function arrivalRadiusM(place?: MapPlace): number {
  if (!place) return 50_000
  if (place.id.startsWith('pin:')) return 50
  if (place.kind === 'planet' || place.kind === 'moon') {
    return (place.omRadiusKm ?? (place.radiusKm ?? 500) * 1.5) * 1000 * 1.2
  }
  if (place.kind === 'lagrange') return 300_000
  if (place.kind === 'orbital-marker') return 60_000
  if (place.containerId) {
    const container = getBody(place.containerId)
    const radialKm = place.localKm ? Math.hypot(...place.localKm) : 0
    const bodyKm = container?.radiusKm ?? 0
    const surface = bodyKm > 0 && (radialKm - bodyKm) / bodyKm < 0.03
    if (surface) return 1_500
  }
  return 40_000
}

/** Turns a distance from the centre of a place into one from its surface. Only planets and moons have a surface to measure to. */
export function toSurfaceM(place: MapPlace | undefined, centreM: number) {
  // An asteroid's radius spans its whole cluster, so it says nothing about the ground.
  const world = (place?.kind === 'planet' || place?.kind === 'moon') && place.shape !== 'asteroid'
  return world ? Math.max(0, centreM - (place.radiusKm ?? 0) * 1000) : centreM
}

/** The distance to show for the next leg. Over the world it leads to, the ship's radar knows the ground best. */
export function shownDistanceM(leg: NavLeg | null | undefined, worldId: string | undefined, radarM: number | undefined) {
  return leg && leg.id === worldId && radarM != null && radarM >= 0 ? radarM : leg?.distanceM
}

/** Distance from the player to a place, in the place's own rotating frame when possible. */
export function distanceToPlace(player: TrackPoint, place: MapPlace | undefined, fallback: Vec3) {
  if (place?.localKm && place.containerId && player.containerId === place.containerId && player.localKm && isSurfaceOffset(place.localKm, getBody(place.containerId) ?? place)) {
    const [a, b] = [player.localKm, place.localKm]
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 1000
  }
  const target = place ? currentGlobalPosition(place, player.at) : fallback
  return distanceMeters(player.global, target)
}

export function remainingTargets(
  waypoints: { id: string; name: string; position: Vec3 }[],
  destination: { id: string; name: string; position: Vec3 } | null,
  qtPlan: QtRoutePlan | null,
): NavTarget[] {
  const out: NavTarget[] = waypoints.map((w) => ({
    id: w.id,
    name: w.name,
    place: getBody(w.id),
    position: w.position,
    role: 'waypoint' as const,
  }))
  if (!destination) return out
  if (qtPlan && (!out.length || qtPlan.chosen)) {
    out.length = 0
    for (const h of qtPlan.hops.slice(1)) {
      out.push({
        id: h.id,
        name: h.name,
        place: getBody(h.id),
        position: h.position,
        role: h.id === destination.id ? 'destination' : (h.role as NavTarget['role']),
      })
    }
    return out
  }
  out.push({
    id: destination.id,
    name: destination.name,
    place: getBody(destination.id),
    position: destination.position,
    role: 'destination',
  })
  return out
}

export function computeNavStatus(
  track: TrackPoint[],
  targets: NavTarget[],
  now = Date.now(),
): NavStatus | null {
  const last = track[track.length - 1]
  if (!last) return null
  const motion = estimateMotion(track)
  const here = trackPointFor(extrapolate(last, motion, now), now)

  const legs: NavLeg[] = []
  let prevGlobal: Vec3 = here.global
  // Arrival is judged from the centre, as its radius reaches out past the orbital markers.
  let centreM = Infinity
  for (const [i, t] of targets.entries()) {
    const targetGlobal = t.place ? currentGlobalPosition(t.place, now) : t.position
    const distanceM = i === 0 ? distanceToPlace(here, t.place, t.position) : distanceMeters(prevGlobal, targetGlobal)
    if (i === 0) centreM = distanceM
    legs.push({ ...t, distanceM: toSurfaceM(t.place, distanceM) })
    prevGlobal = targetGlobal
  }
  const active = legs[0] ?? null
  const totalRemainingM = legs.reduce((s, l) => s + l.distanceM, 0)

  const container = here.containerId ? getBody(here.containerId) ?? null : null
  let altitudeKm: number | null = null
  let lat: number | null = null
  let lon: number | null = null
  if (container && here.localKm) {
    const ll = latLonOf(here.localKm)
    lat = ll.lat
    lon = ll.lon
    altitudeKm = ll.radiusKm - (container.radiusKm ?? 0)
  }

  let bearingDeg: number | null = null
  let groundDistanceM: number | null = null
  const tp = active?.place
  if (container && here.localKm && tp?.localKm && tp.containerId === container.id && isSurfaceOffset(tp.localKm, container)) {
    bearingDeg = surfaceBearingDeg(here.localKm, tp.localKm)
    groundDistanceM = surfaceDistanceM(here.localKm, tp.localKm, container.radiusKm ?? 1)
  }

  const speed = motion?.speedMps ?? 0
  const fixAgeSeconds = (now - last.at) / 1000
  const etaSeconds = speed > 3 && fixAgeSeconds < 300 ? totalRemainingM / speed : null
  const arrival = arrivalRadiusM(active?.place)

  return {
    legs,
    active,
    totalRemainingM,
    motion,
    etaSeconds,
    fixAgeSeconds,
    container,
    localKm: here.localKm,
    altitudeKm,
    lat,
    lon,
    bearingDeg,
    groundDistanceM,
    arrivalRadiusM: arrival,
    withinArrival: active ? centreM <= arrival : false,
  }
}

export function formatEta(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—'
  if (seconds < 60) return `${Math.round(seconds)}s`
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  if (m < 60) return `${m}m ${String(s).padStart(2, '0')}s`
  const h = Math.floor(m / 60)
  return `${h}h ${String(m % 60).padStart(2, '0')}m`
}

export function formatSpeed(mps: number | null | undefined): string {
  if (mps == null) return '—'
  if (mps >= 1_000_000) return `${(mps / 1_000_000).toFixed(1)} Mm/s`
  if (mps >= 10_000) return `${(mps / 1000).toFixed(0)} km/s`
  return `${Math.round(mps)} m/s`
}
