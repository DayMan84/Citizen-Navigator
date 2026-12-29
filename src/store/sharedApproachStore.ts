import { create } from 'zustand'
import { fromShared, toShared, type Approach } from '@/nav/approach'
import { flyApproach, keepApproach, previewApproach, useApproaches } from '@/store/approachStore'
import { SERVICE } from '@/store/dangerStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { SIZES, readApproach, score, type ApproachReview, type ApproachState, type ApproachToReview, type LiveApproach, type SharedApproach, type Size, type Votes } from '../../server/approaches'
import { isId } from '../../server/rules'

/** One the player sent in, and what became of it. */
export type MyShared = SharedApproach & { state: ApproachState | 'unsent' }
type Saved = {
  reporter: string
  mine: MyShared[]
  /** Approved ones, for each star system looked at. */
  live: Record<string, LiveApproach[]>
  /** Copied into the player's own list from the community. */
  taken: string[]
  /** The player's own votes, for each approach and ship size. */
  voted: Record<string, Partial<Record<Size, boolean>>>
  /** The ship size to sort by and vote for. The player picks it: it is never read from telemetry. */
  size: Size | null
}
type State = Saved & {
  /** False until the service has answered once, as it may not know about approaches yet. */
  available: boolean
  canReview: boolean
  toReview: ApproachToReview[]
}

const KEY = 'sc-nav-shared-approaches-v1'
const TICK_MS = 5 * 60_000
/** New approaches are rare, and the free service has a daily limit. */
const FETCH_MS = 6 * 3600_000

const isSize = (v: unknown): v is Size => SIZES.includes(v as Size)
function readVotes(v: unknown): Votes {
  return Object.fromEntries(Object.entries((v ?? {}) as Votes).filter(([k, n]) => isSize(k) && Array.isArray(n) && n.length === 2 && n.every(Number.isInteger) && n[0] >= 0 && n[1] >= n[0] && n[1] > 0))
}
const readLive = (list: unknown): LiveApproach[] => (Array.isArray(list) ? list.flatMap((v) => { const a = readApproach(v); return a ? [{ ...a, votes: readVotes(v.votes) }] : [] }) : [])

function load(): Saved {
  const empty: Saved = { reporter: crypto.randomUUID(), mine: [], live: {}, taken: [], voted: {}, size: null }
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '') as Saved
    return {
      reporter: isId(v.reporter) ? v.reporter : empty.reporter,
      mine: v.mine.flatMap((m) => { const a = readApproach(m); return a ? [{ ...a, state: m.state }] : [] }),
      live: Object.fromEntries(Object.entries(v.live).map(([k, list]) => [k, readLive(list)])),
      taken: v.taken.filter(isId), voted: v.voted ?? {}, size: isSize(v.size) ? v.size : null,
    }
  } catch { return empty }
}
export const useSharedApproaches = create<State>(() => ({ ...load(), available: false, canReview: false, toReview: [] }))
const get = useSharedApproaches.getState
const hint = (text: string) => useNavStore.getState().setHint(text)

function save(patch: Partial<Saved>) {
  useSharedApproaches.setState(patch)
  const { reporter, mine, live, taken, voted, size } = get()
  try { localStorage.setItem(KEY, JSON.stringify({ reporter, mine, live, taken, voted, size })) } catch { hint('Could not save: storage is full') }
}
export const setShipSize = (size: Size | null) => save({ size })

async function call(path: string, body?: object) {
  const res = await fetch(`${SERVICE}/v1/approaches${path}`, {
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, reporter: get().reporter }) } : {}),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw Object.assign(new Error(`Approach service answered ${res.status}`), { status: res.status })
  return res.json() as Promise<Record<string, unknown>>
}
const statusOf = (err: unknown) => (err as { status?: number }).status

// ---------------------------------------------------------------- the list

const total = (v: Votes): [number, number] => Object.values(v).reduce<[number, number]>(([y, n], [yes, all]) => [y + yes, n + all], [0, 0])
/** Best first for a ship size. Those meant for smaller ships only are left out. */
export function ranked(list: LiveApproach[], size: Size | null, query = ''): LiveApproach[] {
  const words = query.trim().toLowerCase()
  const points = (a: LiveApproach) => score(size ? a.votes[size] ?? [0, 0] : total(a.votes))
  return list
    .filter((a) => (!size || !a.size || SIZES.indexOf(a.size) >= SIZES.indexOf(size)) && (!words || `${a.name} ${a.placeName} ${a.site.body ?? ''}`.toLowerCase().includes(words)))
    .map((a) => ({ a, p: points(a) })).sort((x, y) => y.p - x.p).map(({ a }) => a)
}

/** Copies one into the player's own list and starts it. */
export function flyShared(s: LiveApproach) {
  const own = useApproaches.getState().list.find((a) => a.id === s.id)
  const a = own ?? fromShared(s)
  if (!own && !keepApproach(a)) return hint('This approach can’t be saved. Check the free space on this computer.')
  if (!get().taken.includes(s.id)) save({ taken: [...get().taken, s.id].slice(-1000) })
  flyApproach(a)
}
/** False when it is in another star system. */
export function showShared(s: SharedApproach): boolean {
  if (s.system !== useSystemStore.getState().systemId) { hint('Open that star system first'); return false }
  previewApproach(fromShared(s))
  return true
}

/** Taken from the community, but no longer on its list. */
export const isWithdrawn = (id: string, system: string, s: State) => s.taken.includes(id) && s.available && !!s.live[system] && !s.live[system].some((a) => a.id === id)

