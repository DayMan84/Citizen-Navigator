import * as THREE from 'three'
import { fbm3, paint } from './lushWorld'

/**
 * Worlds drawn from a list of land shapes in `public/data/surface`. The shapes give the coasts
 * and biomes. Noise adds the ragged edges and the grain, which are decoration.
 *
 * The map is 2:1, north up, with OM-5 in the centre, so column 0 is longitude -180. Longitude is
 * atan2(y, x) of body-local km. The game's own readout is 90 degrees lower.
 */
export type Biome = 'water' | 'swamp' | 'forest' | 'grass' | 'desert' | 'rock' | 'tundra' | 'snow'
export type SurfaceLayer = { id: string; biome: Biome; ring: [number, number][] }
export type SurfaceFile = { version: number; body: string; radiusKm: number; layers: SurfaceLayer[] }

export const BIOMES: Biome[] = ['water', 'swamp', 'forest', 'grass', 'desert', 'rock', 'tundra', 'snow']
export const BIOME_COLORS: Record<Biome, string> = {
  water: '#1d4a63', swamp: '#2f6b57', forest: '#3c5a34', grass: '#74894a',
  desert: '#b98d5a', rock: '#7d776f', tundra: '#8fa5ad', snow: '#eef2f4',
}
const SHALLOWS = '#3f7f88'

/** Fills the shapes into a grid of biome numbers. Later layers cover earlier ones. */
export function biomeGrid(layers: SurfaceLayer[], width: number, height: number): Uint8Array {
  const grid = new Uint8Array(width * height)
  for (const { biome, ring } of layers) {
    const value = BIOMES.indexOf(biome)
    if (value < 0) throw new Error(`Unknown biome ${biome}`)
    const lats = ring.map((p) => p[1])
    const top = Math.max(0, Math.floor(((90 - Math.max(...lats)) / 180) * height))
    const bottom = Math.min(height - 1, Math.ceil(((90 - Math.min(...lats)) / 180) * height))
    for (let row = top; row <= bottom; row++) {
      const lat = 90 - ((row + 0.5) / height) * 180
      const cuts: number[] = []
      for (let k = 0; k < ring.length; k++) {
        const [lon0, lat0] = ring[k]
        const [lon1, lat1] = ring[(k + 1) % ring.length]
        if (lat0 > lat !== lat1 > lat) cuts.push(lon0 + ((lat - lat0) / (lat1 - lat0)) * (lon1 - lon0))
      }
      cuts.sort((a, b) => a - b)
      for (let k = 0; k + 1 < cuts.length; k += 2) {
        const from = Math.ceil(((cuts[k] + 180) / 360) * width - 0.5)
        const to = Math.floor(((cuts[k + 1] + 180) / 360) * width - 0.5)
        // Shapes may run past the edge of the map, and carry on at the other side.
        for (let col = from; col <= to; col++) grid[row * width + ((col % width) + width) % width] = value
      }
    }
  }
  return grid
}

/** Biome number at a longitude and latitude in degrees. */
export function biomeAt(grid: Uint8Array, width: number, height: number, lon: number, lat: number) {
  const col = Math.floor((((lon + 180) / 360) % 1 + 1) % 1 * width)
  const row = Math.min(height - 1, Math.max(0, Math.floor(((90 - lat) / 180) * height)))
  return grid[row * width + col]
}

/** Share of land around each cell, 0 to 1, for the lighter water along the coasts. */
function nearLand(grid: Uint8Array, width: number, height: number, reach: number) {
  const across = new Float32Array(grid.length)
  const out = new Float32Array(grid.length)
  const span = reach * 2 + 1
  for (let row = 0; row < height; row++) {
    let sum = 0
    const at = (col: number) => (grid[row * width + ((col % width) + width) % width] ? 1 : 0)
    for (let col = -reach; col <= reach; col++) sum += at(col)
    for (let col = 0; col < width; col++) {
      across[row * width + col] = sum / span
      sum += at(col + reach + 1) - at(col - reach)
    }
  }
  for (let col = 0; col < width; col++) {
    let sum = 0
    const at = (row: number) => across[Math.min(height - 1, Math.max(0, row)) * width + col]
    for (let row = -reach; row <= reach; row++) sum += at(row)
    for (let row = 0; row < height; row++) {
      out[row * width + col] = sum / span
      sum += at(row + reach + 1) - at(row - reach)
    }
  }
  return out
}

