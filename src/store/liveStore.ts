import { create } from 'zustand'
import type { Answer, How, LiveEvent, Order, Problem } from '../../electron/services/live'
import { LIVE, type Fix, type Person, type Status } from '../../server/live'
import { MOST, POINTS, type Plan } from '../../server/ops'
import type { Km } from '../../server/rules'
import { getBody, registerPersonalLookup, type MapPlace } from '@/data/stanton'
import { globalOf } from '@/nav/danger'
import { isSurfaceOffset } from '@/nav/frames'
import { trackPointFor } from '@/nav/liveNav'
import { say } from '@/store/dangerStore'
import { useNavStore, type PlayerFix } from '@/store/navStore'
import { addFound, keepPlan, meIn, onLiveFind, openPlan, useOps } from '@/store/opsStore'
import { useSystemStore } from '@/store/systemStore'

/** The live session this player hosts or has joined. Nothing in here is saved, and no position leaves without `sharing`. */

export type Friend = Omit<Person, 'fix' | 'before'> & { /** Times are on this PC's clock. */ fix: (Fix & { at: number }) | null; before: (Fix & { at: number }) | null }
type State = {
  role: 'host' | 'guest' | null
  phase: 'off' | 'starting' | 'connecting' | 'waiting' | 'in' | 'back'
  code: string
  you: string
  crew: Friend[]
  waiting: { id: string; callsign: string }[]
  locked: boolean
  endsAt: number
  sharing: boolean
  status: Status
  /** The plan being hosted. */
  planId: string
  problem: string
  callsign: string
}
const NAME = 'sc-nav-callsign-v1'
const OFF = { role: null, phase: 'off', code: '', you: '', crew: [], waiting: [], locked: false, endsAt: 0, sharing: false, status: 'Ready', planId: '' } as const
function savedName() { try { return localStorage.getItem(NAME) ?? '' } catch { return '' } }
export const useLive = create<State>(() => ({ ...OFF, crew: [], waiting: [], problem: '', callsign: savedName() }))
const off = (problem = '') => useLive.setState({ ...OFF, crew: [], waiting: [], problem })

const PROBLEMS: Record<Problem, string> = {
  callsign: 'Enter a callsign first.',
  address: 'That address can’t be used. Enter this home’s address on the internet, or choose a network.',
  port: 'That port can’t be used. Choose another between 1024 and 65535.',
  code: 'That is not an invite code. Copy the whole code.',
  plan: 'This plan can’t be shared.',
  busy: 'The session was cancelled.',
  'router-none': 'No router answered. Turn on UPnP in the router’s settings, or open a port by hand.',
  'router-refused': 'The router did not open a port. Open one by hand, or let someone else host.',
  'router-shared': 'Your internet provider shares one address between customers, so nobody can reach this PC. Let someone else host.',
}
const OVER: Record<string, string> = {
  refused: 'The host did not let you in.', removed: 'The host removed you from the session.', ended: 'The host ended the session.', full: 'The session is full.', locked: 'The session is locked.',
  version: 'The host has a different version of the app. Update both.', unreachable: 'The host can’t be reached. Check that the session is open and the code is current.',
  code: 'The code does not fit this session. Ask for the current one.', lost: 'The connection to the host was lost.',
}
const order = async (o: Order): Promise<Answer> => (await window.scNav?.live?.(o)) ?? {}
const tell = (m: unknown) => void order({ do: 'say', m })

export const setCallsign = (callsign: string) => { useLive.setState({ callsign }); try { localStorage.setItem(NAME, callsign) } catch { /* Asked again next time. */ } }
export const networks = async () => (await order({ do: 'networks' })).networks ?? []

