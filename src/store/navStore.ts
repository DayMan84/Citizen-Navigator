import { create } from 'zustand'
import type { MapPlace } from '@/data/types'
import { distanceMeters, getBody } from '@/data/stanton'
import { isOrbitalAroundContainer, type FocusMode } from '@/map/localView'
import { DEFAULT_POI_FILTERS, isSiteZoomable, type PoiFilterKey } from '@/map/poiFilters'
import { planQtRoute, type QtHop, type QtRoutePlan } from '@/nav/qtRoute'
import { useOverlayStore } from '@/store/overlayStore'
import { currentGlobalPosition } from '@/nav/frames'
import {
  arrivalRadiusM,
  computeNavStatus,
  remainingTargets,
  trackPointFor,
  type TrackPoint,
} from '@/nav/liveNav'

export type PlayerFix = {
  x: number
  y: number
  z: number
  source: 'clipboard' | 'log' | 'manual' | 'telemetry'
  at: number
  label?: string
}

export type Waypoint = {
  id: string
  name: string
  position: [number, number, number]
  bodyId?: string
  qtMarker?: boolean
}

/** Whose route leads: one the player picked, the passenger flight's, or the one set in the game. */
export type Lead = 'own' | 'flight' | 'game'
type Route = { destination: Waypoint | null; waypoints: Waypoint[]; chosen: QtRoutePlan | null }

type NavState = {
  ready: boolean
  player: PlayerFix | null
  destination: Waypoint | null
  /** Ordered multi-leg waypoints (destination is separate final). */
  waypoints: Waypoint[]
  selectedBodyId: string | null
  /** Bumped nonce so repeated focuses on the same body still animate. */
  focusRequest: { id: string; mode: FocusMode; nonce: number } | null
  interactive: boolean
  hint: string | null
  logStatus: string | null
  dataNote: string | null
  qtPlan: QtRoutePlan | null
  /** The route picked in the planner. `qtPlan` is what is left of it. */
  chosen: QtRoutePlan | null
  infoOpen: boolean
  poiFilters: Record<PoiFilterKey, boolean>
  /** Recent player fixes (newest last) for speed, heading, trail and ETA. */
  track: TrackPoint[]
  /** Remove waypoints automatically once the player is within arrival range. */
  autoAdvance: boolean
  /** Destination id the player has arrived at (cleared when destination changes). */
  arrivedId: string | null
  lead: Lead
  /** The player's own route, which comes back once the passenger flight no longer needs the way. */
  aside: Route | null
  /** Where the game's own navigation goes, while another route leads. */
  gameGoal: Waypoint | null
  /** All stops of the route last set in the game. Its quantum target moves along these by itself. */
  gameStops: string[]
  /** A destination was set in the game, and it has not said yet which. */
  gameUnknown: boolean
  /** The last jump to the game's destination is over, so the next one goes somewhere else. */
  gameDone: boolean
  /** The player took the passenger flight's route off the map. */
  flightOff: boolean
  setAutoAdvance: (v: boolean) => void
  clearTrack: () => void
  setReady: (v: boolean) => void
  setPlayer: (fix: PlayerFix) => void
  setDestination: (wp: Waypoint | null) => void
  addWaypoint: (wp: Waypoint) => void
  removeWaypoint: (id: string) => void
  moveWaypoint: (id: string, dir: -1 | 1) => void
  clearRoute: () => void
  setSelectedBodyId: (id: string | null) => void
  requestFocus: (id: string, opts?: { mode?: FocusMode }) => void
  clearFocus: () => void
  setInteractive: (v: boolean) => void
  setHint: (msg: string | null) => void
  setLogStatus: (msg: string | null) => void
  setDataNote: (msg: string | null) => void
  setDestinationFromPlace: (place: MapPlace) => void
  /** Replace the active route: last place is destination, earlier ones are waypoints. */
  setRouteFromPlaces: (places: MapPlace[], lead?: Lead) => void
  /**
   * The route set in the game. One the player has just `picked` there leads, and a route of their own waits. Otherwise
   * it leads only when nothing else does, and is marked beside the other route.
   */
  setGameRoute: (places: MapPlace[], picked?: boolean) => void
  /** The old destination from the game is no longer where the player goes. */
  setGameUnknown: () => void
  /** The game has no route any more. The player's own one stays. */
  endGameRoute: () => void
  /** The passenger flight leads. A route of the player's own that is still under way waits. `from` is where the flight starts. */
  leadFlight: (places: MapPlace[], from?: string) => void
  /** The route that waits leads again. */
  resumeAside: () => void
  /** The flight is over: its stops go, and the player's own ones stay. `ids` are all the places of the flight. */
  endFlight: (ids: string[]) => void
  appendPlaceAsWaypoint: (place: MapPlace) => void
  recomputeQtPlan: () => void
  /** Follow a route from the planner, or null for the app's own plan. */
  chooseRoute: (plan: QtRoutePlan | null) => void
  /** Leave out the next place on the chosen route. */
  skipHop: () => void
  setInfoOpen: (open: boolean) => void
  setPoiFilter: (key: PoiFilterKey, enabled: boolean) => void
  setAllPoiFilters: (enabled: boolean) => void
}

