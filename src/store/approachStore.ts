import { create } from 'zustand'
import { distanceMeters, getAllPlaces, getBody, registerPersonalLookup, type MapPlace } from '@/data/stanton'
import { useTelemetry } from '@/hooks/useTelemetry'
import { approachFromFlight, isFlat, parseApproach, positionAt, TOUCHDOWN, type Approach, type Offset, type Origin } from '@/nav/approach'
import { ApproachGuide, type Guidance } from '@/nav/approachGuide'
import { spotGlobal, spotOf, type Spot, type Vec } from '@/nav/flight'
import { currentGlobalPosition } from '@/nav/frames'
import { FIX_LIFE_S, estimateMotion, extrapolate } from '@/nav/liveNav'
import { currentFlight } from './flightLog'
import type { Pin } from './markerStore'
import { measuredBetween } from './measuredStore'
import { useNavStore } from './navStore'
import { useSystemStore } from './systemStore'

const KEY = 'sc-nav-approaches-v1'
const MOST = 500

function load(): Approach[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.flatMap((v) => { try { return [parseApproach(v)] } catch { return [] } }) : []
  } catch { return [] }
}

type State = { list: Approach[]; /** The one being flown. */ active: string | null; guidance: Guidance | null; /** Only looked at, and not in the list. */ preview: Approach | null }
/** Landing approaches, kept on this computer. */
export const useApproaches = create<State>(() => ({ list: load(), active: null, guidance: null, preview: null }))

