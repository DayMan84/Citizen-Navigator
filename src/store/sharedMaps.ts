import { create } from 'zustand'
import { getBody } from '@/data/stanton'
import { SurveyRaster, type LatLon, type Stroke, type SurveyObject } from '@/nav/survey'
import { ITEMS_MAX, pack, stack, unpack, workOf, WORK_MAX, type Painted } from '@/nav/surveyPack'
import type { RasterJob, RasterNews } from '@/nav/surveyRaster.worker'
import { paintAll } from '@/nav/surveyWork'
import { SERVICE } from '@/store/dangerStore'
import { makePin } from '@/store/markerStore'
import { useNavStore } from '@/store/navStore'
import { dropSent, keepLayer, keepSent, readLayer, readSent } from '@/store/sharedDb'
import { setShared, surveyCamera, useSurvey } from '@/store/surveyStore'
import { useSystemStore } from '@/store/systemStore'
import { DATA_MAX, type LayerState, type LayerToReview, type LiveMap, type MapReview, type MapVersion } from '../../server/maps'
import { isId } from '../../server/rules'

/** A map this player sent in. */
export type SentMap = { id: string; system: string; body: string; note: string; items: number; state: LayerState | 'unsent' }
type Choice = { n: number; layers: number[] }
type Saved = {
  reporter: string; on: boolean; live: LiveMap[]; mine: SentMap[]
  /** Older versions this player chose to see, by world. Others show the newest one. */
  pinned: Record<string, Choice>
}
type State = Saved & {
  versions: Record<string, MapVersion[]>
  /** The world whose map is being fetched. */
  loading: string | null
  /** How much of a world's map is drawn, from 0 to 1, while that is going on. */
  drawing: Record<string, number>
  /** Only on the PC of the map's owner. */
  canReview: boolean
  waiting: LayerToReview[]
  /** A map that is not approved yet, drawn on the owner's own map only. */
  preview: { layer: LayerToReview; painted: Painted } | null
}

const KEY = 'sc-nav-shared-maps-v1'
const TICK_MS = 5 * 60_000
/** New maps are rare, and the free service has a daily limit. */
const FETCH_MS = 6 * 3600_000
/** Longer layers than this are not read. More than DATA_MAX, which may change. */
const READ_MAX = 2_000_000

const isLive = (m: LiveMap) => typeof m?.system === 'string' && typeof m.body === 'string' && Number.isInteger(m.n) && Array.isArray(m.layers) && m.layers.every(Number.isInteger)
function load(): Saved {
  const fresh: Saved = { reporter: crypto.randomUUID(), on: true, live: [], mine: [], pinned: {} }
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '') as Saved
    return { ...fresh, ...v, reporter: isId(v.reporter) ? v.reporter : fresh.reporter, live: v.live.filter(isLive) }
  } catch { return fresh }
}
export const useSharedMaps = create<State>(() => ({ ...load(), versions: {}, loading: null, drawing: {}, canReview: false, waiting: [], preview: null }))
const get = useSharedMaps.getState
const set = useSharedMaps.setState
const hint = (text: string) => useNavStore.getState().setHint(text)
function save(patch: Partial<Saved>) {
  set(patch)
  const { reporter, on, live, mine, pinned } = get()
  try { localStorage.setItem(KEY, JSON.stringify({ reporter, on, live, mine, pinned })) } catch { hint('Could not save: storage is full') }
}
const systemNow = () => useSystemStore.getState().systemId
export const liveOf = (body: string) => get().live.find((m) => m.body === body && m.system === systemNow())

