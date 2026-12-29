import type { Vec } from '@/nav/flight'

/**
 * A drawn world is a ball of flat triangles, which lie up to tens of metres below the round ball they stand for. That
 * is a lot next to a ship on the ground, so this says how far out the drawn surface really is. `dir` is a unit vector on
 * the ball's own axes (three.js: y up). The result is a share of the radius. It follows THREE.SphereGeometry.
 */
export function facetRadius(dir: Vec, across: number, down: number): number {
  const u = ((Math.atan2(dir[2], -dir[0]) / (2 * Math.PI)) + 1) % 1
  const v = Math.acos(Math.max(-1, Math.min(1, dir[1]))) / Math.PI
  const ix = Math.min(across - 1, Math.floor(u * across)), iy = Math.min(down - 1, Math.floor(v * down))
  const at = (x: number, y: number): Vec => {
    const phi = (x / across) * 2 * Math.PI, theta = (y / down) * Math.PI
    return [-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)]
  }
  const a = at(ix + 1, iy), b = at(ix, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1)
  const reach = (p: Vec, q: Vec, r: Vec): { k: number; inside: number } => {
    const e1: Vec = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2: Vec = [r[0] - p[0], r[1] - p[1], r[2] - p[2]]
    const n: Vec = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const along = n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2]
    if (Math.abs(along) < 1e-14) return { k: 1, inside: -Infinity }
    const k = (n[0] * p[0] + n[1] * p[1] + n[2] * p[2]) / along
    // The smallest share of a corner says how far inside the triangle the point lies.
    const w: Vec = [dir[0] * k - p[0], dir[1] * k - p[1], dir[2] * k - p[2]]
    const d11 = e1[0] ** 2 + e1[1] ** 2 + e1[2] ** 2, d22 = e2[0] ** 2 + e2[1] ** 2 + e2[2] ** 2
    const d12 = e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2]
    const w1 = w[0] * e1[0] + w[1] * e1[1] + w[2] * e1[2], w2 = w[0] * e2[0] + w[1] * e2[1] + w[2] * e2[2]
    const den = d11 * d22 - d12 * d12
    const s = (d22 * w1 - d12 * w2) / den, t = (d11 * w2 - d12 * w1) / den
    return { k, inside: Math.min(s, t, 1 - s - t) }
  }
  const upper = iy > 0 ? reach(a, b, d) : { k: 1, inside: -Infinity }
  const lower = iy < down - 1 ? reach(b, c, d) : { k: 1, inside: -Infinity }
  return (upper.inside > lower.inside ? upper : lower).k
}
