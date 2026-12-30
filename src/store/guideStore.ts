import { create } from 'zustand'
import { getBody, registerPersonalLookup, type MapPlace } from '@/data/stanton'
import { isSystemId, type SystemId } from '@/data/systems'
import { useTelemetry } from '@/hooks/useTelemetry'
import { spotOf, type Spot } from '@/nav/flight'
import { currentGlobalPosition, isSurfaceOffset } from '@/nav/frames'
import { CATEGORIES, MOST, inOrder, isEntry, keyOf, markAt, problemOf, type Category, type Entry, type Located, type Photo, type Sighting } from '@/nav/guide'
import { guideFile, readGuideFile, type Picture } from '@/nav/guideFile'
import type { Visited } from '@/nav/journal'
import { liveConditions } from '@/nav/telemetry'
import { pictureIds, readEntries, readPicture, readThumb, writeGuide } from '@/store/guideDb'
import type { SurfacePick } from '@/store/mapToolsStore'
import { fromTelemetry } from '@/store/markerStore'
import { turnTo } from '@/store/journalPage'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'

export type View = { page: 'contents' } | { page: 'world'; key: string } | { page: 'entry'; id: string } | { page: 'edit' } | { page: 'backup' }
type State = {
  state: 'loading' | 'ready' | 'failed'
  entries: Entry[]
  view: View
  /** Goes up when something outside the panel asks for the guide. */
  asked: number
  /** What is being written. It outlives the panel, so closing that does not lose it. */
  draft: Entry | null
  /** Pictures of the draft that are not saved yet. */
  added: Record<string, Picture>
  /** Version of the game from its log. */
  build: string | null
  /** Show entries on the map. */
  pins: boolean
  /** Waits for a right-click on the map that gives a position. */
  picking: ((spot: Located) => void) | null
}

const PINS = 'sc-nav-guide-pins'
const readPins = () => { try { return localStorage.getItem(PINS) !== 'off' } catch { return true } }
export const useGuide = create<State>(() => ({ state: 'loading', entries: [], view: { page: 'contents' }, asked: 0, draft: null, added: {}, build: null, pins: readPins(), picking: null }))
const get = useGuide.getState
const set = useGuide.setState
const hint = (text: string) => useNavStore.getState().setHint(text)
const uid = () => crypto.randomUUID()

export const show = (view: View) => set({ view, picking: null })
/** Opens the guide from somewhere else in the app. */
export function openGuide(view: View) {
  turnTo('guide')
  set((s) => ({ view, picking: null, asked: s.asked + 1 }))
}
export function showPins(on: boolean) {
  set({ pins: on })
  try { localStorage.setItem(PINS, on ? 'on' : 'off') } catch { hint('Could not save: storage is full') }
}

/** Reads the guide once. Without it nothing can be saved, so that a guide that can't be read is not written over. */
export async function startGuide() {
  if (get().state === 'ready') return
  try {
    const rows = await readEntries()
    const entries = rows.filter(isEntry)
    if (entries.length < rows.length) console.warn('Field guide entries not read', rows.length - entries.length)
    set({ entries, state: 'ready' })
    // Asks Windows space clean-up to leave it alone. The app works the same when the answer is no.
    if (entries.length) void navigator.storage?.persist?.().catch(() => {})
  } catch (err) {
    console.warn('Field guide not read', err)
    set({ state: 'failed' })
  }
}

// ---------------------------------------------------------------- where it was

const HERE_MS = 5 * 60_000
/** Where the player is, as far as the app knows. Null when that would be a guess. */
export function here(now = Date.now()): Located | null {
  const { player, ready } = useNavStore.getState()
  if (!ready || !player || now - player.at > HERE_MS) return null
  const measured = player.source === 'clipboard' && player.label !== 'LAST KNOWN'
  if (!measured && !(player.source === 'telemetry' && (player.label === 'TRACKING' || player.label === 'ESTIMATED'))) return null
  const spot = spotOf([player.x, player.y, player.z], player.at)
  if (measured) return { ...spot, at: player.at, by: 'showlocation' }
  const { drift } = useTelemetry.getState()
  return { ...spot, at: player.at, by: 'estimate', ...(drift != null ? { within: Math.round(drift) } : {}) }
}

