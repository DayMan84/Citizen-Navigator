import type { BiomeId } from '@/data/biomes'
import { angleBetween, groundKm, MAX_POINTS, patchAt, sculptPoints, terrainBrush, type Brush, type LatLon } from '@/nav/survey'

/**
 * Turns an outline into brush strokes. They are the same as painted ones, so a traced map can be undone, exported, shared
 * and drawn like any other.
 *
 * `area` is filled inside. `shore` is a line with ground on one side of it, `widthKm` wide. `range` is a line of mountains.
 */
export type TraceShape = 'area' | 'shore' | 'range'
export type Trace = {
  shape: TraceShape; points: LatLon[]
  biome: BiomeId
  /** How wide the ground beside a shore is, or a range from side to side. */
  widthKm: number
  /** The ground of a shore is on the left of the way it was drawn. */
  left: boolean
  /** Of a range. */
  metres: number; rough: number
}
export type Planned = Brush & { path: number[] }
type Point = [number, number]

/** Cells across the longer side of an outline. */
const GRID = 260
/** Rounding this fine is less than two centimetres on a world with a radius of 1,000 km. */
const round = (v: number) => Math.round(v * 1e6) / 1e6
const BLEND = 0.2

/** The points in a flat picture of the ground in which great circles are straight, or null when they are too far apart for that. */
function flatten(points: LatLon[], spare: number) {
  const sum = points.reduce((s, p) => { const g = groundKm(p, 1); return s.map((v, i) => v + g[i]) }, [0, 0, 0]), size = Math.hypot(...sum)
  if (size < 1e-6) return null
  const [x, y, z] = sum.map((v) => v / size)
  const patch = patchAt({ lat: (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI, lon: (-Math.atan2(x, y) * 180) / Math.PI })
  const on = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
  const list: Point[] = []
  for (const p of points) {
    const g = groundKm(p, 1), up = on(g, patch.up)
    if (Math.acos(Math.min(1, up)) + spare > 1) return null
    list.push([on(g, patch.east) / up, on(g, patch.north) / up])
  }
  const back = ([a, b]: Point): LatLon => {
    const v = patch.up.map((u, i) => u + patch.east[i] * a + patch.north[i] * b)
    return { lat: (Math.atan2(v[2], Math.hypot(v[0], v[1])) * 180) / Math.PI, lon: (-Math.atan2(v[0], v[1]) * 180) / Math.PI }
  }
  return { list, back }
}

/** Leaves out points that are less than `off` from the line without them. */
function simpler(points: Point[], off: number): Point[] {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length), todo: [number, number][] = [[0, points.length - 1]]
  keep[0] = keep[points.length - 1] = 1
  while (todo.length) {
    const [a, b] = todo.pop()!
    let most = off, at = -1
    for (let i = a + 1; i < b; i++) { const d = toLine(points[i], points[a], points[b]).d; if (d > most) { most = d; at = i } }
    if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]) }
  }
  return points.filter((_, i) => keep[i])
}
function toLine([x, y]: Point, a: Point, b: Point) {
  const u = b[0] - a[0], v = b[1] - a[1], long = u * u + v * v, t = long ? Math.max(0, Math.min(1, ((x - a[0]) * u + (y - a[1]) * v) / long)) : 0
  return { d: Math.hypot(x - a[0] - u * t, y - a[1] - v * t), side: u * (y - a[1]) - v * (x - a[0]), t }
}

/** How far a point is inside the shape, below 0 outside. */
function insideArea(ring: Point[]) {
  return (p: Point) => {
    let near = Infinity, inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j]
      near = Math.min(near, toLine(p, a, b).d)
      if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
    }
    return inside ? near : -near
  }
}
function besideLine(line: Point[], wide: number, left: boolean) {
  const sign = left ? 1 : -1, last = line.length - 1
  // Where it starts and ends, the ground is cut off straight.
  const cut = (at: Point, way: Point): [Point, Point] => { const long = Math.hypot(...way) || 1; return [at, [at[0] - (sign * wide * way[1]) / long, at[1] + (sign * wide * way[0]) / long]] }
  const ends = [cut(line[0], [line[1][0] - line[0][0], line[1][1] - line[0][1]]), cut(line[last], [line[last][0] - line[last - 1][0], line[last][1] - line[last - 1][1]])]
  return (p: Point) => {
    let near = Infinity, side = 0, off = false
    for (let i = 1; i <= last; i++) {
      const { d, side: s, t } = toLine(p, line[i - 1], line[i])
      const long = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]) || 1, away = Math.abs(s) / long
      // At a corner two lines are as near. The one that p is more to the side of tells which side it is on.
      if (d < near - 1e-12 || (d < near + 1e-12 && away > Math.abs(side))) { near = d; side = s / long; off = (i === 1 && t === 0) || (i === last && t === 1) }
    }
    const edge = Math.min(near, Math.abs(wide - near), ...ends.map(([a, b]) => toLine(p, a, b).d))
    return side * sign > 0 && near < wide && !off ? edge : -edge
  }
}

