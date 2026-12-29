import * as THREE from 'three'

/**
 * Painted surface and cloud maps for a temperate, partly terraformed world: green highlands,
 * rose and gold plains, grey ridges and young teal seas. The noise is sampled on the sphere,
 * so there is no seam and no pinching at the poles.
 */
const WIDTH = 1536
const HEIGHT = 768

const lattice = (() => {
  let seed = 51877
  const values = new Float32Array(4096)
  for (let i = 0; i < values.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    values[i] = seed / 4294967296
  }
  return values
})()

function noise(x: number, y: number, z: number) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const iz = Math.floor(z)
  let fx = x - ix
  let fy = y - iy
  let fz = z - iz
  fx = fx * fx * (3 - 2 * fx)
  fy = fy * fy * (3 - 2 * fy)
  fz = fz * fz * (3 - 2 * fz)
  // Written out flat: this runs tens of millions of times per map.
  const x0 = Math.imul(ix, 73856093)
  const x1 = Math.imul(ix + 1, 73856093)
  const y0 = Math.imul(iy, 19349663)
  const y1 = Math.imul(iy + 1, 19349663)
  const z0 = Math.imul(iz, 83492791)
  const z1 = Math.imul(iz + 1, 83492791)
  const a = lattice[(x0 ^ y0 ^ z0) & 4095]
  const b = lattice[(x0 ^ y1 ^ z0) & 4095]
  const c = lattice[(x0 ^ y0 ^ z1) & 4095]
  const d = lattice[(x0 ^ y1 ^ z1) & 4095]
  const ab = a + (lattice[(x1 ^ y0 ^ z0) & 4095] - a) * fx
  const bb = b + (lattice[(x1 ^ y1 ^ z0) & 4095] - b) * fx
  const cb = c + (lattice[(x1 ^ y0 ^ z1) & 4095] - c) * fx
  const db = d + (lattice[(x1 ^ y1 ^ z1) & 4095] - d) * fx
  const near = ab + (bb - ab) * fy
  return near + (cb + (db - cb) * fy - near) * fz
}

/** Fractal noise, roughly 0 to 1. Also used to shape asteroids. */
export function fbm3(x: number, y: number, z: number, octaves: number) {
  let sum = 0
  let weight = 0.5
  let total = 0
  for (let i = 0; i < octaves; i++) {
    sum += weight * noise(x, y, z)
    total += weight
    weight *= 0.5
    x = x * 2.03 + 17.1
    y = y * 2.03 + 9.2
    z = z * 2.03 + 31.7
  }
  return sum / total
}

const step = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

type Rgb = [number, number, number]
const hex = (s: string): Rgb => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as Rgb
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

const SEA_DEEP = hex('#2c4c4b')
const SEA_SHALLOW = hex('#5d8279')
const FOREST = hex('#485a34')
const MEADOW = hex('#7c8c52')
const ROSE = hex('#b5897a')
const GOLD = hex('#bd9f6c')
const ROCK = hex('#978b80')
const SNOW = hex('#f2f0ea')

/**
 * Paints a map a few rows at a time, so the map stays responsive while it fills in.
 * `start` is the flat colour shown until it is ready.
 */
export function paint(start: string, width: number, height: number, pixel: (x: number, y: number, z: number, out: Uint8ClampedArray, i: number) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = start
  ctx.fillRect(0, 0, width, height)
  const image = ctx.createImageData(width, height)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.anisotropy = 8
  let row = 0
  const work = () => {
    const until = performance.now() + 10
    while (row < height && performance.now() < until) {
      const theta = ((row + 0.5) / height) * Math.PI
      const y = Math.cos(theta)
      const r = Math.sin(theta)
      for (let col = 0; col < width; col++) {
        const phi = ((col + 0.5) / width) * Math.PI * 2
        pixel(Math.cos(phi) * r, y, Math.sin(phi) * r, image.data, (row * width + col) * 4)
      }
      row++
    }
    if (row < height) {
      window.setTimeout(work, 4)
      return
    }
    ctx.putImageData(image, 0, 0)
    texture.needsUpdate = true
  }
  window.setTimeout(work, 0)
  return texture
}

