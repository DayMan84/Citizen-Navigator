import {
  getBody,
  getRenderableBodies,
  physicalRadius,
  SCENE_KM_PER_UNIT,
  toScene,
  type MapPlace,
} from '@/data/stanton'
import { toSceneRelative } from '@/map/sceneOrigin'
import { containerForPoint, mapOffsetKm, rotationStateDeg, SURFACE_HEIGHT_FRAC } from '@/nav/frames'

export type FocusMode = 'subsystem' | 'surface' | 'site'

/** Within this fractional height of body radius, treat as surface-pinned. */
export { SURFACE_HEIGHT_FRAC }

/**
 * Surface pins sit on the smooth sphere in every view. There is no height map, so they snap to
 * the drawn surface. Any real lift would shift them sideways against the ground on screen.
 */
export const SURFACE_PIN_LIFT = 1.0005

/** Yela asteroid belt (Grim HEX lives in this band), as multiples of body radius. */
export const YELA_BELT_INNER = 1.68
export const YELA_BELT_OUTER = 2.42

/** Camera distance that frames a settlement and the rock it runs through, in body radii. */
export const ASTEROID_SITE_VIEW = 1.9

function isPointContainer(place: MapPlace | undefined): boolean {
  return place?.kind === 'lagrange' || place?.kind === 'jumppoint'
}

export function displayPos(place: MapPlace): [number, number, number] {
  // Real Gm relative to the floating origin.
  return toSceneRelative(place.position)
}

export function displayRadius(place: MapPlace): number {
  const phys = physicalRadius(place)
  if (place.kind === 'lagrange' || place.kind === 'jumppoint') return Math.max(phys, 0.02)
  return Math.max(phys, 1e-9)
}

/**
 * SC body-local km → unit direction in scene space.
 * SC: Z = polar (OM-1), +Y = OM-3 (lon 0), +X = OM-5 (−90°).
 * Scene Y-up: (X, Z, −Y) — same swap as toScene.
 */
function localKmToSceneDir(localKm: [number, number, number]): [number, number, number] {
  const [x, y, z] = localKm
  const sx = x
  const sy = z
  const sz = -y
  const len = Math.hypot(sx, sy, sz)
  if (len < 1e-12) return [0, 1, 0]
  return [sx / len, sy / len, sz / len]
}

/** Geographic local km → current inertial km. Same yaw as the planet mesh (scene Y). */
function spinSurfaceLocalKm(
  localKm: [number, number, number],
  container: MapPlace,
  atMs: number,
): [number, number, number] {
  if ((container.kind !== 'planet' && container.kind !== 'moon') || !container.rotationSpeedHours) {
    return localKm
  }
  const rad = (rotationStateDeg(container, atMs) * Math.PI) / 180
  const [x, y, z] = localKm
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return [x * c - y * s, x * s + y * c, z]
}

export function poiLocalKm(poi: MapPlace, container: MapPlace): [number, number, number] {
  if (poi.localKm) return poi.localKm
  // Derive from absolute meters if dump entry lacks localKm.
  return [
    (poi.position[0] - container.position[0]) / 1000,
    (poi.position[1] - container.position[1]) / 1000,
    (poi.position[2] - container.position[2]) / 1000,
  ]
}

/** Radial distance of a POI from its container center, in km. */
export function poiRadialKm(poi: MapPlace, container: MapPlace): number {
  const [lx, ly, lz] = poiLocalKm(poi, container)
  return Math.hypot(lx, ly, lz)
}

/** True orbital site (station / comm / belt object) vs surface pin. */
export function isOrbitalAroundContainer(poi: MapPlace, container: MapPlace): boolean {
  const radialKm = poiRadialKm(poi, container)
  const bodyKm = Math.max(container.radiusKm ?? radialKm, 1e-6)
  return (radialKm - bodyKm) / bodyKm > SURFACE_HEIGHT_FRAC
}