export async function hostSession(how: How, address?: string, port?: number) {
  const plan = openPlan(), { callsign, phase } = useLive.getState()
  if (!plan || phase !== 'off') return
  useLive.setState({ role: 'host', phase: 'starting', planId: plan.id, problem: '' })
  const { problem, code, you } = await order({ do: 'host', callsign, plan, how, address, port })
  // Stopped in the meantime.
  if (useLive.getState().phase !== 'starting') return
  if (problem || !code) return off(problem ? PROBLEMS[problem] : 'Sessions only work in the desktop app.')
  useLive.setState({ phase: 'in', code, you: you ?? '' })
  sayWho()
  // The plan may have changed while the router was busy.
  sendPlan()
}
export async function joinSession(code: string) {
  const { callsign, phase } = useLive.getState()
  if (phase !== 'off') return
  useLive.setState({ role: 'guest', phase: 'connecting', problem: '' })
  const { problem } = await order({ do: 'join', callsign, code })
  if (problem) off(PROBLEMS[problem])
}
/** Ends the session for everyone as the host, or leaves it. */
export function leaveSession(problem = '') {
  const live = useOps.getState().live
  void order({ do: 'stop' })
  off(problem)
  dropFriends()
  if (live) keepPlan(live)
}
export const approve = (id: string, yes: boolean) => void order({ do: 'approve', id, yes })
export const removeFriend = (id: string) => void order({ do: 'remove', id })
export const lock = (on: boolean) => void order({ do: 'lock', on })
export function setStatus(status: Status) { useLive.setState({ status }); sayWho() }
export function setSharing(sharing: boolean) {
  useLive.setState({ sharing })
  if (!sharing) tell({ t: 'fix', fix: null })
}

let saidAs: string | null = null
function sayWho() {
  saidAs = meIn(useOps.getState(), openPlan())?.id ?? null
  tell({ t: 'me', as: saidAs, status: useLive.getState().status })
}
let sent: Plan | undefined, timer: ReturnType<typeof setTimeout> | undefined
function sendPlan() {
  const plan = useOps.getState().plans.find((p) => p.id === useLive.getState().planId)
  if (!plan) return leaveSession()
  if (plan === sent) return
  sent = plan
  clearTimeout(timer)
  // Typing changes the plan with every letter.
  timer = setTimeout(() => void order({ do: 'plan', plan }), 400)
}

/**
 * A position the player asked the game for with /showlocation, ready to share. Positions from telemetry never qualify:
 * the game's terms keep telemetry on the player's own device.
 */
export function shareable(player: PlayerFix | null, system: string): Fix | null {
  if (!player || player.source !== 'clipboard') return null
  const ageMs = Math.max(0, Date.now() - player.at)
  if (ageMs >= LIVE.positionMs) return null
  const track = trackPointFor([player.x, player.y, player.z], player.at)
  const body = track.containerId ? getBody(track.containerId) : undefined
  return body && track.localKm && isSurfaceOffset(track.localKm, body)
    ? { system, body: body.id, km: track.localKm, ageMs } : { system, body: null, km: [player.x, player.y, player.z].map((v) => v / 1000) as Km, ageMs }
}

const dated = (fix: Fix | null) => fix && { ...fix, at: Date.now() - fix.ageMs }
function setCrew(crew: Person[]) {
  const before = useLive.getState()
  for (const p of crew) if (p.id !== before.you && p.status === 'Need help' && before.crew.find((f) => f.id === p.id)?.status !== 'Need help') say(`${p.callsign} needs help`, false, 10_000)
  useLive.setState({ crew: crew.map((p) => ({ ...p, fix: dated(p.fix), before: dated(p.before) })) })
}
function news(old: Plan | null, plan: Plan) {
  const fresh = old?.id === plan.id ? plan.points.filter((p) => !old.points.some((o) => o.id === p.id)) : []
  const me = meIn(useOps.getState(), plan)?.id
  const route = old?.id === plan.id && me ? plan.routes.find((r) => r.members.includes(me) && !old.routes.find((o) => o.id === r.id)?.members.includes(me)) : undefined
  // Only one line fits. A hazard goes first.
  if (route && !fresh.some((p) => p.kind === 'hazard')) return say(`You are on ${route.name}. Follow it from Operations, My part`, true, 8_000)
  if (fresh.length) say(`New ${POINTS[fresh[0].kind].toLowerCase()}: ${fresh[0].name}`, fresh[0].kind !== 'hazard', 8_000)
}
export function take(event: LiveEvent) {
  const live = useLive.getState()
  if (live.phase === 'off') return
  if (event.e === 'view') {
    const { crew, ...rest } = event.view
    const asking = rest.waiting.find((w) => !live.waiting.some((o) => o.id === w.id))
    if (asking) say(`${asking.callsign} wants to join`, true, 10_000)
    useLive.setState(rest)
    setCrew(crew)
  } else if (event.e === 'find') {
    const note = [event.point.note, `From ${event.by}`].filter(Boolean).join(' · ').slice(0, MOST.text)
    if (addFound(live.planId, { ...event.point, note }) && event.by !== live.callsign) say(`New ${POINTS[event.point.kind].toLowerCase()}: ${event.point.name}`, event.point.kind !== 'hazard', 8_000)
  } else if (event.e === 'in') useLive.setState({ you: event.you, endsAt: event.endsAt })
  else if (event.e === 'crew') setCrew(event.crew)
  else if (event.e === 'plan') {
    const old = useOps.getState().live
    useOps.setState({ live: event.plan })
    news(old, event.plan)
    if (!old) sayWho()
  } else if (event.e === 'ended') leaveSession('The session is over.')
  else if (event.state === 'over') leaveSession(OVER[event.why ?? 'lost'])
  else useLive.setState({ phase: event.state })
}

