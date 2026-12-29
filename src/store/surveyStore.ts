import * as THREE from 'three'
import { create } from 'zustand'
import type { BiomeId } from '@/data/biomes'
import { groundOf } from '@/data/worldGround'
import { getBody } from '@/data/stanton'
import { isSystemId } from '@/data/systems'
import { OBJECT_KINDS, OBJECTS, scatters, type ObjectKind } from '@/data/surveyObjects'
import { PLAIN_ROUGH, sculptPoints, angleBetween, apart, groundKm, strokeWay, greatCircle, terrainBrush, type HeightMode, MAX_POINTS, MAX_SIZE, MIN_PATCH_KM, MIN_SIZE, readObject, readStroke, surveyAt, SurveyRaster, type Brush, type LatLon, compact, type KeptPatch, type Patch, type Stroke, type SurveyObject, type Vary } from '@/nav/survey'
import { isLiquid, settleOf } from '@/map/groundMaterials'
import { canPaintAside, paintAside, trimPatches, type RasterDone } from '@/nav/surveyAside'
import { workOf } from '@/nav/surveyPack'
import { useMapTools } from '@/store/mapToolsStore'
import { useNavStore } from '@/store/navStore'
import { readSurveys, writeSurvey, type Change } from '@/store/surveyDb'
import { useSystemStore } from '@/store/systemStore'

export type SheetName = 'height' | 'biome' | 'object'
type Display = { visible: boolean; locked: boolean; opacity: number }
const defaults = () => ({ visible: true, locked: false, opacity: 1 })
export const weight = (layer: Display) => layer.visible ? layer.opacity : 0
export function editable(key: SheetName) {
  const layer = get().controls[key]
  return !layer.locked && weight(layer) > 0
}
export function changeLayer(key: SheetName, patch: Partial<Display>) {
  endStroke()
  const { controls, rev } = get()
  set({ controls: { ...controls, [key]: { ...controls[key], ...patch } }, rev: rev + 1 })
}

export type SurveyTool = 'move' | 'place' | 'measure' | 'photo' | 'trace' | 'biome' | 'height' | 'object'
export type { HeightMode } from '@/nav/survey'
type Strokes = Record<string, Stroke[]>
/** One step that can be taken back. */
type Step = { stroke: Stroke; batch?: Stroke[] } | { before: SurveyObject[]; after: SurveyObject[] }
type Shared = { strokes: Stroke[]; objects: SurveyObject[]; /** Some of it needs a newer version of the app. */ newer?: boolean; /** All of its strokes, painted. */ raster: SurveyRaster }
type State = {
  /** The world that is flattened, or null for the globe. */
  bodyId: string | null
  /** The world large enough in the 3D view to be surveyed. */
  inView: string | null
  tool: SurveyTool
  biome: BiomeId | null
  heightMode: HeightMode
  metres: number
  levelM: number
  terrainView: 'relief' | 'contours' | 'height'
  brushKm: number
  /** Share of the brush that fades into what is around it, for each brush. */
  biomeBlend: number
  /** How much of the blend goes to a rough edge. The rest is a fade. */
  edgeRough: number
  /** New paint follows terrain that is there already. */
  followLand: boolean
  /** How much the colour of new paint varies in hue and light, from 0 to 1, and how wide its patches are as a share of the brush. */
  varyHue: number
  varyLight: number
  varySize: number
  heightBlend: number
  /** How deep the gullies of new landforms are, from 0 to 1. */
  rough: number
  /** The hollow of an escarpment is on the left of the way it is drawn. */
  hollowLeft: boolean
  levelBlend: number
  objectKind: ObjectKind
  /** What a new object of each kind is like: metres, and degrees clockwise from north. */
  sizes: Record<ObjectKind, { long: number; wide: number; turn: number }>
  /** The object being changed. */
  chosen: string | null
  /** Draw the edits on the globe and the flight card. */
  shown: boolean
  /** Shade fine roughness that the app makes up. The map's own relief and the heights that were set show without it. */
  bumps: boolean
  strokes: Strokes
  objects: Record<string, SurveyObject[]>
  /** The approved maps of other players, drawn under this player's own edits. */
  shared: Record<string, Shared>
  /** What was done since this world was opened, and what was taken back. */
  past: Step[]
  redo: Step[]
  /** Goes up whenever the painted layers of a world change. */
  controls: Record<SheetName, Display>
  rev: number
  /** How much of this player's own painting is drawn, from 0 to 1, for worlds where that takes long. */
  drawing: Record<string, number>
}