function toWaypoint(place: MapPlace): Waypoint {
  return {
    id: place.id,
    name: place.name,
    position: place.position,
    bodyId: place.id,
    qtMarker: place.qtMarker,
  }
}

/** What is left of the chosen route and its waypoints. Null when it no longer leads where the player wants to go. */
function remaining(plan: QtRoutePlan, { player, destination, waypoints, autoAdvance }: NavState) {
  if (!player || plan.hops.at(-1)?.id !== destination?.id) return null
  const own = (hops: QtHop[]) => hops.filter((h) => h.stop === 'waypoint').map((h) => h.id)
  let hops = plan.hops.slice(1)
  // Waypoints gone from the start of the list were reached, along with everything before them.
  const listed = own(hops), gone = listed.length - waypoints.length
  if (gone < 0 || listed.slice(gone).join() !== waypoints.map((w) => w.id).join()) return null
  if (gone) hops = hops.slice(hops.findIndex((h) => h.id === listed[gone - 1]) + 1)

  const here: [number, number, number] = [player.x, player.y, player.z]
  const at = (h: QtHop) => { const place = getBody(h.id); return place ? currentGlobalPosition(place, player.at) : h.position }
  let reached = 0
  if (player.label !== 'QUANTUM' && player.label !== 'LAST KNOWN') {
    // Without auto-advance the player ticks off their own waypoints, so nothing past the next one counts.
    const own = autoAdvance ? -1 : hops.findIndex((h) => h.stop === 'waypoint')
    for (const [i, h] of hops.slice(0, own < 0 ? -1 : own).entries()) {
      const radius = arrivalRadiusM(getBody(h.id))
      if (distanceMeters(here, at(h)) > radius) continue
      // Passing a later place does not count while a stop before it is still to come, as a route can use one marker twice.
      // Only the player's own waypoint goes before extra stops, unless one of those is right there.
      const early = hops.slice(reached, i).some((e) => e.stop === 'waypoint' || (e.stop && (h.stop !== 'waypoint' || distanceMeters(at(e), at(h)) <= radius)))
      if (!early) reached = i + 1
    }
  }
  const done = new Set(own(hops.slice(0, reached)))
  let prev = here
  hops = hops.slice(reached).map((h) => {
    const position = at(h)
    const hop = { ...h, position, distanceFromPrev: distanceMeters(prev, position) }
    prev = position
    return hop
  })
  return {
    waypoints: done.size ? waypoints.filter((w) => !done.has(w.id)) : waypoints,
    plan: { ...plan, computedAt: player.at, hops: [{ ...plan.hops[0], position: here }, ...hops], totalDistance: hops.reduce((sum, h) => sum + h.distanceFromPrev, 0) },
  }
}

/** Nothing of its own, for a route that replaces all others. */
const NO_ROUTE = { destination: null, waypoints: [], qtPlan: null, chosen: null, arrivedId: null, lead: 'own' as Lead }

