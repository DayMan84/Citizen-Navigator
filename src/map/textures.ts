import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import * as THREE from 'three'
import { lushSurfaceTexture } from './lushWorld'
import { drawnSurface } from './surfaceLayers'

const cache = new Map<string, THREE.CanvasTexture>()

/**
 * Body albedo maps (preferred → procedural fallback):
 * 1. VerseGuide equirectangular albedo. The in-app 2K pack is the lighter install.
 *    8K is optional and only used up close. Dev fetch: `npm run textures:fetch`
 *    https://verseguide.com/tools/textures
 * 2. Any manually dropped {id}.jpg|webp|png in that folder
 * 3. Procedural paint recipes in this file
 *
 * See public/textures/bodies/README.md.
 */

function fade(t: number) {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

function hash2(ix: number, iy: number, seed: number) {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453
  return n - Math.floor(n)
}

function valueNoise(x: number, y: number, seed: number) {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = fade(x - x0)
  const fy = fade(y - y0)
  return lerp(
    lerp(hash2(x0, y0, seed), hash2(x0 + 1, y0, seed), fx),
    lerp(hash2(x0, y0 + 1, seed), hash2(x0 + 1, y0 + 1, seed), fx),
    fy,
  )
}

function fbm(x: number, y: number, seed: number, octaves = 5) {
  let v = 0
  let a = 0.5
  let f = 1
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    v += a * valueNoise(x * f, y * f, seed + i * 19)
    norm += a
    f *= 2
    a *= 0.5
  }
  return v / norm
}

function ridged(x: number, y: number, seed: number) {
  return 1 - Math.abs(fbm(x, y, seed, 5) * 2 - 1)
}

function mix(a: THREE.Color, b: THREE.Color, t: number) {
  return a.clone().lerp(b, Math.min(1, Math.max(0, t)))
}

function rgb(hex: string) {
  return new THREE.Color(hex)
}

type BodyPaint = {
  kind: string
  ocean?: string
  landDeep: string
  landMid: string
  landHigh: string
  ice?: string
  waterLevel?: number
  continentScale?: number
  cityLights?: boolean
  gasBands?: boolean
  cratered?: boolean
  dunes?: boolean
}

