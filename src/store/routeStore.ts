import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { getBody } from '@/data/stanton'
import { loadOres, type Ore } from '@/data/ores'
import { findShip, loadShips, type Ship } from '@/data/ships'
import { useTelemetry } from '@/hooks/useTelemetry'
import { useTrip } from '@/hooks/useTrip'
import { WARN_KM, globalOf } from '@/nav/danger'
import { currentGlobalPosition } from '@/nav/frames'
import { formatEta, remainingTargets } from '@/nav/liveNav'
import { DEFAULT_MIX, MODES, driveFor, legRisk, placeAreas, planRoutes, saferRoute, toPlan, type Learned, type Leg, type Mix, type PlanInput, type Route, type RouteMode, type Stop } from '@/nav/routePlan'
import { resolve } from '@/nav/telemetry'
import { useDanger } from '@/store/dangerStore'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useSystemStore } from '@/store/systemStore'
import type { Area } from '../../server/rules'

type Vec3 = [number, number, number]
export type Reroute = 'ask' | 'auto' | 'off'
/** News about the route being followed. `route` is missing when nothing safer was found. */
export type Offer = { ids: string[]; at: number; until: number; title: string; lines: string[]; route?: { plan: ReturnType<typeof toPlan> } }

const OFFER_MS = 90_000
/** A detour has to take away at least this much danger. */
const SAFER = 0.3

type State = {
  prefer: RouteMode
  mix: Mix
  /** Plan every new destination with the preference. */
  always: boolean
  reroute: Reroute
  /** What was measured in the player's own jumps, by ship. */
  learned: Record<string, Learned>
  offer: Offer | null
  set: (patch: Partial<Pick<State, 'prefer' | 'mix' | 'always' | 'reroute'>>) => void
}

export const useRoutes = create<State>()(persist((set) => ({
  prefer: 'fastest', mix: DEFAULT_MIX, always: false, reroute: 'ask', learned: {}, offer: null, set: (patch) => set(patch),
}), {
  name: 'sc-nav-routes-v1',
  partialize: ({ prefer, mix, always, reroute, learned }) => ({ prefer, mix, always, reroute, learned }),
  merge: (saved, now) => {
    const s = (saved ?? {}) as Partial<State>
    return { ...now, ...s, prefer: MODES.includes(s.prefer!) ? s.prefer! : now.prefer, mix: { ...DEFAULT_MIX, ...s.mix } }
  },
}))

let ships: Ship[] = []
let ores: Ore[] = []
/** Reads the ship and ore figures. Without them routes still work, with typical ones. */
export const loadFigures = () => Promise.all([
  loadShips().then((v) => { ships = v }, (err) => console.warn(err)),
  loadOres().then((v) => { ores = v.ores }, (err) => console.warn(err)),
])

/** The drive of a ship by its code and name, with what was learned from flying it. */
export const driveOf = (key: string, name: string) => driveFor(ships, findShip(ships, key) ? key : name, null, useRoutes.getState().learned[name])

export function currentDrive() {
  const { frame } = useTelemetry.getState()
  return driveFor(ships, frame?.ship, frame?.flight?.quantum, useRoutes.getState().learned[frame?.ship ?? ''])
}

/** Everything the planner needs to know now. Null without a position or a destination. */
export function planInput(now = Date.now()): PlanInput | null {
  const { player, destination, waypoints } = useNavStore.getState()
  if (!player || !destination) return null
  const { ore, oreMap } = useOverlayStore.getState()
  const stops = [...waypoints, destination].map((w, i): Stop => {
    const place = getBody(w.id)
    return { id: w.id, name: w.name, place, position: place ? currentGlobalPosition(place, now) : w.position, ...(i < waypoints.length ? { stop: 'waypoint' as const } : {}) }
  })
  return { from: [player.x, player.y, player.z], stops, system: useSystemStore.getState().systemId, now, drive: currentDrive(), areas: useDanger.getState().areas, ores, ore: oreMap && ore ? ore : undefined }
}

export function follow(route: Route, input: PlanInput) {
  useNavStore.getState().chooseRoute(toPlan(input.from, route, input.now))
  accept()
}

// ---------------------------------------------------------------- danger on the way

/** Reports the player has had a chance to see, so only later ones are news. */
let known = new Set<string>()
const accept = () => {
  known = new Set(useDanger.getState().areas.map((a) => a.id))
  if (useRoutes.getState().offer) useRoutes.setState({ offer: null })
}