// ---------------------------------------------------------------- on the map

export const FRIEND_COLOR = '#7de0ff'
const MARK = 'pin:crew:'
export function markOfFriend(f: Friend, which: 'fix' | 'before' = 'fix'): MapPlace | null {
  const fix = f[which], at = fix && globalOf(fix, Date.now())
  if (!fix || !at || fix.system !== useSystemStore.getState().systemId || Date.now() - fix.at > LIVE.positionMs) return null
  const body = fix.body ? getBody(fix.body) : undefined
  return { id: MARK + f.id, name: f.callsign, kind: 'poi', visualRadius: 0.00001, color: FRIEND_COLOR, qtMarker: false, position: at, ...(body ? { containerId: body.id, containerName: body.name, localKm: fix.km } : {}) }
}
registerPersonalLookup(MARK, (id) => {
  const f = useLive.getState().crew.find((p) => MARK + p.id === id)
  return (f && markOfFriend(f)) ?? undefined
})
export function goToFriend(f: Friend, route = false) {
  if (f.fix && f.fix.system !== useSystemStore.getState().systemId) return useNavStore.getState().setHint('Open that star system first')
  const place = markOfFriend(f), nav = useNavStore.getState()
  if (!place) return
  if (route) return nav.setDestinationFromPlace(place)
  nav.setSelectedBodyId(place.id)
  nav.requestFocus(place.id, { mode: 'site' })
}
/** Nothing of the others stays behind, not even a route to where one of them was. */
function dropFriends() {
  const nav = useNavStore.getState()
  if (nav.destination?.id.startsWith(MARK)) nav.setDestination(null)
  for (const w of nav.waypoints) if (w.id.startsWith(MARK)) nav.removeWaypoint(w.id)
  if (nav.selectedBodyId?.startsWith(MARK)) nav.setSelectedBodyId(null)
}

export function startLive() {
  // A session from before the window was reloaded has nobody looking after it.
  void order({ do: 'stop' })
  const stops = [
    window.scNav?.onLive?.(take),
    useNavStore.subscribe((s, prev) => {
      const live = useLive.getState()
      if (s.player === prev.player || !live.sharing || live.phase === 'off') return
      const fix = shareable(s.player, useSystemStore.getState().systemId)
      if (fix) tell({ t: 'fix', fix })
    }),
    useOps.subscribe((s) => {
      const live = useLive.getState()
      if (live.phase !== 'in') return
      if (live.role === 'host') sendPlan()
      if ((meIn(s, openPlan(s))?.id ?? null) !== saidAs) sayWho()
    }),
    onLiveFind((point) => { tell({ t: 'find', point }); useNavStore.getState().setHint(`${point.name} sent to the group`) }),
  ]
  return () => stops.forEach((stop) => stop?.())
}