const KEY = 'sc-nav-survey-v1'
/** Strokes that can be taken back without painting the world again. One pull of the smoothing brush can hold hundreds. */
const QUICK_UNDO = 500
/** More work than this is done aside. It is up to about half a second. See workOf. */
const QUICK_WORK = 2_000_000

const readAll = (list: unknown) => (Array.isArray(list) ? list.flatMap((s) => readStroke(s) ?? []) : [])
const readOld = (): { shown?: boolean; bumps?: boolean; strokes?: Record<string, unknown> } => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {} } catch { return {} } }
const old = readOld()

export const useSurvey = create<State>(() => ({
  controls: { height: defaults(), biome: defaults(), object: defaults() },
  bodyId: null, inView: null, tool: 'move', biome: 'forest', heightMode: 'raise', metres: 500, levelM: 0, terrainView: 'relief', brushKm: 50, biomeBlend: 0.4, edgeRough: PLAIN_ROUGH, followLand: true, varyHue: 0, varyLight: 0, varySize: 0.4, heightBlend: 1, rough: 0.35, hollowLeft: false, levelBlend: 0.65,
  objectKind: 'building',
  sizes: Object.fromEntries(OBJECT_KINDS.map((k) => [k, { long: OBJECTS[k].long, wide: OBJECTS[k].wide, turn: 0 }])) as State['sizes'], chosen: null, past: [], redo: [], rev: 0, drawing: {}, shown: old.shown !== false, bumps: old.bumps === true, strokes: {}, objects: {}, shared: {},
}))
const set = useSurvey.setState
const get = useSurvey.getState
const hint = (text: string) => useNavStore.getState().setHint(text)
const NOT_SAVED = 'Could not save the survey. Export it to a file to keep it.'
const save = (change: Change) => { writeSurvey(change).catch(() => hint(NOT_SAVED)) }

/** Surveys come from the database a moment after the start. Drawing waits for it, or it would lose what was there. */
let ready = false
async function load() {
  // The first version kept strokes in localStorage. They are only removed there once the database has them.
  const moved = Object.entries(old.strokes ?? {}).flatMap(([body, list]) => readAll(list).map((stroke) => ({ id: stroke.id, body, stroke })))
  if (moved.length) await writeSurvey({ put: moved })
  if (old.strokes) localStorage.setItem(KEY, JSON.stringify({ shown: get().shown, bumps: get().bumps }))
  const strokes: Strokes = {}, objects: State['objects'] = {}
  for (const row of await readSurveys()) {
    const stroke = row.stroke && readStroke(row.stroke), object = row.object && readObject(row.object)
    if (stroke) (strokes[row.body] ??= []).push(stroke)
    if (object) (objects[row.body] ??= []).push(object)
  }
  for (const id of [...layers.keys()]) drop(id)
  ready = true
  set({ strokes, objects, rev: get().rev + 1 })
}

// ---------------------------------------------------------------- the painted layers

type Layer = { body: string; raster: SurveyRaster; paint: THREE.DataTexture; kinds: THREE.DataTexture; shift: THREE.DataTexture; relief: THREE.DataTexture; patches: KeptPatch[] }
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
  const base = get().shared[bodyId], { strokes, objects } = drawnOn(bodyId)
  const radiusKm = getBody(bodyId)?.radiusKm
  if (!radiusKm || (!strokes.length && !objects.length && !blank)) return null
  const raster = base ? base.raster.copy() : new SurveyRaster(radiusKm, undefined, undefined, bodyId)
  const from = base?.strokes.length ?? 0, aside = heavy(strokes, radiusKm, from)
  const layer: Layer = {
    body: bodyId, raster, patches: [],
    paint: texture(raster.rgba, raster, THREE.RGBAFormat, THREE.UnsignedByteType, true),
    shift: texture(raster.shift, raster, THREE.RGBAFormat, THREE.UnsignedByteType, true),
    kinds: texture(raster.kinds, raster, THREE.RedFormat, THREE.UnsignedByteType, false),
    relief: texture(raster.half, raster, THREE.RGFormat, THREE.HalfFloatType, false),
  }
  layers.set(bodyId, layer)
  // The sharp view of nearby ground does not need these layers, so the painting can be seen and added to in the meantime.
  if (aside) drawAside(bodyId)
  else for (let i = from; i < strokes.length; i++) paintOn(layer, strokes[i], i >= strokes.length - QUICK_UNDO)
  return layer
}
function paintOn(layer: Layer, stroke: Stroke, undo = true) {
  const patch = layer.raster.apply(stroke)
  if (undo) keepPatch(layer, stroke.id, patch)
}

