import { create } from 'zustand'
import { getBody, type MapPlace } from '@/data/stanton'
import { downloadJson } from '@/nav/download'
import {
  MOST, dropCrumb, fileText, joined, legOf, makeLink, makeNode, newCave, newId, nextName, nodeOf, parseFile, removeNode, settled, stepBack, wayBack,
  type CaveLink, type CaveMap, type CaveNode, type Fix, type LinkKind, type NodeKind, type Picture, type StrokeKind,
} from '@/nav/cave'
import { containerForPoint, currentGlobalPosition, globalToLocalKm, localKmToGlobal } from '@/nav/frames'
import { deleteCave, dropUnused, readCaves, readPicture, saveCave, savePictures } from '@/store/caveDb'
import { say } from '@/store/dangerStore'
import { editMarker, fromTelemetry, makePin } from '@/store/markerStore'
import { measuredBetween } from '@/store/measuredStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'

type Vec3 = [number, number, number]
export type CaveTool = 'move' | 'passage' | 'draw' | 'erase' | 'scale'
export type Chosen = { type: 'node' | 'link' | 'picture'; id: string } | null

type State = {
  /** Newest first. */
  maps: CaveMap[]
  loaded: boolean
  openId: string | null
  /** The map that breadcrumbs go to, also while it is closed. */
  walkId: string | null
  tool: CaveTool
  level: number
  side: boolean
  chosen: Chosen
  stroke: StrokeKind
  linkKind: LinkKind
  /** What two points on a picture are apart, while its size is being set. */
  scale: [number, number][]
}
const WALK = 'sc-nav-cave-walk'
const stored = () => { try { return localStorage.getItem(WALK) } catch { return null } }

export const useCaves = create<State>(() => ({ maps: [], loaded: false, openId: null, walkId: null, tool: 'move', level: 0, side: false, chosen: null, stroke: 'wall', linkKind: 'passage', scale: [] }))
export const useOpenCave = () => useCaves((s) => s.maps.find((m) => m.id === s.openId) ?? null)
export const openCave = () => { const s = useCaves.getState(); return s.maps.find((m) => m.id === s.openId) ?? null }
const hint = (text: string) => useNavStore.getState().setHint(text)

// ---------------------------------------------------------------- saving

const BACK = 60
/** Changes to the open map that can be taken back. */
let past: CaveMap[] = [], future: CaveMap[] = []
let lastTag = '', lastTagAt = 0

function keep(map: CaveMap) {
  void saveCave(map).catch(() => say('The cave map could not be saved'))
}
function put(map: CaveMap, save = true) {
  const next = { ...map, savedAt: Date.now() }
  useCaves.setState((s) => ({ maps: [next, ...s.maps.filter((m) => m.id !== map.id)] }))
  if (save) keep(next)
}

/** Changes the open map. Changes with the same `tag` close together, such as letters of one name, are taken back as one. */
export function edit(change: (map: CaveMap) => CaveMap, tag = '') {
  const map = openCave()
  if (!map) return
  const next = change(map)
  if (next === map) return
  const now = Date.now()
  if (!tag || tag !== lastTag || now - lastTagAt > 1500) past = [...past, map].slice(-BACK)
  lastTag = tag
  lastTagAt = now
  future = []
  put(settled(next))
}
/** A change while something is still being dragged. It is saved by `endDrag`. */
let dragged: CaveMap | null = null
export function drag(change: (map: CaveMap) => CaveMap) {
  const map = openCave()
  if (!map) return
  dragged ??= map
  put(settled(change(map)), false)
}
export function endDrag() {
  const map = openCave()
  if (!dragged || !map) return
  past = [...past, dragged].slice(-BACK)
  future = []
  dragged = null
  lastTag = ''
  keep(map)
}
function travel(from: CaveMap[], to: CaveMap[]) {
  const map = openCave(), next = from.pop()
  if (!map || !next) return
  to.push(map)
  lastTag = ''
  // The breadcrumb the player stands at is not a change to the map.
  put({ ...next, here: nodeOf(next, map.here) ? map.here : next.here })
  tidy()
}
export const undo = () => travel(past, future)
export const redo = () => travel(future, past)
export const canUndo = () => past.length > 0
export const canRedo = () => future.length > 0
/** Lets go of whatever is no longer there. */
function tidy() {
  const map = openCave(), { chosen, level } = useCaves.getState()
  if (!map) return
  const list = chosen?.type === 'node' ? map.nodes : chosen?.type === 'link' ? map.links : map.pictures
  useCaves.setState({ ...(chosen && !list.some((o) => o.id === chosen.id) ? { chosen: null } : {}), ...(map.levels.some((l) => l.id === level) ? {} : { level: map.levels[0].id }) })
}