export const spotOfSurface = (pick: SurfacePick): Located => ({ frame: 'ground', body: pick.bodyId, km: pick.localKm, at: pick.at, by: 'map', within: Math.round(pick.accuracyM) })

/** Position of a place on the map. Null for worlds and stars, which are no spot. */
export function spotOfPlace(p: MapPlace, now = Date.now()): Located | null {
  if (['planet', 'moon', 'star'].includes(p.kind)) return null
  const host = p.containerId ? getBody(p.containerId) : undefined
  const spot: Spot = host && p.localKm && isSurfaceOffset(p.localKm, host) ? { frame: 'ground', body: host.id, km: p.localKm } : spotOf(currentGlobalPosition(p, now), now)
  return { ...spot, at: now, by: fromTelemetry(p) ? 'estimate' : 'place' }
}

const worldOf = (id: string | null | undefined) => { const b = id ? getBody(id) : undefined; return b && (b.kind === 'planet' || b.kind === 'moon') ? { id: b.id, name: b.name } : null }
/** Air around the player right now, for an entry about where they are. */
export const airHere = (world: string | undefined) => (world && liveConditions(useTelemetry.getState().frame, world)) || ''

// ---------------------------------------------------------------- writing

export type Start = { category?: Category; world?: { id: string; name: string } | null; system?: SystemId; spot?: Located | null; place?: Entry['place']; title?: string }

export function newSighting(spot: Located | null, live: boolean): Sighting {
  const { build } = get()
  return { id: uid(), at: Date.now(), ...(build ? { build } : {}), ...(spot ? { spot } : {}), environment: live && spot?.body ? airHere(spot.body) : '', note: '' }
}

/** Starts an entry. One that is being written is never thrown away for it. */
export function write(from: Start = {}) {
  if (get().state !== 'ready') return hint('Your field guide could not be read. Restart the app to try again.')
  if (get().draft) { openGuide({ page: 'edit' }); return hint('Save or discard the entry you are writing first') }
  const system = from.system ?? useSystemStore.getState().systemId, now = Date.now()
  // Without a place to write about, it is about where the player is. An entry for another world is not.
  const at = from.spot === undefined ? here() : null
  const own = at && (!from.world || at.body === from.world.id) && system === useSystemStore.getState().systemId ? at : null
  const spot = from.spot ?? own
  const draft: Entry = {
    id: uid(), system, world: worldOf(spot?.body) ?? from.world ?? null, category: from.category ?? 'geology', title: from.title?.slice(0, MOST.title) ?? '', kind: '', text: '',
    ...(from.place ? { place: from.place } : {}), sightings: [newSighting(spot, !!own)], photos: [], createdAt: now, changedAt: now,
  }
  set({ draft, added: {} })
  openGuide({ page: 'edit' })
}

const GUESS: [RegExp, Category][] = [[/cave|sinkhole|canyon|crater/i, 'geology'], [/derelict|wreck|crash|abandoned|bunker/i, 'derelicts'], [/ruin|monolith|artifact/i, 'ruins'], [/mining|mineral/i, 'minerals']]
/** Starts an entry about a place on the map, or about its world. */
export function writeAbout(p: MapPlace, surface?: SurfacePick) {
  if (surface) return write({ spot: spotOfSurface(surface) })
  const world = worldOf(p.id)
  if (world) return write({ world })
  const kind = `${p.poiType ?? ''} ${p.meta?.type ?? ''} ${p.name}`
  const mapped = !p.id.startsWith('pin:')
  write({ spot: spotOfPlace(p), world: worldOf(p.containerId), title: p.name, category: GUESS.find(([is]) => is.test(kind))?.[1] ?? 'scenery', ...(mapped ? { place: { key: `${useSystemStore.getState().systemId}/${p.id}`, name: p.name } } : {}) })
}
/** Starts an entry about a place that the journal says the player was at. */
export function writeVisited(v: Visited, world: { id: string; name: string } | null) {
  const p = v.id && v.system === useSystemStore.getState().systemId ? getBody(v.id) : undefined
  if (p) return writeAbout(p)
  write({ system: v.system, world, title: v.name, category: 'scenery', place: { key: v.key, name: v.name }, spot: v.fix ? { ...v.fix.spot, at: v.fix.at, by: 'showlocation' } : null })
}

