import { Vector3, type Camera, type Vector2 } from 'three'
import { getRenderableBodies } from '@/data/stanton'
import { displayPos, displayRadius, planetDiveDistance } from './localView'

// Zoom decides which icons can be picked. Only explicit interaction reveals their names.
export function showLocationName(selected: boolean, hovered: boolean) {
  return selected || hovered
}

/** On a world with more places than this, the symbols pile up until the map is close. */
const CROWDED = 300

/**
 * Far out on a crowded world, one symbol stands for each settlement and everything around it.
 * With settlements filtered out there is nothing to stand in, so every place stays.
 */
export function thinPlaces<T extends { qtMarker?: boolean; fromPlayers?: boolean }>(places: T[], total: number, close: boolean): T[] {
  if (close || total <= CROWDED || !places.some((p) => p.qtMarker)) return places
  return places.filter((p) => p.qtMarker || p.fromPlayers)
}

// Restrict icons around the actual orbit/pan target. Screen position alone
// cannot distinguish a nearby station from an entire system behind it.
export function inDetailRange(point: Vector3, camera: Camera, controls: unknown, site = false) {
  const target = (controls as { target?: Vector3 } | null)?.target
  if (!target) return true
  const d2 = camera.position.distanceToSquared(target)
  if (!site && d2 >= 1) return true
  const scale = site ? 0.75 : 1.25 + 3 * Math.min(d2,1)
  return point.distanceToSquared(target) <= d2 * scale * scale
}

// Resolve both taps in screen space, independent of which overlapping mesh
// Three.js reports first. At local zoom the original hit always wins.
export function overviewPlanetAt(
  pointer: Vector2, camera: Camera, view: { width: number; height: number }, orbitDistance: number,
) {
  if (!(orbitDistance > 0)) return null
  let nearest: string | null = null
  let best = Infinity
  const center = new Vector3()
  for (const body of getRenderableBodies()) {
    if (body.kind !== 'planet' || orbitDistance <= planetDiveDistance(body.id)) continue
    center.set(...displayPos(body)).applyMatrix4(camera.matrixWorldInverse)
    // A planet far behind a close-up must not steal local clicks.
    if (center.z >= 0 || -center.z > orbitDistance * 2) continue
    const px = displayRadius(body) * camera.projectionMatrix.elements[5] * view.height / (-2 * center.z)
    center.applyMatrix4(camera.projectionMatrix)
    const distance = Math.hypot((pointer.x-center.x)*view.width/2, (pointer.y-center.y)*view.height/2)
    if (distance <= Math.max(18,px) && distance < best) {
      nearest = body.id
      best = distance
    }
  }
  return nearest
}