/** Body-specific paint recipes approximating Stanton geography (not game assets). */
const BODY_PAINT: Record<string, BodyPaint> = {
  microtech: {
    kind: 'ice',
    ocean: '#0b2a4a',
    landDeep: '#7ea0b8',
    landMid: '#c9dde8',
    landHigh: '#f4fbff',
    ice: '#ffffff',
    waterLevel: 0.46,
    continentScale: 2.4,
  },
  arccorp: {
    kind: 'city',
    ocean: '#0a1a28',
    landDeep: '#2a3340',
    landMid: '#5a6a78',
    landHigh: '#d7c27a',
    waterLevel: 0.42,
    continentScale: 2.2,
    cityLights: true,
  },
  crusader: {
    kind: 'gas',
    landDeep: '#1a3a68',
    landMid: '#6ea8d8',
    landHigh: '#d7f0ff',
    gasBands: true,
  },
  hurston: {
    kind: 'arid',
    ocean: '#3a2a18',
    landDeep: '#5c3a1c',
    landMid: '#b8894a',
    landHigh: '#e8d2a0',
    waterLevel: 0.34,
    continentScale: 2.6,
    dunes: true,
  },
  arial: {
    kind: 'rocky',
    landDeep: '#3a2418',
    landMid: '#7a4a2e',
    landHigh: '#c49a6c',
    cratered: true,
    continentScale: 3.2,
  },
  aberdeen: {
    kind: 'rocky',
    landDeep: '#2e2820',
    landMid: '#6a5a48',
    landHigh: '#b8a88c',
    cratered: true,
  },
  magda: {
    kind: 'rocky',
    landDeep: '#4a3020',
    landMid: '#8a6040',
    landHigh: '#d0b090',
    cratered: true,
  },
  ita: {
    kind: 'rocky',
    landDeep: '#2a3038',
    landMid: '#6a7888',
    landHigh: '#c0c8d0',
    cratered: true,
  },
  daymar: {
    kind: 'desert',
    landDeep: '#5a2810',
    landMid: '#c07838',
    landHigh: '#f0d0a0',
    dunes: true,
    cratered: true,
  },
  cellin: {
    kind: 'rocky',
    landDeep: '#2a3830',
    landMid: '#6a8070',
    landHigh: '#c0d0b8',
    cratered: true,
  },
  yela: {
    kind: 'ice',
    ocean: '#1a2838',
    landDeep: '#6a7888',
    landMid: '#b8c8d8',
    landHigh: '#f0f6ff',
    ice: '#ffffff',
    waterLevel: 0.4,
    continentScale: 2.8,
  },
  calliope: {
    kind: 'ice',
    landDeep: '#4a5868',
    landMid: '#a8b8c8',
    landHigh: '#f2f7ff',
    ice: '#ffffff',
  },
  clio: {
    kind: 'ice',
    ocean: '#0e2438',
    landDeep: '#5a7088',
    landMid: '#b0c4d4',
    landHigh: '#eef6ff',
    waterLevel: 0.44,
    continentScale: 2.5,
  },
  euterpe: {
    kind: 'ice',
    ocean: '#102838',
    landDeep: '#687888',
    landMid: '#c0d0dc',
    landHigh: '#f7fbff',
    waterLevel: 0.45,
  },
  lyria: {
    kind: 'ice',
    landDeep: '#687888',
    landMid: '#c8d6e0',
    landHigh: '#ffffff',
    ice: '#ffffff',
  },
  /** Nobody has a map of it. The colours follow screenshots from the game, and are lighter here as painting darkens them. The shapes are made up. */
  vuur: {
    kind: 'rocky',
    landDeep: '#938b82',
    landMid: '#aba49a',
    landHigh: '#bfb8ad',
    cratered: true,
  },
  wala: {
    kind: 'rocky',
    landDeep: '#303030',
    landMid: '#787070',
    landHigh: '#d0c8c0',
    cratered: true,
  },
}

function paintFor(seedKey: string, kind: string): BodyPaint {
  const id = seedKey.toLowerCase()
  if (BODY_PAINT[id]) return BODY_PAINT[id]
  if (kind === 'gas') {
    return {
      kind: 'gas',
      landDeep: '#1f4d78',
      landMid: '#6ea8d8',
      landHigh: '#d7f0ff',
      gasBands: true,
    }
  }
  if (kind === 'ice') {
    return {
      kind: 'ice',
      ocean: '#0b2a4a',
      landDeep: '#6f8fa8',
      landMid: '#c9dbeb',
      landHigh: '#f7fbff',
      waterLevel: 0.45,
    }
  }
  if (kind === 'city') {
    return {
      kind: 'city',
      ocean: '#0a1a28',
      landDeep: '#2a3340',
      landMid: '#7a8fa8',
      landHigh: '#d7c27a',
      waterLevel: 0.4,
      cityLights: true,
    }
  }
  if (kind === 'arid' || kind === 'desert') {
    return {
      kind: kind,
      landDeep: '#5c3a1c',
      landMid: '#c4a574',
      landHigh: '#efe0b8',
      dunes: true,
    }
  }
  if (kind === 'white-star') {
    return { kind: 'star', landDeep: '#d3e8f5', landMid: '#f3faff', landHigh: '#ffffff' }
  }
  if (kind === 'lush') {
    return { kind: 'rocky', landDeep: '#4d6b34', landMid: '#9fb26c', landHigh: '#c9a262' }
  }
  if (kind === 'star') {
    return {
      kind: 'star',
      landDeep: '#ff4e00',
      landMid: '#ffb347',
      landHigh: '#fff1c1',
    }
  }
  return {
    kind: 'rocky',
    landDeep: '#3f3a34',
    landMid: '#9a8b78',
    landHigh: '#d8cbb4',
    cratered: true,
  }
}

/**
 * Build an equirectangular-style surface map with continents / oceans where relevant.
 */
/** Longest stretch of painting before the page gets to do anything else. */
const PAINT_SLICE_MS = 8
const painting = new Map<string, Promise<THREE.CanvasTexture>>()
let lastPaint: Promise<unknown> = Promise.resolve()