let surface: THREE.CanvasTexture | null = null

export function lushSurfaceTexture() {
  surface ??= paint('#7c8c52', WIDTH, HEIGHT, (x, y, z, out, i) => {
    const warp = fbm3(x * 2 + 5, y * 2, z * 2, 2) - 0.5
    const height = fbm3(x * 1.7 + warp, y * 1.7 + warp, z * 1.7 - warp, 8)
    const wet = fbm3(x * 1.9 + 40, y * 2.3 + 11, z * 1.9, 6)
    const grain = fbm3(x * 22, y * 22, z * 22, 4)
    let c: Rgb
    if (height < 0.425) {
      c = blend(SEA_SHALLOW, SEA_DEEP, step(0.42, 0.36, height))
    } else {
      const dry = blend(ROSE, GOLD, step(0.42, 0.6, fbm3(x * 2.6 - 20, y * 2.6, z * 2.6, 3)))
      const green = blend(FOREST, MEADOW, step(0.35, 0.62, grain * 0.6 + height * 0.4))
      c = blend(dry, green, step(0.43, 0.52, wet + (grain - 0.5) * 0.12))
      c = blend(c, ROCK, step(0.6, 0.7, height + (grain - 0.5) * 0.12) * 0.9)
    }
    const cold = Math.abs(y) + (height - 0.5) * 0.5 + (grain - 0.5) * 0.06
    c = blend(c, SNOW, step(0.93, 0.98, cold))
    const shade = 0.72 + grain * 0.56
    out[i] = c[0] * shade
    out[i + 1] = c[1] * shade
    out[i + 2] = c[2] * shade
    out[i + 3] = 255
  })
  return surface
}

type CloudStyle = {
  /** Cloud colour. */
  tint: string
  /** Rough share of the sky covered, 0 to 1. */
  cover: number
  /** Thickest a cloud gets, 0 to 1. */
  density: number
  /** How far banks are pulled into streets along the winds. */
  streak: number
  seed: number
}

/**
 * Typical skies, chosen by eye for how each world tends to look. They are decoration: the game
 * does not tell other programs where its clouds are.
 */
const CLOUDS: Record<string, CloudStyle> = {
  'nyx-i': { tint: '#fff7ea', cover: 0.5, density: 0.94, streak: 1, seed: 0 },
  microtech: { tint: '#ffffff', cover: 0.6, density: 0.95, streak: 1.15, seed: 11 },
  arccorp: { tint: '#eceae8', cover: 0.54, density: 0.9, streak: 0.8, seed: 23 },
  hurston: { tint: '#f7efe2', cover: 0.55, density: 0.93, streak: 1.2, seed: 37 },
  bloom: { tint: '#f5f7ee', cover: 0.56, density: 0.93, streak: 0.9, seed: 41 },
  monox: { tint: '#f0e4cc', cover: 0.54, density: 0.9, streak: 1.4, seed: 53 },
  terminus: { tint: '#f2f6fa', cover: 0.52, density: 0.9, streak: 1.2, seed: 67 },
}

/** Skies shared by the smaller worlds, painted white and tinted for each one. */
const SHARED: Record<string, CloudStyle> = {
  wisps: { tint: '#ffffff', cover: 0.48, density: 0.95, streak: 1.2, seed: 71 },
  banks: { tint: '#ffffff', cover: 0.54, density: 0.95, streak: 0.8, seed: 83 },
  streets: { tint: '#ffffff', cover: 0.56, density: 0.92, streak: 1.5, seed: 97 },
}

