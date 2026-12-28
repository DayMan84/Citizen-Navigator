import * as THREE from 'three'
import { create } from 'zustand'
import type { BiomeId } from '@/data/biomes'
import { getBody } from '@/data/stanton'
import { isSystemId } from '@/data/systems'
import { MAX_POINTS, readStroke, SurveyRaster, type Brush, type LatLon, type Patch, type Stroke } from '@/nav/survey'
import { useMapTools } from '@/store/mapToolsStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'

export type SurveyTool = 'move' | 'place' | 'measure' | 'biome' | 'height'
export type HeightMode = 'raise' | 'lower' | 'level' | 'restore'
type Strokes = Record<string, Stroke[]>
type State = {
  /** The world that is flattened, or null for the globe. */
  bodyId: string | null
  /** The world large enough in the 3D view to be surveyed. */
  inView: string | null
  tool: SurveyTool
  biome: BiomeId | null
  heightMode: HeightMode
  metres: number
  brushKm: number
  /** Draw the edits on the globe and the flight card. */
  shown: boolean
  strokes: Strokes
  redo: Stroke[]
  /** Goes up whenever the painted layers of a world change. */
  rev: number
}

const KEY = 'sc-nav-survey-v1'
/** Strokes that can be taken back without painting the world again. */
const QUICK_UNDO = 30

const readAll = (list: unknown) => (Array.isArray(list) ? list.flatMap((s) => readStroke(s) ?? []) : [])
function load(): Pick<State, 'strokes' | 'shown'> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return { strokes: Object.fromEntries(Object.entries(v.strokes ?? {}).map(([id, list]) => [id, readAll(list)])), shown: v.shown !== false }
  } catch { return { strokes: {}, shown: true } }
}

export const useSurvey = create<State>(() => ({
  bodyId: null, inView: null, tool: 'move', biome: 'forest', heightMode: 'raise', metres: 500, brushKm: 50, redo: [], rev: 0, ...load(),
}))
const set = useSurvey.setState
const get = useSurvey.getState
const hint = (text: string) => useNavStore.getState().setHint(text)

function save(patch: Partial<Pick<State, 'strokes' | 'shown'>>) {
  const { strokes, shown } = { ...get(), ...patch }
  try { localStorage.setItem(KEY, JSON.stringify({ strokes, shown })) } catch {
    hint('Could not save the survey: storage is full. Export it to a file to keep it.')
    return false
  }
  set(patch)
  return true
}

// ---------------------------------------------------------------- the painted layers

type Layer = { raster: SurveyRaster; paint: THREE.DataTexture; relief: THREE.DataTexture; patches: { id: string; patch: Patch }[] }
const layers = new Map<string, Layer>()

function texture(data: Uint8Array | Uint16Array, r: SurveyRaster, format: THREE.PixelFormat, type: THREE.TextureDataType, mips: boolean) {
  const tex = new THREE.DataTexture(data as BufferSource, r.width, r.height, format, type)
  tex.wrapS = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
  tex.generateMipmaps = mips
  tex.needsUpdate = true
  return tex
}

/** The painted layers of a world. Without strokes there are none, unless `blank` asks for an empty one to paint on. */
export function surveyLayer(bodyId: string, blank = false): Layer | null {
  const hit = layers.get(bodyId)
  if (hit) return hit
  const strokes = get().strokes[bodyId] ?? []
  const radiusKm = getBody(bodyId)?.radiusKm
  if (!radiusKm || (!strokes.length && !blank)) return null
  const raster = new SurveyRaster(radiusKm)
  const patches = strokes.map((s) => ({ id: s.id, patch: raster.apply(s) })).slice(-QUICK_UNDO)
  const layer = {
    raster, patches,
    paint: texture(raster.rgba, raster, THREE.RGBAFormat, THREE.UnsignedByteType, true),
    relief: texture(raster.half, raster, THREE.RedFormat, THREE.HalfFloatType, false),
  }
  layers.set(bodyId, layer)
  return layer
}
function refresh(layer: Layer) {
  layer.paint.needsUpdate = true
  layer.relief.needsUpdate = true
}
function drop(bodyId: string) {
  const layer = layers.get(bodyId)
  layer?.paint.dispose()
  layer?.relief.dispose()
  layers.delete(bodyId)
}

