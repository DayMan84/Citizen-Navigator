import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { SHIP_ICONS, type ShipIconId } from '@/map/shipIcons'

/** Outlines are drawn in a box of ±20 with the nose up. */
const LONG = 40

function shapeFrom(path: string) {
  const points = path.slice(1, -1).split('L').map((p) => p.split(' ').map(Number))
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
}

/**
 * A simple solid ship made from the map's own top-down drawing (shipIcons.ts), so no game model is used. The nose points
 * down the negative z axis, and the whole is one unit long.
 */
export function shipModel(id: ShipIconId): THREE.BufferGeometry {
  if (id === 'person') return new THREE.CapsuleGeometry(0.16, 0.68, 6, 12).translate(0, 0, 0)
  const { parts, details } = SHIP_ICONS[id]
  const solid = (path: string, thick: number, lift: number, hull: boolean) => {
    const bevel = Math.min(0.7, thick * 0.3)
    const g = new THREE.ExtrudeGeometry(shapeFrom(path), { depth: thick - bevel * 2, bevelEnabled: true, bevelSize: hull ? 0.05 : 0, bevelThickness: bevel, bevelSegments: 2 })
    const at = g.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i), y = at.getY(i), h = at.getZ(i) + bevel - thick / 2
      // A hull is thin at the nose and slopes away from its spine.
      const along = hull ? 0.3 + 0.7 * THREE.MathUtils.smoothstep(y, -20, -4) : 1
      const across = hull ? 1 - 0.55 * Math.min(1, Math.abs(x) / 7) ** 2 : 1
      at.setXYZ(i, -x, h * along * across + lift, y)
    }
    g.deleteAttribute('uv')
    return g
  }
  const low = id === 'rover'
  const all = parts.map((p, i) => solid(p, i === parts.length - 1 ? (low ? 9 : 6) : low ? 6 : 1.7, i === parts.length - 1 ? 0 : low ? -2 : -0.3, i === parts.length - 1 && !low))
    .concat(details.slice(0, 1).map((p) => solid(p, 2.6, low ? 5 : 2, true)))
  const g = mergeGeometries(all)
  all.forEach((x) => x.dispose())
  g.scale(1 / LONG, 1 / LONG, 1 / LONG)
  g.computeVertexNormals()
  return g
}