async function ask<T>(path: string, body?: string): Promise<T> {
  const res = await fetch(`${SERVICE}/v1/maps${path}`, { ...(body === undefined ? {} : { method: 'POST', body }), signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw Object.assign(new Error(`Map service answered ${res.status}`), { status: res.status, max: res.status === 413 ? ((await res.json().catch(() => null)) as { max?: number } | null)?.max : undefined })
  return res.json() as Promise<T>
}
const post = <T>(path: string, body: object) => ask<T>(path, JSON.stringify({ ...body, reporter: get().reporter }))

// ---------------------------------------------------------------- drawing

async function layer(n: number, radiusKm: number): Promise<Painted> {
  let data = await readLayer(n).catch(() => undefined)
  if (data === undefined) {
    ({ data } = await ask<{ data: string }>(`/layer/${n}`))
    if (typeof data !== 'string' || data.length > READ_MAX) data = ''
    await keepLayer(n, data).catch(() => {})
  }
  return (await unpack(data, radiusKm)) ?? { strokes: [], objects: [] }
}
const rest = () => new Promise((ok) => setTimeout(ok))
/** Paints the strokes. A large map takes many seconds, so that is done in a worker. Null once nobody waits for it. */
async function painted(strokes: Stroke[], radiusKm: number, wanted: () => boolean, tell: (done: number) => void) {
  if (typeof Worker !== 'undefined') {
    try { return await paintedAside(strokes, radiusKm, wanted, tell) } catch (err) { console.warn('Drawing the shared map in the page', err) }
  }
  const raster = new SurveyRaster(radiusKm)
  return (await paintAll(raster, strokes, async (done) => { tell(done); await rest(); return wanted() })) ? raster : null
}
function paintedAside(strokes: Stroke[], radiusKm: number, wanted: () => boolean, tell: (done: number) => void) {
  const worker = new Worker(new URL('../nav/surveyRaster.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<SurveyRaster | null>((ok, fail) => {
    worker.onerror = (e) => { e.preventDefault(); fail(Error(e.message || 'The worker did not start')) }
    worker.onmessage = ({ data }: MessageEvent<RasterNews>) => {
      if (!wanted()) ok(null)
      else if (typeof data === 'number') tell(data)
      else ok(new SurveyRaster(radiusKm, undefined, data))
    }
    worker.postMessage({ strokes, radiusKm } satisfies RasterJob)
  }).finally(() => worker.terminate())
}
/** Null once it is done. */
function tellDrawing(id: string, done: number | null) {
  const drawing = { ...get().drawing }
  if (done === null) delete drawing[id]
  else drawing[id] = done
  set({ drawing })
}

/** What is drawn now, or being made, for each world. */
const drawn = new Map<string, string>()
/** The worlds that are in view, being surveyed, or that the player is at. The others would only take up memory. */
const near = new Set<string>()

async function show(id: string, force = false) {
  const { on, pinned, preview } = get(), system = systemNow(), radiusKm = getBody(id)?.radiusKm
  const extra = preview?.layer.body === id && preview.layer.system === system ? preview : null
  const choice: Choice | undefined = on || extra ? (extra ? undefined : pinned[`${system}/${id}`]) ?? liveOf(id) : undefined
  const key = near.has(id) && radiusKm && (choice?.layers.length || extra) ? `${system}/${choice?.layers.join() ?? ''}/${extra?.layer.id ?? ''}` : ''
  if (!force && (drawn.get(id) ?? '') === key) return
  drawn.set(id, key)
  const wanted = () => drawn.get(id) === key
  if (!key || !radiusKm) return setShared(id, null)
  set({ loading: id })
  try {
    const layers: Painted[] = []
    for (const n of choice?.layers ?? []) {
      layers.push(await layer(n, radiusKm))
      if (!wanted()) return
    }
    const all = stack(extra ? [...layers, extra.painted] : layers)
    const raster = await painted(all.strokes, radiusKm, wanted, (done) => { if (wanted()) tellDrawing(id, done) })
    if (raster && wanted()) setShared(id, { ...all, raster })
  } catch (err) {
    console.warn('Shared map not loaded', err)
    // Tried again on the next look.
    if (wanted()) drawn.delete(id)
  } finally {
    // A newer round for this world tells its own progress.
    if (wanted() || !drawn.get(id)) tellDrawing(id, null)
    if (get().loading === id) set({ loading: null })
  }
}
const showAll = () => { for (const id of new Set([...near, ...drawn.keys()])) void show(id) }

export const setSharedOn = (on: boolean) => { save({ on }); showAll() }
/** Shows an older version on this computer, or the newest one again with null. */
export function pinVersion(body: string, v: Choice | null) {
  const pinned = { ...get().pinned }, key = `${systemNow()}/${body}`
  if (v) pinned[key] = { n: v.n, layers: v.layers }
  else delete pinned[key]
  save({ pinned })
  showAll()
}
export async function loadVersions(body: string) {
  if (!SERVICE) return
  try {
    // The service gives everyone the same answer for half a minute. The number asks for one that has the newest version.
    const { versions } = await ask<{ versions: MapVersion[] }>(`/${systemNow()}/${body}?v=${liveOf(body)?.n ?? 0}`)
    set({ versions: { ...get().versions, [body]: versions } })
  } catch (err) { console.warn('Versions not loaded', err) }
}

// ---------------------------------------------------------------- sending

/** Which strokes and objects of this player are on their way or on the map already. */
const sent = new Map<string, Set<string>>()
const isStroke = (v: Stroke | SurveyObject): v is Stroke => 'path' in v
/** An object that was moved after it was sent counts as new. */
const mark = (v: Stroke | SurveyObject) => (isStroke(v) ? v.id : `${v.id} ${v.lat} ${v.lon} ${v.long} ${v.wide} ${v.turn}`)

/** This player's edits of a world that nobody else has yet. */
export function unsentOf(body: string): (Stroke | SurveyObject)[] {
  const { strokes, objects } = useSurvey.getState()
  const gone = new Set(get().mine.flatMap((m) => (m.state === 'refused' ? [] : [...(sent.get(m.id) ?? [])])))
  return [...(strokes[body] ?? []), ...(objects[body] ?? [])].filter((v) => !gone.has(mark(v)))
}

/** Sends in this player's edits of a world. What does not fit in one go stays for the next. */
export async function submitMap(body: string, note: string): Promise<boolean> {
  const radiusKm = getBody(body)?.radiusKm, all = unsentOf(body)
  if (!radiusKm || !all.length) return false
  let part = all.slice(0, ITEMS_MAX), data = ''
  for (;;) {
    let fits = 0.5
    const strokes = part.filter(isStroke)
    if (workOf(strokes, radiusKm) <= WORK_MAX) {
      data = await pack({ strokes, objects: part.filter((v): v is SurveyObject => !isStroke(v)) })
      if (data.length <= DATA_MAX) break
      fits = Math.min(0.95, (DATA_MAX / data.length) * 0.97)
    }
    if (part.length === 1) { hint('One of these strokes is too large to send.'); return false }
    part = part.slice(0, Math.max(1, Math.floor(part.length * fits)))
  }
  const own: SentMap = { id: crypto.randomUUID(), system: systemNow(), body, note, items: part.length, state: 'unsent' }, marks = part.map(mark)
  try { await keepSent({ id: own.id, data, marks }) } catch { hint('Could not save: storage is full'); return false }
  sent.set(own.id, new Set(marks))
  save({ mine: [own, ...get().mine] })
  if (part.length < all.length) hint(`Sending the first ${part.length} of ${all.length} edits. Submit again to send the rest.`)
  // Once more, in case it was already on its way without this one.
  void syncMaps().then(() => syncMaps())
  return true
}

/** Takes back a map that is not approved yet, or takes a refused one off the list. */
export async function withdrawMap(id: string) {
  const own = get().mine.find((m) => m.id === id)
  if (!own) return
  if (own.state === 'waiting') {
    try { await post('/undo', { id }) } catch { return hint('Could not reach the service') }
  }
  forget(id)
}
function forget(id: string) {
  sent.delete(id)
  void dropSent(id).catch(() => {})
  save({ mine: get().mine.filter((m) => m.id !== id) })
}
const setState = (id: string, state: SentMap['state']) => save({ mine: get().mine.map((m) => (m.id === id ? { ...m, state } : m)) })

/** Cuts a map that was too large for the service into parts, in the order they were painted. Null when it can't be cut. */
async function split(own: SentMap, data: string, max: number): Promise<SentMap[] | null> {
  const all = await unpack(data, Infinity), items = all ? [...all.strokes, ...all.objects] : []
  const size = Math.min(Math.floor((items.length * max * 0.9) / data.length), Math.ceil(items.length / 2))
  if (items.length < 2 || !(size >= 1)) return null
  const parts: SentMap[] = []
  for (let i = 0; i < items.length; i += size) {
    const part = items.slice(i, i + size), id = crypto.randomUUID(), marks = part.map(mark)
    await keepSent({ id, data: await pack({ strokes: part.filter(isStroke), objects: part.filter((v): v is SurveyObject => !isStroke(v)) }), marks })
    sent.set(id, new Set(marks))
    parts.push({ ...own, id, items: part.length, state: 'unsent' })
  }
  return parts
}

let fetched = 0
let busy: Promise<void> | null = null
/** Sends what is waiting to go, and now and then asks which maps there are. */
export function syncMaps(force = false): Promise<void> {
  if (!SERVICE) return Promise.resolve()
  let again = false
  return (busy ??= (async () => {
    const todo = get().mine.filter((m) => m.state === 'unsent').reverse(), rows = todo.length ? new Map((await readSent()).map((r) => [r.id, r])) : null
    // A service that has no maps yet answers 400 to a map, as if the map were bad. This throws then, and it stays unsent.
    if (todo.length) await ask('')
    for (const { state: _state, ...own } of todo) {
      const row = rows!.get(own.id)
      if (!row) { forget(own.id); continue }
      try {
        await ask('', `${JSON.stringify({ ...own, reporter: get().reporter })}\n${row.data}`)
        // Taken back while it was on its way.
        if (!get().mine.some((m) => m.id === own.id)) await post('/undo', { id: own.id })
        setState(own.id, 'waiting')
        hint('Map sent for approval')
      } catch (err) {
        const { status, max } = err as { status?: number; max?: number }
        if (status === 413) {
          const parts = await split({ ...own, state: 'unsent' }, row.data, max && max > 0 ? max : row.data.length / 2)
          // The newest comes first in the list, and the oldest is sent first. Taken back in the meantime, there is nothing to replace.
          if (parts) {
            save({ mine: get().mine.flatMap((m) => (m.id === own.id ? [...parts].reverse() : [m])) })
            forget(own.id)
            hint(`This map is sent in ${parts.length} parts`)
            again = true
            break
          }
        }
        if (status === 400 || status === 413) setState(own.id, 'refused')
        if (status === 429) hint('The service takes no more maps today. Yours will be sent later.')
        if (status === 507) hint('The shared maps are full, so yours could not be sent.')
        console.warn('Map not sent yet', err)
        break
      }
    }
    if (!force && Date.now() - fetched < FETCH_MS) return
    const live = (await ask<{ maps: LiveMap[] }>('')).maps.filter(isLive)
    const states = get().mine.some((m) => m.state === 'waiting') ? new Map((await post<{ maps: SentMap[] }>('/mine', {})).maps.map((m) => [m.id, m.state])) : null
    fetched = Date.now()
    // Refused maps are forgotten after a while.
    save({ live, ...(states ? { mine: get().mine.map((m) => (m.state === 'waiting' ? { ...m, state: states.get(m.id) ?? 'refused' } : m)) } : {}) })
    showAll()
  })().catch((err) => console.warn('Shared maps not loaded', err)).finally(() => { busy = null; if (again) void syncMaps() }))
}

// ---------------------------------------------------------------- the owner's decisions

/** Asks the app to take one review step. The key stays in the app's other process. */
async function step(s: MapReview, quiet = false): Promise<Record<string, unknown> | null> {
  const answer = await window.scNav?.review?.(s, 'maps')
  if (answer?.status === 200) return answer.body as Record<string, unknown>
  if (quiet) return null
  hint(answer?.status === 403 ? 'The review key is not valid any more' : answer?.status === 409 ? 'This world has too many layers. Remove one first.' : answer?.status === 404 ? 'The service does not have this any more' : 'Could not reach the service')
  return null
}
/** `quiet` is for looks the owner did not ask for. */
export async function reviewMap(s: Exclude<MapReview, { action: 'look' }>, quiet = false): Promise<boolean> {
  const answer = await step(s, quiet) as { waiting: LayerToReview[]; live: LiveMap[] } | null
  if (!answer) return false
  set({ waiting: answer.waiting })
  if (s.action !== 'list') {
    set({ preview: null })
    // The public list is shared for half a minute, so take the owner's own instead.
    save({ live: answer.live.filter(isLive) })
    showAll()
  }
  return true
}

/** Draws a waiting map over the live one, on this computer only, and goes there. */
export async function previewMap(layer: LayerToReview | null) {
  if (!layer) { set({ preview: null }); return showAll() }
  const radiusKm = getBody(layer.body)?.radiusKm
  if (!radiusKm || layer.system !== systemNow()) return hint('Open that star system first')
  const answer = await step({ action: 'look', id: layer.id }) as { data: string } | null
  if (!answer) return
  const painted = await unpack(answer.data, radiusKm)
  // What a newer app made is shown as far as it goes, with a note, and can't be approved from here.
  if (!painted || (!painted.newer && painted.strokes.length + painted.objects.length !== layer.items)) return hint('This map is damaged or takes too long to draw. Refuse it.')
  set({ preview: { layer, painted } })
  showAll()
  const { spot, across } = extent(painted, radiusKm)
  surveyCamera.go(spot, across)
}
/** Roughly the middle of a map, and how much ground to have in view for all of it. */
function extent({ strokes, objects }: Painted, radiusKm: number): { spot: LatLon; across: number } {
  const all = [...strokes.map((s) => ({ lat: s.path[0], lon: s.path[1], km: s.radiusKm * 2 })), ...objects.map((o) => ({ lat: o.lat, lon: o.lon, km: o.long / 500 }))]
  const lats = all.map((p) => p.lat).sort((a, b) => a - b), lons = all.map((p) => p.lon).sort((a, b) => a - b), mid = all.length >> 1
  const spot = { lat: lats[mid], lon: lons[mid] }, perDegree = (Math.PI * radiusKm) / 180
  const reach = all.reduce((most, p) => Math.max(most, p.km + 2 * perDegree * Math.hypot(p.lat - spot.lat, (p.lon - spot.lon) * Math.cos((spot.lat * Math.PI) / 180))), 0)
  return { spot, across: Math.min(reach * 1.6, perDegree * 360) }
}

async function startReview() {
  if (!(await window.scNav?.canReview?.())) return
  set({ canReview: true })
  if (!(await reviewMap({ action: 'list' }, true))) return
  const n = get().waiting.length
  if (n) hint(`${n === 1 ? '1 painted map is' : `${n} painted maps are`} waiting for your approval, in survey mode`)
}

/** Keeps the shared maps of nearby worlds drawn and up to date until the returned function is called. */
export function startSharedMaps() {
  if (!SERVICE) return () => {}
  let looked = 0
  const look = () => {
    const { inView, bodyId } = useSurvey.getState(), { player, ready } = useNavStore.getState()
    const at = ready && player ? makePin([player.x, player.y, player.z], player.at, '').containerId : undefined
    const now = new Set([inView, bodyId, at].filter((v): v is string => Boolean(v)))
    if (now.size === near.size && [...now].every((id) => near.has(id))) return
    near.clear()
    for (const id of now) near.add(id)
    showAll()
  }
  const stops = [
    useSurvey.subscribe((s, was) => { if (s.inView !== was.inView || s.bodyId !== was.bodyId) look() }),
    useNavStore.subscribe((s, was) => {
      if (s.ready !== was.ready) { set({ preview: null, versions: {} }); near.clear(); showAll(); look() }
      // Flying from world to world takes longer than this.
      else if (s.player !== was.player && Date.now() - looked > 10_000) { looked = Date.now(); look() }
    }),
  ]
  const tick = setInterval(() => void syncMaps(), TICK_MS)
  const list = setInterval(() => { if (get().canReview) void reviewMap({ action: 'list' }, true) }, FETCH_MS / 6)
  void readSent().then((rows) => { for (const r of rows) sent.set(r.id, new Set(r.marks)); set({ mine: [...get().mine] }) }).catch(() => {}).then(() => syncMaps())
  void startReview()
  look()
  return () => { stops.forEach((stop) => stop()); clearInterval(tick); clearInterval(list) }
}
