import { create } from 'zustand'
import { distanceMeters, getBody, getPois, setPlayerPlaces, type MapPlace } from '@/data/stanton'
import { globalToLocalKm } from '@/nav/frames'
import { SERVICE } from '@/store/dangerStore'
import type { SurfacePick } from '@/store/mapToolsStore'
import { makePin } from '@/store/markerStore'
import { measuredBetween } from '@/store/measuredStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { PLACE_TYPES, readPlace, readWords, type PlaceReport, type PlaceState, type PlaceToReview, type Review } from '../../server/places'
import { isId, type Km } from '../../server/rules'

/** One of this player's own places, and what became of it. `kept` is one made with 0.3.0 that was worked out from telemetry, so it is not sent. */
export type MyPlace = PlaceReport & { state: PlaceState | 'unsent' | 'kept' }
type Saved = { reporter: string; mine: MyPlace[]; live: PlaceReport[] }
/** `how` is offered as the first words of the note. */
type Draft = Omit<PlaceReport, 'name' | 'type' | 'note'> & { how?: string; /** Measured at the place earlier, so its age does not matter. */ kept?: true }
type State = Saved & {
  /** Goes up when the places on the map change. */
  rev: number
  draft: Draft | null
  /** Only on the PC of the map's owner. */
  canReview: boolean
  toReview: PlaceToReview[]
  /** A place that is not approved yet, shown on the owner's own map only. */
  preview: PlaceReport | null
}

const KEY = 'sc-nav-places-v1'
const TICK_MS = 5 * 60_000
/** New places are rare, and the free service has a daily limit. */
const FETCH_MS = 6 * 3600_000
/** How long a /showlocation still says where the player is. */
const HERE_MS = 5 * 60_000
/** Closer than this to a mapped place, it is probably the same one. */
const SAME_KM = 1

const checked = (list: unknown): PlaceReport[] => (Array.isArray(list) ? list.flatMap((p) => readPlace(p, Date.now()) ?? []) : [])
function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '') as Saved
    const states = new Map(v.mine.map((p) => [p.id, p.state]))
    return { reporter: isId(v.reporter) ? v.reporter : crypto.randomUUID(), mine: checked(v.mine).map((p) => { const state = states.get(p.id) ?? 'waiting'; return { ...p, state: state === 'unsent' && p.source === 'estimated' ? 'kept' : state } }), live: checked(v.live) }
  } catch {
    return { reporter: crypto.randomUUID(), mine: [], live: [] }
  }
}
export const usePlaces = create<State>(() => ({ ...load(), rev: 0, draft: null, canReview: false, toReview: [], preview: null }))

function save(patch: Partial<Saved>) {
  usePlaces.setState(patch)
  const { reporter, mine, live } = usePlaces.getState()
  try { localStorage.setItem(KEY, JSON.stringify({ reporter, mine, live })) } catch { hint('Could not save: storage is full') }
}
const hint = (text: string) => useNavStore.getState().setHint(text)

// ---------------------------------------------------------------- on the map

/** The place as the map draws it. Null when its world is not loaded, or the app can't tell yet how that world turns. */
export function toMap(p: PlaceReport): MapPlace | null {
  const metres = p.km.map((v) => v * 1000) as Km
  const base = {
    id: `player:${p.id}`, name: p.name, kind: 'poi', visualRadius: 0.12, color: '#7ec8ff', qtMarker: false, tags: ['player-submitted'], fromPlayers: true as const,
    description: p.note || undefined, poiType: PLACE_TYPES[p.type],
  }
  if (p.frame === 'space') return { ...base, position: metres }
  const body = p.body ? getBody(p.body) : undefined
  if (!body?.radiusKm || (body.kind !== 'planet' && body.kind !== 'moon')) return null
  if (p.frame === 'unturned' && !body.rotationSpeedHours) return null
  const localKm = p.frame === 'ground' ? p.km : globalToLocalKm(metres, body, p.at)
  // Far off the ground, the world is not where the app thought it was when this was sent.
  if (body.shape !== 'asteroid' && Math.abs(Math.hypot(...localKm) / body.radiusKm - 1) > 0.05) return null
  return { ...base, containerId: body.id, containerName: body.name, localKm, position: body.position.map((v, i) => v + localKm[i] * 1000) as Km }
}

