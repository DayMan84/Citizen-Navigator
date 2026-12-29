import { DataUtils } from 'three'
import { BIOME_IDS, isBiome, type BiomeId } from '@/data/biomes'
import { colorOn } from '@/data/worldTones'
import { isLiquid, settleOf, type Settle } from '@/map/groundMaterials'
import { isObjectKind, type ObjectKind } from '@/data/surveyObjects'

/**
 * The geometry behind survey mode. Everything is worked out on the sphere, because the flat map stretches
 * east to west away from the equator.
 *
 * Longitudes here are the ones the app shows (0 at OM-3, see latLonOf). The painted layers are stored with
 * longitude 0 at OM-5 in the middle, as the surface files are, which is 90 degrees further on.
 */
type Vec3 = [number, number, number]
export type LatLon = { lat: number; lon: number }

const RAD = Math.PI / 180
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
/** Into -180 to 180. */
export const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180

/** Body-fixed kilometres of a point on the ground. The reverse of latLonOf. */
export function groundKm({ lat, lon }: LatLon, radiusKm: number): Vec3 {
  const flat = Math.cos(lat * RAD) * radiusKm
  return [-Math.sin(lon * RAD) * flat, Math.cos(lon * RAD) * flat, Math.sin(lat * RAD) * radiusKm]
}
const latLon = ([x, y, z]: Vec3): LatLon => ({ lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon: -Math.atan2(x, y) / RAD || 0 })
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Angle between two points seen from the middle of the world, in radians. */
export function angleBetween(a: LatLon, b: LatLon) {
  const h = Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Uniform ground spacing independent of pointer frequency. The caller retains the last emitted point. */
export function sculptPoints(a: LatLon, b: LatLon, spacing: number, limit: number, finish: boolean): LatLon[] {
  const length = angleBetween(a, b)
  if (length < spacing * (finish ? 0.35 : 1) || !limit) return []
  const start = groundKm(a, 1), end = groundKm(b, 1)
  const count = Math.min(limit, Math.floor(length / spacing))
  const out: LatLon[] = []
  for (let i = 1; i <= count; i++) {
    const t = i * spacing
    const left = Math.sin(length - t), right = Math.sin(t)
    out.push(latLon([left * start[0] + right * end[0], left * start[1] + right * end[1], left * start[2] + right * end[2]]))
  }
  if (finish && count < limit && length - count * spacing > spacing * 0.35) out.push(b)
  return out
}

/** Points along the shortest way over the ground from a to b, at most `step` radians apart. Starts with a. */
export function greatCircle(a: LatLon, b: LatLon, step: number): LatLon[] {
  const angle = angleBetween(a, b)
  const n = Math.min(720, Math.max(1, Math.ceil(angle / step)))
  const A = groundKm(a, 1), B = groundKm(b, 1)
  const out: LatLon[] = [a]
  for (let i = 1; i < n; i++) {
    const p = Math.sin(angle * (1 - i / n)), q = Math.sin(angle * (i / n))
    out.push(latLon([p * A[0] + q * B[0], p * A[1] + q * B[1], p * A[2] + q * B[2]]))
  }
  out.push(b)
  return out
}

/** A circle on the ground, as it has to be drawn to have the same radius all round. */
export function groundCircle(at: LatLon, angle: number, sides = 72): LatLon[] {
  const lat = at.lat * RAD
  return Array.from({ length: sides + 1 }, (_, i) => {
    const turn = (i / sides) * Math.PI * 2
    const up = Math.asin(clamp(Math.sin(lat) * Math.cos(angle) + Math.cos(lat) * Math.sin(angle) * Math.cos(turn), -1, 1))
    const over = Math.atan2(Math.sin(turn) * Math.sin(angle) * Math.cos(lat), Math.cos(angle) - Math.sin(lat) * Math.sin(up))
    return { lat: up / RAD, lon: at.lon + over / RAD }
  })
}

/** Ground inside a ring of points joined by great circles, in square kilometres. The smaller side of the ring. */
export function groundArea(ring: LatLon[], radiusKm: number) {
  let sum = 0, around = 0
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]
    const over = wrapLon(b.lon - a.lon) * RAD
    around += over
    sum += 2 * Math.atan2(Math.tan(over / 2) * Math.sin(((a.lat + b.lat) * RAD) / 2), Math.cos(((a.lat - b.lat) * RAD) / 2))
  })
  // A ring that goes round a pole leaves the ground between it and the equator.
  const part = Math.abs(around) > Math.PI ? 2 * Math.PI - Math.abs(sum) : Math.abs(sum)
  return Math.min(part, 4 * Math.PI - part) * radiusKm ** 2
}

// ---------------------------------------------------------------- a position from distances to orbital markers

/** The direction of OM-1 to OM-6 in a body's own frame. */
const OM: Vec3[] = [[0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0]]
/** How well the game's distances are read, and how far the ground is thought to be from sea level, in km. */
const READ_KM = 0.1
const GROUND_KM = 3

export type MarkerFix = { spot: LatLon; heightKm: number; accuracyKm: number; missKm: number }

/**
 * Where someone stands, from the distances the game shows to its orbital markers, `null` for the ones not seen.
 * Needs no rotation, so it also works on worlds where /showlocation can't be turned into a place on the ground.
 * One marker of each opposite pair is needed: OM-1 or 2, OM-3 or 4, and OM-5 or 6.
 */
export function fixFromMarkers(distances: (number | null)[], omKm: number, radiusKm: number): MarkerFix | null {
  const seen = OM.flatMap((dir, i) => (distances[i] ? [{ at: dir.map((v) => v * omKm) as Vec3, dir, d: distances[i]! }] : []))
  const axes = new Set(seen.map((s) => s.dir.findIndex((v) => v !== 0)))
  if (axes.size < 3) return null
  let p: Vec3 = [0, 0, 0]
  for (const { dir, d } of seen) {
    const along = (radiusKm ** 2 + omKm ** 2 - d ** 2) / (2 * omKm)
    p = p.map((v, i) => v || dir[i] * along) as Vec3
  }
  let cov: number[][] | null = null
  for (let turn = 0; turn < 30; turn++) {
    const r = Math.hypot(...p) || 1
    // Being near sea level is counted as one more, rough, measurement. Without it some places give no clear answer.
    const rows = [...seen.map(({ at, d }) => {
      const gap = p.map((v, i) => v - at[i]) as Vec3, far = Math.hypot(...gap) || 1
      return { g: gap.map((v) => v / far) as Vec3, off: d - far, w: READ_KM ** -2 }
    }), { g: p.map((v) => v / r) as Vec3, off: radiusKm - r, w: GROUND_KM ** -2 }]
    const n = [0, 1, 2].map((i) => [0, 1, 2].map((j) => rows.reduce((s, q) => s + q.w * q.g[i] * q.g[j], 0)))
    cov = invert(n)
    if (!cov) return null
    const t = [0, 1, 2].map((i) => rows.reduce((s, q) => s + q.w * q.g[i] * q.off, 0)) as Vec3
    const step = cov.map((row) => dot(row as Vec3, t)) as Vec3
    p = p.map((v, i) => v + step[i]) as Vec3
    if (Math.hypot(...step) < 1e-7) break
  }
  const r = Math.hypot(...p)
  const missKm = Math.max(...seen.map(({ at, d }) => Math.abs(Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) - d)))
  if (!cov || !Number.isFinite(r) || Math.abs(r / radiusKm - 1) > 0.05 || missKm > Math.max(5, radiusKm * 0.01)) return null
  // Only the error along the ground counts.
  const up = p.map((v) => v / r) as Vec3
  const rise = dot(cov.map((row) => dot(row as Vec3, up)) as Vec3, up)
  // Twice the usual error, so that nearly every fix is at least this good.
  const accuracyKm = 2 * Math.sqrt(Math.max(0, cov[0][0] + cov[1][1] + cov[2][2] - rise))
  return { spot: latLon(p), heightKm: r - radiusKm, accuracyKm: Math.max(accuracyKm, missKm), missKm }
}

