import { create } from 'zustand'
import { SERVICE, say } from '@/store/dangerStore'
import { useShard } from '@/store/shardStore'
import { readEarlier, readListed, readMine, type Earlier, type Mission, type MissionPost, type MyMission, type Role, type Share } from '../../server/missions'
import { isHandle, isId } from '../../server/rules'

type State = {
  /** Open missions on the player's shard. */
  open: Mission[]
  mine: MyMission[]
  earlier: Earlier[]
  /** False when the service does not know about missions yet. */
  available: boolean
  busy: boolean
  error: string | null
}

const KEY = 'sc-nav-missions-v1'
const POLL_MS = 60_000

/** A number of its own, so that nothing links missions to the player's reports. */
function load(): string | null {
  try { const v = localStorage.getItem(KEY); return isId(v) ? v : null } catch { return null }
}
let reporter = load()
export const useMissions = create<State>(() => ({ open: [], mine: [], earlier: [], available: true, busy: false, error: null }))
const get = useMissions.getState

const REFUSED: Record<number, string> = {
  404: 'The mission is not there anymore', 409: 'That place was just taken, or the mission has started', 429: 'Too many missions at once or today. Finish one first, or try again tomorrow',
}
async function request(path: string, body?: object) {
  const res = await fetch(`${SERVICE}/v1/missions${path}`, {
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, reporter, shard: useShard.getState().code }) } : {}),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw Object.assign(new Error(`Mission service answered ${res.status}`), { status: res.status })
  return res.json() as Promise<{ missions: unknown; earlier?: unknown }>
}

const jobs = (n: number) => `${n} player${n === 1 ? '' : 's'}`
/** Says what changed since the last look. `quietly` is a mission the player just did something to. */
function news(before: MyMission[], after: MyMission[], quietly?: string) {
  for (const old of before) {
    if (old.id === quietly) continue
    const now = after.find((m) => m.id === old.id)
    const sum = (m: MyMission) => m.filled.escort + m.filled.gunner
    if (!now) { if (!old.own && old.state !== 'closed') say('A mission you accepted was called off', false, 12_000) }
    else if (!old.own && old.state === 'open' && now.state === 'active') say('Your mission has started. See Missions on the map', true, 12_000)
    else if (!old.own && old.state !== 'closed' && now.state === 'closed') say('Your mission has ended. Were you paid? Answer on the map', true, 12_000)
    else if (old.own && now.state === 'open' && sum(now) !== sum(old)) say(sum(now) > sum(old) ? `Someone accepted your mission: ${jobs(sum(now))} so far` : `Someone left your mission: ${jobs(sum(now))} left`, sum(now) > sum(old), 12_000)
  }
}
function take(answer: { missions: unknown; earlier?: unknown }, quietly?: string) {
  const mine = readMine(answer.missions)
  news(get().mine, mine, quietly)
  useMissions.setState({ mine, earlier: readEarlier(answer.earlier), available: true })
}

/** Counts what the player does. A look that began before it would bring back the old state. */
let acts = 0
export async function refreshMissions(list = true) {
  if (!SERVICE || get().busy) return
  const { code } = useShard.getState(), began = acts
  try {
    const [open, mine] = await Promise.all([list && code ? request(`?shard=${code}`) : null, reporter ? request('/mine', {}) : null])
    if (acts !== began || useShard.getState().code !== code) return
    if (mine) take(mine)
    if (list) useMissions.setState({ open: open ? readListed(open.missions) : [], available: true })
    useMissions.setState({ error: null })
  } catch (err) {
    if ((err as { status?: number }).status === 404) useMissions.setState({ available: false })
    else if (list) useMissions.setState({ error: 'Could not reach the mission service' })
  }
}

/** Does one thing to a mission. True when the service took it. */
async function act(path: string, body: Record<string, unknown> & { id?: string }) {
  if (get().busy) return false
  if (!reporter) {
    reporter = crypto.randomUUID()
    try { localStorage.setItem(KEY, reporter) } catch { /* Missions are then lost when the app closes. */ }
  }
  acts++
  useMissions.setState({ busy: true, error: null })
  try {
    take(await request(path, body), body.id)
    return true
  } catch (err) {
    useMissions.setState({ error: REFUSED[(err as { status?: number }).status ?? 0] ?? 'Could not reach the mission service' })
    return false
  } finally {
    useMissions.setState({ busy: false })
  }
}

/** A handle as typed: null for none, undefined when it can't be one. */
export function readHandle(text: string) {
  const handle = text.trim()
  return !handle ? null : isHandle(handle) ? handle : undefined
}
export const postMission = (m: Omit<MissionPost, 'id'>, handle: string | null) => act('', { mission: { ...m, id: crypto.randomUUID() }, handle })
export const acceptMission = async (id: string, role: Role, handle: string | null, share: Share) => {
  const ok = await act('/accept', { id, role, handle, ...(handle ? { share } : {}) })
  if (!ok) { const { error } = get(); await refreshMissions(); useMissions.setState({ error }) }
  return ok
}
export const leaveMission = (id: string) => act('/leave', { id })
export const startMission = (id: string, partial: boolean) => act('/start', { id, partial })
export const closeMission = (id: string) => act('/close', { id })
/** `stars` is null for a player who would rather not say. */
export const rateMission = (id: string, stars: number | null, paid = false) => act('/rate', { id, stars, paid })

/** Keeps an eye on missions the player is part of, until the returned function is called. Players without one cause no traffic. */
export function startMissions() {
  void refreshMissions(false)
  const poll = setInterval(() => { if (get().mine.length) void refreshMissions(false) }, POLL_MS)
  const moved = useShard.subscribe((s, prev) => { if (s.code !== prev.code) useMissions.setState({ open: [], earlier: [] }) })
  return () => { clearInterval(poll); moved() }
}