/** The edits to draw on a world, or null when there are none or they are hidden. */
export function useSurveyLayer(bodyId: string | undefined) {
  const shown = useSurvey((s) => s.shown && Boolean(bodyId && s.strokes[bodyId]?.length))
  useSurvey((s) => (shown ? s.rev : 0))
  return shown && bodyId ? surveyLayer(bodyId) : null
}

// ---------------------------------------------------------------- opening and closing

/** Where the 3D camera should look from once the globe is back. */
export const surveyReturn: { look: (LatLon & { bodyId: string }) | null } = { look: null }
/** `over` is set by the 3D map, and tells which point of a world faces the camera. `flat` is the middle of the flat map. */
export const surveyCamera: { over: (bodyId: string) => LatLon; flat: () => LatLon | undefined } = { over: () => ({ lat: 0, lon: 0 }), flat: () => undefined }

export function openSurvey() {
  const id = get().inView
  const body = id ? getBody(id) : undefined
  if (!body?.radiusKm) return
  useMapTools.getState().closeContextMenu()
  useMapTools.getState().stopMeasure()
  const raster = surveyLayer(body.id, true)!.raster
  set({ bodyId: body.id, tool: 'move', redo: [], brushKm: Math.round(Math.max(raster.cellKm * 2, body.radiusKm * 0.05)) })
}
export function closeSurvey(at?: LatLon) {
  const { bodyId, strokes } = get()
  if (!bodyId) return
  surveyReturn.look = at ? { ...at, bodyId } : null
  if (!strokes[bodyId]?.length) drop(bodyId)
  set({ bodyId: null, redo: [], rev: get().rev + 1 })
}
// The flat map belongs to a world of the loaded star system.
useNavStore.subscribe((s, prev) => { if (prev.ready && !s.ready) { closeSurvey(); set({ inView: null }) } })

// ---------------------------------------------------------------- painting

export function brushNow(): Brush | null {
  const { tool, biome, heightMode, metres, brushKm: radiusKm } = get()
  if (tool === 'biome') return { kind: 'biome', biome, radiusKm }
  if (tool !== 'height') return null
  if (heightMode === 'restore') return { kind: 'height', op: 'level', metres: 0, radiusKm }
  if (heightMode === 'level') return { kind: 'height', op: 'level', metres, radiusKm }
  return { kind: 'height', op: 'raise', metres: heightMode === 'raise' ? Math.abs(metres) : -Math.abs(metres), radiusKm }
}

let live: { bodyId: string; brush: Brush; path: number[] } | null = null
const round = (v: number) => Math.round(v * 1e4) / 1e4

export function startStroke(at: LatLon) {
  const brush = brushNow(), { bodyId } = get()
  const layer = bodyId && surveyLayer(bodyId, true)
  if (!brush || !layer) return false
  live = { bodyId, brush, path: [] }
  layer.raster.begin(brush)
  moveStroke(at)
  return true
}
export function moveStroke(at: LatLon) {
  const layer = live && layers.get(live.bodyId)
  if (!live || !layer) return
  const p = { lat: round(at.lat), lon: round(at.lon) }
  const n = live.path.length
  // Steps much smaller than the brush would only fill the storage.
  if (n) {
    const [lat, lon] = live.path.slice(-2)
    const km = Math.hypot(p.lat - lat, (p.lon - lon) * Math.cos((lat * Math.PI) / 180)) * (Math.PI / 180) * layer.raster.radiusKm
    if (km < live.brush.radiusKm / 8 || n >= MAX_POINTS * 2) return
  }
  live.path.push(p.lat, p.lon)
  layer.raster.extend(p)
  refresh(layer)
}
export function endStroke() {
  const layer = live && layers.get(live.bodyId)
  if (!live || !layer) return
  const { bodyId, brush, path } = live
  live = null
  const patch = layer.raster.end()
  const stroke = { ...brush, id: crypto.randomUUID(), at: Date.now(), path } as Stroke
  if (!save({ strokes: { ...get().strokes, [bodyId]: [...(get().strokes[bodyId] ?? []), stroke] } })) {
    layer.raster.revert(patch)
    refresh(layer)
    return
  }
  layer.patches.push({ id: stroke.id, patch })
  if (layer.patches.length > QUICK_UNDO) layer.patches.shift()
  set({ redo: [], rev: get().rev + 1 })
}