function show() {
  const { live, preview, rev } = usePlaces.getState()
  const system = useSystemStore.getState().systemId
  const list = [...live, ...(preview ? [preview] : [])].filter((p) => p.system === system)
  setPlayerPlaces(list.flatMap((p) => toMap(p) ?? []))
  usePlaces.setState({ rev: rev + 1 })
}

/** The nearest place already on the map, when it is close enough to be the same one. */
export function alreadyMapped(p: PlaceReport): { name: string; km: number } | null {
  const spot = toMap(p)
  if (!spot) return null
  return getPois().flatMap((o) => {
    if (o.id === spot.id || o.kind === 'orbital-marker' || o.containerId !== spot.containerId) return []
    const km = distanceMeters(o.position, spot.position) / 1000
    return km < SAME_KM ? [{ name: o.name, km }] : []
  }).sort((a, b) => a.km - b.km)[0] ?? null
}

// ---------------------------------------------------------------- sending places

const draftOf = (d: Omit<Draft, 'id' | 'system'>): Draft => ({ id: crypto.randomUUID(), system: useSystemStore.getState().systemId, ...d })

/** Starts a place at the ground under a right-click. */
export function submitSurface(pick: SurfacePick, how?: string) {
  usePlaces.setState({ draft: draftOf({ body: pick.bodyId, frame: 'ground', km: pick.localKm, source: 'map', at: pick.at, how }) })
}

/** Starts a place that was measured with /showlocation on an earlier visit. */
export function submitKept(system: string, { at, spot }: { at: number; spot: Pick<PlaceReport, 'body' | 'frame' | 'km'> }) {
  usePlaces.setState({ draft: { id: crypto.randomUUID(), system, ...spot, source: 'measured', at, kept: true } })
}

/** Starts a place where the player is. */
export function submitHere() {
  const fix = measuredBetween(Date.now() - HERE_MS)
  if (!useNavStore.getState().ready || !fix) return hint('Stand at the place and use /showlocation, then choose this again')
  const { containerId, localKm, position } = makePin([fix.x, fix.y, fix.z], fix.at, '')
  const body = containerId ? getBody(containerId) : undefined
  const km = position.map((v) => v / 1000) as Km
  usePlaces.setState({
    draft: draftOf({
      source: 'measured', at: fix.at,
      ...(!body || !localKm ? { body: null, frame: 'space', km }
        : body.rotationSpeedHours || body.shape === 'asteroid' ? { body: body.id, frame: 'ground', km: localKm } : { body: body.id, frame: 'unturned', km }),
    }),
  })
}
export const closeDraft = () => usePlaces.setState({ draft: null })

/** Sends the draft. Gives back what is wrong with it, or null when it was taken. */
export function submit(words: { name: string; type: string; note: string }): string | null {
  const { draft, mine } = usePlaces.getState()
  if (!draft) return null
  if (!readWords(words)) return 'Give the place a name of 2 to 60 characters.'
  const place = readPlace({ ...draft, ...words }, Date.now())
  if (!place) return 'This position can’t be sent. Use /showlocation again.'
  save({ mine: [{ ...place, state: 'unsent' }, ...mine] })
  closeDraft()
  hint(`Sending ${place.name} for approval`)
  // Once more, in case it was already on its way without this one.
  void syncPlaces().then(() => syncPlaces())
  return null
}

/** Takes back a place that is not on the map yet. */
export async function withdraw(id: string) {
  const own = usePlaces.getState().mine.find((p) => p.id === id)
  if (!own) return
  if (own.state === 'waiting') {
    try { await call('/v1/places/undo', { id }) } catch { return hint('Could not reach the service') }
  }
  save({ mine: usePlaces.getState().mine.filter((p) => p.id !== id) })
}

async function call(path: string, body?: object) {
  const res = await fetch(SERVICE + path, {
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, reporter: usePlaces.getState().reporter }) } : {}),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw Object.assign(new Error(`Place service answered ${res.status}`), { status: res.status })
  return res.json() as Promise<{ places: unknown[] }>
}