function invert(m: number[][]): number[][] | null {
  const c = (i: number, j: number) => {
    const [a, b] = [0, 1, 2].filter((v) => v !== i), [d, e] = [0, 1, 2].filter((v) => v !== j)
    return ((i + j) % 2 ? -1 : 1) * (m[a][d] * m[b][e] - m[a][e] * m[b][d])
  }
  const det = m[0][0] * c(0, 0) + m[0][1] * c(0, 1) + m[0][2] * c(0, 2)
  return Math.abs(det) < 1e-12 ? null : [0, 1, 2].map((i) => [0, 1, 2].map((j) => c(j, i) / det))
}

// ---------------------------------------------------------------- brush strokes

/** `path` is lat, lon, lat, lon, ... in degrees. A biome of null rubs paint out. */
export type Stroke = {
  id: string; at: number; radiusKm: number; path: number[]
  /** Share of the brush, from its rim inward, over which it fades into what is there. Strokes from before this have none. */
  blend?: number
} & (
  /**
   * `land` is how much higher or lower the ground was at each point of the path when this was painted, in whole metres.
   * With it the paint follows terrain that was already there. Paint from before this, or without that wish, has none.
   */
  | { kind: 'biome'; biome: BiomeId | null; /** See `paintEdge`. */ rough?: number; vary?: Vary; land?: number[] }
  /** `raise` adds metres, or takes them away below zero. `level` brings the change in height to that many metres. */
  | { kind: 'height'; op: 'raise' | 'level'; metres: number; profile?: Shape; flow?: true; form?: Form; /** See `worn` of SurveyRaster. 1 takes the map's own relief away as far as the brush works, and -1 brings it back. */ wear?: number }
)
/**
 * A landform: soft slopes that end in the land around it, ends that run out, and gullies down its sides. `rough` is how
 * deep the gullies are, from 0 to 1. `hollow` is how deep the ground beside it sinks, from 0 to 1 on the right of the
 * way it was drawn, and below 0 on the left.
 */
export type Form = { rough: number; hollow: number }
export type Brush = Stroke extends infer S ? (S extends Stroke ? Omit<S, 'id' | 'at' | 'path' | 'land'> : never) : never

/** How the colour of a painted biome changes from place to place. `hue` and `light` go from 0 to 1, and `sizeKm` is about how wide a patch is. */
export type Vary = { hue: number; light: number; sizeKm: number }
export const MIN_PATCH_KM = 0.005
function readVary(v: unknown): Vary | null {
  const { hue, light, sizeKm } = (v ?? {}) as Vary
  return [hue, light].every((n) => finite(n) && n >= 0 && n <= 1) && finite(sizeKm) && sizeKm >= MIN_PATCH_KM && sizeKm <= 20_000 ? { hue, light, sizeKm } : null
}
/**
 * Where on the ground a patch leans, from -1 to 1, for its hue and for its light. It only depends on the place, so it is
 * the same every time and for every player. `p` is a direction times the world's radius in patches. The graphics card
 * has the same sum in surveyDetail.ts.
 */
export function wobble(x: number, y: number, z: number): [number, number] {
  const a = lattice(x, y, z), b = lattice(x * 2.17 + 19, y * 2.17 + 7, z * 2.17 + 31)
  return [0, 1].map((k) => clamp(((a[k] + 0.5 * b[k]) / 1.5 - 0.5) * 3.4, -1, 1)) as [number, number]
}
function lattice(x: number, y: number, z: number): [number, number] {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), ease = (t: number) => t * t * (3 - 2 * t)
  const u = ease(x - i), v = ease(y - j), w = ease(z - k)
  let hue = 0, light = 0
  for (let c = 0; c < 8; c++) {
    let n = Math.imul(i + (c & 1), 1597334673) ^ Math.imul(j + ((c >> 1) & 1), 3812015801) ^ Math.imul(k + (c >> 2), 2798796415)
    n = Math.imul(n, 1597334673); n ^= n >>> 15
    n = Math.imul(n, 2246822519); n ^= n >>> 13
    const share = (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? w : 1 - w)
    hue += share * (n >>> 16)
    light += share * (n & 0xffff)
  }
  return [hue / 65535, light / 65535]
}
/** Patches fade out where a cell of the picture is as large as they are. */
export const patchShows = (size: number, cell: number) => clamp((size / cell - 1) / 2, 0, 1)
/** A colour, 0 to 1 for each part, moved by what `wobble` gives. The same sum as in surfaceRelief.tsx. */
export function varied([r, g, b]: number[], hue: number, light: number): number[] {
  const turn = hue * 0.55, c = Math.cos(turn), s = Math.sin(turn) / Math.sqrt(3), grey = ((r + g + b) / 3) * (1 - c), up = 1 + 0.5 * light
  return [r * c + (b - g) * s + grey + hue * 0.045, g * c + (r - b) * s + grey, b * c + (g - r) * s + grey - hue * 0.055].map((v) => clamp(v * up, 0, 1))
}

export const MAX_METRES = 20_000
type Shape = 'soft' | 'ridge' | 'crater' | 'smooth'
export type HeightMode = 'ridge' | 'scarp' | 'crater' | 'smooth' | 'flatten' | 'erode' | 'raise' | 'lower' | 'level' | 'restore'