const rgb = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
const GRID_W = 2048
const GRID_H = 1024
const DEG = 180 / Math.PI

export function paintSurface(file: SurfaceFile): THREE.CanvasTexture {
  const grid = biomeGrid(file.layers, GRID_W, GRID_H)
  const coast = nearLand(grid, GRID_W, GRID_H, 9)
  const shore = nearLand(grid, GRID_W, GRID_H, 1)
  const colors = BIOMES.map((b) => rgb(BIOME_COLORS[b]))
  const shallows = rgb(SHALLOWS)
  const cellAt = (x: number, y: number, z: number, dLon = 0, dLat = 0) => {
    const lon = Math.atan2(z, x) * DEG + dLon
    const lat = Math.atan2(y, Math.hypot(x, z)) * DEG + dLat
    const col = Math.floor((((lon + 180) / 360 + 1) % 1) * GRID_W)
    return Math.min(GRID_H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * GRID_H))) * GRID_W + col
  }
  return paint(BIOME_COLORS.water, GRID_W, GRID_H, (px, y, pz, out, i) => {
    // Column 0 of the map is longitude -180, half a turn from the direction handed in.
    const x = -px
    const z = -pz
    const grain = fbm3(x * 26, y * 26, z * 26, 4)
    const broad = fbm3(x * 5 + 9, y * 5, z * 5, 3)
    const nx = fbm3(x * 14 + 3, y * 14, z * 14, 5) - 0.5
    const ny = fbm3(x * 14, y * 14, z * 14 + 90, 5) - 0.5
    const nz = fbm3(x * 14, y * 14 + 50, z * 14, 5) - 0.5
    // The coast moves by about a degree at most, so places stay on dry land.
    const coastCell = cellAt(x + nx * 0.045, y + ny * 0.045, z + nz * 0.045)
    let r = 0
    let g = 0
    let b = 0
    // Land and water meet over about three pixels, so the shore shows no steps up close.
    const land = Math.min(1, Math.max(0, (shore[coastCell] - 0.2) / 0.6))
    const shallow = Math.min(1, coast[coastCell] * 1.8)
    const seaLight = 0.92 + broad * 0.16
    const sea = colors[0].map((c, k) => (c + (shallows[k] - c) * shallow) * seaLight)
    out[i + 3] = 255
    if (land === 0) {
      out[i] = sea[0]
      out[i + 1] = sea[1]
      out[i + 2] = sea[2]
      return
    }
    // The nearest ground, for samples that land in the sea.
    let ground = grid[coastCell]
    for (let k = 0; k < 8 && !ground; k++) ground = grid[coastCell + (k & 1 ? 1 : -1) * (k < 2 ? 1 : GRID_W + (k >> 1) - 2)] || 0
    // Biomes run into each other over a few degrees, unlike the coast.
    const spread = 0.35 + grain * 0.9
    for (let k = 0; k < 5; k++) {
      const dLon = k === 4 ? 0 : k & 1 ? spread : -spread
      const dLat = k === 4 ? 0 : k & 2 ? spread : -spread
      const cell = cellAt(x + nx * 0.16, y + ny * 0.16, z + nz * 0.16, dLon, dLat)
      const c = colors[grid[cell] || ground || 2]
      r += c[0] / 5
      g += c[1] / 5
      b += c[2] / 5
    }
    // Pale ground keeps its shading only if it stays below full white.
    const light = Math.min(0.66 + grain * 0.42 + broad * 0.28, 1.35 - (r + g + b) / 2200)
    out[i] = sea[0] + (r * light - sea[0]) * land
    out[i + 1] = sea[1] + (g * light - sea[1]) * land
    out[i + 2] = sea[2] + (b * light - sea[2]) * land
  })
}

const surfaces = new Map<string, Promise<THREE.CanvasTexture>>()

/** The drawn surface of a world. Rejects when the world has no drawing. */
export function drawnSurface(bodyId: string): Promise<THREE.CanvasTexture> {
  let job = surfaces.get(bodyId)
  if (!job) {
    job = fetch(`/data/surface/${bodyId}.json`).then(async (res) => {
      if (!res.ok) throw new Error(`No surface for ${bodyId}`)
      return paintSurface((await res.json()) as SurfaceFile)
    })
    surfaces.set(bodyId, job)
    job.catch(() => surfaces.delete(bodyId))
  }
  return job
}