export function undoStroke() {
  const { bodyId, strokes, redo } = get()
  const list = bodyId ? strokes[bodyId] ?? [] : []
  const last = list[list.length - 1]
  if (!bodyId || !last || live || !save({ strokes: { ...strokes, [bodyId]: list.slice(0, -1) } })) return
  const layer = layers.get(bodyId)
  const quick = layer?.patches.pop()
  if (layer && quick?.id === last.id) {
    layer.raster.revert(quick.patch)
    refresh(layer)
  } else {
    drop(bodyId)
    surveyLayer(bodyId, true)
  }
  set({ redo: [...redo, last], rev: get().rev + 1 })
}
export function redoStroke() {
  const { bodyId, strokes, redo } = get()
  const next = redo[redo.length - 1]
  const layer = bodyId && layers.get(bodyId)
  if (!layer || !next || live || !save({ strokes: { ...strokes, [bodyId]: [...(strokes[bodyId] ?? []), next] } })) return
  layer.patches.push({ id: next.id, patch: layer.raster.apply(next) })
  if (layer.patches.length > QUICK_UNDO) layer.patches.shift()
  refresh(layer)
  set({ redo: redo.slice(0, -1), rev: get().rev + 1 })
}
export function clearStrokes() {
  const { bodyId, strokes } = get()
  if (!bodyId || !save({ strokes: { ...strokes, [bodyId]: [] } })) return
  drop(bodyId)
  surveyLayer(bodyId, true)
  set({ redo: [], rev: get().rev + 1 })
}
export const setShown = (shown: boolean) => { save({ shown }) }

// ---------------------------------------------------------------- files

/** The edits of the open world as a file that another copy of the app can read. */
export function exportSurvey() {
  const { bodyId, strokes } = get()
  const body = bodyId ? getBody(bodyId) : undefined
  if (!body) return
  const data = { kind: 'citizen-navigator-survey', version: 1, system: useSystemStore.getState().systemId, body: body.id, radiusKm: body.radiusKm, strokes: strokes[body.id] ?? [] }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
  a.download = `survey-${body.id}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

/** Adds the edits in a file to the open world. Ones that are already there are left alone. Gives back what to tell the player. */
export function importSurvey(text: string): string {
  const { bodyId, strokes } = get()
  let v: { kind?: string; version?: number; system?: string; body?: string; strokes?: unknown }
  try { v = JSON.parse(text) } catch { return 'This is not a survey file.' }
  if (v?.kind !== 'citizen-navigator-survey' || v.version !== 1 || !isSystemId(v.system) || !bodyId) return 'This is not a survey file.'
  if (v.body !== bodyId || v.system !== useSystemStore.getState().systemId) return `This survey is of another world${typeof v.body === 'string' ? ` (${v.body.slice(0, 40)})` : ''}.`
  const own = strokes[bodyId] ?? [], known = new Set(own.map((s) => s.id))
  const fresh = readAll(v.strokes).filter((s) => !known.has(s.id) && known.add(s.id))
  if (!fresh.length) return 'Nothing new in this file.'
  if (!save({ strokes: { ...strokes, [bodyId]: [...own, ...fresh] } })) return 'There is no room to save it.'
  drop(bodyId)
  surveyLayer(bodyId, true)
  set({ redo: [], rev: get().rev + 1 })
  return `Added ${fresh.length} brush stroke${fresh.length === 1 ? '' : 's'}.`
}