/** Painted surface for a world without a picture. Painted one at a time, as a whole system of them takes seconds. */
export function getBodyTexture(kind: string, seedKey: string): Promise<THREE.CanvasTexture> {
  if (kind === 'lush') return drawnSurface(seedKey).catch(() => lushSurfaceTexture())
  const key = `${kind}:${seedKey}:v3`
  const hit = cache.get(key)
  if (hit) return Promise.resolve(hit)
  let job = painting.get(key)
  if (!job) {
    job = lastPaint.then(() => paintBody(kind, seedKey, key)).finally(() => painting.delete(key))
    painting.set(key, job)
    lastPaint = job.catch(() => {})
  }
  return job
}

async function paintBody(kind: string, seedKey: string, key: string): Promise<THREE.CanvasTexture> {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(size, size)
  const seed = seedKey.split('').reduce((s, c) => s + c.charCodeAt(0), 1)
  const paint = paintFor(seedKey, kind)

  const cDeep = rgb(paint.landDeep)
  const cMid = rgb(paint.landMid)
  const cHigh = rgb(paint.landHigh)
  const cOcean = paint.ocean ? rgb(paint.ocean) : null
  const cIce = paint.ice ? rgb(paint.ice) : null
  const waterLevel = paint.waterLevel
  const contScale = paint.continentScale ?? 3

  let pause = performance.now() + PAINT_SLICE_MS
  for (let y = 0; y < size; y++) {
    if (performance.now() >= pause) {
      await new Promise((resolve) => setTimeout(resolve, 4))
      pause = performance.now() + PAINT_SLICE_MS
    }
    for (let x = 0; x < size; x++) {
      const u = x / size
      const v = y / size
      const lat = (v - 0.5) * Math.PI
      const n1 = fbm(u * contScale + seed * 0.01, v * contScale, seed, 6)
      const n2 = fbm(u * 12, v * 12, seed + 3, 4)
      const n3 = ridged(u * 6, v * 6, seed + 9)
      let color: THREE.Color

      if (paint.kind === 'star') {
        const t = 0.45 + n1 * 0.4 + n2 * 0.15
        color = t < 0.5 ? mix(cDeep, cMid, t * 2) : mix(cMid, cHigh, (t - 0.5) * 2)
      } else if (paint.gasBands) {
        const bands = 0.5 + 0.5 * Math.sin(v * Math.PI * 16 + n1 * 4)
        const t = bands * 0.72 + n2 * 0.28
        color = t < 0.5 ? mix(cDeep, cMid, t * 2) : mix(cMid, cHigh, (t - 0.5) * 2)
      } else if (cOcean && waterLevel !== undefined) {
        // Continent mask: large-scale fbm with polar ice bias for ice worlds.
        let height = n1 * 0.75 + n3 * 0.18 + n2 * 0.07
        if (paint.kind === 'ice') {
          height += Math.pow(Math.abs(lat) / (Math.PI * 0.5), 1.4) * 0.12
        }
        if (height < waterLevel) {
          const depth = (waterLevel - height) / Math.max(waterLevel, 1e-6)
          const shore = mix(cOcean, cMid, 0.15)
          color = mix(cOcean, shore, 1 - Math.min(1, depth * 1.4))
          // Specular-ish brightening near shores.
          if (depth < 0.08) color = mix(color, cHigh, 0.2)
        } else {
          const elev = (height - waterLevel) / Math.max(1 - waterLevel, 1e-6)
          color = elev < 0.45 ? mix(cDeep, cMid, elev / 0.45) : mix(cMid, cHigh, (elev - 0.45) / 0.55)
          if (cIce && elev > 0.72) color = mix(color, cIce, (elev - 0.72) / 0.28)
          if (paint.cityLights) {
            const grid =
              Math.sin(u * Math.PI * 120) * Math.sin(v * Math.PI * 120) > 0.7 && n1 > 0.52
            if (grid) color = mix(color, rgb('#ffd27a'), 0.65)
          }
          if (paint.dunes) {
            const dunes = 0.5 + 0.5 * Math.sin((u * 22 + n1) * Math.PI * 2)
            color = mix(color, cHigh, dunes * 0.12)
          }
        }
      } else {
        // Dry / cratered worlds (Arial, Daymar, etc.)
        let t = n1 * 0.7 + n3 * 0.2 + n2 * 0.1
        if (paint.cratered && n2 > 0.78) t -= (n2 - 0.78) * 2.2
        if (paint.dunes) {
          const dunes = 0.5 + 0.5 * Math.sin((u * 18 + n1) * Math.PI * 2)
          t = t * 0.7 + dunes * 0.3
        }
        color = t < 0.5 ? mix(cDeep, cMid, t * 2) : mix(cMid, cHigh, (t - 0.5) * 2)
      }

      const limb = 0.9 + 0.1 * Math.cos(lat)
      const i = (y * size + x) * 4
      img.data[i] = Math.round(color.r * 255 * limb)
      img.data[i + 1] = Math.round(color.g * 255 * limb)
      img.data[i + 2] = Math.round(color.b * 255 * limb)
      img.data[i + 3] = 255
    }
  }

  ctx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  cache.set(key, tex)
  return tex
}