export async function voteFor(id: string, good: boolean) {
  const { size, live, voted } = get()
  if (!size) return hint('Choose your ship size first')
  try {
    const votes = readVotes((await call('/vote', { id, size, good })).votes)
    save({
      voted: { ...voted, [id]: { ...voted[id], [size]: good } },
      live: Object.fromEntries(Object.entries(live).map(([k, list]) => [k, list.map((a) => (a.id === id ? { ...a, votes } : a))])),
    })
  } catch (err) {
    hint(statusOf(err) === 429 ? 'That is enough votes for today' : statusOf(err) === 409 ? 'This approach is no longer shared' : 'Could not reach the service')
  }
}

// ---------------------------------------------------------------- sharing

/** Whether this very approach was sent already. A changed one counts as new. */
export function alreadySent(a: Approach, mine: MyShared[]) {
  const next = toShared(a)
  if (typeof next === 'string') return false
  // The service tidies names and notes, and so does reading them back.
  const key = (s: SharedApproach) => JSON.stringify({ ...readApproach(s), id: '' })
  return mine.some((m) => m.state !== 'refused' && key(m) === key(next))
}

/** Sends an approach for approval. Gives back why it can't be, or null when it was taken. */
export function shareApproach(a: Approach): string | null {
  const next = toShared(a)
  if (typeof next === 'string') return next
  const good = readApproach(next)
  if (!good) return 'This approach can’t be shared. Check its name and numbers.'
  save({ mine: [{ ...good, state: 'unsent' }, ...get().mine] })
  hint(`Sending ${good.name} for approval`)
  // Once more, in case it was already on its way without this one.
  void syncApproaches().then(() => syncApproaches())
  return null
}

export async function withdrawApproach(id: string) {
  const own = get().mine.find((a) => a.id === id)
  if (!own) return
  if (own.state === 'waiting') {
    try { await call('/undo', { id }) } catch { return hint('Could not reach the service') }
  }
  save({ mine: get().mine.filter((a) => a.id !== id) })
}

const setState = (id: string, state: MyShared['state']) => save({ mine: get().mine.map((a) => (a.id === id ? { ...a, state } : a)) })
const fetched = new Map<string, number>()
let busy: Promise<void> | null = null

/** Sends what is waiting to go, and now and then fetches the approved ones of this star system. */
export function syncApproaches(force = false): Promise<void> {
  if (!SERVICE) return Promise.resolve()
  return (busy ??= (async () => {
    const system = useSystemStore.getState().systemId
    if (force || Date.now() - (fetched.get(system) ?? 0) >= FETCH_MS) {
      const live = readLive((await call(`?system=${system}`)).approaches)
      fetched.set(system, Date.now())
      useSharedApproaches.setState({ available: true })
      save({ live: { ...get().live, [system]: live } })
      if (get().mine.some((a) => a.state !== 'unsent')) {
        const states = new Map(((await call('/mine', {})).approaches as MyShared[]).map((a) => [a.id, a.state]))
        // Refused ones are forgotten after a while.
        save({ mine: get().mine.map((a) => (a.state === 'unsent' ? a : { ...a, state: states.get(a.id) ?? 'refused' })) })
      }
    }
    for (const { state: _s, ...approach } of get().mine.filter((a) => a.state === 'unsent')) {
      try {
        await call('', { approach })
        // Taken back while it was on its way.
        if (!get().mine.some((a) => a.id === approach.id)) await call('/undo', { id: approach.id })
        setState(approach.id, 'waiting')
        hint(`${approach.name} sent for approval`)
      } catch (err) {
        if (statusOf(err) === 400) { setState(approach.id, 'refused'); continue }
        if (statusOf(err) === 429) hint('The service takes no more approaches today. Yours will be sent later.')
        throw err
      }
    }
  })().catch((err) => {
    // An older service, which does not have them.
    if (statusOf(err) === 404) useSharedApproaches.setState({ available: false })
    console.warn('Shared approaches not up to date', err)
  }).finally(() => { busy = null }))
}

// ---------------------------------------------------------------- the owner's decisions

/** Asks the app to take one review step. The key stays in the app's other process. */
export async function reviewApproach(step: ApproachReview): Promise<boolean> {
  const answer = await window.scNav?.review?.(step, 'approaches')
  if (answer?.status !== 200) {
    hint(answer?.status === 403 ? 'The review key is not valid any more' : answer?.status === 409 ? 'This star system has as many approaches as it can hold' : 'Could not reach the service')
    return false
  }
  const rows = (answer.body as { approaches: ApproachToReview[] }).approaches
  useSharedApproaches.setState({ toReview: rows.flatMap((r) => { const [a] = readLive([r]); return a ? [{ ...a, state: r.state, saved: Number(r.saved), by: String(r.by) }] : [] }) })
  return true
}

/** Sends what could not be sent before, and looks for approaches to decide on. The list itself is fetched when it is opened. */
export function startSharedApproaches() {
  if (!SERVICE) return () => {}
  const check = async () => {
    if (!get().available) await syncApproaches()
    if (!get().available || !(await reviewApproach({ action: 'list' }))) return
    const n = get().toReview.filter((a) => a.state === 'waiting').length
    if (n) hint(`${n === 1 ? '1 landing approach is' : `${n} landing approaches are`} waiting for your approval, under Routes`)
  }
  void window.scNav?.canReview?.().then((yes) => { if (yes) { useSharedApproaches.setState({ canReview: true }); void check() } })
  if (get().mine.some((a) => a.state === 'unsent')) void syncApproaches()
  const tick = setInterval(() => { if (get().mine.some((a) => a.state === 'unsent')) void syncApproaches() }, TICK_MS)
  const look = setInterval(() => { if (get().canReview) void check() }, FETCH_MS / 6)
  return () => { clearInterval(tick); clearInterval(look) }
}