// ---------------------------------------------------------------- opening and closing

export function showCave(id: string | null) {
  const map = useCaves.getState().maps.find((m) => m.id === id)
  past = []; future = []; lastTag = ''; dragged = null
  // The map underneath and its panels have nothing to do with the inside.
  if (map) useNavStore.setState({ selectedBodyId: null, infoOpen: false })
  useCaves.setState({ openId: map?.id ?? null, tool: 'move', chosen: null, side: false, scale: [], level: nodeOf(map ?? newCave(''), map?.here)?.level ?? map?.levels[0].id ?? 0 })
}
export function startCave(name = '', place?: MapPlace) {
  const map = newCave(name || `Cave map ${useCaves.getState().maps.length + 1}`)
  if (place) Object.assign(map, { place: place.id, system: useSystemStore.getState().systemId })
  put(map)
  showCave(map.id)
  return map
}
export function removeCave(id: string) {
  if (useCaves.getState().openId === id) showCave(null)
  if (useCaves.getState().walkId === id) walk(null)
  useCaves.setState((s) => ({ maps: s.maps.filter((m) => m.id !== id) }))
  void deleteCave(id).then(dropLoose).catch(() => say('The cave map could not be deleted'))
}
const dropLoose = () => dropUnused(new Set(useCaves.getState().maps.flatMap((m) => m.pictures.map((p) => p.id))))

/** Anything on the map that can have an inside. The player's own marker may come from telemetry, which must not end up in a file. */
export const canMapInside = (place: MapPlace) => !['planet', 'moon', 'star', 'lagrange', 'jumppoint', 'orbital-marker'].includes(place.kind) && !fromTelemetry(place)
export function mapInside(place: MapPlace) {
  const system = useSystemStore.getState().systemId
  const map = useCaves.getState().maps.find((m) => m.place === place.id && m.system === system)
  if (map) showCave(map.id)
  else startCave(place.name.slice(0, MOST.name), place)
}

export function startCaves() {
  // Flying to something, from the search for example, shows the map again.
  const stop = useNavStore.subscribe((s, old) => { if (s.focusRequest && s.focusRequest !== old.focusRequest && useCaves.getState().openId) showCave(null) })
  void readCaves().then((maps) => {
    const walkId = stored()
    useCaves.setState((s) => {
      const all = [...s.maps, ...maps.filter((m) => !s.maps.some((o) => o.id === m.id))].sort((a, b) => b.savedAt - a.savedAt)
      return { maps: all, loaded: true, walkId: s.walkId ?? (all.some((m) => m.id === walkId) ? walkId : null) }
    })
    // Pictures taken out in an earlier session can no longer be brought back.
    return dropLoose()
  }).catch(() => { useCaves.setState({ loaded: true }); hint('Cave maps could not be read from this computer.') })
  return stop
}

// ---------------------------------------------------------------- breadcrumbs

export function walk(id: string | null) {
  useCaves.setState({ walkId: id })
  try { if (id) localStorage.setItem(WALK, id); else localStorage.removeItem(WALK) } catch { /* Kept until the app closes. */ }
}

/** How long before a breadcrumb /showlocation still counts for it. */
const FRESH_MS = 10_000
function toFix(from: number): Fix | undefined {
  const p = measuredBetween(from)
  if (!p) return
  const at: Vec3 = [p.x, p.y, p.z], body = containerForPoint(at)
  return { source: 'showlocation', system: p.system, body: body?.id ?? null, km: body ? globalToLocalKm(at, body, p.at) : at.map((v) => v / 1000) as Vec3, at: p.at }
}

