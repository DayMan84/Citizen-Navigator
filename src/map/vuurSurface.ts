import * as THREE from 'three'
import { fbm3 } from './lushWorld'

/**
 * The ground of Vuur. Nobody has a map of it, so everything here is made up except the kinds of ground and their colours,
 * which follow screenshots from the game: grey-brown and grey-green soil, faint light bands, dark folded hills and many
 * round shallow craters. The long streak of orange sand is left out until somebody knows where it is.
 */
const WIDTH = 2048
const HEIGHT = 1024
/** Longest stretch of painting before the page gets to do anything else. */
const SLICE_MS = 8

const BROWN = [110, 100, 86]
const GREEN = [84, 95, 86]
const BAND = [168, 153, 130]
const HILLS = [42, 40, 37]

const smooth = THREE.MathUtils.smoothstep

/** Rims and floors of craters: how much lighter or darker each pixel gets. */
function craters() {
  const out = new Float32Array(WIDTH * HEIGHT)
  let seed = 4711
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let n = 0; n < 900; n++) {
    const y = random() * 2 - 1, around = random() * Math.PI * 2, flat = Math.sqrt(1 - y * y)
    const cx = flat * Math.cos(around), cz = flat * Math.sin(around)
    // Many small ones and a few large, 3 to 40 km across.
    const size = 0.0035 + 0.04 * random() ** 6, depth = 0.25 + 0.55 * random(), reach = size * 1.7
    const row = (Math.acos(y) / Math.PI) * HEIGHT, tall = (reach / Math.PI) * HEIGHT + 1
    const wide = Math.min(WIDTH / 2, ((reach / Math.max(flat - reach, 0.02)) / (2 * Math.PI)) * WIDTH + 1)
    const column = (around / (2 * Math.PI)) * WIDTH
    for (let j = Math.max(0, Math.floor(row - tall)); j <= Math.min(HEIGHT - 1, row + tall); j++) {
      const down = ((j + 0.5) / HEIGHT) * Math.PI, py = Math.cos(down), ring = Math.sin(down)
      for (let i = Math.floor(column - wide); i <= column + wide; i++) {
        const a = ((i + 0.5) / WIDTH) * Math.PI * 2
        const far = Math.hypot(ring * Math.cos(a) - cx, py - y, ring * Math.sin(a) - cz) / size
        if (far > 1.7) continue
        const rim = Math.exp(-(((far - 1) / 0.16) ** 2)) * 0.8, floor = -0.75 * (1 - smooth(far, 0.55, 0.95))
        out[j * WIDTH + (((i % WIDTH) + WIDTH) % WIDTH)] += (rim + floor) * depth
      }
    }
  }
  return out
}

async function paint() {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(WIDTH, HEIGHT)
  const dents = craters()
  let pause = performance.now() + SLICE_MS
  for (let j = 0; j < HEIGHT; j++) {
    if (performance.now() >= pause) {
      await new Promise((resolve) => setTimeout(resolve, 4))
      pause = performance.now() + SLICE_MS
    }
    const down = ((j + 0.5) / HEIGHT) * Math.PI, y = Math.cos(down), ring = Math.sin(down)
    for (let i = 0; i < WIDTH; i++) {
      const a = ((i + 0.5) / WIDTH) * Math.PI * 2, x = ring * Math.cos(a), z = ring * Math.sin(a)
      const bend = fbm3(x * 2.1 + 7, y * 2.1, z * 2.1, 3) - 0.5
      const soil = smooth(fbm3(x * 1.9 + bend * 2 + 40, y * 1.9, z * 1.9 + bend, 5), 0.4, 0.6)
      // Bands run long and narrow, and bend with the land.
      const across = fbm3(x * 5 + y * 3 + bend * 5, y * 1.6 + 11, z * 5 - y * 3 + bend * 5, 4)
      const band = smooth(1 - Math.abs(across - 0.5) * 9, 0.1, 1) * smooth(fbm3(x * 2.6 + 80, y * 2.6, z * 2.6, 2), 0.42, 0.62)
      const rough = smooth(fbm3(x * 3.1 + 21, y * 3.1 + 5, z * 3.1, 4), 0.53, 0.66)
      const fold = rough > 0 ? 1 - Math.abs(fbm3(x * 26 + bend * 9, y * 26, z * 26, 3) * 2 - 1) * 2.4 : 0
      const grain = (fbm3(x * 34 + 3, y * 34, z * 34, 4) - 0.5) * 0.34 + dents[j * WIDTH + i] * 0.6 + rough * (fold - 0.35) * 0.5
      const at = (j * WIDTH + i) * 4
      for (let k = 0; k < 3; k++) {
        let c = GREEN[k] + (BROWN[k] - GREEN[k]) * soil
        c += (BAND[k] - c) * band * 0.75
        c += (HILLS[k] - c) * rough * 0.85
        img.data[at + k] = c * (1 + grain)
      }
      img.data[at + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  map.wrapS = THREE.RepeatWrapping
  map.wrapT = THREE.ClampToEdgeWrapping
  return map
}

let job: Promise<THREE.CanvasTexture> | null = null
export const paintVuur = () => (job ??= paint())