/** Deltas and target offsets use independent controls. Level zero must never disable the next raise. */
export function terrainBrush(mode: HeightMode, stepM: number, levelM: number, radiusKm: number, blend: number, sample?: { at: LatLon; strokes: Stroke[]; worldKm: number }, rough = 0.5, left = false): Brush {
  const profile: Shape = mode === 'ridge' || mode === 'crater' || mode === 'smooth' ? mode : 'soft'
  const base = { kind: 'height', radiusKm, blend: Math.max(0.15, blend), profile } as const
  // Bake sampled targets into the stroke so replay never depends on zoom or raster resolution.
  if (mode === 'smooth' || mode === 'flatten' || mode === 'erode') {
    const read = (p: LatLon) => sample ? surveyAt(sample.strokes, p, sample.worldKm).metres : 0
    const centre = sample ? read(sample.at) : 0
    if (!sample || mode === 'flatten') return { ...base, op: 'level', metres: centre, wear: 1 }
    const ring = (r: number) => groundCircle(sample.at, Math.min(Math.PI, radiusKm / sample.worldKm) * r, 12).slice(1).map(read)
    const neighbours = [...ring(0.35), ...ring(0.75)]
    const mean = neighbours.reduce((a, b) => a + b, 0) / neighbours.length
    if (mode === 'smooth') return { ...base, op: 'level', metres: clamp(mean, -MAX_METRES, MAX_METRES), wear: 1 }
    return { ...base, op: 'raise', metres: -clamp(centre - mean, 0, Math.min(5000, Math.abs(stepM))), wear: 0.25 }
  }
  if (mode === 'restore' || mode === 'level') {
    return { ...base, op: 'level', metres: mode === 'restore' ? 0 : clamp(levelM, -MAX_METRES, MAX_METRES), wear: mode === 'restore' ? -1 : 1 }
  }
  const step = clamp(Math.abs(stepM), 0.5, 5000)
  if (mode === 'crater') return { ...base, flow: true, op: 'raise', metres: step }
  return { ...base, op: 'raise', metres: mode === 'lower' ? -step : step, form: { rough: clamp(rough, 0, 1), hollow: mode === 'scarp' ? (left ? -1 : 1) : 0 } }
}

export const MAX_POINTS = 4_000
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** A stroke with only the fields it should have, or null when something is wrong with it. */
export function readStroke(v: unknown): Stroke | null {
  const s = v as Stroke
  if (!s || typeof s.id !== 'string' || !/^[\w-]{8,64}$/.test(s.id) || !finite(s.at) || !finite(s.radiusKm) || s.radiusKm <= 0 || s.radiusKm > 20_000) return null
  if (s.blend !== undefined && !(finite(s.blend) && s.blend >= 0 && s.blend <= 1)) return null
  if (!Array.isArray(s.path) || s.path.length < 2 || s.path.length % 2 || s.path.length > MAX_POINTS * 2) return null
  if (!s.path.every((n, i) => finite(n) && Math.abs(n) <= (i % 2 ? 360 : 90))) return null
  const base = { id: s.id, at: s.at, radiusKm: s.radiusKm, path: [...s.path], ...(s.blend === undefined ? {} : { blend: s.blend }) }
  if (s.kind === 'biome' && s.rough !== undefined && !(finite(s.rough) && s.rough >= 0 && s.rough <= 1)) return null
  const vary = s.kind === 'biome' && s.vary !== undefined ? readVary(s.vary) : undefined
  if (vary === null) return null
  if (s.kind === 'biome' && s.land !== undefined && !(Array.isArray(s.land) && s.land.length === s.path.length / 2 && s.land.every((m) => finite(m) && Math.abs(m) <= MAX_METRES))) return null
  if (s.kind === 'biome') return s.biome === null || isBiome(s.biome) ? { ...base, kind: 'biome', biome: s.biome, ...(s.rough === undefined ? {} : { rough: s.rough }), ...(vary ? { vary } : {}), ...(s.land ? { land: [...s.land] } : {}) } : null
  if (s.kind === 'height' && s.flow !== undefined && (s.flow !== true || s.op !== 'raise' || !s.profile || s.profile === 'smooth')) return null
  if (s.kind === 'height' && s.profile !== undefined && !['soft', 'ridge', 'smooth', 'crater'].includes(s.profile)) return null
  if (s.kind === 'height' && s.profile === 'crater' && s.op !== 'raise') return null
  if (s.kind === 'height' && s.wear !== undefined && !(finite(s.wear) && Math.abs(s.wear) <= 1)) return null
  if (s.kind === 'height' && s.form !== undefined) {
    const { rough, hollow } = s.form ?? {}
    if (s.op !== 'raise' || s.flow || (s.profile !== 'soft' && s.profile !== 'ridge') || !finite(rough) || rough < 0 || rough > 1 || !finite(hollow) || Math.abs(hollow) > 1) return null
  }
  if (s.kind === 'height') return (s.op === 'raise' || s.op === 'level') && finite(s.metres) && Math.abs(s.metres) <= MAX_METRES ? { ...base, kind: 'height', op: s.op, metres: s.metres, ...(s.profile ? { profile: s.profile } : {}), ...(s.flow ? { flow: true as const } : {}), ...(s.form ? { form: { rough: s.form.rough, hollow: s.form.hollow } } : {}), ...(s.wear ? { wear: s.wear } : {}) } : null
  return null
}