/** Pattern, tint and strength for every other planet and moon. Asteroids have no sky, and Ita's is clear on screenshots from the game. */
const SHARED_SKIES: Record<string, [keyof typeof SHARED, string, number]> = {
  // Stanton
  crusader: ['streets', '#faf4f0', 0.8],
  arial: ['streets', '#f4e7d6', 0.95], aberdeen: ['banks', '#eee2c4', 0.95],
  magda: ['wisps', '#f2eee7', 0.95],
  cellin: ['wisps', '#f2f4f4', 0.95], daymar: ['streets', '#f6e8d2', 0.95], yela: ['banks', '#f8fafd', 0.95],
  lyria: ['wisps', '#f4f8fc', 0.95], wala: ['banks', '#eff3f2', 0.95],
  calliope: ['banks', '#f9fbfd', 0.95], clio: ['streets', '#f6fafc', 0.95], euterpe: ['wisps', '#f6f9fc', 0.95],
  // Pyro
  'pyro-i': ['wisps', '#d9f1ff', 0.95], 'pyro-iv': ['streets', '#ece0d2', 0.95], 'pyro-v': ['streets', '#faeedc', 0.8],
  ignis: ['banks', '#efdac6', 0.95], vatra: ['banks', '#f4f6f9', 0.95], adir: ['wisps', '#eee6dc', 0.95],
  fairo: ['wisps', '#f2e7d6', 0.95], fuego: ['streets', '#f6e3cc', 0.95], vuur: ['banks', '#eee8e2', 0.95],
  // Nyx
  'nyx-ii': ['streets', '#f0e7da', 0.95], 'nyx-iii': ['streets', '#eff2fa', 0.8],
}

export const hasClouds = (bodyId: string) => bodyId in CLOUDS || bodyId in SHARED_SKIES

/** `tint` is already painted into the map. Renderers that only read its alpha need it separately. */
export type CloudLook = { map: THREE.Texture; color: string; tint: string; strength: number; turn: number }

/** How a world's clouds should be drawn. Paints the map the first time it is needed. */
export function cloudLook(bodyId: string): CloudLook | null {
  const own = CLOUDS[bodyId]
  if (own) return { map: cloudTexture(bodyId, own), color: '#ffffff', tint: own.tint, strength: 1, turn: 0 }
  const shared = SHARED_SKIES[bodyId]
  if (!shared) return null
  const [pattern, color, strength] = shared
  // Turn the shared sky so neighbouring moons don't show the same face.
  let turn = 0
  for (const letter of bodyId) turn = (turn * 31 + letter.charCodeAt(0)) % 628
  return { map: cloudTexture(pattern, SHARED[pattern]), color, tint: SHARED[pattern].tint, strength, turn: turn / 100 }
}

const cloudMaps = new Map<string, THREE.CanvasTexture>()

function cloudTexture(key: string, style: CloudStyle): THREE.CanvasTexture {
  const hit = cloudMaps.get(key)
  if (hit) return hit
  const [red, green, blue] = hex(style.tint)
  const s = style.seed
  const edge = 0.66 - style.cover * 0.28
  const map = paint('rgba(0,0,0,0)', 1280, 640, (x, y, z, out, i) => {
    // Two rounds of warping pull the banks into long curved streets.
    const a = (fbm3(x * 1.5 + 60 + s, y * 1.5, z * 1.5, 3) - 0.5) * style.streak
    const b = (fbm3(x * 1.5, y * 1.5 + 70 + s, z * 1.5, 3) - 0.5) * style.streak
    const c = fbm3(x * 2.4 + a * 3 + s, y * 4.6 + b * 2.4, z * 2.4 - a * 3, 5)
    const puffs = fbm3(x * 19 + a * 8, y * 27 + b * 8 + s, z * 19 - a * 8, 4)
    const cover = step(edge, edge + 0.14, c * 0.72 + puffs * 0.3)
    out[i] = red
    out[i + 1] = green
    out[i + 2] = blue
    out[i + 3] = 255 * style.density * cover * (0.7 + 0.45 * puffs)
  })
  cloudMaps.set(key, map)
  return map
}