/** The lines along which a grid of values goes through `level`. */
function contours(value: Float32Array, w: number, h: number, level: number): Point[][] {
  const next = new Map<number, number>(), at = new Map<number, Point>()
  // Every crossing is on the edge of a cell: to the right of a corner, or above it.
  const cross = (a: number, b: number) => {
    const key = Math.min(a, b) * 2 + (Math.abs(a - b) === 1 ? 0 : 1)
    if (!at.has(key)) { const t = (level - value[a]) / (value[b] - value[a]); at.set(key, [(a % w) * (1 - t) + (b % w) * t, Math.floor(a / w) * (1 - t) + Math.floor(b / w) * t]) }
    return key
  }
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const c = [y * w + x, y * w + x + 1, (y + 1) * w + x + 1, (y + 1) * w + x], on = c.map((i) => value[i] > level)
    const into: number[] = [], out: number[] = []
    for (let k = 0; k < 4; k++) if (on[k] !== on[(k + 1) % 4]) (on[k] ? out : into).push(cross(c[k], c[(k + 1) % 4]))
    if (into.length === 1) next.set(out[0], into[0])
    // Two corners across from each other are inside. They are kept apart.
    else if (into.length === 2) for (let k = 0; k < 4; k++) if (on[k]) next.set(cross(c[k], c[(k + 1) % 4]), cross(c[(k + 3) % 4], c[k]))
  }
  const out: Point[][] = []
  while (next.size) {
    const start = next.keys().next().value as number, loop: Point[] = [at.get(start)!]
    for (let k = start; ;) {
      const to = next.get(k)
      next.delete(k)
      if (to === undefined) break
      loop.push(at.get(to)!)
      k = to
      if (k === start) break
    }
    out.push(loop)
  }
  return out
}

/** Fills a shape with rounds along its edge, each further in. Narrow parts and the edge get a fine brush, and the middle wide ones. */
function fill(inside: (p: Point) => number, box: [number, number, number, number], back: (p: Point) => LatLon, biome: BiomeId, worldKm: number): Planned[] {
  const cell = Math.max(box[2] - box[0], box[3] - box[1]) / GRID
  const x0 = box[0] - cell * 2, y0 = box[1] - cell * 2, w = Math.ceil((box[2] - x0) / cell) + 3, h = Math.ceil((box[3] - y0) / cell) + 3
  const value = new Float32Array(w * h)
  let most = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) most = Math.max(most, value[y * w + x] = inside([x0 + x * cell, y0 + y * cell]) / cell)
  // The edge of the paint is in the middle of its blend.
  const share = 1 - BLEND / 2, out: Planned[] = []
  let reach = 1.6, level = reach
  while (level < most) {
    for (const loop of contours(value, w, h, level)) {
      const line = simpler(loop, 0.12).map(([x, y]) => back([x0 + x * cell, y0 + y * cell]))
      for (let i = 0; i < line.length - 1; i += MAX_POINTS - 1) {
        out.push({ kind: 'biome', biome, radiusKm: Number(((reach / share) * cell * worldKm).toPrecision(5)), blend: BLEND, rough: 0, path: line.slice(i, i + MAX_POINTS).flatMap((p) => [round(p.lat), round(p.lon)]) })
      }
    }
    // A wider brush starts so far in that it reaches back to the last round. Without room for that the same one goes on.
    // Rounds are close enough for the full colour of each to reach the next one, or no line would be left in the middle.
    if (level >= reach * 4 && reach * 7.6 < most) { reach *= 4; level = reach * 1.9 } else level += reach * 0.85
  }
  // Wide first, so that the finest brush has the last word at the edge.
  return out.reverse()
}

/** The strokes for a trace, or what is wrong with it. */
export function planTrace(t: Trace, worldKm: number): Planned[] | string {
  const points = t.points.filter((p, i) => !i || angleBetween(p, t.points[i - 1]) * worldKm > 1e-4)
  if (points.length < (t.shape === 'area' ? 3 : 2)) return t.shape === 'area' ? 'An area needs at least three points.' : 'A line needs at least two points.'
  if (t.shape === 'range') {
    const radiusKm = t.widthKm / 2, brush = terrainBrush('ridge', t.metres, 0, radiusKm, 1, undefined, t.rough)
    const path = [points[0]], step = (radiusKm * 0.18) / worldKm
    points.slice(1).forEach((p, i) => path.push(...sculptPoints(path[path.length - 1], p, step, MAX_POINTS - path.length, i === points.length - 2)))
    if (path.length >= MAX_POINTS) return 'This range is too long for its width. Trace it in parts, or make it wider.'
    return [{ ...brush, path: path.flatMap((p) => [round(p.lat), round(p.lon)]) }]
  }
  const wide = t.shape === 'shore' ? t.widthKm / worldKm : 0, land = flatten(points, wide)
  if (!land) return 'This is too large to fill at once. Trace it in parts.'
  const span = (l: Point[]) => [0, 1].map((k) => [Math.min(...l.map((p) => p[k])), Math.max(...l.map((p) => p[k]))])
  const [[a, b], [c, d]] = span(land.list), long = Math.max(b - a, d - c)
  const line = simpler(land.list, long / GRID / 12)
  if (line.length < (t.shape === 'area' ? 3 : 2)) return 'This area has no width.'
  const strokes = fill(t.shape === 'area' ? insideArea(line) : besideLine(line, wide, t.left), [a - wide, c - wide, b + wide, d + wide], land.back, t.biome, worldKm)
  return strokes.length ? strokes : 'This area is too narrow to fill.'
}