/** How strongly a brush works at `d` of its radius. The graphics card has the same sum in surveyDetail.ts. */
export function brushShare(d: number, kind: Stroke['kind'], blend = plainBlend(kind), profile?: Shape) {
  if (d >= 1) return 0
  const t = blend > 1e-3 ? Math.min(1, (1 - d) / blend) : 1
  // Zero first and second derivatives at both joins. Legacy surveys retain their original curve.
  if (profile) {
    const f = t ** 3 * (10 + t * (6 * t - 15))
    return profile === 'ridge' ? f * f : profile === 'smooth' ? 0.5 * f : f
  }
  return kind === 'height' ? (1 - (1 - t) ** 2) ** 2 : t * t * (3 - 2 * t)
}
// New sculpt strokes are spaced dabs. Each fills a fraction of the remaining
// influence, so intersecting shoulders meet smoothly and never exceed one step.
// The same world-fixed modulation is evaluated in the close-up shader.
function flowShare(d: number, blend: number, profile: Shape, x: number, y: number, z: number, angle: number) {
  if (d >= 1) return 0
  const scale = Math.min(0.48 / angle, 10000)
  const a = (x * 4 + y * 7 - z * 3) * scale
  const b = (y * 5 + z * 6 - x * 2) * scale
  const c = (z * 9 + x * 7 + y * 2) * scale
  const variation = Math.sin(a + Math.sin(b)) * Math.cos(c) + 0.38 * Math.sin(2.3 * b + Math.cos(1.7 * c))
  const t = clamp((d + 0.10 * variation * d * (1 - d) - (1 - blend)) / blend, 0, 1)
  return (1 - t * t) ** (profile === 'ridge' ? 7 : profile === 'crater' ? 2.5 : 5.5)
}
// ---- landforms: many dabs that melt into one shape. The graphics card has the same sums in surveyDetail.ts.
export type Dab = { /** Which way the brush went. */ way: Vec3; /** How far along, in brushes. */ along: number; /** Its height as a share. The ends of a long stroke run out. */ tall: number }
const smooth = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) }
const tallAt = (along: number, long: number) => 1 - 0.75 * smooth(long / 3) * (1 - smooth(Math.min(along, long - along) / 1.6))
const lines = new WeakMap<number[], { dabs: Dab[]; angle: number }>()
/** The dabs of a stroke. `angle` is the radius of its brush. */
export function dabsOf(path: number[], angle: number): Dab[] {
  const hit = lines.get(path)
  if (hit && hit.dabs.length === path.length / 2 && hit.angle === angle) return hit.dabs
  const { points } = strokeWay(path), along = [0]
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + apart(points[i - 1], points[i]) / angle)
  const dabs = points.map((p, i) => ({ way: heading(points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)], p), along: along[i], tall: tallAt(along[i], along[along.length - 1]) }))
  lines.set(path, { dabs, angle })
  return dabs
}
/** The way from a to b, level at p. */
function heading(a: Vec3, b: Vec3, p: Vec3): Vec3 {
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], up = dot(d, p)
  const level = d.map((v, i) => v - up * p[i]) as Vec3, size = Math.hypot(...level)
  return size > 1e-12 ? level.map((v) => v / size) as Vec3 : [0, 0, 0]
}
/** A line has about three dabs over each place, so it needs less of each than a single click does. */
export const meltOf = (dabs: Dab[], profile?: Shape) => meltAt(dabs[dabs.length - 1].along, profile)
const meltAt = (long: number, profile?: Shape) => 1 - (profile === 'ridge' ? 0.12 : 0.23) * Math.min(1, long)
/** Each stroke has its own gullies. */
export const seedOf = (path: number[]) => Math.abs(Math.round(path[0] * 7919 + path[1] * 104729)) % 4096
function grain(x: number, y: number, seed: number) {
  const i = Math.floor(x), j = Math.floor(y), ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), u = ease(x - i), v = ease(y - j)
  let sum = 0
  for (let c = 0; c < 4; c++) {
    let n = Math.imul(i + (c & 1), 1597334673) ^ Math.imul(j + (c >> 1), 3812015801) ^ Math.imul(seed, 2798796415)
    n = Math.imul(n, 1597334673); n ^= n >>> 15
    n = Math.imul(n, 2246822519); n ^= n >>> 13
    sum += (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (n >>> 16)
  }
  return sum / 65535
}
/** Gullies and the crests between them. They run across the stroke, so down its slopes. `cell` hides what is too fine for the picture. */
export function gullies(along: number, side: number, seed: number, cell: number) {
  let sum = 0, weight = 0.55, size = 2.2
  // They bend, and are deep in some places and shallow in others, or they would look like a comb.
  const x = along + 0.24 * (grain(side * 2.3, along * 0.9, seed + 7) - 0.5) + 0.05 * (grain(side * 6.1, along * 3.7, seed + 8) - 0.5)
  for (let i = 0; i < 5; i++) {
    const show = clamp(0.5 / (size * Math.max(cell, 1e-6)) - 1, 0, 1)
    if (!show) break
    sum += (0.35 - Math.abs(2 * grain(x * size, side * size * 0.3 + i * 5.5, seed + i) - 1)) * weight * show
    weight *= 0.5
    size *= 2.13
  }
  return sum * (0.6 + 2 * grain(along * 1.3, side * 1.7 + 9, seed + 9))
}
/** One dab at a place `d` brushes away: its weight, and that times how far to the right the place is, and times the gullies there. */
function formDab(d: number, right: number, ahead: number, dab: Dab, blend: number, ridge: boolean, rough: number, seed: number, cell: number): Vec3 {
  const t = clamp((d - (1 - blend)) / blend, 0, 1)
  if (t >= 1) return [0, 0, 0]
  const q = (Math.sqrt(t * t + 0.01) - 0.1) / 0.90499
  const g = dab.tall * (ridge ? (1 - q) ** 2.3 : (1 - t * t) ** 3), w = g ** 4
  return [w, w * right, rough && w > 1e-14 ? w * gullies(dab.along + ahead, right, seed, cell) : 0]
}
/** The height of a landform, as a share of what was asked for, from the sums of its dabs. */
export function formHeight([w, right, cut]: Vec3, { rough, hollow }: Form, melt: number) {
  if (w <= 1e-14) return 0
  const raw = melt * w ** 0.25, p = melt < 1 ? raw / ((1 + raw ** 16) / 2) ** 0.0625 : raw
  const beside = smooth(((right / w) * Math.sign(hollow)) / 0.75)
  return p * (1 - 2.2 * Math.abs(hollow) * beside) + rough * 0.32 * (cut / w) * 4 * p * Math.max(0, 1 - p)
}
// Apply the rim once, after combining the entire stroke.
const crater = (f: number) => f * (1.8 - 2.8 * f)
export const plainBlend = (kind: Stroke['kind']) => (kind === 'height' ? 1 : 0.15)

/** How much of the blend goes to a rough edge, where a stroke does not say. */
export const PLAIN_ROUGH = 0.45
/**
 * The edge of painted ground, in shares of the brush. The line at `at` is in the middle of the blend. The edge wanders
 * `wide` to each side of it, and the colour fades out over `fade` to each side of that. Together they fill the blend.
 * Water has a shore instead of a fade. `soft` is how far beside the edge that shore and the shallows reach. Wide brushes
 * don't get wider shores.
 */
export function paintEdge({ blend = plainBlend('biome'), biome, rough = PLAIN_ROUGH, radiusKm }: { blend?: number; biome: BiomeId | null; rough?: number; radiusKm: number }, cell: number) {
  const half = blend / 2, wide = isLiquid(biome) ? half : half * rough, fade = half - wide
  return { wide, at: 1 - half, fade, soft: Math.max(1.5 * cell, fade, Math.min(0.3, SHORE_KM / radiusKm)) }
}
const SHORE_KM = 8
/**
 * How well paint holds on ground that is `climb` metres further up or down than it likes to go from where the brush
 * went, in shares of the brush. It ends at 0. Level ground is never near that end, or a sea would be all shallows. `rough` is from `ragged`. The graphics card has the same sum in surveyDetail.ts.
 */
const holds = ({ free, more, over }: Settle, climb: number, rough: number, soft: number) =>
  (free + more * clamp(0.4 + 1.1 * rough, 0, 1) - climb) / over + soft * clamp(1 - climb / free, 0, 1)
/** A brush of less than a few cells across can't follow land that is as coarse as they are. `cells` is its radius. */
export const landShows = (cells: number) => clamp((cells - 1) / 3, 0, 1)
/** Beyond this many patches in a radius the numbers of the graphics card are too coarse. */
export const MAX_RAGGED = 4e5
/**
 * How far the edge is moved at a place, from -1 to 1. Bends of every size down to a cell, so it stays rough from close
 * by. `p` is a direction, `many` the world's radius in brushes, and `cell` the size of a cell in radii. The graphics
 * card has the same sum in surveyDetail.ts.
 */
export function ragged(p: Vec3, many: number, cell: number) {
  let sum = 0, weight = 0.95, size = many * 1.3
  for (let i = 0; i < 14 && size < MAX_RAGGED; i++) {
    const show = clamp((0.6 - size * cell) / 0.3, 0, 1), off = i * 17
    if (!show) break
    sum += (lattice(p[0] * size + off, p[1] * size + off, p[2] * size + off)[0] * 2 - 1) * weight * show
    weight *= 0.6
    size *= 2.07
  }
  return clamp(sum, -1, 1)
}

