import * as THREE from 'three'
import type { MapPlace } from '@/data/types'

export type PoiIconType =
  | 'city'
  | 'station'
  | 'outpost'
  | 'mining'
  | 'wreck'
  | 'race'
  | 'comm'
  | 'shelter'
  | 'data'
  | 'lagrange'
  | 'jump'
  | 'qt'
  | 'cave'
  | 'facility'
  | 'generic'

/** starmap.space POI Type → icon family. */
const TYPE_ICON: Record<string, PoiIconType> = {
  'landing zone': 'city',
  spaceport: 'city',
  'orbital station': 'station',
  reststop: 'station',
  asteroidbase: 'mining',
  'comm array': 'comm',
  outpost: 'outpost',
  'distribution center': 'outpost',
  'derelict settlement': 'wreck',
  'derelict outpost': 'wreck',
  'abandoned outpost': 'wreck',
  wreck: 'wreck',
  scrapyard: 'wreck',
  cave: 'cave',
  'underground facility': 'facility',
  'onyx facility': 'facility',
  'planetary alignment facility': 'facility',
  'orbital laser platform': 'facility',
  'ground activation platform': 'facility',
  prison: 'facility',
  'security outpost': 'shelter',
  'forward operating base': 'shelter',
  druglab: 'shelter',
  settlement: 'outpost',
  farm: 'outpost',
  campsite: 'outpost',
  'construction site': 'outpost',
  'logistics hub': 'outpost',
  'mining outpost': 'mining',
  'research station': 'data',
  'survey site': 'data',
  fort: 'shelter',
  'supply cache': 'shelter',
  racetrack: 'race',
  'racetrack (community)': 'race',
}

const _classCache = new WeakMap<MapPlace, PoiIconType>()

export function classifyPoi(place: MapPlace): PoiIconType {
  const hit = _classCache.get(place)
  if (hit) return hit
  const out = classifyPoiUncached(place)
  _classCache.set(place, out)
  return out
}

function classifyPoiUncached(place: MapPlace): PoiIconType {
  const n = `${place.name} ${(place.tags ?? []).join(' ')}`.toLowerCase()
  if (/grim\s*hex|olisar|everus|baijini|tressler|seraphim/.test(n)) return 'station'
  if (/lorville|area\s*18|new babbage|orison/.test(n)) return 'city'
  const byType = place.poiType ? TYPE_ICON[place.poiType.toLowerCase()] : undefined
  if (byType) return byType
  if (place.kind === 'jumppoint') return 'jump'
  if (place.kind === 'lagrange' || /\bl-[1-5]\b|lagrange/.test(n)) return 'lagrange'
  if (/lorville|area\s*18|new babbage|orison|levski|city/.test(n)) return 'city'
  if (/port |harbor|olisar|tressler|baijini|everus|station|grim\s*hex/.test(n)) return 'station'
  if (/wreck|derelict|graveyard|junkpile|abandoned/.test(n)) return 'wreck'
  if (/racetrack|race\b|circuit/.test(n)) return 'race'
  if (/mine|mining|shubin|hdms|harvest/.test(n)) return 'mining'
  if (/comm array|comm-/.test(n)) return 'comm'
  if (/shelter|stash|bunker|cave|outpost|securitycenter|security center/.test(n)) return 'shelter'
  if (/datacenter|data center|rayari|research/.test(n)) return 'data'
  if (place.qtMarker || place.kind === 'qt') return 'qt'
  return 'generic'
}

/** Ice white like the in-game map. Hover and selection add a ring around the symbol. */
const SYMBOL_COLOR = '#e4f3ff'

/** Sites in space sit in a broken circle. Sites on the ground sit in corner brackets. */
export type SymbolFrame = 'orbit' | 'ground'

function drawFrame(ctx: CanvasRenderingContext2D, frame: SymbolFrame) {
  ctx.lineWidth = 8
  ctx.lineCap = 'butt'
  if (frame === 'orbit') {
    for (let i = 0; i < 4; i++) {
      const mid = (i * Math.PI) / 2 + Math.PI / 4
      ctx.beginPath()
      ctx.arc(64, 64, 53, mid - 0.58, mid + 0.58)
      ctx.stroke()
    }
    return
  }
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    ctx.beginPath()
    ctx.moveTo(64 + sx * 50, 64 + sy * 26)
    ctx.lineTo(64 + sx * 50, 64 + sy * 50)
    ctx.lineTo(64 + sx * 26, 64 + sy * 50)
    ctx.stroke()
  }
}