let noAside = false
/** Whether painting these would hold up the app, and can be done aside. */
function heavy(strokes: Stroke[], radiusKm: number, from = 0) {
  if (noAside || !canPaintAside()) return false
  for (let i = from, work = 0; i < strokes.length; i++) if ((work += workOf([strokes[i]], radiusKm)) > QUICK_WORK) return true
  return false
}
/** `strokes` are the ones that will be painted once it is done. `made` waits for the brush to be lifted. */
type Aside = { strokes: Stroke[]; stop: () => void; made?: RasterDone }
const asides = new Map<string, Aside>()
/** Paints a world anew in a worker, or goes on from cells that hold its first `count` strokes. The layer stays as it is until then. */
function drawAside(bodyId: string, start?: RasterDone & { count: number }) {
  stopAside(bodyId)
  const radiusKm = getBody(bodyId)?.radiusKm
  if (!radiusKm) return
  const { strokes } = drawnOn(bodyId), base = get().shared[bodyId], count = start?.count ?? base?.strokes.length ?? 0
  const mine: Aside = { strokes, stop: () => {} }
  asides.set(bodyId, mine)
  const failed = (err: unknown) => {
    if (asides.get(bodyId) !== mine) return
    console.warn('Drawing the survey in the page', err)
    noAside = true
    drop(bodyId)
    surveyLayer(bodyId, true)
    set({ rev: get().rev + 1 })
  }
  try {
    const job = paintAside({ strokes: strokes.slice(count), radiusKm, body: bodyId, from: start?.cells ?? base?.raster.cells, undo: QUICK_UNDO }, (done) => {
      if (asides.get(bodyId) === mine) set({ drawing: { ...get().drawing, [bodyId]: done } })
    })
    mine.stop = job.stop
    job.done.then((made) => {
      if (!made || asides.get(bodyId) !== mine) return
      mine.made = { cells: made.cells, patches: [...(start?.patches ?? []), ...made.patches] }
      settle(bodyId)
    }).catch(failed)
  } catch (err) { failed(err) }
}
function stopAside(bodyId: string) {
  asides.get(bodyId)?.stop()
  asides.delete(bodyId)
  if (!(bodyId in get().drawing)) return
  const drawing = { ...get().drawing }
  delete drawing[bodyId]
  set({ drawing })
}
/** Shows what was painted aside, with what was added since. Not while the brush is down, as it is painting on the old layer. */
function settle(bodyId: string) {
  const aside = asides.get(bodyId), layer = layers.get(bodyId)
  if (!aside?.made || !layer || live?.bodyId === bodyId) return
  const { strokes } = drawnOn(bodyId), { made } = aside, count = aside.strokes.length
  if (aside.strokes.some((s, i) => s !== strokes[i])) return drawAside(bodyId)
  if (heavy(strokes, layer.raster.radiusKm, count)) return drawAside(bodyId, { ...made, count })
  stopAside(bodyId)
  layer.raster.take(made.cells)
  layer.patches = made.patches
  trimPatches(layer.patches, QUICK_UNDO)
  for (const s of strokes.slice(count)) paintOn(layer, s)
  refresh(layer, 'height')
  refresh(layer, 'biome')
  set({ rev: get().rev + 1 })
}
/** Paints a world again after its strokes were changed. The old picture stays up when that takes long. */
function redraw(bodyId: string, blank: boolean) {
  const layer = layers.get(bodyId), radiusKm = getBody(bodyId)?.radiusKm
  if (layer && radiusKm && heavy(drawnOn(bodyId).strokes, radiusKm, get().shared[bodyId]?.strokes.length)) {
    layer.patches = []
    return drawAside(bodyId)
  }
  drop(bodyId)
  if (blank) surveyLayer(bodyId, true)
}
function refresh(layer: Layer, kind: Brush['kind']) {
  if (kind === 'height') layer.relief.needsUpdate = true
  else {
    layer.paint.needsUpdate = true
    layer.shift.needsUpdate = true
    layer.kinds.needsUpdate = true
  }
}
function drop(bodyId: string) {
  stopAside(bodyId)
  const layer = layers.get(bodyId)
  layer?.paint.dispose()
  layer?.shift.dispose()
  layer?.kinds.dispose()
  layer?.relief.dispose()
  layers.delete(bodyId)
}

/** The edits to draw on a world, or null when there are none or they are hidden. */
export function useSurveyLayer(bodyId: string | undefined) {
  const shown = useSurvey((s) => s.shown && Boolean(bodyId && (s.strokes[bodyId]?.length || s.objects[bodyId]?.length || s.shared[bodyId])))
  useSurvey((s) => (shown ? s.rev : 0))
  return shown && bodyId ? surveyLayer(bodyId) : null
}