export function edit(id: string) {
  const entry = get().entries.find((e) => e.id === id)
  if (!entry) return
  if (get().draft) { show({ page: 'edit' }); return hint('Save or discard the entry you are writing first') }
  set({ draft: structuredClone(entry), added: {}, view: { page: 'edit' } })
}
export const change = (patch: Partial<Entry>) => set((s) => (s.draft ? { draft: { ...s.draft, ...patch } } : {}))
/** Changes the first sighting of the draft. A position on a world puts the entry in that world's guide. */
export function changeFirst(patch: Partial<Sighting>) {
  const { draft } = get()
  if (!draft) return
  const [first, ...rest] = draft.sightings
  change({ sightings: [{ ...first, ...patch }, ...rest], ...(patch.spot ? { world: worldOf(patch.spot.body) ?? (patch.spot.frame === 'space' ? draft.world : null), system: useSystemStore.getState().systemId } : {}) })
}
export function discard() {
  const { draft, entries } = get()
  const saved = draft && entries.find((e) => e.id === draft.id)
  set({ draft: null, added: {}, picking: null, view: saved ? { page: 'entry', id: saved.id } : draft && entries.some((e) => keyOf(e) === keyOf(draft)) ? { page: 'world', key: keyOf(draft) } : { page: 'contents' } })
}

/** Saves one entry with its pictures. Gives back what went wrong, or null. */
async function store(entry: Entry, pictures: Picture[] = []): Promise<string | null> {
  if (get().state !== 'ready') return 'Your field guide could not be read. Restart the app to try again.'
  const next: Entry = { ...entry, title: entry.title.trim(), kind: entry.kind.trim(), sightings: inOrder(entry.sightings), changedAt: Date.now() }
  const problem = problemOf(next, Date.now())
  if (problem) return problem
  const kept = new Set(next.photos.map((p) => p.id))
  const old = get().entries.find((e) => e.id === next.id)
  try {
    await writeGuide({ put: [next], pictures: pictures.filter((p) => kept.has(p.id)), dropPictures: (old?.photos ?? []).flatMap((p) => (kept.has(p.id) ? [] : p.id)) })
  } catch (err) {
    console.warn('Field guide entry not saved', err)
    return 'It could not be saved. Check the free space on this computer.'
  }
  if (!get().entries.length) void navigator.storage?.persist?.().catch(() => {})
  set((s) => ({ entries: [...s.entries.filter((e) => e.id !== next.id), next] }))
  return null
}

export async function saveDraft(): Promise<string | null> {
  const { draft, added } = get()
  if (!draft) return null
  const problem = await store(draft, Object.values(added))
  if (problem) return problem
  // Whatever was typed while it was being saved is not in the saved entry.
  if (get().draft !== draft) return 'Saved, but you changed something in the meantime. Save again.'
  set({ draft: null, added: {}, picking: null, view: { page: 'entry', id: draft.id } })
  hint(`In your field guide: ${draft.title.trim()}`)
  return null
}