/** Whether the player is right at the last stop of the route. The arrival radius is too wide to call off the way to a landing pad. */
const CLOSE_M = 1500
export function atEnd({ player, destination, waypoints }: Pick<NavState, 'player' | 'destination' | 'waypoints'>) {
  if (!player || !destination || waypoints.length || player.label === 'LAST KNOWN' || player.label === 'QUANTUM' || player.label === 'APPROXIMATE') return false
  const place = getBody(destination.id), world = place?.kind === 'planet' || place?.kind === 'moon'
  const there = place ? currentGlobalPosition(place, player.at) : destination.position
  return distanceMeters([player.x, player.y, player.z], there) <= (world ? arrivalRadiusM(place) : Math.min(CLOSE_M, arrivalRadiusM(place)))
}
/** With no route left in the app, the one in the game leads. */
const followGame = (s: NavState): Partial<NavState> => (s.gameGoal
  ? { ...NO_ROUTE, destination: s.gameGoal, lead: 'game', gameGoal: null, ...recompute({ ...s, ...NO_ROUTE, destination: s.gameGoal }) }
  : NO_ROUTE)
/** A place the route passes anyway, so going there in the game is no change of plan. */
const onTheWay = ({ waypoints, destination, qtPlan }: NavState, goal: MapPlace) =>
  goal.kind === 'orbital-marker' || [...waypoints, ...(destination ? [destination] : []), ...(qtPlan?.hops.slice(1) ?? [])].some((p) => p.id === goal.id)
export const isOver = (s: Pick<NavState, 'player' | 'destination' | 'waypoints' | 'arrivedId'>) => (!s.destination && !s.waypoints.length) || (!s.waypoints.length && s.arrivedId === s.destination?.id) || atEnd(s)

function recompute(state: NavState): Partial<NavState> {
  if (!state.destination) return { qtPlan: null, chosen: null }
  // The route waits while the position is unknown.
  if (!state.player) return { qtPlan: null }
  if (state.chosen) {
    const left = remaining(state.chosen, state)
    if (left) return { qtPlan: left.plan, chosen: left.plan, waypoints: left.waypoints }
  }
  return { chosen: null, ...automatic(state) }
}

function automatic(state: NavState): Partial<NavState> {
  if (!state.player || !state.destination) return { qtPlan: null }
  const destPlace: MapPlace = getBody(state.destination.id) ?? {
    id: state.destination.id,
    name: state.destination.name,
    kind: state.destination.qtMarker ? 'qt' : 'poi',
    position: state.destination.position,
    visualRadius: 0.5,
    color: '#fff',
    qtMarker: state.destination.qtMarker,
  }
  // Plan QT against final destination; multi-leg waypoints are explicit player legs.
  return { qtPlan: planQtRoute(state.player, destPlace) }
}

const TRACK_LIMIT = 60
let held: string[] = []
/** Waypoints that stay on the route when the player reaches them, as there is still something to do there. */
export const holdWaypoints = (ids: string[]) => { held = ids }

/** Append a fix to the track and auto-advance waypoints the player has reached. */
function applyFix(state: NavState, player: PlayerFix): Partial<NavState> {
  const point = trackPointFor([player.x, player.y, player.z], player.at)
  point.estimated = player.source === 'telemetry'
  // Log-derived fixes are place lookups, not measurements: restart motion history.
  const track =
    player.source === 'log' || player.label === 'APPROXIMATE' || state.player?.label === 'APPROXIMATE' || (state.player?.source === 'telemetry' && player.source !== 'telemetry') ||
    // The speed of a jump must not carry on past its end.
    (state.player?.label === 'QUANTUM' && player.label !== 'QUANTUM') ? [point] : [...state.track, point].slice(-TRACK_LIMIT)

  let waypoints = state.waypoints
  let hint: string | null | undefined
  let arrivedId = state.arrivedId
  if (state.autoAdvance && player.source !== 'telemetry' && player.source !== 'log') {
    const targets = remainingTargets(waypoints, state.destination, null)
    const status = computeNavStatus(track, targets, player.at)
    if (status?.withinArrival && status.active) {
      if (status.active.role === 'waypoint') {
        if (!held.includes(status.active.id)) {
          waypoints = waypoints.filter((w) => w.id !== status.active!.id)
          hint = `Reached ${status.active.name} · next leg`
        }
      } else if (status.active.role === 'destination' && arrivedId !== status.active.id) {
        arrivedId = status.active.id
        hint = `Arrived at ${status.active.name}`
      }
    }
  }
  const next = { ...state, player, track, waypoints }
  return {
    player,
    track,
    waypoints,
    arrivedId,
    ...(hint ? { hint } : {}),
    ...(player.source === 'telemetry' && state.qtPlan && player.at - state.qtPlan.computedAt < 3000 ? {} : recompute(next)),
  }
}