/**
 * Place a POI using a single rule for every body:
 *   containerDisplayCenter + dir(localKm) * displayRadial
 * where displayRadial preserves altitude ratio, except true surface sites
 * which pin just above the drawn sphere.
 */
export function displayPoiPos(poi: MapPlace): [number, number, number] {
  const container = poi.containerId ? getBody(poi.containerId) : undefined
  if (!container) {
    return displayPos(poi)
  }

  return projectLocalKm(poiLocalKm(poi, container), container, Date.now(), poi.kind === 'orbital-marker')
}

function containerRadiusKm(container: MapPlace, fallbackKm: number) {
  if (container.radiusKm) return container.radiusKm
  if (container.kind === 'lagrange') return 20_000
  return Math.max(fallbackKm, 1e-6)
}

/**
 * Single placement rule for anything expressed in a body's local frame (POIs, player fixes):
 * containerDisplayCenter + dir(localKm) × containerDisplayRadius × altitudeRatio.
 */
export function projectLocalKm(
  localKm: [number, number, number],
  container: MapPlace,
  atMs = Date.now(),
  /** Orbital markers turn with the ground too, from high above it. */
  turns = false,
): [number, number, number] {
  const [lx, ly, lz] = localKm
  const radialKm = Math.hypot(lx, ly, lz)
  const [dx0, dy0, dz0] = localKmToSceneDir([lx, ly, lz])

  const containerCenter = displayPos(container)
  const containerDisplayR = displayRadius(container)

  // Lagrange / jump points have no solid body.
  if (isPointContainer(container)) {
    const r = Math.max(radialKm / SCENE_KM_PER_UNIT, containerDisplayR)
    return [containerCenter[0] + dx0 * r, containerCenter[1] + dy0 * r, containerCenter[2] + dz0 * r]
  }

  const bodyRadiusKm = containerRadiusKm(container, radialKm)

  if (radialKm < 1e-6) {
    return [
      containerCenter[0],
      containerCenter[1] + containerDisplayR * 1.02,
      containerCenter[2],
    ]
  }

  // An asteroid is not a globe, so places on it keep their true distance from its centre.
  if (container.shape === 'asteroid' && radialKm <= bodyRadiusKm) {
    const r = (containerDisplayR * radialKm) / bodyRadiusKm
    return [containerCenter[0] + dx0 * r, containerCenter[1] + dy0 * r, containerCenter[2] + dz0 * r]
  }

  const heightFrac = (radialKm - bodyRadiusKm) / bodyRadiusKm
  const nearSurface = heightFrac <= SURFACE_HEIGHT_FRAC
  // Surface geography and orbital markers spin with the body. Orbital stations stay on their inertial offset.
  const [dx, dy, dz] = nearSurface || turns
    ? localKmToSceneDir(spinSurfaceLocalKm([lx, ly, lz], container, atMs))
    : [dx0, dy0, dz0]

  // Real altitude ratio (surface pins sit just above the sphere).
  const altitudeRatio = Math.max(radialKm / bodyRadiusKm, 1)
  const displayRadial = containerDisplayR * (nearSurface ? SURFACE_PIN_LIFT : altitudeRatio)
  return [
    containerCenter[0] + dx * displayRadial,
    containerCenter[1] + dy * displayRadial,
    containerCenter[2] + dz * displayRadial,
  ]
}

export function moonsOf(planetId: string): MapPlace[] {
  return getRenderableBodies().filter((b) => b.parentId === planetId)
}

export function maxMoonSepTrue(planetId: string): number {
  const parent = getBody(planetId)
  if (!parent) return 0.12
  const [px, py, pz] = toScene(parent.position)
  let max = 0
  for (const m of moonsOf(planetId)) {
    const [x, y, z] = toScene(m.position)
    max = Math.max(max, Math.hypot(x - px, y - py, z - pz))
  }
  return max > 0 ? max : 0.12
}

/**
 * Camera distance at which system overview should dive into a planet family view.
 */