/**
 * Align VerseGuide / SC equirectangular maps to Three.js SphereGeometry UVs.
 * SC longitude 0 is OM-3 (+Y); that maps to u≈0.75 on a default sphere, while
 * VerseGuide stores 0° at the image center (u=0.5) — shift by −0.25.
 */
function applyScEquirectAlignment(tex: THREE.Texture) {
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.offset.x = -0.25
  tex.needsUpdate = true
}

const placeholderCache = new Map<string, THREE.DataTexture>()

/** 1×1 flat-color texture shown until the real albedo arrives (no main-thread paint cost). */
function placeholderTexture(kind: string, bodyId: string): THREE.DataTexture {
  const key = `${kind}:${bodyId}`
  const hit = placeholderCache.get(key)
  if (hit) return hit
  const c = rgb(paintFor(bodyId, kind).landMid)
  const tex = new THREE.DataTexture(
    new Uint8Array([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), 255]),
    1,
    1,
  )
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  placeholderCache.set(key, tex)
  return tex
}

/** Bodies with shipped albedo maps (see scripts/fetch-verseguide-textures.mjs). */
const KNOWN_ALBEDO = new Set([
  'hurston', 'arial', 'aberdeen', 'magda', 'ita',
  'crusader', 'cellin', 'daymar', 'yela',
  'arccorp', 'lyria', 'wala',
  'microtech', 'calliope', 'clio', 'euterpe',
  'pyro-i', 'monox', 'bloom', 'pyro-iv', 'pyro-v', 'terminus',
  'ignis', 'vatra', 'adir', 'fairo', 'fuego', 'vuur',
])

export type TextureDetail = 'standard' | '8k'

let liteReadyCount = 0
let hiReadyCount = 0

function standardAlbedoUrls(bodyId: string) {
  const installed = liteReadyCount > 0 ? [`scnav://tex/2k/${bodyId}.jpg`] : []
  const primary = `/textures/bodies/${bodyId}.jpg`
  if (KNOWN_ALBEDO.has(bodyId)) return [...installed, primary]
  return [
    ...installed,
    primary,
    `/textures/bodies/${bodyId}.webp`,
    `/textures/bodies/${bodyId}.png`,
    `/textures/bodies/${bodyId}_albedo.png`,
    `/textures/bodies/${bodyId}_albedo.jpg`,
  ]
}

function hiResTextureUrl(bodyId: string) {
  if (typeof window !== 'undefined' && window.scNav) {
    return `scnav://hi/${bodyId}.jpg`
  }
  return `/textures/bodies/8k/${bodyId}.jpg`
}

function albedoUrls(bodyId: string, detail: TextureDetail) {
  if (detail === '8k') {
    const hi = hiResTextureUrl(bodyId)
    const local = `/textures/bodies/8k/${bodyId}.jpg`
    return hi === local ? [hi, ...standardAlbedoUrls(bodyId)] : [hi, local, ...standardAlbedoUrls(bodyId)]
  }
  return standardAlbedoUrls(bodyId)
}