/** Changes the map that is being walked, open or not. */
function editWalk(change: (map: CaveMap) => CaveMap) {
  const { walkId, openId, maps } = useCaves.getState()
  if (walkId && walkId === openId) edit(change)
  else { const map = maps.find((m) => m.id === walkId); if (map) { const next = change(map); if (next !== map) put(next) } }
  return useCaves.getState().maps.find((m) => m.id === walkId)
}
/** How far it still is, for the flight card. */
function wayText(map: CaveMap) {
  const way = map.here ? wayBack(map, map.here) : null, end = nodeOf(map, way?.goal)
  return !way ? 'no way back recorded' : way.steps.length ? `${way.steps.length} back to ${end?.name || 'the start'}` : 'this is the way out'
}

/** The two shortcuts, which also work in the game. */
export function crumbKey(what: 'drop' | 'back') {
  if (!useCaves.getState().loaded) return
  if (!useCaves.getState().walkId) {
    if (what === 'back') return say('No breadcrumbs yet')
    const map = newCave(`Cave map ${useCaves.getState().maps.length + 1}`)
    put(map)
    walk(map.id)
  }
  if (what === 'drop') crumb()
  else {
    const before = useCaves.getState().maps.find((m) => m.id === useCaves.getState().walkId)?.here
    const map = editWalk(stepBack)
    if (map) say(map.here === before ? `Nowhere further back: ${wayText(map)}` : `Back at ${nodeOf(map, map.here)?.name}, ${wayText(map)}`, true)
  }
}
export function crumb() {
  const now = Date.now(), fix = toFix(now - FRESH_MS)
  let full = false
  const map = editWalk((m) => { full = m.nodes.length >= MOST.nodes; return full ? m : dropCrumb(m, now, fix) })
  if (full) return say('This cave map is full')
  const here = map && nodeOf(map, map.here)
  if (here) say(`${here.name}${fix ? ' (confirmed)' : ''}: ${wayText(map)}`, true)
  if (map && here && useCaves.getState().openId === map.id) useCaves.setState({ level: here.level, chosen: { type: 'node', id: here.id } })
}
export const standAt = (id: string) => { const { openId } = useCaves.getState(); if (openId) { walk(openId); edit((m) => ({ ...m, here: id })) } }

// ---------------------------------------------------------------- points and passages

export const patchNode = (id: string, patch: Partial<CaveNode>, tag = '') => edit((m) => ({ ...m, nodes: m.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }), tag && tag + id)
export const patchLink = (id: string, patch: Partial<CaveLink>, tag = '') => edit((m) => ({ ...m, links: m.links.map((l) => (l.id === id ? { ...l, ...patch } : l)) }), tag && tag + id)
export const patchPicture = (id: string, patch: Partial<Picture>, tag = '') => edit((m) => ({ ...m, pictures: m.pictures.map((p) => (p.id === id ? { ...p, ...patch } : p)) }), tag && tag + id)
export function choose(chosen: Chosen) { useCaves.setState({ chosen }) }

