import { getBodies, getBody, type MapPlace } from '@/data/stanton'

/** Valalol / Jericho rotation epoch: 2020-01-01T00:00:00Z. */
const ROTATION_EPOCH_MS = Date.UTC(2020, 0, 1)

type Vec3 = [number, number, number]

/** Current spin angle of a body in degrees (0 when the body has no rotation data). */
export function rotationStateDeg(body: MapPlace, atMs = Date.now()): number {
  const hours = body.rotationSpeedHours
  if (!hours) return 0
  // One full turn per day length: 360° / (hours × 3600 s) = 0.1 / hours degrees per second.
  const degPerSecond = 0.1 / hours
  const seconds = (atMs - ROTATION_EPOCH_MS) / 1000
  return (degPerSecond * seconds + (body.rotationAdjustDeg ?? 0)) % 360
}

/** Scene yaw (radians, Y-up) matching rotationStateDeg so the mesh and surface pins share one spin. */
export function bodySpinRad(body: MapPlace, atMs = Date.now()): number {
  return (rotationStateDeg(body, atMs) * Math.PI) / 180
}

function rotateZ([x, y, z]: Vec3, rad: number): Vec3 {
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return [x * c - y * s, x * s + y * c, z]
}

/** Global meters → body-local (non-rotating POI frame) km. */
export function globalToLocalKm(globalM: Vec3, body: MapPlace, atMs = Date.now()): Vec3 {
  const rel: Vec3 = [
    (globalM[0] - body.position[0]) / 1000,
    (globalM[1] - body.position[1]) / 1000,
    (globalM[2] - body.position[2]) / 1000,
  ]
  const rad = (-rotationStateDeg(body, atMs) * Math.PI) / 180
  return rotateZ(rel, rad)
}

/** Turns a direction in a body's own frame onto the system's axes. */
export function directionToGlobal(local: Vec3, body: MapPlace, atMs = Date.now()): Vec3 {
  return rotateZ(local, bodySpinRad(body, atMs))
}

/** A point a short way ahead over the ground of someone on `body` facing `heading` (degrees). Null at the poles. */
export function pointAhead(globalM: Vec3, body: MapPlace, heading: number, atMs = Date.now()): Vec3 | null {
  const at = globalToLocalKm(globalM, body, atMs)
  const r = Math.hypot(...at)
  const flat = Math.hypot(at[0], at[1])
  if (flat < r * 1e-6) return null
  const east: Vec3 = [-at[1] / flat, at[0] / flat, 0]
  const north: Vec3 = [(-at[2] * at[0]) / (flat * r), (-at[2] * at[1]) / (flat * r), flat / r]
  const a = (heading * Math.PI) / 180
  const step = r * 0.005
  return localKmToGlobal(at.map((v, i) => v + step * (Math.sin(a) * east[i] + Math.cos(a) * north[i])) as Vec3, body, atMs)
}

/** Compass bearing in degrees from one point near `body` to another. Null when one is right above the other, or at the poles. */
export function bearingTo(fromM: Vec3, toM: Vec3, body: MapPlace, atMs = Date.now()): number | null {
  const at = globalToLocalKm(fromM, body, atMs), to = globalToLocalKm(toM, body, atMs)
  const r = Math.hypot(...at), flat = Math.hypot(at[0], at[1])
  if (flat < r * 1e-6) return null
  const d = to.map((v, i) => v - at[i])
  const east = (-at[1] * d[0] + at[0] * d[1]) / flat
  const north = (-at[2] * at[0] * d[0] - at[2] * at[1] * d[1]) / (flat * r) + (flat / r) * d[2]
  if (Math.hypot(east, north) < 1e-3) return null
  return ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360
}

/** Body-local km → current global meters (applies body spin). */
export function localKmToGlobal(localKm: Vec3, body: MapPlace, atMs = Date.now()): Vec3 {
  const rad = (rotationStateDeg(body, atMs) * Math.PI) / 180
  const [x, y, z] = rotateZ(localKm, rad)
  return [body.position[0] + x * 1000, body.position[1] + y * 1000, body.position[2] + z * 1000]
}