export const useNavStore = create<NavState>((set, get) => ({
  ready: false,
  player: null,
  destination: null,
  waypoints: [],
  selectedBodyId: null,
  focusRequest: null,
  interactive: true,
  hint: null,
  logStatus: null,
  dataNote: null,
  qtPlan: null,
  chosen: null,
  infoOpen: false,
  poiFilters: { ...DEFAULT_POI_FILTERS },
  track: [],
  autoAdvance: true,
  arrivedId: null,
  lead: 'own',
  aside: null,
  gameGoal: null,
  gameStops: [],
  gameUnknown: false,
  gameDone: false,
  flightOff: false,
  setAutoAdvance: (autoAdvance) => set({ autoAdvance }),
  clearTrack: () => set((s) => ({ track: s.track.slice(-1) })),
  setReady: (ready) => set({ ready }),
  setPlayer: (player) => set((s) => applyFix(s, player)),
  setDestination: (destination) =>
    set((s) => ({
      destination, arrivedId: null, ...recompute({ ...s, destination }),
      ...(destination ? { lead: 'own' as Lead } : !s.waypoints.length && s.lead === 'flight' ? { flightOff: true } : {}),
    })),
  addWaypoint: (wp) =>
    set((s) => {
      const waypoints = [...s.waypoints.filter((w) => w.id !== wp.id), wp]
      return { waypoints, ...recompute({ ...s, waypoints }) }
    }),
  removeWaypoint: (id) =>
    set((s) => {
      const waypoints = s.waypoints.filter((w) => w.id !== id)
      const destination = s.destination?.id === id ? null : s.destination
      const off = s.lead === 'flight' && !waypoints.length && !destination
      return { waypoints, destination, ...recompute({ ...s, waypoints, destination }), ...(off ? { flightOff: true } : {}) }
    }),
  moveWaypoint: (id, dir) =>
    set((s) => {
      const idx = s.waypoints.findIndex((w) => w.id === id)
      if (idx < 0) return s
      const next = idx + dir
      if (next < 0 || next >= s.waypoints.length) return s
      const waypoints = [...s.waypoints]
      const tmp = waypoints[idx]
      waypoints[idx] = waypoints[next]
      waypoints[next] = tmp
      return { waypoints, ...recompute({ ...s, waypoints }) }
    }),
  clearRoute: () => set((s) => ({ ...followGame(s), flightOff: s.flightOff || s.lead === 'flight' })),
  setSelectedBodyId: (selectedBodyId) => set({ selectedBodyId }),
  requestFocus: (id, opts) => {
    set((s) => {
      const place = getBody(id)
      const current = s.focusRequest
      let mode: FocusMode = opts?.mode ?? 'subsystem'
      let focusId = id

      if (opts?.mode) {
        mode = opts.mode
      } else if (place && isSiteZoomable(place) && place.kind !== 'planet' && place.kind !== 'moon') {
        mode = 'site'
      } else if (place?.kind === 'moon') {
        // From a planet family (or anywhere): dive into that moon.
        mode = 'surface'
      } else if (place?.kind === 'planet') {
        // Same planet already in family view → surface dive.
        if (current?.mode === 'subsystem' && current.id === id) mode = 'surface'
        else if (current?.mode === 'surface' && current.id === id) mode = 'surface'
        // From a place on this planet, step back to the planet rather than out to its moons.
        else if (current?.mode === 'site' && getBody(current.id)?.containerId === id) mode = 'surface'
        else mode = 'subsystem'
      } else if (place?.containerId) {
        mode = 'site'
        focusId = place.id
      }

      return {
        focusRequest: { id: focusId, mode, nonce: Date.now() },
        selectedBodyId: id,
        ...(mode === 'site' && useOverlayStore.getState().autoInfoPanel ? { infoOpen: true } : {}),
      }
    })
  },
  /** Step back: site → host family / system; moon/surface → planet family → system overview. */
  clearFocus: () =>
    set((s) => {
      const current = s.focusRequest
      if (!current) return { focusRequest: null }

      if (current.mode === 'site') {
        const site = getBody(current.id) ?? getBody(s.selectedBodyId ?? '')
        const host = site?.containerId ? getBody(site.containerId) : null
        if (site && host && (host.kind === 'planet' || host.kind === 'moon') && !isOrbitalAroundContainer(site, host)) {
          return {
            focusRequest: { id: host.id, mode: 'surface', nonce: Date.now() },
            selectedBodyId: site.id,
          }
        }
        if (host?.kind === 'moon' && host.parentId) {
          return {
            focusRequest: { id: host.parentId, mode: 'subsystem', nonce: Date.now() },
            selectedBodyId: host.parentId,
          }
        }
        if (host?.kind === 'planet') {
          return {
            focusRequest: { id: host.id, mode: 'subsystem', nonce: Date.now() },
            selectedBodyId: host.id,
          }
        }
        if (host?.kind === 'moon') {
          return {
            focusRequest: { id: host.id, mode: 'surface', nonce: Date.now() },
            selectedBodyId: host.id,
          }
        }
        return { focusRequest: null }
      }

      const place = getBody(current.id)
      if (current.mode === 'surface' && place?.kind === 'moon' && place.parentId) {
        return {
          focusRequest: { id: place.parentId, mode: 'subsystem', nonce: Date.now() },
          selectedBodyId: place.parentId,
        }
      }
      if (current.mode === 'surface' && place?.kind === 'planet') {
        return {
          focusRequest: { id: place.id, mode: 'subsystem', nonce: Date.now() },
          selectedBodyId: place.id,
        }
      }
      return { focusRequest: null }
    }),
  setInteractive: (interactive) => set({ interactive }),
  setHint: (hint) => set({ hint }),
  setLogStatus: (logStatus) => set({ logStatus }),
  setDataNote: (dataNote) => set({ dataNote }),
  setDestinationFromPlace: (place) =>
    set((s) => {
      const destination = toWaypoint(place)
      const waypoints: Waypoint[] = []
      return {
        destination,
        waypoints,
        arrivedId: null,
        lead: 'own',
        selectedBodyId: place.id,
        ...recompute({ ...s, destination, waypoints }),
      }
    }),
  setGameRoute: (places, picked = false) => {
    const s = get(), over = isOver(s)
    // The next jump of a route that is known already says nothing new.
    const known = !picked && places.length === 1 && s.gameStops.includes(places[0].id)
    if (known && s.lead === 'game' && !over) return
    const goal = known ? getBody(s.gameStops.at(-1)!) : places.at(-1)
    if (!goal) return
    set({ gameUnknown: false, gameDone: false })
    if (!known) set({ gameStops: places.map((p) => p.id) })
    if (s.lead !== 'game' && !over && !(picked && !onTheWay(s, goal))) return set({ gameGoal: toWaypoint(goal) })
    const { destination, waypoints, chosen } = s
    s.setRouteFromPlaces(known ? [goal] : places, 'game')
    set({ gameGoal: null, ...(s.lead === 'own' && !over ? { aside: { destination, waypoints, chosen } } : {}) })
  },
  setGameUnknown: () => set((s) => ({ gameUnknown: true, gameDone: false, gameGoal: null, gameStops: [], ...(s.lead === 'game' ? NO_ROUTE : {}) })),
  endGameRoute: () => set((s) => ({ gameUnknown: false, gameDone: false, gameGoal: null, gameStops: [], ...(s.lead === 'game' ? NO_ROUTE : {}) })),
  leadFlight: (places, from) => {
    const s = get(), goal = places.at(-1)
    if (!goal) return
    const keep = s.lead === 'own' && !isOver(s) && s.destination?.id !== goal.id && (s.waypoints.length || s.destination?.id !== from)
    const gameGoal = s.lead === 'game' && !isOver(s) ? s.destination : s.gameGoal
    const { destination, waypoints, chosen } = s
    s.setRouteFromPlaces(places, 'flight')
    set({ flightOff: false, gameGoal, aside: keep ? { destination, waypoints, chosen } : s.aside })
  },
  resumeAside: () => set((s) => (s.aside ? { ...NO_ROUTE, ...s.aside, aside: null, ...recompute({ ...s, ...s.aside }) } : s)),
  endFlight: (ids) => set((s) => {
    const off = { flightOff: false }
    // A route set in the game goes on, and the player's own one still waits for it.
    if (s.lead !== 'flight') return s.lead === 'game' ? off : { ...off, aside: null }
    const own = [...s.waypoints, ...(s.destination ? [s.destination] : [])].filter((w) => !ids.includes(w.id))
    const back: Route | null = own.length ? { destination: own.at(-1)!, waypoints: own.slice(0, -1), chosen: null } : s.aside
    if (!back) return { ...off, ...followGame(s) }
    return { ...off, ...NO_ROUTE, ...back, aside: null, ...recompute({ ...s, ...back }) }
  }),
  setRouteFromPlaces: (places, lead = 'own') =>
    set((s) => {
      if (!places.length) {
        return {
          destination: null,
          waypoints: [],
          qtPlan: null,
          chosen: null,
          arrivedId: null,
          lead: 'own',
          selectedBodyId: null,
        }
      }
      const destination = toWaypoint(places[places.length - 1])
      const seen = new Set<string>([destination.id])
      const waypoints = places.slice(0, -1).flatMap((p) => {
        if (seen.has(p.id)) return []
        seen.add(p.id)
        return [toWaypoint(p)]
      })
      return {
        destination,
        waypoints,
        arrivedId: null,
        lead,
        selectedBodyId: destination.id,
        ...recompute({ ...s, destination, waypoints }),
      }
    }),
  appendPlaceAsWaypoint: (place) =>
    set((s) => {
      const wp = toWaypoint(place)
      // If no destination yet, first pick becomes destination.
      if (!s.destination) {
        return {
          destination: wp,
          lead: 'own',
          selectedBodyId: place.id,
          ...recompute({ ...s, destination: wp }),
        }
      }
      // If clicking a new place while destination exists, append previous dest as waypoint
      // only when explicitly requested via append — here we add the place into the leg list
      // and keep current destination unless user promotes it.
      if (s.destination.id === wp.id) return s
      const waypoints = [...s.waypoints.filter((w) => w.id !== wp.id && w.id !== s.destination!.id), wp]
      return { waypoints, selectedBodyId: place.id, ...recompute({ ...s, waypoints }) }
    }),
  recomputeQtPlan: () => set((s) => recompute(s)),
  chooseRoute: (chosen) => set((s) => recompute({ ...s, chosen })),
  skipHop: () => set((s) => {
    if (!s.chosen || s.chosen.hops.length < 3) return s
    const [you, skipped, ...rest] = s.chosen.hops
    const waypoints = skipped.stop === 'waypoint' ? s.waypoints.filter((w) => w.id !== skipped.id) : s.waypoints
    return { waypoints, ...recompute({ ...s, waypoints, chosen: { ...s.chosen, hops: [you, ...rest] } }) }
  }),
  setInfoOpen: (infoOpen) => set({ infoOpen }),
  setPoiFilter: (key, enabled) =>
    set((s) => ({ poiFilters: { ...s.poiFilters, [key]: enabled } })),
  setAllPoiFilters: (enabled) =>
    set((s) => {
      const poiFilters = { ...s.poiFilters }
      for (const k of Object.keys(poiFilters) as PoiFilterKey[]) {
        poiFilters[k] = enabled
      }
      return { poiFilters }
    }),
}))