const setState = (id: string, state: MyPlace['state']) => save({ mine: usePlaces.getState().mine.map((p) => (p.id === id ? { ...p, state } : p)) })
let fetched = 0
let busy: Promise<void> | null = null

/** Sends what is waiting to go, and now and then fetches the approved places. */
export function syncPlaces(force = false): Promise<void> {
  if (!SERVICE) return Promise.resolve()
  return (busy ??= (async () => {
    for (const { state, ...place } of usePlaces.getState().mine.filter((p) => p.state === 'unsent')) {
      try {
        await call('/v1/places', { place })
        // Taken back while it was on its way.
        if (!usePlaces.getState().mine.some((p) => p.id === place.id)) await call('/v1/places/undo', { id: place.id })
        setState(place.id, 'waiting')
        hint(`${place.name} sent for approval`)
      } catch (err) {
        const status = (err as { status?: number }).status
        if (status === 400) setState(place.id, 'refused')
        if (status === 429) hint('The service takes no more places today. Yours will be sent later.')
        console.warn('Place not sent yet', state, err)
        break
      }
    }
    if (!force && Date.now() - fetched < FETCH_MS) return
    const live = checked((await call('/v1/places')).places)
    const waiting = usePlaces.getState().mine.some((p) => p.state === 'waiting')
    const states = waiting ? new Map((await call('/v1/places/mine', {})).places.map((p) => [(p as MyPlace).id, (p as MyPlace).state])) : null
    fetched = Date.now()
    // Refused places are forgotten after a while.
    save({ live, ...(states ? { mine: usePlaces.getState().mine.map((p) => (p.state === 'waiting' ? { ...p, state: states.get(p.id) ?? 'refused' } : p)) } : {}) })
    show()
  })().catch((err) => console.warn('Places not loaded', err)).finally(() => { busy = null }))
}

// ---------------------------------------------------------------- the owner's decisions

/** Asks the app to take one review step. The key stays in the app's other process. */
export async function review(step: Review): Promise<boolean> {
  const answer = await window.scNav?.review?.(step)
  if (answer?.status !== 200) {
    hint(answer?.status === 403 ? 'The review key is not valid any more' : 'Could not reach the service')
    return false
  }
  const rows = (answer.body as { places: PlaceToReview[] }).places
  const toReview = rows.flatMap((r) => { const p = readPlace(r, Date.now()); return p ? [{ ...p, state: r.state, saved: Number(r.saved), by: String(r.by) }] : [] })
  usePlaces.setState({ toReview })
  if (step.action !== 'list') {
    usePlaces.setState({ preview: null })
    // The public list is shared for half a minute, so take the owner's own instead.
    save({ live: toReview.filter((p) => p.state === 'live').map(({ state: _s, saved: _t, by: _b, ...p }) => p) })
    show()
  }
  return true
}

/** Shows a waiting place on this map only, and goes there. */
export function previewPlace(p: PlaceReport) {
  if (p.system !== useSystemStore.getState().systemId) return hint('Open that star system first')
  usePlaces.setState({ preview: p })
  show()
  const nav = useNavStore.getState()
  nav.setSelectedBodyId(`player:${p.id}`)
  nav.requestFocus(`player:${p.id}`, { mode: 'site' })
}

async function startReview() {
  if (!(await window.scNav?.canReview?.())) return
  usePlaces.setState({ canReview: true })
  if (!(await review({ action: 'list' }))) return
  const n = usePlaces.getState().toReview.filter((p) => p.state === 'waiting').length
  if (n) hint(`${n === 1 ? '1 location is' : `${n} locations are`} waiting for your approval, under Bookmarks`)
}

/** Keeps players' places on the map and up to date until the returned function is called. */
export function startPlaces() {
  // A new star system starts without them.
  const stop = useNavStore.subscribe((s, prev) => { if (s.ready && !prev.ready) { usePlaces.setState({ preview: null, draft: null }); show() } })
  if (useNavStore.getState().ready) show()
  if (!SERVICE) return stop
  const tick = setInterval(() => void syncPlaces(), TICK_MS)
  const look = setInterval(() => { if (usePlaces.getState().canReview) void review({ action: 'list' }) }, FETCH_MS / 6)
  void syncPlaces()
  void startReview()
  return () => { stop(); clearInterval(tick); clearInterval(look) }
}