const NONE: never[] = []
type Drawn = { strokes: Stroke[]; objects: SurveyObject[] }
const mixes = new Map<string, Drawn & { from: [unknown, unknown, unknown] }>()
/** The shared map with this player's edits on top. The same arrays come back for as long as nothing changes. */
function drawnOn(bodyId: string): Drawn {
  const { strokes, objects, shared } = get()
  const own = strokes[bodyId] ?? NONE, things = objects[bodyId] ?? NONE, base = shared[bodyId]
  if (!base) return { strokes: own, objects: things }
  const hit = mixes.get(bodyId)
  if (hit && hit.from[0] === own && hit.from[1] === things && hit.from[2] === base) return hit
  // Edits of this player that were approved are in both. Raising the ground twice would show.
  const known = new Set(base.strokes.map((s) => s.id)), mine = new Set(things.map((o) => o.id))
  const mix = {
    from: [own, things, base] as [unknown, unknown, unknown],
    strokes: hit && hit.from[0] === own && hit.from[2] === base ? hit.strokes : [...base.strokes, ...own.filter((s) => !known.has(s.id))],
    objects: [...base.objects.filter((o) => !mine.has(o.id)), ...things],
  }
  mixes.set(bodyId, mix)
  return mix
}
/** Puts a shared map under the edits of a world, or takes it away. */
export function setShared(bodyId: string, map: Shared | null) {
  const { shared, bodyId: open, rev } = get()
  if (!map && !shared[bodyId]) return
  // The brush in hand is painting on what would be replaced.
  if (live?.bodyId === bodyId) endStroke()
  const next = { ...shared }
  if (map) next[bodyId] = map
  else { delete next[bodyId]; mixes.delete(bodyId) }
  set({ shared: next, rev: rev + 1 })
  redraw(bodyId, open === bodyId)
}
/** Everything on a world, for drawing it sharply. */
export function surveyNow(bodyId: string) {
  const radiusKm = getBody(bodyId)?.radiusKm
  if (!radiusKm) return null
  const mine = live?.bodyId === bodyId ? live : null
  return {
    bodyId, radiusKm, controls: get().controls, ...drawnOn(bodyId), base: get().shared[bodyId],
    ...(mine?.trail ? { strokes: mine.trail.preview } : {}),
    live: mine?.path.length ? { ...mine.brush, id: 'live', at: 0, path: mine.path, ...(mine.land ? { land: mine.land } : {}) } as Stroke : null, liveRev,
  }
}

// ---------------------------------------------------------------- opening and closing

/** Where the 3D camera should look from once the globe is back. */
export const surveyReturn: { look: (LatLon & { bodyId: string }) | null } = { look: null }
/** `over` is set by the 3D map, and tells which point of a world faces the camera. `flat` is the middle of the flat map, and `go` moves it. */
export const surveyCamera: { over: (bodyId: string) => LatLon; flat: () => LatLon | undefined; go: (p: LatLon, kmAcross?: number) => void } = { over: () => ({ lat: 0, lon: 0 }), flat: () => undefined, go: () => {} }

export function openSurvey() {
  const id = get().inView
  const body = id ? getBody(id) : undefined
  if (!body?.radiusKm || !ready) return
  useMapTools.getState().closeContextMenu()
  useMapTools.getState().stopMeasure()
  const raster = surveyLayer(body.id, true)!.raster, { biomes } = groundOf(body.id), { biome } = get()
  set({ bodyId: body.id, biome: biome && biomes.length && !biomes.includes(biome) ? biomes[0] : biome, tool: 'move', past: [], redo: [], chosen: null, brushKm: Math.round(Math.max(raster.cellKm * 2, body.radiusKm * 0.05)) })
}
export function closeSurvey(at?: LatLon) {
  const { bodyId, strokes, objects } = get()
  if (!bodyId) return
  endStroke()
  surveyReturn.look = at ? { ...at, bodyId } : null
  if (!strokes[bodyId]?.length && !objects[bodyId]?.length && !get().shared[bodyId]) drop(bodyId)
  set({ bodyId: null, past: [], redo: [], chosen: null, rev: get().rev + 1 })
}
// The flat map belongs to a world of the loaded star system.
useNavStore.subscribe((s, prev) => { if (prev.ready && !s.ready) { closeSurvey(); set({ inView: null }) } })

// ---------------------------------------------------------------- painting