/** What is left of the route, from where the player is now. */
function path(now: number): Leg[] {
  const { player, destination, waypoints, qtPlan } = useNavStore.getState()
  if (!player || !destination) return []
  let from: Vec3 = [player.x, player.y, player.z]
  return remainingTargets(waypoints, destination, qtPlan).map((t) => {
    const to = t.place ? currentGlobalPosition(t.place, now) : t.position
    const leg: Leg = { from, to, kind: t.place?.qtMarker ? 'jump' : 'fly' }
    from = to
    return leg
  })
}

const where = (a: Area) => (a.body ? `at ${getBody(a.body)?.name ?? a.body}` : 'in open space')

/** Looks for new reports on the route, and for a way round them. */
export function checkRoute(now = Date.now()) {
  const { reroute, offer } = useRoutes.getState()
  const { areas } = useDanger.getState()
  const nav = useNavStore.getState()
  if (offer && (now > offer.until || !offer.ids.some((id) => areas.some((a) => a.id === id)))) useRoutes.setState({ offer: null })
  const { player } = nav
  if (reroute === 'off' || !player || !nav.destination || player.label === 'LAST KNOWN') return
  const system = useSystemStore.getState().systemId
  // The warning for areas close by already covers the ones the player is in.
  const far = (a: Area) => { const at = globalOf(a, now); return at && Math.hypot(at[0] - player.x, at[1] - player.y, at[2] - player.z) > WARN_KM * 1000 }
  const unseen = areas.filter((a) => !known.has(a.id) && a.system === system)
  const fresh = unseen.filter(far)
  for (const a of unseen) if (!fresh.includes(a)) known.add(a.id)
  if (!fresh.length) return
  const legs = path(now)
  const news = placeAreas(fresh, system, now)
  const hits = legs.map((leg) => legRisk(leg, news))
  const ids = [...new Set(hits.flatMap((h) => h.ids))]
  if (!ids.length) return

  const jumping = player.label === 'QUANTUM'
  const input = planInput(now)!
  let first: Vec3 | null = null
  if (jumping) {
    const target = resolve(useTelemetry.getState().frame?.qt?.target)
    const next = remainingTargets(nav.waypoints, nav.destination, nav.qtPlan)[0]
    // Going somewhere else than the route says, so wait and see where this jump ends.
    if (!target || target.id !== next?.id) return
    if (!legs.slice(1).length || hits[0].ids.length) {
      for (const id of ids) known.add(id)
      return tell(ids, fresh, now, [hits[0].ids.length ? 'This jump leads there' : 'No way round it'])
    }
    first = legs[0].to
  }
  for (const id of ids) known.add(id)
  const all = placeAreas(areas, system, now)
  const total = (list: Leg[], placed: typeof all) => list.reduce((sum, leg) => sum + legRisk(leg, placed).risk, 0)
  if (first) {
    // The new route starts where the jump ends.
    const at = nav.waypoints.findIndex((w) => w.id === remainingTargets(nav.waypoints, nav.destination, nav.qtPlan)[0].id)
    Object.assign(input, { from: first, stops: input.stops.slice(at + 1) })
  }
  // Stops the route planner added are kept, unless the danger is there.
  const extra = nav.chosen?.hops.filter((h) => h.stop && h.stop !== 'waypoint' && getBody(h.id)) ?? []
  const safeStops = extra.filter((h) => !legRisk({ from: h.position, to: h.position, kind: 'jump' }, news).ids.length)
  const order = nav.chosen?.hops.map((h) => h.id) ?? []
  const rank = (id: string) => { const i = order.indexOf(id); return i < 0 ? order.length : i }
  const skip = first ? remainingTargets(nav.waypoints, nav.destination, nav.qtPlan)[0].id : ''
  input.stops = [...input.stops.slice(0, -1), ...safeStops.filter((h) => h.id !== skip).map((h) => ({ id: h.id, name: h.name, position: h.position, place: getBody(h.id), stop: h.stop, note: h.note }))]
    .sort((a, b) => rank(a.id) - rank(b.id)).concat(input.stops.slice(-1))
  const safer = saferRoute(input)
  const ahead = first ? legs.slice(1) : legs
  const around = safer.hops.map((h, i): Leg => ({ from: i ? safer.hops[i - 1].position : input.from, to: h.position, kind: h.kind }))
  // It has to help against the new report, and not lead into an older one instead.
  if (safer.dry || total(ahead, news) - total(around, news) < SAFER || safer.risk > total(ahead, all)) return tell(ids, fresh, now, ['No safer way found'])
  const plan = toPlan(input.from, safer, now)
  if (first) {
    const { id, name, qtMarker, stop } = nextHop()
    plan.hops.splice(1, 0, { id, name, position: first, role: stop ? 'waypoint' : 'qt', distanceFromPrev: 0, qtMarker, stop })
  }
  const via = safer.hops.slice(0, -1).map((h) => h.name).join(', ')
  tell(ids, fresh, now, [`Safer way ${via ? `by ${via}` : 'straight there'}`, `About ${formatEta(safer.seconds)}${jumping ? ' after this jump' : ''}`], plan)
}