type Way = { points: Vec3[]; middle: Vec3; reach: number }
const ways = new WeakMap<number[], Way>()
/** The points of a finished stroke as directions, and a cap of the sphere that holds them all. */
export function strokeWay(path: number[]): Way {
  const hit = ways.get(path)
  if (hit && hit.points.length === path.length / 2) return hit
  const points: Vec3[] = []
  for (let i = 0; i < path.length; i += 2) points.push(groundKm({ lat: path[i], lon: path[i + 1] }, 1))
  const sum = points.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]] as Vec3, [0, 0, 0])
  const size = Math.hypot(...sum)
  const middle = size > 1e-6 ? sum.map((v) => v / size) as Vec3 : points[0]
  const reach = Math.max(...points.map((p) => apart(middle, p)))
  // A line between two points stays inside the cap only while the cap is less than half the world.
  const way = { points, middle, reach: size > 1e-6 && reach < Math.PI / 2 ? reach : Math.PI }
  ways.set(path, way)
  return way
}
/** Angle between two directions. Exact for ones that are metres apart, where an arc cosine is not. */
export const apart = (a: Vec3, b: Vec3) => 2 * Math.asin(Math.min(1, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2))

/** What the strokes make of one point, worked out exactly and not from the painted layers. */
export function surveyAt(strokes: Stroke[], at: LatLon, radiusKm: number): { biome: BiomeId | null; metres: number; worn: number } {
  const p = groundKm(at, 1)
  let biome: BiomeId | null = null, metres = 0, worn = 0
  for (const s of strokes) {
    const angle = Math.min(s.radiusKm / radiusKm, Math.PI), { points, middle, reach } = strokeWay(s.path)
    if (apart(p, middle) > reach + angle) continue
    let f = 0
    if (s.kind === 'height' && s.form) {
      const sum: Vec3 = [0, 0, 0], dabs = dabsOf(s.path, angle), seed = seedOf(s.path)
      points.forEach((q, i) => {
        const d = apart(p, q) / angle
        if (d >= 1) return
        const off: Vec3 = [p[0] - q[0], p[1] - q[1], p[2] - q[2]], { way } = dabs[i]
        formDab(d, dot(off, cross(way, q)) / angle, dot(off, way) / angle, dabs[i], Math.max(0.15, s.blend ?? 1), s.profile === 'ridge', s.form!.rough, seed, 0).forEach((v, k) => { sum[k] += v })
      })
      metres = clamp(metres + s.metres * formHeight(sum, s.form, meltOf(dabs, s.profile)), -MAX_METRES, MAX_METRES)
      continue
    } else if (s.kind === 'height' && s.flow) {
      for (const q of points) {
        const share = flowShare(apart(p, q) / angle, Math.max(0.15, s.blend ?? 1), s.profile!, ...p, angle)
        f += (1 - f) * share
      }
    } else {
      let least = Infinity, climb = Infinity
      const land = s.kind === 'biome' ? s.land : undefined, settle = land && settleOf((s as Stroke & { kind: 'biome' }).biome)
      points.forEach((b, i) => {
        const far = i ? fromLine(p, points[i - 1], b) : apart(p, b)
        if (land && settle && far < angle) climb = Math.min(climb, settle.way * (metres - (i ? land[i - 1] + (land[i] - land[i - 1]) * alongLine(p, points[i - 1], b) : land[0])))
        least = Math.min(least, far)
      })
      if (s.kind === 'biome') {
        const { wide, at: edge } = paintEdge(s, 0), d = least / angle
        if (d >= 1) continue
        const hilly = settle && settle.way && climb > 0
        const rough = hilly || d > edge - wide ? ragged(p, radiusKm / s.radiusKm, 0) : 0
        if (edge - d + wide * rough >= 0 && !(hilly && holds(settle, climb, rough, 0) < 0)) biome = s.biome
        continue
      }
      f = brushShare(least / angle, s.kind, s.blend, s.profile)
    }
    if (f <= 0) continue
    if (s.kind === 'height' && s.profile === 'crater') f = crater(f)
    metres = clamp(s.op === 'raise' ? metres + s.metres * f : metres + (s.metres - metres) * f, -MAX_METRES, MAX_METRES)
    if (s.wear) worn = wearOff(worn, s.wear, f)
  }
  return { biome, metres, worn }
}
const wearOff = (worn: number, wear: number, f: number) => (wear > 0 ? worn + (1 - worn) * wear * f : worn * (1 + wear * f))
/** Where on the way from a to b the nearest point to p is, from 0 to 1. */
function alongLine(p: Vec3, a: Vec3, b: Vec3) {
  const way = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as Vec3, long = dot(way, way)
  return long > 1e-26 ? clamp(dot([p[0] - a[0], p[1] - a[1], p[2] - a[2]], way) / long, 0, 1) : 0
}
function fromLine(p: Vec3, a: Vec3, b: Vec3) {
  // Taking the difference first keeps the direction of a line that is only metres long.
  const side = cross(a, [b[0] - a[0], b[1] - a[1], b[2] - a[2]]), size = Math.hypot(...side)
  if (size > 1e-13) {
    const n = side.map((v) => v / size) as Vec3
    if (dot(p, cross(n, a)) > 0 && dot(p, cross(b, n)) > 0) return Math.asin(Math.min(1, Math.abs(dot([p[0] - a[0], p[1] - a[1], p[2] - a[2]], n))))
  }
  return Math.min(apart(p, a), apart(p, b))
}

// ---------------------------------------------------------------- a flat patch of ground

/** Ground seen from straight above `centre`. Lengths are shares of the world's radius. */
export type Patchwork = { centre: LatLon; up: Vec3; east: Vec3; north: Vec3 }
export function patchAt(centre: LatLon): Patchwork {
  const up = groundKm(centre, 1), lat = centre.lat * RAD, lon = centre.lon * RAD
  return { centre, up, east: [-Math.cos(lon), -Math.sin(lon), 0], north: [Math.sin(lat) * Math.sin(lon), -Math.sin(lat) * Math.cos(lon), Math.cos(lat)] }
}
/** East, north and up from the middle of a patch. */
export function onPatch({ up, east, north }: Patchwork, p: Vec3): Vec3 {
  const d: Vec3 = [p[0] - up[0], p[1] - up[1], p[2] - up[2]]
  return [dot(d, east), dot(d, north), dot(d, up)]
}

// ---------------------------------------------------------------- objects