/** How the colour of new paint varies, or nothing while both sliders are at zero. */
export function varyNow(): Vary | undefined {
  const { varyHue: hue, varyLight: light, varySize, brushKm } = get()
  return hue || light ? { hue, light, sizeKm: Math.min(20_000, Math.max(MIN_PATCH_KM, Number((varySize * brushKm).toPrecision(3)))) } : undefined
}
export function brushNow(at?: LatLon): Brush | null {
  const { tool, biome, heightMode, metres, levelM, brushKm: radiusKm, biomeBlend, edgeRough, heightBlend, levelBlend } = get()
  if (tool === 'biome') {
    const vary = biome ? varyNow() : undefined
    return { kind: 'biome', biome, radiusKm, blend: biomeBlend, ...(edgeRough === PLAIN_ROUGH || isLiquid(biome) ? {} : { rough: edgeRough }), ...(vary ? { vary } : {}) }
  }
  if (tool !== 'height') return null
  const blend = heightMode === 'level' || heightMode === 'flatten' || heightMode === 'restore' ? levelBlend : heightBlend
  const id = get().bodyId
  const worldKm = id && getBody(id)?.radiusKm
  return terrainBrush(heightMode, metres, levelM, radiusKm, blend, at && id && worldKm ? { at, worldKm, strokes: drawnOn(id).strokes } : undefined, get().rough, get().hollowLeft)
}

// Smooth and erode need a fresh target at each dab. Keep them as ordinary strokes
// for replay and sharing, but commit the whole gesture as one history entry.
type Trail = {
  mode: 'smooth' | 'erode'; step: number; last: LatLon; batch: Stroke[]; preview: Stroke[]
}
let live: { bodyId: string; brush: Brush; path: number[]; endpoint?: LatLon; trail?: Trail; /** The terrain that paint has to follow, and its height at each point. */ terrain?: Stroke[]; land?: number[] } | null = null
let liveRev = 0
/** A millionth of a degree is less than two centimetres on a world with a radius of 1,000 km. */
const round = (v: number) => Math.round(v * 1e6) / 1e6

export function startStroke(at: LatLon) {
  const brush = brushNow(at), { bodyId } = get()
  const layer = bodyId && surveyLayer(bodyId, true)
  if (!brush || !layer || !editable(brush.kind)) return false
  const { heightMode, metres } = get()
  live = { bodyId, brush, path: [] }
  if (brush.kind === 'height' && (heightMode === 'smooth' || heightMode === 'erode')) {
    const trail: Trail = { mode: heightMode, step: metres, last: at, batch: [], preview: drawnOn(bodyId).strokes }
    live.trail = trail
    dab(layer, trail, at, brush)
    if (trail.batch.length) refresh(layer, brush.kind)
  } else {
    const terrain = brush.kind === 'biome' && get().followLand && settleOf(brush.biome).way ? drawnOn(bodyId).strokes.filter((s) => s.kind === 'height') : []
    if (terrain.length) Object.assign(live, { terrain, land: [] })
    layer.raster.begin(brush)
    moveStroke(at)
  }
  return true
}

function dab(layer: Layer, trail: Trail, at: LatLon, brush: Brush) {
  trail.last = at
  // Flat ground may lead to a peak later in the same drag.
  if (brush.kind !== 'height' || (brush.op === 'raise' && !brush.metres && !brush.wear)) return
  const stroke: Stroke = { ...brush, id: crypto.randomUUID(), at: Date.now(), path: [round(at.lat), round(at.lon)] }
  keepPatch(layer, stroke.id, layer.raster.apply(stroke))
  trail.batch.push(stroke)
  trail.preview = [...trail.preview, stroke]
  liveRev++
}