function persist(list: Approach[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { return false }
  useApproaches.setState({ list })
  return true
}

const system = () => useSystemStore.getState().systemId
export const placeIdOf = (id: string) => `pin:approach:${id}`

/** A point of the approach as a place on the map. */
export function approachPlace(a: Approach, point: Offset = TOUCHDOWN, id = placeIdOf(a.id)): MapPlace | null {
  const spot: Spot = { ...a.site, km: positionAt(a.site, point) }
  const body = spot.frame === 'ground' ? getBody(spot.body!) : undefined
  const position = spotGlobal(spot, Date.now())
  if (!position) return null
  return {
    id, name: a.name, kind: 'poi', color: '#7dffb2', visualRadius: 0.00001, qtMarker: false, position,
    ...(body ? { containerId: body.id, containerName: body.name, localKm: spot.km } : {}),
    // Tells `fromTelemetry` that this may not be the place of a report or of anything else for other players.
    ...(a.siteFrom === 'estimate' ? { source: 'Estimated approach' } : {}),
  }
}
registerPersonalLookup('pin:approach:', (id) => {
  const { list, preview } = useApproaches.getState()
  const a = [...list, ...(preview ? [preview] : [])].find((v) => placeIdOf(v.id) === id && v.system === system())
  return (a && approachPlace(a)) ?? undefined
})

/** Saves an approach, or replaces it. */
export function keepApproach(a: Approach) {
  const { list, active } = useApproaches.getState()
  const old = list.some((v) => v.id === a.id)
  if (!old && list.length >= MOST) return false
  if (!persist(old ? list.map((v) => (v.id === a.id ? a : v)) : [a, ...list])) return false
  if (active === a.id) guide = new ApproachGuide(a)
  return true
}
export function deleteApproach(id: string) {
  if (useApproaches.getState().active === id) stopApproach()
  const nav = useNavStore.getState()
  if (nav.destination?.id === placeIdOf(id)) nav.setDestination(null)
  if (nav.waypoints.some((w) => w.id === placeIdOf(id))) nav.removeWaypoint(placeIdOf(id))
  return persist(useApproaches.getState().list.filter((v) => v.id !== id))
}
/** Reads an approach from a file. One that is already here is replaced only by asking for a new id. */
export function importApproach(text: string): Approach {
  const a = parseApproach(JSON.parse(text))
  const copy = useApproaches.getState().list.some((v) => v.id === a.id) ? { ...a, id: crypto.randomUUID() } : a
  if (!keepApproach(copy)) throw Error('This approach can’t be saved. Check the free space on this computer.')
  return copy
}

// ---------------------------------------------------------------- where to land

export type LandingSite = { name: string; site: Spot; siteFrom: Origin; siteHeight: boolean; placeName?: string }

const FROM_PIN: [RegExp, Origin][] = [[/^\/showlocation/, 'fix'], [/^Estimated/, 'estimate'], [/^Approximate/, 'estimate']]

/** A place of the map or a personal marker as a landing site. Null for worlds, stars and the like. */
export function siteOfPlace(p: MapPlace): LandingSite | null {
  // Another player in a live session is not a place to land, and where they are is not ours to keep.
  if (!['station', 'poi', 'qt'].includes(p.kind) || p.id.startsWith('pin:crew:')) return null
  const pin = p.id.startsWith('pin:') ? (p as Pin) : undefined
  const now = Date.now()
  const spot = spotOf(currentGlobalPosition(p, now), now)
  return {
    name: p.name, site: spot, placeName: pin ? pin.containerName : p.name,
    // A marker on another marker or approach may have its place from telemetry.
    siteFrom: pin?.anchorId?.startsWith('pin:') ? 'estimate' : pin ? FROM_PIN.find(([is]) => is.test(pin.source ?? ''))?.[1] ?? 'map' : 'map',
    // A click on the globe lands on a smooth ball, not on the ground.
    siteHeight: !pin || !['Map surface', 'Survey map'].includes(pin.source),
  }
}

/** The nearest named place, to suggest a name. */
export function placeNear(site: Spot, within = 5000): string | undefined {
  const now = Date.now(), at = spotGlobal(site, now)
  if (!at) return
  let best: string | undefined, least = within
  for (const p of getAllPlaces()) {
    if (!['station', 'poi', 'qt'].includes(p.kind)) continue
    const d = distanceMeters(at, currentGlobalPosition(p, now))
    if (d < least) [best, least] = [p.name, d]
  }
  return best ?? (site.body ? getBody(site.body)?.name : undefined)
}

/** With telemetry on, the last /showlocation still stands for this spot while the ship has hardly moved from it. */
const STILL_M = 25

export function siteHere(): LandingSite | null {
  let { player } = useNavStore.getState()
  if (player?.source === 'telemetry') {
    const m = measuredBetween(Date.now() - 10 * 60_000), now = player.at
    const there = m && spotGlobal(spotOf([m.x, m.y, m.z], m.at), now)
    if (m && there && distanceMeters(there, [player.x, player.y, player.z]) < STILL_M) player = m
  }
  if (!player || player.source === 'log' || ['APPROXIMATE', 'LAST KNOWN', 'QUANTUM'].includes(player.label ?? '')) return null
  const site = spotOf([player.x, player.y, player.z], player.at)
  const near = placeNear(site)
  return { name: near ?? 'Landing site', placeName: near, site, siteFrom: player.source === 'clipboard' ? 'fix' : player.source === 'manual' ? 'typed' : 'estimate', siteHeight: true }
}

/** The last landing of the flight in progress. Throws with what is missing. */
export function approachFromLanding(): Approach {
  const flight = currentFlight()
  if (!flight) throw Error('Connect telemetry and land first.')
  if (flight.system !== system()) throw Error('That landing was in another star system.')
  const a = approachFromFlight(flight, { name: 'Landing' })
  const near = placeNear(a.site)
  return { ...a, name: near ?? 'Landing site', ...(near ? { placeName: near } : {}) }
}

// ---------------------------------------------------------------- flying it

let guide: ApproachGuide | null = null
let flown = false
let landedAt: number | undefined

export function flyApproach(a: Approach) {
  if (a.system !== system()) return
  guide = new ApproachGuide(a)
  flown = false
  landedAt = undefined
  useApproaches.setState({ active: a.id, guidance: null, preview: null })
  const nav = useNavStore.getState()
  const place = getBody(placeIdOf(a.id))
  if (place) nav.setDestinationFromPlace(place)
  nav.setHint(`Approach set · ${a.name}`)
}
/** Draws an approach on the map without flying it, and goes there. */
export function previewApproach(a: Approach) {
  useApproaches.setState({ preview: a })
  const nav = useNavStore.getState()
  nav.setSelectedBodyId(placeIdOf(a.id))
  nav.requestFocus(placeIdOf(a.id), { mode: 'site' })
}
export function stopApproach() {
  guide = null
  useApproaches.setState({ active: null, guidance: null })
}

/** The latest guidance, from the same position the flight card uses. */
export function guideNow(now = Date.now()): Guidance | null {
  if (!guide || guide.approach.system !== system()) return null
  const { track, player } = useNavStore.getState()
  const last = track.at(-1)
  if (!last || !player || player.source === 'log' || ['APPROXIMATE', 'LAST KNOWN', 'QUANTUM'].includes(player.label ?? '') || now - last.at > FIX_LIFE_S * 1000) return null
  const { frame, drift, way, confidence } = useTelemetry.getState()
  if (frame?.qt?.state === 4) return null
  const motion = estimateMotion(track)
  const f = frame?.flight
  return guide.update({
    at: now, global: extrapolate(last, motion, now) as Vec,
    // Without telemetry nobody knows what the ship did since the fix.
    drift: frame ? (confidence === 'FIXED' ? 0 : drift ?? 0) : ((now - last.at) / 1000) * Math.max(5, (motion?.speedMps ?? 0) * 0.2),
    speed: f?.speed ?? motion?.speedMps, heading: f && f.altitude != null ? f.heading : null, climb: f?.climb,
    altitude: f?.altitude, radar: f?.radar, landed: f?.landed, way: isFlat(guide.approach.site) ? way?.dir : undefined,
  })
}

export function startApproaches() {
  // Looking at something else puts a preview away.
  const stop = useNavStore.subscribe((s, was) => {
    const { preview } = useApproaches.getState()
    if (preview && s.selectedBodyId !== was.selectedBodyId && s.selectedBodyId !== placeIdOf(preview.id)) useApproaches.setState({ preview: null })
  })
  const timer = window.setInterval(() => {
    const { active, guidance } = useApproaches.getState()
    if (!active) return
    const now = Date.now(), next = guideNow(now)
    if (next || guidance) useApproaches.setState({ guidance: next })
    if (next?.phase === 'final' || next?.phase === 'down') flown = true
    if (next?.phase !== 'landed' || !flown) landedAt = undefined
    else if (now - (landedAt ??= now) > 10_000) stopApproach()
  }, 200)
  return () => { stop(); window.clearInterval(timer) }
}