function nextHop() {
  const { waypoints, destination, qtPlan } = useNavStore.getState()
  const t = remainingTargets(waypoints, destination, qtPlan)[0]
  return { id: t.id, name: t.name, qtMarker: Boolean(t.place?.qtMarker), stop: waypoints.some((w) => w.id === t.id) ? 'waypoint' as const : undefined }
}

function tell(ids: string[], fresh: Area[], now: number, lines: string[], plan?: ReturnType<typeof toPlan>) {
  const area = fresh.find((a) => a.id === ids[0])!
  const offer: Offer = { ids, at: now, until: now + OFFER_MS, title: 'Danger on your route', lines: [`${area.kind === 'pvp' ? 'PvP' : 'Griefing'} reported ${where(area)}`, ...lines], ...(plan ? { route: { plan } } : {}) }
  if (plan && useRoutes.getState().reroute === 'auto') {
    useNavStore.getState().chooseRoute(plan)
    useRoutes.setState({ offer: { ...offer, title: 'Route changed', route: undefined, until: now + 20_000 } })
  } else useRoutes.setState({ offer })
}

/** Yes or no to the way round. True when there was something to answer. */
export function answerOffer(yes: boolean) {
  const { offer } = useRoutes.getState()
  if (!offer) return false
  if (yes && offer.route) useNavStore.getState().chooseRoute(offer.route.plan)
  useRoutes.setState({ offer: null })
  return true
}

// ----------------------------------------------------------------

/** Two readings this close together mean the ship has stopped speeding up. */
const STEADY = 0.003
/** Plans new destinations, watches the route and learns how the ship jumps, until the returned function is called. */
export function startRouting() {
  void loadFigures()
  let goal = ''
  const nav = useNavStore.subscribe((s, prev) => {
    if (s.destination === prev.destination && s.waypoints === prev.waypoints && s.player === prev.player) return
    const id = s.destination?.id ?? ''
    if (id !== goal) {
      // Wait for a position before planning.
      if (id && !s.player) return
      goal = id
      accept()
      const { always, prefer, mix } = useRoutes.getState()
      const input = id && always && !s.chosen ? planInput() : null
      if (input) follow(planRoutes(input, prefer, mix, [prefer])[0], input)
    } else if (prev.player?.label === 'QUANTUM' && s.player?.label !== 'QUANTUM') checkRoute()
  })
  const danger = useDanger.subscribe((s, prev) => { if (s.areas !== prev.areas) checkRoute() })
  const tick = setInterval(() => { if (useRoutes.getState().offer) checkRoute() }, 1000)

  let seen = 0, best = 0
  const learn = useTrip.subscribe(({ trip }) => {
    const { frame, range } = useTelemetry.getState()
    if (trip?.travelling && !trip.wormhole) {
      const v = trip.speed ?? 0
      if (v > 1e7 && Math.abs(v - seen) < v * STEADY) best = Math.max(best, v)
      seen = v
      return
    }
    if (!seen || !frame?.ship) return
    const { learned } = useRoutes.getState(), old = learned[frame.ship]
    const fuel = frame.flight?.quantum
    const fullM = range && fuel ? range / fuel : old?.fullM
    useRoutes.setState({ learned: { ...learned, [frame.ship]: { ...old, ...(best ? { speed: best } : {}), ...(fullM ? { fullM } : {}) } } })
    seen = best = 0
  })
  return () => { nav(); danger(); learn(); clearInterval(tick) }
}