export function moveStroke(at: LatLon, finishing = false) {
  const layer = live && layers.get(live.bodyId)
  if (!live || !layer) return
  const p = { lat: round(at.lat), lon: round(at.lon) }
  const { trail, brush } = live
  if (trail) {
    const worldKm = layer.raster.radiusKm
    const distance = angleBetween(trail.last, p)
    const spacing = brush.radiusKm * 0.35 / worldKm
    if (distance < spacing * (finishing ? 0.4 : 1)) return
    // Fill fast pointer jumps along the shortest arc, even across the longitude seam.
    const count = Math.max(1, Math.floor(distance / spacing))
    const step = distance / count
    const before = trail.batch.length
    for (const point of greatCircle(trail.last, p, step * (1 + 1e-10)).slice(1)) {
      if (trail.batch.length >= MAX_POINTS) break
      // Cull once per dab before the 25 neighbourhood probes.
      const centre = groundKm(point, 1)
      const nearby = trail.preview.filter(s => {
        if (s.kind !== 'height') return false
        const { middle, reach } = strokeWay(s.path)
        return apart(centre, middle) <= reach + (s.radiusKm + brush.radiusKm) / worldKm
      })
      const next = terrainBrush(trail.mode, trail.step, 0, brush.radiusKm, brush.blend ?? 1,
        { at: point, strokes: nearby, worldKm })
      dab(layer, trail, point, next)
    }
    if (trail.batch.length !== before) refresh(layer, 'height')
    return
  }
  const n = live.path.length
  if (n && brush.kind === 'height' && (brush.flow || brush.form)) {
    const [lat, lon] = live.path.slice(-2)
    live.endpoint = finishing ? undefined : p
    const spacing = brush.radiusKm * 0.18 / layer.raster.radiusKm
    const points = sculptPoints({ lat, lon }, p, spacing, MAX_POINTS - n / 2, finishing)
    if (!points.length) return
    for (const point of points) {
      const dab = { lat: round(point.lat), lon: round(point.lon) }
      live.path.push(dab.lat, dab.lon)
      layer.raster.extend(dab)
    }
    liveRev++
    refresh(layer, brush.kind)
    return
  }
  // Steps much smaller than the brush would only fill the storage.
  if (n) {
    const [lat, lon] = live.path.slice(-2)
    const km = Math.hypot(p.lat - lat, (p.lon - lon) * Math.cos((lat * Math.PI) / 180)) * (Math.PI / 180) * layer.raster.radiusKm
    if (km < live.brush.radiusKm / 8 || n >= MAX_POINTS * 2) return
  }
  live.path.push(p.lat, p.lon)
  const land = live.terrain && Math.round(surveyAt(live.terrain, p, layer.raster.radiusKm).metres)
  if (land !== undefined) live.land!.push(land)
  liveRev++
  layer.raster.extend(p, land)
  refresh(layer, live.brush.kind)
}
export function endStroke() {
  if (live?.endpoint) moveStroke(live.endpoint, true)
  const layer = live && layers.get(live.bodyId)
  if (!live || !layer) return
  const { bodyId, brush, path, trail, land } = live
  live = null
  liveRev++
  if (trail) {
    if (trail.batch.length) addStroke(bodyId, trail.batch[0], trail.batch)
    return settle(bodyId)
  }
  let patch = layer.raster.end()
  const stroke = { ...brush, id: crypto.randomUUID(), at: Date.now(), path, ...(land ? { land } : {}) } as Stroke
  if (stroke.kind === 'height' && stroke.form) {
    // Only now is it known where it ends.
    layer.raster.revert(patch)
    patch = layer.raster.apply(stroke)
    refresh(layer, 'height')
  }
  keepPatch(layer, addStroke(bodyId, stroke), patch)
  settle(bodyId)
}
function keepPatch(layer: Layer, id: string, patch: Patch) {
  layer.patches.push({ id, patch: compact(patch) })
  trimPatches(layer.patches, QUICK_UNDO)
}
function addStroke(bodyId: string, stroke: Stroke, batch = [stroke]) {
  const { strokes, past, rev } = get()
  save({ put: batch.map(s => ({ id: s.id, body: bodyId, stroke: s })) })
  set({ strokes: { ...strokes, [bodyId]: [...(strokes[bodyId] ?? []), ...batch] }, past: [...past, { stroke, batch }], redo: [], rev: rev + 1 })
  return stroke.id
}
function removeStroke(bodyId: string, stroke: Stroke, batch = [stroke]) {
  const { strokes } = get(), list = strokes[bodyId] ?? []
  save({ drop: batch.map(s => s.id) })
  set({ strokes: { ...strokes, [bodyId]: list.slice(0, -batch.length) } })
  const layer = layers.get(bodyId)
  if (layer && batch.every((s, i) => layer.patches.at(i - batch.length)?.id === s.id)) {
    for (let i = batch.length; i > 0; i--) layer.raster.revert(layer.patches.pop()!.patch)
    refresh(layer, stroke.kind)
  } else redraw(bodyId, true)
}