export function planetDiveDistance(planetId: string): number {
  const place = getBody(planetId)
  if (!place) return 8
  const phys = physicalRadius(place)
  return Math.max(maxMoonSepTrue(planetId) * 6, phys * 80, 0.35)
}

/** Display position for any map place (body or POI) in the current view. */
export function projectPlace(place: MapPlace): [number, number, number] {
  if (place.id.startsWith('pin:')) {
    // A marker made on a mapped place is drawn exactly where that place is.
    const anchorId = (place as { anchorId?: string }).anchorId
    const anchor = anchorId ? getBody(anchorId) : undefined
    if (anchor) return projectPlace(anchor)
    if (!place.containerId) return projectWorldPoint(place.position)
  }
  if (place.containerId) return displayPoiPos(place)
  return displayPos(place)
}

/**
 * Display position for a live /showlocation fix. Inside a body's sphere of influence the
 * point is placed in that body's rotating frame exactly like a POI; otherwise it is
 * placed directly in space.
 */
export function projectWorldPoint(
  globalM: [number, number, number],
  atMs = Date.now(),
): [number, number, number] {
  const container = containerForPoint(globalM)
  if (container && (container.kind === 'planet' || container.kind === 'moon')) {
    return projectLocalKm(mapOffsetKm(globalM, container, atMs), container, atMs)
  }
  return toSceneRelative(globalM)
}

/**
 * Camera stand-off (Gm) to frame a place : how far back the camera stands.
 * Planet: body + outermost moon/station; moon: ~3.2× radius; surface site: close oblique.
 */
export function trueScaleViewDistance(place: MapPlace, fov = 48, aspect = 1): number {
  if (place.id.startsWith('pin:') && !place.containerId) return 0.00005
  if (place.kind === 'star') {
    let far = 0
    for (const b of getRenderableBodies()) {
      if (b.kind !== 'planet' && b.kind !== 'jumppoint') continue
      const [x, y, z] = toScene(b.position)
      const [sx, sy, sz] = toScene(place.position)
      far = Math.max(far, Math.hypot(x - sx, y - sy, z - sz))
    }
    return Math.max(far * 1.6, 8)
  }

  if (place.kind === 'planet') {
    const phys = physicalRadius(place)
    // Fit the moons from any viewing angle. Distant POIs sometimes reference
    // a planet even though they lie well outside its satellite system.
    const center = toScene(place.position)
    let extent = phys * 2
    for (const moon of moonsOf(place.id)) {
      const offset = toScene(moon.position).map((v,i) => v - center[i])
      extent = Math.max(extent, Math.hypot(...offset) + physicalRadius(moon))
    }
    const halfAngle = Math.atan(Math.tan(fov * Math.PI / 360) * Math.min(1, Math.max(aspect, 0.1)))
    return extent * 1.12 / Math.sin(halfAngle)
  }

  if (place.kind === 'moon') {
    const phys = physicalRadius(place)
    return Math.max(phys * 3.2, 0.0008)
  }

  // POI / station / lagrange
  const host = place.containerId ? getBody(place.containerId) : undefined
  if (host && (host.kind === 'planet' || host.kind === 'moon')) {
    if (!isOrbitalAroundContainer(place, host)) {
      if (host.shape === 'asteroid') return physicalRadius(host) * ASTEROID_SITE_VIEW
      // Tight on the site itself, not a framing of the whole host body.
      return Math.max(physicalRadius(host) * 0.12, 0.00008)
    }
    const alt = Math.max(poiRadialKm(place, host) - (host.radiusKm ?? 0), 50) / SCENE_KM_PER_UNIT
    // Arrive at the station, not a framing of the host. Cap ~200 km.
    return Math.min(Math.max(alt * 0.12, 0.00004), 0.0002)
  }

  if (place.kind === 'lagrange' || place.kind === 'jumppoint') return 0.4
  return 0.35
}
