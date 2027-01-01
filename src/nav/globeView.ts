import * as THREE from 'three'

type Vec3 = [number, number, number]

/** The globe's circle on the flight card, in card units. */
export const DISC = { x: 221, y: 212, r: 160 }
/** The closest the disc zooms in: this many kilometres from its centre to its edge. */
const CLOSEST_KM = 1.5
/** The closest it zooms in on a trail, so the ground still means something. */
const TRAIL_CLOSEST_KM = 10

/** Body-fixed kilometres to a direction in the globe's own frame (north is +Y). */
export function toGlobe([x, y, z]: Vec3) {
  return new THREE.Vector3(x, z, -y).normalize()
}

export type GlobeView = { centre: THREE.Vector3; north: THREE.Vector3; east: THREE.Vector3; scale: number }

/**
 * A view straight down at `centre`, `scale` card units per planet radius.
 * `turn` is the compass direction at the top, in degrees. `north` and `east` are then the view's up and right.
 */
export function globeView(centre: THREE.Vector3, scale: number, turn = 0): GlobeView {
  const north = new THREE.Vector3(0, 1, 0).addScaledVector(centre, -centre.y)
  if (north.lengthSq() < 1e-9) north.set(0, 0, -1)
  north.normalize()
  const east = north.clone().cross(centre).normalize()
  const a = THREE.MathUtils.degToRad(turn)
  return {
    centre, scale,
    north: north.clone().multiplyScalar(Math.cos(a)).addScaledVector(east, Math.sin(a)),
    east: east.multiplyScalar(Math.cos(a)).addScaledVector(north, -Math.sin(a)),
  }
}

export function toCard(view: GlobeView, p: THREE.Vector3) {
  return {
    x: DISC.x + p.dot(view.east) * view.scale,
    y: DISC.y - p.dot(view.north) * view.scale,
    front: p.dot(view.centre) > 0,
  }
}

/** SVG path over the ground through these points. Parts on the far side are left out. */
export function arcPath(view: GlobeView, points: THREE.Vector3[]) {
  let d = ''
  let drawing = false
  const put = (p: THREE.Vector3) => {
    const c = toCard(view, p)
    if (c.front) d += `${drawing ? 'L' : 'M'}${c.x.toFixed(1)} ${c.y.toFixed(1)}`
    drawing = c.front
  }
  points.forEach((p, i) => {
    const from = points[i - 1]
    const steps = from ? Math.ceil(from.angleTo(p) / 0.05) : 1
    if (from && steps > 1) {
      const turn = new THREE.Quaternion().setFromUnitVectors(from, p)
      for (let k = 1; k < steps; k++) put(from.clone().applyQuaternion(new THREE.Quaternion().slerp(turn, k / steps)))
    }
    put(p)
  })
  return d
}

/** Compass direction that belongs at the top of the card. */
export function cardTurn(
  mode: 'free' | 'north' | 'player' | 'waypoint',
  heading: number | null,
  northUp: GlobeView,
  player: THREE.Vector3 | null,
  target: THREE.Vector3 | null,
) {
  if (mode === 'player') return heading ?? 0
  if (mode !== 'waypoint' || !player || !target) return 0
  const a = toCard(northUp, player)
  const b = toCard(northUp, target)
  return THREE.MathUtils.radToDeg(Math.atan2(b.x - a.x, a.y - b.y))
}

/** Frame the player and the destination together, or the whole globe when they are far apart. */
export function frameFor(player: THREE.Vector3 | null, target: THREE.Vector3 | null, radiusKm: number) {
  const whole = DISC.r - 1
  if (!player || !target) return { centre: (player ?? target ?? new THREE.Vector3(0, 0, 1)).clone(), scale: whole }
  const centre = player.clone().add(target)
  // Opposite sides of the world have no middle, so stay with the player.
  if (centre.lengthSq() < 1e-3) return { centre: player.clone(), scale: whole }
  const half = player.distanceTo(target) / 2
  const fit = (DISC.r * 0.6) / Math.max(half, 1e-9)
  return { centre: centre.normalize(), scale: Math.max(whole, Math.min(fit, (DISC.r * radiusKm) / CLOSEST_KM)) }
}

/** Zoom that shows this trail around the player, who stays in the middle. The whole globe when the trail is that long. */
export function trailScale(player: THREE.Vector3, trail: THREE.Vector3[], radiusKm: number) {
  const whole = DISC.r - 1
  if (!trail.length) return whole
  let reach = 0
  for (const p of trail) reach = Math.max(reach, player.distanceTo(p))
  return Math.max(whole, Math.min((DISC.r * 0.75) / Math.max(reach, 1e-9), (DISC.r * radiusKm) / TRAIL_CLOSEST_KM))
}

/** Compass heading of a body-fixed velocity, in degrees. */
export function headingOf(at: Vec3, velocity: Vec3) {
  const view = globeView(toGlobe(at), 1)
  const v = new THREE.Vector3(velocity[0], velocity[2], -velocity[1])
  const east = v.dot(view.east)
  const north = v.dot(view.north)
  if (Math.hypot(east, north) < 1) return null
  return (THREE.MathUtils.radToDeg(Math.atan2(east, north)) + 360) % 360
}

/** Scale is in card units per body radius. Keep the same ground footprint on small moons. */
function limitScale(scale: number, radiusKm: number) {
  return Math.max(DISC.r - 1, Math.min(scale, DISC.r * radiusKm / CLOSEST_KM))
}

/** Ground radius widens by four kilometres for each kilometre of radar height. */
export function heightScale(heightM: number | undefined, radiusKm: number) {
  if (heightM == null || !Number.isFinite(heightM) || heightM < 0) return null
  return limitScale(DISC.r * radiusKm / (CLOSEST_KM + 4 * heightM / 1000), radiusKm)
}

export function stepScale(scale: number, radiusKm: number, zoomIn: boolean) {
  return limitScale(zoomIn ? scale * 1.5 : scale / 1.5, radiusKm)
}

/** Clamp a distant waypoint to the rim without changing its bearing. */
export function discGoal(point: ReturnType<typeof toCard> | null, /** Not on this world, so only the way to it counts. */ beyond = false) {
  if (!point) return null
  const dx = point.x - DISC.x, dy = point.y - DISC.y
  const distance = Math.hypot(dx, dy)
  const rim = DISC.r - 14
  if (beyond && point.front && distance < 30) return null
  if (!beyond && point.front && distance <= rim) return { ...point, edge: false }
  if (distance < 1e-6) return null
  return { x: DISC.x + dx * rim / distance, y: DISC.y + dy * rim / distance, edge: true }
}