/** Swaps some objects for others. An object in both lists is changed in place. */
function swapObjects(bodyId: string, from: SurveyObject[], to: SurveyObject[]) {
  const { objects, rev, chosen } = get(), gone = new Set(from.map((o) => o.id)), fresh = new Map(to.map((o) => [o.id, o]))
  const list = (objects[bodyId] ?? []).flatMap((o) => {
    if (!gone.has(o.id)) return [o]
    const now = fresh.get(o.id)
    fresh.delete(o.id)
    return now ? [now] : []
  })
  save({ drop: from.filter((o) => !to.some((n) => n.id === o.id)).map((o) => o.id), put: to.map((object) => ({ id: object.id, body: bodyId, object })) })
  const all = [...list, ...fresh.values()]
  set({ objects: { ...objects, [bodyId]: all }, chosen: all.some((o) => o.id === chosen) ? chosen : null, rev: rev + 1 })
}
/** Adds, changes or takes away objects, as one step that can be undone. `join` makes it part of the step before, as while dragging. */
export function changeObjects(before: SurveyObject[], after: SurveyObject[], join = false) {
  const { bodyId, past } = get()
  if (!bodyId || !editable('object')) return
  swapObjects(bodyId, before, after)
  const last = past[past.length - 1]
  if (join && last && 'before' in last) {
    const known = new Set([...last.before, ...last.after].map((o) => o.id)), now = new Map(after.map((o) => [o.id, o]))
    set({ past: [...past.slice(0, -1), { before: [...last.before, ...before.filter((o) => !known.has(o.id))], after: [...last.after.map((o) => now.get(o.id) ?? o), ...after.filter((o) => !last.after.some((q) => q.id === o.id))] }], redo: [] })
  } else set({ past: [...past, { before, after }], redo: [] })
}

const within = (m: number) => Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(m * 10) / 10))
/** Puts down an object of the chosen kind and size. `join` adds it to the ones put down just before. */
export function placeObject(at: LatLon, join = false) {
  const { objectKind: kind, sizes } = get(), size = sizes[kind]
  // No two rocks or trees are alike.
  const some = scatters(kind), grow = some ? 0.75 + Math.random() * 0.5 : 1
  const made: SurveyObject = {
    id: crypto.randomUUID(), at: Date.now(), kind, lat: round(at.lat), lon: round(at.lon),
    long: within(size.long * grow), wide: within(size.wide * grow * (some ? 0.9 + Math.random() * 0.2 : 1)), turn: some ? Math.floor(Math.random() * 360) : size.turn,
  }
  changeObjects([], [made], join)
  if (editable('object')) set({ chosen: some ? null : made.id })
  return made
}
/** Changes the chosen object. A run of changes to the same one is undone together. */
export function editObject(patch: Partial<Pick<SurveyObject, 'lat' | 'lon' | 'long' | 'wide' | 'turn'>>, moving = false) {
  const { bodyId, objects, chosen, past } = get()
  const was = bodyId ? objects[bodyId]?.find((o) => o.id === chosen) : undefined
  if (!was) return
  const now = { ...was, ...patch }
  now.lat = round(now.lat); now.lon = round(now.lon); now.long = within(now.long); now.wide = within(now.wide)
  const last = past[past.length - 1]
  const same = last && 'before' in last && last.after.length === 1 && last.after[0].id === was.id
  changeObjects([was], [now], Boolean(same && (moving || last.before.length === 1)))
}
export function removeObject() {
  const { bodyId, objects, chosen } = get()
  const was = bodyId ? objects[bodyId]?.find((o) => o.id === chosen) : undefined
  if (was) changeObjects([was], [])
}