/** `turn` is where its front points, in degrees clockwise from north. `long` is front to back. */
export type SurveyObject = { id: string; at: number; kind: ObjectKind; lat: number; lon: number; long: number; wide: number; turn: number }
export const MIN_SIZE = 0.5
export const MAX_SIZE = 5_000
export function readObject(v: unknown): SurveyObject | null {
  const o = v as SurveyObject
  if (!o || typeof o.id !== 'string' || !/^[\w-]{8,64}$/.test(o.id) || !isObjectKind(o.kind)) return null
  if (![o.at, o.lat, o.lon, o.long, o.wide, o.turn].every(finite) || Math.abs(o.lat) > 90 || Math.abs(o.lon) > 360 || Math.abs(o.turn) > 360) return null
  if ([o.long, o.wide].some((m) => m < MIN_SIZE || m > MAX_SIZE)) return null
  return { id: o.id, at: o.at, kind: o.kind, lat: o.lat, lon: o.lon, long: o.long, wide: o.wide, turn: o.turn }
}
/** Where a point is on an object, as shares of its half length and half width, or null when it is off it by more than `spareM`. */
export function onObject(o: SurveyObject, p: LatLon, radiusKm: number, spareM = 0): number | null {
  const [x, y, z] = onPatch(patchAt(o), groundKm(p, 1)).map((v) => v * radiusKm * 1000)
  if (z < -radiusKm * 500) return null
  const t = o.turn * RAD, ahead = x * Math.sin(t) + y * Math.cos(t), aside = x * Math.cos(t) - y * Math.sin(t)
  const far = Math.max(Math.abs(ahead) / (o.long / 2 + spareM), Math.abs(aside) / (o.wide / 2 + spareM))
  return far <= 1 ? far : null
}

const STILL = [0, 0]
const LIQUID = BIOME_IDS.map(isLiquid)
const colorsOn = (body?: string) => BIOME_IDS.map((id) => [1, 3, 5].map((i) => parseInt(colorOn(body, id).slice(i, i + 2), 16)))

export type Cells = { rgba: Uint8Array<ArrayBuffer>; kinds: Uint8Array<ArrayBuffer>; shift: Uint8Array<ArrayBuffer>; metres: Float32Array<ArrayBuffer>; worn: Uint8Array<ArrayBuffer>; half: Uint16Array<ArrayBuffer> }

/** What a stroke changed, so that it can be taken back without painting everything again. */
type OpenPatch = { cells: number[]; rgba: number[]; kinds: number[]; metres: number[]; worn: number[]; shift: number[] }
export type Patch = { [K in keyof OpenPatch]: ArrayLike<number> }
export type KeptPatch = { id: string; patch: Patch }
/** The same patch in a sixth of the space. */
export const compact = ({ cells, rgba, kinds, metres, worn, shift }: Patch): Patch => ({ cells: Uint32Array.from(cells), rgba: Uint8Array.from(rgba), kinds: Uint8Array.from(kinds), metres: Float32Array.from(metres), worn: Uint8Array.from(worn), shift: Uint8Array.from(shift) })

/**
 * The painted layers of one world. Row 0 is the south pole, and longitude 0 at OM-5 is in the middle.
 * `rgba` holds the world's own colours, mixed where one ground fades into another, and already multiplied by their
 * alpha, so that edges don't get a dark rim. `kinds` tells which ground there is most of, counted from 1. That is also set
 * where paint is thin.
 */
export class SurveyRaster {
  readonly height: number
  readonly rgba: Cells['rgba']
  readonly kinds: Cells['kinds']
  /**
   * What is known about the paint beside its colour: how far its hue and light are moved, with 128 in the middle, how
   * much of it is water, and how much paint there is. All are multiplied by that last one. It has softer edges than
   * `rgba`, and reaches past them, so that it tells how far a shore is.
   */
  readonly shift: Cells['shift']
  readonly metres: Cells['metres']
  /**
   * How much of the map's own relief was taken away, up to 255. That relief is only known to the graphics card, which
   * works it out from the picture of the ground, so what the brushes do to it is kept as a share.
   */
  readonly worn: Cells['worn']
  /** `metres` and `worn` for each cell, in the form the graphics card takes. */
  readonly half: Cells['half']
  private readonly colors: number[][]
  private readonly cosLon: Float64Array
  private readonly sinLon: Float64Array
  private brush: Brush | null = null
  private patch: OpenPatch = { cells: [], rgba: [], kinds: [], metres: [], worn: [], shift: [] }
  /** Where each cell is in `patch`, counted from 1, or 0 for one that this stroke has not touched. */
  private readonly slot: Int32Array
  private reach: number[] = []
  /** The other two sums of a landform. See `formDab`. */
  private sums: number[] = []
  private along = 0
  private seed = 0
  private melt = 1
  /** How far each touched cell's new colour is moved, and where the edge of the paint wanders there. */
  private moved: number[] = []
  /** How far each touched cell is above or below the stroke. See `holds`. */
  private climbs: number[] = []
  private last: LatLon | null = null
  private lastLand = 0
  private strength = 1

  /** `cells` are the ones of a raster painted elsewhere, to go on with. */
  constructor(readonly radiusKm: number, readonly width = 2048, cells?: Cells, /** Which world it is, for its colours. */ readonly body?: string) {
    this.colors = colorsOn(body)
    this.height = width / 2
    const n = width * this.height
    this.rgba = cells?.rgba ?? new Uint8Array(n * 4)
    this.kinds = cells?.kinds ?? new Uint8Array(n)
    this.shift = cells?.shift ?? new Uint8Array(n * 4)
    this.metres = cells?.metres ?? new Float32Array(n)
    this.slot = new Int32Array(n)
    this.worn = cells?.worn ?? new Uint8Array(n)
    this.half = cells?.half ?? new Uint16Array(n * 2)
    this.cosLon = Float64Array.from({ length: width }, (_, i) => Math.cos(((i + 0.5) / width) * Math.PI * 2))
    this.sinLon = Float64Array.from({ length: width }, (_, i) => Math.sin(((i + 0.5) / width) * Math.PI * 2))
  }

  get cells(): Cells { const { rgba, kinds, shift, metres, worn, half } = this; return { rgba, kinds, shift, metres, worn, half } }
  /** The same picture, to paint on without changing this one. */
  copy() {
    const r = new SurveyRaster(this.radiusKm, this.width, undefined, this.body)
    r.take(this)
    return r
  }
  /** Becomes the same picture as another one of its size. */
  take({ rgba, kinds, shift, metres, worn, half }: Cells) {
    this.rgba.set(rgba); this.kinds.set(kinds); this.metres.set(metres); this.worn.set(worn); this.half.set(half); this.shift.set(shift)
  }
  /** Ground covered by one cell at the equator. */
  get cellKm() { return (2 * Math.PI * this.radiusKm) / this.width }

  private cellAt({ lat, lon }: LatLon) {
    const col = Math.floor(this.column(lon)) % this.width
    return clamp(Math.floor(((lat + 90) / 180) * this.height), 0, this.height - 1) * this.width + col
  }
  /** The ground here, if it is mostly painted. */
  biomeAt(p: LatLon): BiomeId | null {
    const cell = this.cellAt(p)
    return this.rgba[cell * 4 + 3] < 128 ? null : BIOME_IDS[this.kinds[cell] - 1] ?? null
  }
  metresAt(p: LatLon) { return this.metres[this.cellAt(p)] }

  /** The share of the map's own relief that is left. */
  reliefAt(p: LatLon) { return 1 - this.worn[this.cellAt(p)] / 255 }