/** Glyphs stay within the middle 60 units and use heavy shapes: they are read at about 18 px. */
function drawGlyph(ctx: CanvasRenderingContext2D, type: PoiIconType) {
  const path = (points: [number, number][], close = false) => {
    ctx.beginPath()
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    if (close) ctx.closePath()
  }
  const dot = (x: number, y: number, r: number) => {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.lineWidth = 9
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  switch (type) {
    case 'city':
      ctx.fillRect(37, 60, 15, 30)
      ctx.fillRect(56, 38, 16, 52)
      ctx.fillRect(76, 52, 15, 38)
      break
    case 'station':
      ctx.beginPath()
      ctx.arc(64, 64, 22, 0, Math.PI * 2)
      ctx.stroke()
      dot(64, 64, 8)
      break
    case 'comm':
      ctx.fillRect(59, 36, 10, 56)
      ctx.fillRect(34, 46, 19, 28)
      ctx.fillRect(75, 46, 19, 28)
      break
    case 'jump':
      path([[40, 42], [60, 64], [40, 86]])
      ctx.stroke()
      path([[66, 42], [86, 64], [66, 86]])
      ctx.stroke()
      break
    case 'lagrange':
      path([[64, 38], [90, 64], [64, 90], [38, 64]], true)
      ctx.stroke()
      break
    case 'outpost':
      path([[36, 64], [64, 38], [92, 64], [84, 64], [84, 90], [44, 90], [44, 64]], true)
      ctx.fill()
      break
    case 'shelter':
      ctx.beginPath()
      ctx.arc(64, 80, 28, Math.PI, 0)
      ctx.closePath()
      ctx.fill()
      break
    case 'mining':
      path([[64, 36], [90, 54], [80, 90], [48, 90], [38, 54]], true)
      ctx.fill()
      break
    case 'facility':
      path([[64, 36], [89, 50], [89, 78], [64, 92], [39, 78], [39, 50]], true)
      ctx.stroke()
      dot(64, 64, 8)
      break
    case 'wreck':
      path([[42, 42], [86, 86]])
      ctx.stroke()
      path([[86, 42], [42, 86]])
      ctx.stroke()
      break
    case 'race':
      path([[44, 38], [44, 92]])
      ctx.stroke()
      path([[48, 38], [92, 52], [48, 68]], true)
      ctx.fill()
      break
    case 'cave':
      ctx.lineWidth = 11
      ctx.beginPath()
      ctx.moveTo(42, 90)
      ctx.lineTo(42, 66)
      ctx.arc(64, 64, 22, Math.PI, 0)
      ctx.lineTo(86, 90)
      ctx.stroke()
      break
    case 'data':
      for (const y of [44, 64, 84]) ctx.fillRect(40, y - 6, 48, 12)
      break
    case 'qt':
      path([[42, 82], [64, 46], [86, 82]])
      ctx.stroke()
      break
    default:
      dot(64, 64, 14)
  }
}

function symbolCanvas(type: PoiIconType, frame: SymbolFrame) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  // A dark halo keeps white symbols readable over bright planets and clouds.
  ctx.shadowColor = 'rgba(0, 6, 14, 0.95)'
  ctx.shadowBlur = 9
  ctx.fillStyle = 'rgba(3, 12, 24, 0.62)'
  ctx.beginPath()
  if (frame === 'orbit') ctx.arc(64, 64, 50, 0, Math.PI * 2)
  else ctx.rect(17, 17, 94, 94)
  ctx.fill()
  ctx.strokeStyle = ctx.fillStyle = SYMBOL_COLOR
  drawFrame(ctx, frame)
  drawGlyph(ctx, type)
  return canvas
}

const symbolCache = new Map<string, THREE.CanvasTexture>()

export function getSymbolTexture(type: PoiIconType, frame: SymbolFrame): THREE.CanvasTexture {
  const key = `${type}:${frame}`
  const hit = symbolCache.get(key)
  if (hit) return hit
  const tex = new THREE.CanvasTexture(symbolCanvas(type, frame))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  symbolCache.set(key, tex)
  return tex
}

const urlCache = new Map<string, string>()

/** The same symbol as an image, for the filter list. */
export function symbolUrl(type: PoiIconType, frame: SymbolFrame): string {
  const key = `${type}:${frame}`
  let url = urlCache.get(key)
  if (!url) {
    url = symbolCanvas(type, frame).toDataURL()
    urlCache.set(key, url)
  }
  return url
}
