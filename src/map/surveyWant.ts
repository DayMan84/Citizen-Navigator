import * as THREE from 'three'
import { latLonOf } from '@/nav/frames'
import { MAX_REACH, type Wanted } from '@/map/surveyDetail'

const _from = new THREE.Vector3()
const _to = new THREE.Vector3()
const _way = new THREE.Vector3()
const _back = new THREE.Matrix4()

/** Where a line from `from` first meets a ball of radius 1, or null. */
function meet(from: THREE.Vector3, way: THREE.Vector3) {
  const b = from.dot(way), c = from.lengthSq() - 1, d = b * b - c
  if (d < 0) return null
  const t = -b - Math.sqrt(d)
  return t < 0 ? null : { t, at: from.clone().addScaledVector(way, t) }
}

/** The ground a camera sees on a ball: its middle, and how far the corners of the view reach. */
export function groundInView(camera: THREE.Camera, ball: THREE.Object3D, radius: number): Wanted | null {
  _back.copy(ball.matrixWorld).invert()
  const look = (x: number, y: number) => {
    _from.set(x, y, -1).unproject(camera).applyMatrix4(_back).divideScalar(radius)
    _to.set(x, y, 0.5).unproject(camera).applyMatrix4(_back).divideScalar(radius)
    return meet(_from, _way.copy(_to).sub(_from).normalize())
  }
  const middle = look(0, 0)
  if (!middle) return null
  const height = Math.max(middle.t, 1e-9)
  let reach = 0
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1]]) {
    const hit = look(x, y)
    reach = Math.max(reach, hit ? hit.at.distanceTo(middle.at) : Infinity)
  }
  // Towards the horizon the ground runs on for ever. What is far off does not need to be sharp.
  if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) reach = Math.min(reach, height * 2.5)
  const { x, y, z } = middle.at
  const { lat, lon } = latLonOf([x, -z, y])
  // From further away the middle of the view is still far sharper this way than from the coarse layers.
  return middle.t < 8 ? { centre: { lat, lon }, reach: Math.min(reach, MAX_REACH) } : null
}