/** Adds a sighting to a saved entry, or changes the one with the same id. */
export async function saveSighting(id: string, sighting: Sighting): Promise<string | null> {
  const entry = get().entries.find((e) => e.id === id)
  if (!entry) return 'This entry is gone.'
  if (sighting.spot?.body && sighting.spot.body !== entry.world?.id) return `That position is on ${getBody(sighting.spot.body)?.name ?? 'another world'}, and this entry is about ${entry.world?.name ?? 'open space'}. Write a new entry there.`
  const others = entry.sightings.filter((s) => s.id !== sighting.id)
  if (others.length >= MOST.sightings) return `An entry holds up to ${MOST.sightings} sightings.`
  return store({ ...entry, sightings: [...others, sighting] })
}
export async function dropSighting(id: string, sighting: string) {
  const entry = get().entries.find((e) => e.id === id)
  if (!entry || entry.sightings.length < 2) return
  const problem = await store({ ...entry, sightings: entry.sightings.filter((s) => s.id !== sighting) })
  if (problem) hint(problem)
}

export async function dropEntry(id: string) {
  const entry = get().entries.find((e) => e.id === id)
  if (!entry) return
  try { await writeGuide({ drop: [id], dropPictures: entry.photos.map((p) => p.id) }) } catch (err) { console.warn(err); return hint('It could not be deleted. Try again.') }
  const nav = useNavStore.getState()
  for (const mark of entry.sightings.map((s) => markId(entry, s))) {
    if (nav.destination?.id === mark) nav.setDestination(null)
    if (nav.waypoints.some((w) => w.id === mark)) nav.removeWaypoint(mark)
    if (nav.selectedBodyId === mark) nav.setSelectedBodyId(null)
    if (nav.focusRequest?.id === mark) nav.clearFocus()
  }
  set((s) => ({ entries: s.entries.filter((e) => e.id !== id), view: s.entries.some((e) => e.id !== id && keyOf(e) === keyOf(entry)) ? { page: 'world', key: keyOf(entry) } : { page: 'contents' } }))
  hint(`Deleted from your field guide: ${entry.title}`)
}

// ---------------------------------------------------------------- photos

const FULL_PX = 3840, THUMB_PX = 480
async function scaled(image: ImageBitmap, most: number, quality: number) {
  const by = Math.min(1, most / Math.max(image.width, image.height))
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width * by)), Math.max(1, Math.round(image.height * by)))
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.convertToBlob({ type: 'image/jpeg', quality })
}

/** Adds copies of pictures to the draft. The files themselves are only read. */
export async function addPhotos(files: File[]): Promise<string | null> {
  const id = get().draft?.id
  let bad = 0, full = false
  for (const file of files) {
    if ((get().draft?.photos.length ?? 0) >= MOST.photos) { full = true; break }
    try {
      const image = await createImageBitmap(file)
      const picture: Picture = { id: uid(), full: await scaled(image, FULL_PX, 0.88), thumb: await scaled(image, THUMB_PX, 0.8) }
      image.close()
      if (get().draft?.id !== id) return null
      const photo: Photo = { id: picture.id, caption: '', ...(file.lastModified > 0 && file.lastModified <= Date.now() ? { at: file.lastModified } : {}) }
      set((s) => ({ added: { ...s.added, [picture.id]: picture }, draft: { ...s.draft!, photos: [...s.draft!.photos, photo] } }))
    } catch (err) { console.warn('Picture not read', err); bad++ }
  }
  return full ? `An entry holds up to ${MOST.photos} photos.` : bad ? `${bad === 1 ? 'One file is' : `${bad} files are`} not a picture the app can read. Use JPEG, PNG or WebP.` : null
}

export const pictureOf = async (id: string, size: 'full' | 'thumb') => get().added[id]?.[size] ?? (size === 'full' ? readPicture(id) : readThumb(id))

// ---------------------------------------------------------------- backup

export const backup = () => guideFile(get().entries, async (id) => ({ full: await readPicture(id), thumb: await readThumb(id) }))