// Stations are fixed offsets in the map catalog. Near-surface coordinates spin, and so do the orbital markers:
// the game hangs those over the same ground all the time, which is why distances to them tell where you stand.
export const SURFACE_HEIGHT_FRAC = 0.03
export function isSurfaceOffset(km: Vec3, body: MapPlace) {
  return !!body.radiusKm && Math.hypot(...km) <= body.radiusKm * (1 + SURFACE_HEIGHT_FRAC)
}

export function mapOffsetKm(globalM: Vec3, body: MapPlace, atMs: number): Vec3 {
  const offset = globalM.map((v,i) => (v - body.position[i]) / 1000) as Vec3
  return isSurfaceOffset(offset, body) ? globalToLocalKm(globalM, body, atMs) : offset
}

/** True for what turns with its world: places on the ground, and the orbital markers. */
export const turnsWith = (place: MapPlace, body: MapPlace) =>
  place.kind === 'orbital-marker' || isSurfaceOffset(place.localKm!, body)

/** Match the same rotating surface and fixed orbital frames as the rendered catalog. */
export function currentGlobalPosition(place: MapPlace, atMs = Date.now()): Vec3 {
  if (place.localKm && place.containerId) {
    const container = getBody(place.containerId)
    if (container && (container.kind === 'planet' || container.kind === 'moon')) {
      if (!turnsWith(place, container)) {
        return place.localKm.map((km,i) => container.position[i] + km * 1000) as Vec3
      }
      return localKmToGlobal(place.localKm, container, atMs)
    }
  }
  return place.position
}

/**
 * Body whose frame the point is in (Valalol rule: inside 3× OM radius).
 * Moons win over planets because their sphere is checked first by size.
 */
export function containerForPoint(globalM: Vec3): MapPlace | null {
  let best: MapPlace | null = null
  let bestR = Infinity
  for (const b of getBodies()) {
    if (b.kind !== 'planet' && b.kind !== 'moon') continue
    const om = b.omRadiusKm ?? (b.radiusKm ?? 0) * 1.5
    const soiM = om * 3 * 1000
    const d = Math.hypot(
      globalM[0] - b.position[0],
      globalM[1] - b.position[1],
      globalM[2] - b.position[2],
    )
    if (d <= soiM && soiM < bestR) {
      best = b
      bestR = soiM
    }
  }
  return best
}

/** Latitude / longitude (degrees) of a body-local km vector, SC convention (lon 0 = OM-3). */
export function latLonOf(localKm: Vec3): { lat: number; lon: number; radiusKm: number } {
  const [x, y, z] = localKm
  const r = Math.hypot(x, y, z) || 1
  return {
    lat: (Math.asin(z / r) * 180) / Math.PI,
    lon: (-Math.atan2(x, y) * 180) / Math.PI,
    radiusKm: r,
  }
}

/** Initial great-circle bearing from a to b on a body (0 = north / OM-1), degrees. */
export function surfaceBearingDeg(fromKm: Vec3, toKm: Vec3): number {
  const a = latLonOf(fromKm)
  const b = latLonOf(toKm)
  const φ1 = (a.lat * Math.PI) / 180
  const φ2 = (b.lat * Math.PI) / 180
  // +lon is cross(north, radial) in the body frame, i.e. east.
  const Δλ = ((b.lon - a.lon) * Math.PI) / 180
  const y = Math.sin(Δλ) * Math.cos(φ2)
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

/** Great-circle ground distance between two body-local points, meters. */
export function surfaceDistanceM(fromKm: Vec3, toKm: Vec3, bodyRadiusKm: number): number {
  const a = latLonOf(fromKm)
  const b = latLonOf(toKm)
  const φ1 = (a.lat * Math.PI) / 180
  const φ2 = (b.lat * Math.PI) / 180
  const Δφ = φ2 - φ1
  const Δλ = ((b.lon - a.lon) * Math.PI) / 180
  const h = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2
  return 2 * bodyRadiusKm * 1000 * Math.asin(Math.min(1, Math.sqrt(h)))
}