const WORDS: Record<NodeKind, string> = { entrance: 'Entrance', exit: 'Exit', point: 'Point', junction: 'Intersection', chamber: 'Chamber', deadend: 'Dead end', crumb: 'Crumb', landmark: 'Landmark' }
/** The next point, joined to the chosen one. The first one of a map is its entrance. */
export function addPoint(x: number, y: number) {
  const { level, linkKind, chosen } = useCaves.getState()
  const map = openCave()
  if (!map || map.nodes.length >= MOST.nodes) return map && hint('This cave map is full.')
  const from = chosen?.type === 'node' ? nodeOf(map, chosen.id) : undefined
  const node = map.nodes.length ? makeNode('point', nextName(map, WORDS.point), level, x, y, from?.z ?? 0) : makeNode('entrance', 'Entrance', level, x, y, 0)
  edit((m) => ({ ...m, nodes: [...m.nodes, node], links: from ? [...m.links, makeLink(from.id, node.id, linkKind)] : m.links }))
  choose({ type: 'node', id: node.id })
}
/** Joins the chosen point to another one, which is how a way round or an intersection is made. */
export function joinTo(id: string) {
  const { chosen, linkKind } = useCaves.getState(), map = openCave()
  if (!map) return
  if (chosen?.type === 'node' && chosen.id !== id && !joined(map, chosen.id, id) && map.links.length < MOST.links) {
    const from = nodeOf(map, chosen.id)!, to = nodeOf(map, id)!
    edit((m) => ({ ...m, links: [...m.links, makeLink(from.id, id, from.level !== to.level && linkKind === 'passage' ? 'shaft' : linkKind)] }))
  }
  choose({ type: 'node', id })
}
/** A new point at a measured distance and direction from another one. */
export function addMeasured(from: string, leg: { distance: number; bearing: number | null; rise: number; kind: LinkKind; to: NodeKind; level: number }) {
  const map = openCave(), start = map && nodeOf(map, from)
  if (!map || !start || map.nodes.length >= MOST.nodes) return
  // Without a direction only the distance is known, so it is drawn upward for now.
  const v = legOf(leg) ?? [0, leg.distance, 0]
  const node = makeNode(leg.to, leg.to === 'entrance' || leg.to === 'exit' ? WORDS[leg.to] : nextName(map, WORDS[leg.to]), leg.level, start.x + v[0], start.y + v[1], start.z + v[2])
  edit((m) => ({ ...m, nodes: [...m.nodes, node], links: [...m.links, { ...makeLink(from, node.id, leg.kind), distance: leg.distance, bearing: leg.bearing, rise: leg.rise }] }))
  useCaves.setState({ level: leg.level, chosen: { type: 'node', id: node.id } })
}
export function removeChosen() {
  const { chosen } = useCaves.getState()
  if (!chosen) return
  edit((m) => (chosen.type === 'node' ? removeNode(m, chosen.id) : chosen.type === 'link' ? { ...m, links: m.links.filter((l) => l.id !== chosen.id) } : { ...m, pictures: m.pictures.filter((p) => p.id !== chosen.id) }))
  choose(null)
}
export function addLevel() {
  const map = openCave()
  if (!map || map.levels.length >= MOST.levels) return
  const id = Math.max(...map.levels.map((l) => l.id)) + 1
  edit((m) => ({ ...m, levels: [...m.levels, { id, name: `Level ${m.levels.length + 1}` }] }))
  useCaves.setState({ level: id })
}
/** Only an empty level can go. */
export const levelInUse = (map: CaveMap, id: number) => map.levels.length < 2 || map.nodes.some((n) => n.level === id) || map.strokes.some((s) => s.level === id) || map.pictures.some((p) => p.level === id)
export function removeLevel(id: number) {
  edit((m) => (levelInUse(m, id) ? m : { ...m, levels: m.levels.filter((l) => l.id !== id) }))
  tidy()
}

/** Uses the last /showlocation of the past five minutes as the place of a point. Returns why not. */
export const READING_MS = 300_000
export function confirmHere(id: string): string | null {
  const fix = toFix(Date.now() - READING_MS)
  if (!fix) return 'No /showlocation in the last five minutes. Stand at this point and use it once, then press again.'
  patchNode(id, { fix })
  return null
}
export const lastReading = () => measuredBetween(Date.now() - READING_MS)
/** Puts a point where the map has the cave itself. */
export function confirmPlace(id: string) {
  const map = openCave(), place = map?.place && map.system === useSystemStore.getState().systemId ? getBody(map.place) : undefined
  if (!place) return
  const now = Date.now(), at = currentGlobalPosition(place, now), body = place.containerId ? getBody(place.containerId) : containerForPoint(at)
  const host = body?.radiusKm ? body : null
  patchNode(id, { fix: { source: 'map', system: map!.system!, body: host?.id ?? null, km: host ? globalToLocalKm(at, host, now) : at.map((v) => v / 1000) as Vec3, at: now } })
}
/** A marker on the main map at a confirmed point. */
export function markOutside(node: CaveNode) {
  const { fix } = node
  if (!fix) return
  if (fix.system !== useSystemStore.getState().systemId) return hint('Switch to the star system of this cave first.')
  const now = Date.now(), body = fix.body ? getBody(fix.body) : undefined
  if (fix.body && !body) return
  editMarker(makePin(body ? localKmToGlobal(fix.km, body, now) : fix.km.map((v) => v * 1000) as Vec3, now, fix.source === 'map' ? 'Map place' : '/showlocation', node.name, body ?? null))
}

