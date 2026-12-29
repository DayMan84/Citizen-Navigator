import { greatCircle, groundKm, type Stroke } from './survey'

/**
 * Which parts of a world were explored: a grid of 512 by 256 cells, one bit each, laid out as three.js maps a picture
 * on a globe (row 0 is the south pole). A cell is about 4 km wide on a small moon and 12 km on Hurston, at the equator.
 */
type Vec = [number, number, number]
export const GRID = { width: 512, height: 256 }
export const CELL_BYTES = (GRID.width * GRID.height) / 8
/** Larger worlds are gas giants, without ground to explore. */
export const MOST_RADIUS_KM = 3000

export const newCells = () => new Uint8Array(CELL_BYTES)
export const hasCell = (cells: Uint8Array, i: number) => (cells[i >> 3] >> (i & 7)) & 1

const latOf = (row: number) => ((row + 0.5) / GRID.height - 0.5) * Math.PI
/** Share of the whole world in one cell of each row. */
const SHARE = Array.from({ length: GRID.height }, (_, row) => {
  const edge = (r: number) => Math.sin((r / GRID.height - 0.5) * Math.PI)
  return (edge(row + 1) - edge(row)) / 2 / GRID.width
})

export function cellAt([x, y, z]: Vec) {
  const lat = Math.atan2(z, Math.hypot(x, y))
  const turn = Math.atan2(-y, -x) / (2 * Math.PI)
  const row = Math.min(GRID.height - 1, Math.max(0, Math.floor((lat / Math.PI + 0.5) * GRID.height)))
  return row * GRID.width + (Math.floor((turn + 1) * GRID.width) % GRID.width)
}

/** Marks the ground within `reach` (an angle in radians) of a point. Gives back the share of the world that is new. */
export function markCells(cells: Uint8Array, at: Vec, reach: number): number {
  let gained = 0
  const put = (i: number) => {
    if (hasCell(cells, i)) return
    cells[i >> 3] |= 1 << (i & 7)
    gained += SHARE[Math.floor(i / GRID.width)]
  }
  put(cellAt(at))
  const r = Math.hypot(...at)
  if (!r) return gained
  const [x, y, z] = at.map((v) => v / r)
  const lat = Math.asin(z), limit = Math.cos(reach)
  const first = Math.max(0, Math.floor(((lat - reach) / Math.PI + 0.5) * GRID.height))
  const last = Math.min(GRID.height - 1, Math.floor(((lat + reach) / Math.PI + 0.5) * GRID.height))
  const middle = cellAt(at) % GRID.width
  // How far round the circle of latitude it reaches. All the way at a pole.
  const across = Math.abs(lat) + reach >= Math.PI / 2 ? GRID.width / 2 : Math.ceil((Math.asin(Math.min(1, Math.sin(reach) / Math.cos(lat))) / (2 * Math.PI)) * GRID.width) + 1
  for (let row = first; row <= last; row++) {
    const up = Math.sin(latOf(row)), flat = Math.cos(latOf(row))
    for (let d = -across; d <= across; d++) {
      const col = (middle + d + GRID.width) % GRID.width
      const lon = ((col + 0.5) / GRID.width) * 2 * Math.PI
      if (-Math.cos(lon) * flat * x - Math.sin(lon) * flat * y + up * z >= limit) put(row * GRID.width + col)
    }
  }
  return gained
}

/** Share of the world that is marked, from 0 to 1. */
export function shareOf(cells: Uint8Array) {
  let sum = 0
  for (let row = 0; row < GRID.height; row++) {
    let n = 0
    for (let b = (row * GRID.width) / 8, end = b + GRID.width / 8; b < end; b++) for (let v = cells[b]; v; v &= v - 1) n++
    sum += n * SHARE[row]
  }
  return sum
}
export const areaKm2 = (share: number, radiusKm: number) => share * 4 * Math.PI * radiusKm ** 2

/** The ground that painted strokes cover, for maps that players shared. */
export function strokeCells(strokes: Stroke[], worldKm: number): Uint8Array {
  const cells = newCells()
  for (const s of strokes) {
    if (s.kind === 'biome' && s.biome === null) continue
    const reach = Math.min(Math.PI / 2, s.radiusKm / worldKm)
    const step = Math.max(reach / 2, 0.006)
    for (let i = 0; i < s.path.length; i += 2) {
      const a = { lat: s.path[i], lon: s.path[i + 1] }
      const b = i + 2 < s.path.length ? { lat: s.path[i + 2], lon: s.path[i + 3] } : a
      for (const p of greatCircle(a, b, step)) markCells(cells, groundKm(p, 1), reach)
    }
  }
  return cells
}

/** What the player's height lets them see well enough to call it explored. Null when they are too high up. */
export function reachKm(heightKm: number): number | null {
  if (heightKm > 10) return null
  return Math.min(20, Math.max(3, heightKm * 2))
}

/** Nothing of the ground may show through either of them. */
export const DARK = [24, 31, 44, 255], SHARED = [20, 62, 76, 255]
/** The fog as a picture for the globe: dark where nobody has been, dark teal where only other players mapped, clear where you were. */
export function fogPixels(mine: Uint8Array | undefined, shared: Uint8Array | undefined) {
  const n = GRID.width * GRID.height, out = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const known = shared && hasCell(shared, i)
    const c = known ? SHARED : DARK
    out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]
    out[i * 4 + 3] = mine && hasCell(mine, i) ? 0 : c[3]
  }
  return out
}