  begin(brush: Brush) {
    this.brush = brush
    this.forget()
    this.patch = { cells: [], rgba: [], kinds: [], metres: [], worn: [], shift: [] }
    this.reach = []
    this.sums = []
    this.along = 0
    this.melt = 1
    this.moved = []
    this.climbs = []
    this.last = null
  }
  private forget() { for (const cell of this.patch.cells) this.slot[cell] = 0 }
  /** Carries the stroke on to a point, along the shortest way over the ground. See `land` of Stroke. */
  extend(p: LatLon, land?: number, dab?: Dab) {
    if (!this.brush) return
    if (this.brush.kind === 'height' && this.brush.form) {
      if (!this.last) this.seed = seedOf([p.lat, p.lon])
      if (!dab) {
        const to = groundKm(p, 1), from = this.last ? groundKm(this.last, 1) : to
        this.along += (apart(from, to) * this.radiusKm) / this.brush.radiusKm
        // Where the stroke will end is not known yet. It is painted again once it is.
        dab = { way: heading(from, to, to), along: this.along, tall: 1 - 0.75 * (1 - smooth(this.along / 1.6)) }
        this.melt = meltAt(this.along, this.brush.profile)
      }
    }
    const real = Math.min(this.brush.radiusKm / this.radiusKm, Math.PI)
    // A brush thinner than a cell would fall between them. It is drawn a cell wide and fainter instead.
    const angle = Math.max(real, (Math.PI * 2 * 0.75) / this.width)
    this.strength = real / angle
    this.sweep(this.brush.kind === 'height' && (this.brush.flow || this.brush.form) ? p : this.last ?? p, p, angle, land === undefined ? undefined : [this.last ? this.lastLand : land, land], dab)
    this.last = p
    this.lastLand = land ?? 0
  }
  end(): Patch {
    this.brush = null
    this.forget()
    return this.patch
  }
  apply(s: Stroke): Patch {
    this.begin(s)
    for (let i = 0; i < s.path.length; i += 2) this.extendTo(s, i / 2)
    return this.end()
  }
  /** Goes on to point number `i` of a finished stroke. */
  extendTo(s: Stroke, i: number) {
    const dabs = s.kind === 'height' && s.form ? dabsOf(s.path, Math.min(s.radiusKm / this.radiusKm, Math.PI)) : undefined
    if (dabs) this.melt = meltOf(dabs, (s as { profile?: Shape }).profile)
    this.extend({ lat: s.path[i * 2], lon: s.path[i * 2 + 1] }, s.kind === 'biome' ? s.land?.[i] : undefined, dabs?.[i])
  }
  revert({ cells, rgba, kinds, metres, worn, shift }: Patch) {
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i]
      for (let k = 0; k < 4; k++) this.rgba[cell * 4 + k] = rgba[i * 4 + k]
      this.kinds[cell] = kinds[i]
      for (let k = 0; k < 4; k++) this.shift[cell * 4 + k] = shift[i * 4 + k]
      this.setMetres(cell, metres[i], worn[i])
    }
  }

  private setMetres(cell: number, v: number, worn: number) {
    this.metres[cell] = clamp(v, -MAX_METRES, MAX_METRES)
    this.half[cell * 2] = DataUtils.toHalfFloat(this.metres[cell])
    if (worn === this.worn[cell]) return
    this.worn[cell] = worn
    this.half[cell * 2 + 1] = DataUtils.toHalfFloat(this.worn[cell] / 255)
  }

  /** Touches everything within `angle` of the shortest way from `a` to `b`. */
  private sweep(a: LatLon, b: LatLon, angle: number, land?: [number, number], dab?: Dab) {
    const { width: w, height: h } = this
    const brush = this.brush!
    const { blend } = brush
    const edge = brush.kind === 'biome' ? paintEdge(brush, this.cellKm / this.radiusKm / angle) : null
    const most = edge ? 1 + edge.soft : 1
    // Which cells to look at in each row: those near points along the way, a little wider as the points are apart.
    const spans = new Map<number, [number, number]>()
    const start = this.column(a.lon), wide = Math.min(angle * most * 1.04, Math.PI), cosWide = Math.cos(wide)
    for (const p of greatCircle(a, b, angle / 2)) {
      const lat0 = p.lat * RAD, sin0 = Math.sin(lat0), cos0 = Math.cos(lat0)
      const mid = start + (wrapLon(p.lon - a.lon) / 360) * w
      const from = clamp(Math.floor(((lat0 - wide) / Math.PI + 0.5) * h), 0, h - 1)
      const to = clamp(Math.ceil(((lat0 + wide) / Math.PI + 0.5) * h), 0, h - 1)
      for (let row = from; row <= to; row++) {
        const lat = ((row + 0.5) / h - 0.5) * Math.PI
        const near = Math.sin(lat) * sin0, far = Math.cos(lat) * cos0
        const edge = far < 1e-12 ? (near >= cosWide ? -1 : 2) : (cosWide - near) / far
        if (edge >= 1) continue
        const reach = edge <= -1 ? w / 2 : (Math.acos(edge) / (2 * Math.PI)) * w
        const span = spans.get(row)
        const first = Math.floor(mid - reach - 0.5), last = Math.ceil(mid + reach - 0.5)
        if (!span) spans.set(row, [first, last])
        else { span[0] = Math.min(span[0], first); span[1] = Math.max(span[1], last) }
      }
    }
    const A = this.unit(a), B = this.unit(b)
    let side = cross(A, B)
    const size = Math.hypot(...side)
    const moves = size > 1e-9
    side = side.map((v) => v / (size || 1)) as Vec3
    const afterA = cross(side, A), beforeB = cross(B, side)
    const settle = land && brush.kind === 'biome' && settleOf(brush.biome).way ? settleOf(brush.biome) : null
    const shows = landShows((angle * this.strength * this.radiusKm) / this.cellKm)
    // Raster x and y point opposite the axes used by groundKm.
    const way: Vec3 = dab ? [-dab.way[0], -dab.way[1], dab.way[2]] : [0, 0, 0], right = cross(way, A), cell = this.cellKm / this.radiusKm / angle
    for (const [row, [first, last]] of spans) {
      const lat = ((row + 0.5) / h - 0.5) * Math.PI, z = Math.sin(lat), flat = Math.cos(lat)
      for (let i = first; i <= Math.min(last, first + w - 1); i++) {
        const col = ((i % w) + w) % w
        const p: Vec3 = [flat * this.cosLon[col], flat * this.sinLon[col], z]
        const beside = moves && dot(p, afterA) > 0 && dot(p, beforeB) > 0
        const d = (beside ? Math.asin(Math.min(1, Math.abs(dot(p, side)))) : Math.acos(clamp(Math.max(dot(p, A), dot(p, B)), -1, 1))) / angle
        if (d >= most) continue
        if (edge) {
          const climb = settle && land ? shows * settle.way * (this.metres[row * w + col] - (moves ? land[0] + (land[1] - land[0]) * alongLine(p, A, B) : land[1])) : -Infinity
          this.paint(row * w + col, edge.at - d, edge, p, settle, climb)
          continue
        }
        if (brush.kind !== 'height') continue
        if (brush.form && dab) {
          const off: Vec3 = [p[0] - A[0], p[1] - A[1], p[2] - A[2]]
          this.mould(row * w + col, formDab(d, dot(off, right) / angle, dot(off, way) / angle, dab, Math.max(0.15, blend ?? 1), brush.profile === 'ridge', brush.form.rough, this.seed, cell), brush.form, brush.metres)
          continue
        }
        // Raster x and y point opposite the axes used by groundKm.
        const share = brush.flow
          ? flowShare(d, Math.max(0.15, blend ?? 1), brush.profile!, -p[0], -p[1], p[2], angle * this.strength)
          : brushShare(d, 'height', blend, brush.profile)
        this.touch(row * w + col, share * this.strength)
      }
    }
  }
  /** Where a longitude falls in a row, in cells. */
  private column(lon: number) { return ((wrapLon(lon + 90) + 180) / 360) * this.width }
  /** A direction in the frame of the cells, whose longitudes start at the left edge. */
  private unit({ lat, lon }: LatLon): Vec3 {
    const turn = (this.column(lon) / this.width) * 2 * Math.PI
    return [Math.cos(lat * RAD) * Math.cos(turn), Math.cos(lat * RAD) * Math.sin(turn), Math.sin(lat * RAD)]
  }

  /** Keeps what a cell was before this stroke, and gives back where. */
  private keep(cell: number, reach: number) {
    const { patch } = this
    let slot = this.slot[cell] - 1
    if (slot < 0) {
      slot = patch.cells.length
      this.slot[cell] = slot + 1
      patch.cells.push(cell)
      const c = cell * 4, { rgba, shift } = this
      patch.rgba.push(rgba[c], rgba[c + 1], rgba[c + 2], rgba[c + 3])
      patch.shift.push(shift[c], shift[c + 1], shift[c + 2], shift[c + 3])
      patch.kinds.push(this.kinds[cell])
      patch.metres.push(this.metres[cell])
      patch.worn.push(this.worn[cell])
      this.reach.push(reach)
    }
    return slot
  }
  /** Adds a dab to a landform. */
  private mould(cell: number, by: Vec3, form: Form, metres: number) {
    if (!by[0]) return
    const slot = this.keep(cell, 0), { sums, reach, patch } = this
    while (sums.length <= slot * 2 + 1) sums.push(0)
    reach[slot] += by[0]
    sums[slot * 2] += by[1]
    sums[slot * 2 + 1] += by[2]
    this.setMetres(cell, patch.metres[slot] + metres * this.strength * formHeight([reach[slot], sums[slot * 2], sums[slot * 2 + 1]], form, this.melt), this.worn[cell])
  }
  /** Combine coverage against the original cell so the stroke stays bounded. */
  private touch(cell: number, f: number) {
    const { patch, brush } = this, slot = this.keep(cell, 0)
    if (brush?.kind === 'height' && brush.flow) {
      const old = this.reach[slot]
      f = old + (1 - old / this.strength) * f
    }
    if (f <= this.reach[slot]) return
    this.reach[slot] = f
    if (brush!.kind === 'height') {
      if (brush!.profile === 'crater') f = crater(f / this.strength) * this.strength
      const was = patch.metres[slot]
      const worn = brush!.wear ? Math.round(255 * wearOff(patch.worn[slot] / 255, brush!.wear, f)) : this.worn[cell]
      this.setMetres(cell, brush!.op === 'raise' ? was + brush!.metres * f : was + (brush!.metres - was) * f, worn)
    }
  }
  /** `inside` is how far a cell is inside the edge, in shares of the brush. */
  private paint(cell: number, inside: number, { wide, fade, soft }: ReturnType<typeof paintEdge>, p: Vec3, settle: Settle | null, climb: number) {
    const { patch, moved, rgba, shift, strength } = this, brush = this.brush as Brush & { kind: 'biome' }, slot = this.keep(cell, -Infinity)
    if (settle) {
      // The easiest way up from any part of the stroke that is near.
      const least = Math.min(climb, this.climbs[slot] ?? Infinity)
      if (inside <= this.reach[slot] && least === this.climbs[slot]) return
      inside = Math.max(inside, this.reach[slot])
      climb = this.climbs[slot] = least
    } else if (inside <= this.reach[slot]) return
    this.reach[slot] = inside
    if (moved.length <= slot * 3) {
      const [hue, light] = brush.vary ? this.moveOf(brush, p) : STILL
      moved.push(hue, light, NaN)
    }
    let f = strength, g = strength
    // Well inside the edge there is nothing to work out.
    const hilly = settle && climb > 0
    if (inside < wide + soft || hilly) {
      // Raster x and y point opposite the axes used by groundKm.
      if (Number.isNaN(moved[slot * 3 + 2])) moved[slot * 3 + 2] = wide > 0 || hilly ? ragged([-p[0], -p[1], p[2]], this.radiusKm / brush.radiusKm, this.cellKm / this.radiusKm) : 0
      const rough = moved[slot * 3 + 2], at = Math.min(inside + wide * rough, hilly ? holds(settle, climb, rough, soft) : Infinity), t = clamp(0.5 + at / (2 * soft), 0, 1)
      f *= fade > 0 ? smooth(0.5 + at / (2 * fade)) : at < 0 ? 0 : 1
      g *= t * t * (3 - 2 * t)
    }
    const id = brush.biome ? BIOME_IDS.indexOf(brush.biome) : -1, c = cell * 4, o = slot * 4, on = id < 0 ? 0 : 1
    const color = this.colors[Math.max(0, id)], was = patch.rgba[o + 3]
    rgba[c] = Math.round(patch.rgba[o] * (1 - f) + on * color[0] * f)
    rgba[c + 1] = Math.round(patch.rgba[o + 1] * (1 - f) + on * color[1] * f)
    rgba[c + 2] = Math.round(patch.rgba[o + 2] * (1 - f) + on * color[2] * f)
    rgba[c + 3] = Math.round(patch.rgba[o + 3] * (1 - f) + on * 255 * f)
    shift[c] = Math.round(patch.shift[o] * (1 - g) + on * 127.5 * (1 + moved[slot * 3]) * g)
    shift[c + 1] = Math.round(patch.shift[o + 1] * (1 - g) + on * 127.5 * (1 + moved[slot * 3 + 1]) * g)
    shift[c + 2] = Math.round(patch.shift[o + 2] * (1 - g) + (LIQUID[id] ? 255 : 0) * g)
    shift[c + 3] = Math.round(patch.shift[o + 3] * (1 - g) + on * 255 * g)
    this.kinds[cell] = !rgba[c + 3] ? 0 : on && f > 0 && f * 255 >= was * (1 - f) ? id + 1 : patch.kinds[slot]
  }
  private moveOf(brush: Brush & { kind: 'biome' }, p: Vec3): [number, number] {
    const { vary } = brush
    if (!vary || !brush.biome) return [0, 0]
    const many = this.radiusKm / vary.sizeKm, seen = patchShows(vary.sizeKm, this.cellKm)
    if (!seen) return [0, 0]
    // Raster x and y point opposite the axes used by groundKm.
    const [hue, light] = wobble(-p[0] * many, -p[1] * many, p[2] * many)
    return [hue * vary.hue * seen, light * vary.light * seen]
  }
}