// ---------------------------------------------------------------- pictures

const LONGEST = 2400
const shown = new Map<string, Promise<ImageBitmap | null>>()
/** The picture, ready to draw. */
export const pictureOf = (id: string) => {
  if (!shown.has(id)) shown.set(id, readPicture(id).then((blob) => (blob ? createImageBitmap(blob) : null)).catch(() => null))
  return shown.get(id)!
}

/** Reads a picture and makes it small enough to keep. */
async function shrink(file: Blob) {
  const image = await createImageBitmap(file)
  const by = Math.min(1, LONGEST / Math.max(image.width, image.height))
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width * by)), Math.max(1, Math.round(image.height * by)))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return { blob: await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 }), ratio: canvas.height / canvas.width }
}

/** Adds a picture from the player's computer, under the drawing or to a point. Returns what went wrong. */
export async function addPicture(file: File, node: string | null, at: { x: number; y: number; width: number }): Promise<string | null> {
  const start = openCave()
  if (!start) return null
  if (start.pictures.length >= MOST.pictures) return `A map can hold ${MOST.pictures} pictures.`
  let small
  try { small = await shrink(file) } catch { return 'This file is not a picture the app can read.' }
  const id = newId()
  try { await savePictures([{ id, blob: small.blob }]) } catch { return 'The picture could not be saved on this computer.' }
  if (openCave()?.id !== start.id) return null
  const { level } = useCaves.getState()
  edit((m) => ({ ...m, pictures: [...m.pictures, { id, name: file.name.replace(/\.\w+$/, '').slice(0, MOST.name), kind: node ? 'photo' : 'plan', node, level, ...at, ratio: small.ratio, turn: 0, opacity: 0.6, visible: true }] }))
  if (!node) choose({ type: 'picture', id })
  return null
}

// ---------------------------------------------------------------- files

const asText = (blob: Blob) => new Promise<string>((ok, no) => {
  const reader = new FileReader()
  reader.onload = () => ok(String(reader.result))
  reader.onerror = () => no(reader.error)
  reader.readAsDataURL(blob)
})

/** Saves the open map as a file. Pictures stay out unless the player asks for them. */
export async function exportCave(withPictures: boolean) {
  const map = openCave()
  if (!map) return
  const pictures = withPictures ? (await Promise.all(map.pictures.map(async ({ id }) => { const blob = await readPicture(id).catch(() => null); return blob ? [{ id, data: await asText(blob) }] : [] }))).flat() : []
  downloadJson(fileText(map, pictures), `${map.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'cave'}.cave.json`)
}

/** Opens a map from a file, next to any copy that is already here. Returns what went wrong. */
export async function importCave(content: string): Promise<string | null> {
  const file = parseFile(content)
  if (!file) return 'This is not a cave map from Citizen-Navigator.'
  const names = new Map(file.pictures.map((p) => [p.id, newId()]))
  try {
    await savePictures(await Promise.all(file.pictures.map(async (p) => ({ id: names.get(p.id)!, blob: await (await fetch(p.data)).blob() }))))
  } catch { return 'The pictures in this file could not be saved on this computer.' }
  const known = useCaves.getState().maps.some((m) => m.id === file.map.id)
  const map = { ...file.map, id: newId(), name: known ? `${file.map.name} (copy)`.slice(0, MOST.name) : file.map.name, pictures: file.map.pictures.map((p) => ({ ...p, id: names.get(p.id)! })) }
  put(map)
  showCave(map.id)
  return null
}