const albedoCache = new Map<string, Promise<THREE.Texture | null>>()

let hiResEpoch = 0
const hiResListeners = new Set<() => void>()

/** Drop cached loads so a pack that just finished installing is picked up. */
export function noteTextureProgress(next: { liteReady: number; hiReady: number }) {
  const liteChanged = next.liteReady !== liteReadyCount
  const hiChanged = next.hiReady !== hiReadyCount
  liteReadyCount = next.liteReady
  hiReadyCount = next.hiReady
  if (!liteChanged && !hiChanged) return
  for (const key of [...albedoCache.keys()]) {
    if (liteChanged && key.startsWith('standard:')) albedoCache.delete(key)
    if (hiChanged && key.startsWith('8k:')) albedoCache.delete(key)
  }
  hiResEpoch++
  hiResListeners.forEach((fn) => fn())
}

/** Drop cached 8K loads so a finished download is picked up. */
export function bumpHiResTextures() {
  for (const key of [...albedoCache.keys()]) {
    if (key.startsWith('8k:')) albedoCache.delete(key)
  }
  hiResEpoch++
  hiResListeners.forEach((fn) => fn())
}

function useHiResEpoch() {
  return useSyncExternalStore(
    (cb) => {
      hiResListeners.add(cb)
      return () => hiResListeners.delete(cb)
    },
    () => hiResEpoch,
  )
}

/** One close-up map at a time so optional 8K files do not all sit on the GPU. */
let hiResident: { id: string; tex: THREE.Texture } | null = null

function retainHiRes(bodyId: string, tex: THREE.Texture) {
  if (hiResident && hiResident.id !== bodyId && hiResident.tex !== tex) {
    hiResident.tex.dispose()
    albedoCache.delete(`8k:${hiResident.id}`)
  }
  hiResident = { id: bodyId, tex }
}

/** Loads (once per body and detail) the first albedo URL that decodes. */
function loadAlbedo(bodyId: string, detail: TextureDetail = 'standard'): Promise<THREE.Texture | null> {
  const key = `${detail}:${bodyId}`
  const hit = albedoCache.get(key)
  if (hit) return hit
  const loader = new THREE.TextureLoader()
  const urls = albedoUrls(bodyId, detail)
  const promise = new Promise<THREE.Texture | null>((resolve) => {
    const tryNext = (i: number) => {
      if (i >= urls.length) return resolve(null)
      loader.load(
        urls[i],
        (tex) => {
          applyScEquirectAlignment(tex)
          const width = (tex.image as { width?: number } | undefined)?.width ?? 0
          if (detail === '8k' && width > 4096) {
            tex.anisotropy = 16
            retainHiRes(bodyId, tex)
          }
          resolve(tex)
        },
        undefined,
        () => tryNext(i + 1),
      )
    }
    tryNext(0)
  })
  albedoCache.set(key, promise)
  return promise
}

/** Start fetching the default (small) albedo maps. 8K stays lazy. */
export function preloadBodyTextures() {
  for (const id of KNOWN_ALBEDO) void loadAlbedo(id, 'standard')
}

/** Albedo map (VerseGuide / user-dropped) with flat placeholder; procedural only as fallback. */
export function useBodyTexture(kind: string, bodyId: string, detail: TextureDetail = 'standard'): THREE.Texture {
  const placeholder = useMemo(() => placeholderTexture(kind, bodyId), [kind, bodyId])
  const hiEpoch = useHiResEpoch()
  const [map, setMap] = useState<THREE.Texture>(placeholder)

  useEffect(() => {
    let cancelled = false
    setMap(placeholder)
    // Texture packs may still hold the look from before a rebuild, so painted worlds skip them.
    const albedo = kind === 'lush' || kind === 'white-star' ? Promise.resolve(null) : loadAlbedo(bodyId, detail)
    void albedo.then((tex) => {
      if (cancelled) return
      if (tex) {
        setMap(tex)
        return
      }
      void getBodyTexture(kind, bodyId).then((painted) => {
        if (!cancelled) setMap(painted)
      })
    })
    return () => {
      cancelled = true
    }
  }, [bodyId, kind, placeholder, detail, hiEpoch])

  return map
}