/** Adds the entries of a backup to the guide. Of an entry that is in both, the one changed last stays. */
export async function restore(file: Blob): Promise<{ added: number; updated: number }> {
  if (get().state !== 'ready') throw Error('Your field guide could not be read. Restart the app to try again')
  const have = await pictureIds()
  const written: string[] = []
  let taken: Entry[] = []
  try {
    await readGuideFile(file, (entries) => {
      const own = new Map(get().entries.map((e) => [e.id, e]))
      taken = entries.filter((e) => e.changedAt > (own.get(e.id)?.changedAt ?? -1))
      return new Set(taken.flatMap((e) => e.photos.flatMap((p) => (have.has(p.id) ? [] : p.id))))
    }, async (picture) => { await writeGuide({ pictures: [picture] }); written.push(picture.id) })
    const kept = new Set(taken.flatMap((e) => e.photos.map((p) => p.id)))
    const own = new Map(get().entries.map((e) => [e.id, e]))
    const replaced = taken.flatMap((e) => own.get(e.id) ?? [])
    await writeGuide({ put: taken, dropPictures: replaced.flatMap((e) => e.photos.flatMap((p) => (kept.has(p.id) ? [] : p.id))) })
    const ids = new Set(taken.map((e) => e.id))
    set((s) => ({ entries: [...s.entries.filter((e) => !ids.has(e.id)), ...taken] }))
    return { added: taken.length - replaced.length, updated: replaced.length }
  } catch (err) {
    // Pictures without an entry would only take up space.
    if (written.length) await writeGuide({ dropPictures: written }).catch(() => {})
    throw err
  }
}

// ---------------------------------------------------------------- on the map

const MARK = 'pin:guide:'
export type Mark = MapPlace & { entry: string; category: Category; source: string }
const markId = (e: Entry, s: Sighting) => `${MARK}${e.id}:${s.id}`

/** A sighting as the map draws it. `source` keeps one from telemetry out of anything that goes to other players, see `fromTelemetry`. */
export function markOf(e: Entry, s: Sighting): Mark | null {
  const at = s.spot && markAt(s.spot, Date.now())
  if (!at) return null
  return {
    id: markId(e, s), entry: e.id, category: e.category, name: e.title, kind: 'poi', visualRadius: 0.00001, color: CATEGORIES[e.category].color, qtMarker: false,
    source: { showlocation: '/showlocation', map: 'Map surface', place: 'Map location', estimate: 'Estimated · field guide' }[s.spot!.by], ...at,
  }
}
registerPersonalLookup(MARK, (id) => {
  const [entry, sighting] = id.slice(MARK.length).split(':')
  const e = get().entries.find((x) => x.id === entry && x.system === useSystemStore.getState().systemId)
  const s = e?.sightings.find((x) => x.id === sighting)
  return (e && s && markOf(e, s)) ?? undefined
})

/** Runs something once the map of a star system is there. */
function onMapOf(system: string, then: () => void) {
  if (!isSystemId(system)) return
  const there = () => useSystemStore.getState().systemId === system && useNavStore.getState().ready
  if (there()) return then()
  useSystemStore.getState().setSystem(system)
  const off = useNavStore.subscribe(() => {
    if (useSystemStore.getState().systemId !== system) return off()
    if (there()) { off(); then() }
  })
}
/** Flies the map to the last sighting with a position, or to the world of the entry. */
export function locate(e: Entry) {
  onMapOf(e.system, () => {
    const nav = useNavStore.getState()
    const mark = [...e.sightings].reverse().map((s) => markOf(e, s)).find(Boolean)
    const id = mark?.id ?? (e.world && getBody(e.world.id)?.id)
    if (!id) return hint('This entry has no position on the map')
    nav.setSelectedBodyId(id)
    nav.requestFocus(id, mark ? { mode: 'site' } : undefined)
  })
}
export const flyToWorld = (system: SystemId, id: string) => onMapOf(system, () => { const nav = useNavStore.getState(); nav.setSelectedBodyId(id); nav.requestFocus(id) })
export function routeTo(e: Entry) {
  onMapOf(e.system, () => {
    const mark = [...e.sightings].reverse().map((s) => markOf(e, s)).find(Boolean)
    if (!mark) return hint('This entry has no position on the map')
    useNavStore.getState().setDestinationFromPlace(mark)
    hint(`Route set · ${e.title}`)
  })
}