export function undoStroke() {
  const { bodyId, strokes, past, redo } = get()
  if (!bodyId || live) return
  const list = strokes[bodyId] ?? []
  // Before this world was opened there is only the order of the strokes to go by.
  const step: Step | undefined = past[past.length - 1] ?? (list.length ? { stroke: list[list.length - 1] } : undefined)
  if (!step || !editable('stroke' in step ? step.stroke.kind : 'object')) return
  if ('stroke' in step) removeStroke(bodyId, step.stroke, step.batch)
  else swapObjects(bodyId, step.after, step.before)
  set({ past: past.slice(0, -1), redo: [...redo, step], rev: get().rev + 1 })
}
/** Draws strokes that were worked out from an outline, as one step that can be undone. */
export function addPlanned(planned: (Brush & { path: number[] })[]) {
  const { bodyId } = get()
  if (!bodyId || !planned.length || live) return false
  const at = Date.now()
  paintBatch(bodyId, planned.map((s) => ({ ...s, id: crypto.randomUUID(), at }) as Stroke))
  return true
}
/** Paints strokes on top of what is there and keeps them. */
function paintBatch(bodyId: string, batch: Stroke[]) {
  const layer = surveyLayer(bodyId, true)!, count = drawnOn(bodyId).strokes.length
  if (heavy(batch, layer.raster.radiusKm)) {
    addStroke(bodyId, batch[0], batch)
    // One that is under way takes it along when it is done.
    if (!asides.has(bodyId)) drawAside(bodyId, { cells: layer.raster.cells, patches: layer.patches, count })
  } else {
    for (const stroke of batch) paintOn(layer, stroke)
    refresh(layer, batch[0].kind)
    addStroke(bodyId, batch[0], batch)
  }
}
export function redoStroke() {
  const { bodyId, redo } = get()
  const step = redo[redo.length - 1]
  if (!bodyId || !step || live || !editable('stroke' in step ? step.stroke.kind : 'object')) return
  if ('stroke' in step) {
    paintBatch(bodyId, step.batch ?? [step.stroke])
  } else {
    swapObjects(bodyId, step.before, step.after)
    set({ past: [...get().past, step] })
  }
  set({ redo: redo.slice(0, -1), rev: get().rev + 1 })
}
export function clearSurvey() {
  const { bodyId, strokes, objects } = get()
  if (!bodyId || live) return
  if ((strokes[bodyId] ?? []).some(s => !editable(s.kind)) || (objects[bodyId]?.length && !editable('object'))) return
  save({ drop: [...(strokes[bodyId] ?? []), ...(objects[bodyId] ?? [])].map((v) => v.id) })
  drop(bodyId)
  set({ strokes: { ...strokes, [bodyId]: [] }, objects: { ...objects, [bodyId]: [] }, past: [], redo: [], chosen: null, rev: get().rev + 1 })
  surveyLayer(bodyId, true)
}
const keep = (choice: { shown?: boolean; bumps?: boolean }) => {
  // Old strokes stay in the same place until they have been moved.
  try { localStorage.setItem(KEY, JSON.stringify({ ...readOld(), ...choice })) } catch { /* only a preference */ }
}
export const setShown = (shown: boolean) => { keep({ shown }); set({ shown }) }
export const setBumps = (bumps: boolean) => { keep({ bumps }); set({ bumps, rev: get().rev + 1 }) }

// ---------------------------------------------------------------- files

/** The edits of the open world as a file that another copy of the app can read. */
export function exportSurvey() {
  const { bodyId, strokes, objects } = get()
  const body = bodyId ? getBody(bodyId) : undefined
  if (!body) return
  const data = { kind: 'citizen-navigator-survey', version: 2, system: useSystemStore.getState().systemId, body: body.id, radiusKm: body.radiusKm, strokes: strokes[body.id] ?? [], objects: objects[body.id] ?? [] }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
  a.download = `survey-${body.id}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

/** Adds the edits in a file to the open world. Ones that are already there are left alone. Gives back what to tell the player. */
export function importSurvey(text: string): string {
  const { bodyId, strokes, objects } = get()
  let v: { kind?: string; version?: number; system?: string; body?: string; strokes?: unknown; objects?: unknown }
  try { v = JSON.parse(text) } catch { return 'This is not a survey file.' }
  if (v?.kind !== 'citizen-navigator-survey' || (v.version !== 1 && v.version !== 2) || !isSystemId(v.system) || !bodyId) return 'This is not a survey file.'
  if (v.body !== bodyId || v.system !== useSystemStore.getState().systemId) return `This survey is of another world${typeof v.body === 'string' ? ` (${v.body.slice(0, 40)})` : ''}.`
  const own = strokes[bodyId] ?? [], things = objects[bodyId] ?? [], known = new Set([...own, ...things].map((s) => s.id))
  const fresh = readAll(v.strokes).filter((s) => !known.has(s.id) && known.add(s.id))
  const added = (Array.isArray(v.objects) ? v.objects.flatMap((o) => readObject(o) ?? []) : []).filter((o) => !known.has(o.id) && known.add(o.id))
  if (fresh.some(s => !editable(s.kind)) || (added.length && !editable('object'))) return 'Show and unlock the affected layers before importing.'
  if (!fresh.length && !added.length) return 'Nothing new in this file.'
  save({ put: [...fresh.map((stroke) => ({ id: stroke.id, body: bodyId, stroke })), ...added.map((object) => ({ id: object.id, body: bodyId, object }))] })
  set({ strokes: { ...strokes, [bodyId]: [...own, ...fresh] }, objects: { ...objects, [bodyId]: [...things, ...added] }, past: [], redo: [], rev: get().rev + 1 })
  redraw(bodyId, true)
  const many = (n: number, what: string) => (n ? [`${n} ${what}${n === 1 ? '' : 's'}`] : [])
  return `Added ${[...many(fresh.length, 'brush stroke'), ...many(added.length, 'object')].join(' and ')}.`
}

load().catch(() => {
  // Drawing still works, but only until the app is closed.
  ready = true
  hint(NOT_SAVED)
})
