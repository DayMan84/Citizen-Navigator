import { create } from 'zustand'
import { getBody, getPois, distanceMeters, registerPersonalLookup, type MapPlace } from '@/data/stanton'
import { isSystemId, type SystemId } from '@/data/systems'
import { containerForPoint, currentGlobalPosition, globalToLocalKm, localKmToGlobal, isSurfaceOffset } from '@/nav/frames'
import { useNavStore, type PlayerFix } from './navStore'
import { useSystemStore } from './systemStore'
import type { SurfacePick } from './mapToolsStore'

export const weatherKinds = ['Rain','Storm','Snow','Sandstorm','Fog'] as const
export const kinds = ['Ship','Fighter','Freighter','Corpse','Gear','Landmark','Camp','Discovery','Hazard','Pin',...weatherKinds] as const
export type Kind = typeof kinds[number]
type Vec = MapPlace['position']
export type Pin = MapPlace & {
  system: SystemId
  icon: Kind
  note: string
  visible: boolean
  at: number
  source: string
  anchorId?: string
  /** Map picks only: how finely the spot could be chosen at that zoom, in metres. */
  accuracyM?: number
  /** Weather only: when it was last seen, and how long the sighting counts for. 0 never fades. */
  seenAt?: number
  lastsMin?: number
}
type State = { pins: Pin[]; draft: Pin | null; death: boolean }
const key = 'sc-nav-personal-markers-v1'
const vec = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
function load() {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}')
    const pins: Pin[] = Array.isArray(data.pins) ? data.pins.filter((p: Pin) =>
      p && typeof p.id === 'string' && p.id.startsWith('pin:') && isSystemId(p.system) &&
      kinds.includes(p.icon) && typeof p.name === 'string' && typeof p.note === 'string' &&
      Number.isFinite(p.at) && vec(p.position) && (!p.localKm || vec(p.localKm))) : []
    return { pins, death: data.death === true }
  } catch { return { pins: [], death: false } }
}

export const useMarkers = create<State>(() => ({ ...load(), draft: null }))
const system = () => useSystemStore.getState().systemId
registerPersonalLookup('pin:', id => useMarkers.getState().pins.find(p => p.id === id && p.system === system()))

/** How long a new weather sighting counts for. Weather moves, so it should not linger. */
export const WEATHER_MINUTES = 60
export const isWeather = (icon: Kind) => (weatherKinds as readonly string[]).includes(icon)

/** 1 when just seen, 0 once its time is up. Anything that isn't weather never fades. */
export function freshness(pin: Pin, now = Date.now()) {
  if (!isWeather(pin.icon) || pin.lastsMin === 0) return 1
  const age = (now - (pin.seenAt ?? pin.at)) / 60000
  return Math.max(0, Math.min(1, 1 - age / (pin.lastsMin ?? WEATHER_MINUTES)))
}
export function weatherAge(pin: Pin, now = Date.now()) {
  if (!isWeather(pin.icon)) return ''
  const minutes = Math.max(0, Math.floor((now - (pin.seenAt ?? pin.at)) / 60000))
  const age = minutes < 1 ? 'just now' : minutes < 60 ? minutes + ' min ago' :
    minutes < 2880 ? Math.floor(minutes/60) + ' h ago' : Math.floor(minutes/1440) + ' days ago'
  return 'seen ' + age + (freshness(pin,now) ? '' : ' · faded')
}

function persist(pins: Pin[], death = useMarkers.getState().death) {
  try {
    localStorage.setItem(key, JSON.stringify({ pins, death }))
  } catch {
    useNavStore.getState().setHint('Cannot save marker settings. Check available local storage.')
    return false
  }
  useMarkers.setState({ pins, death })
  return true
}

export function setDeath(enabled: boolean) { return persist(useMarkers.getState().pins, enabled) }

export function makePin(position: Vec, at: number, source: string, name = '', body = containerForPoint(position)): Pin {
  const pin: Pin = {
    id: 'pin:' + crypto.randomUUID(), system: system(), position, at, source, name,
    kind: 'poi', icon: 'Pin', note: '', color: '#6ee7ff', visible: true, visualRadius: 0.00001, qtMarker: false,
  }
  // Keep surface sites attached to the rotating body. Space coordinates stay inertial.
  if (body?.radiusKm) {
    const localKm = globalToLocalKm(position, body, at)
    // Anything on an asteroid is well inside its radius, which spans the whole cluster.
    const height = Math.hypot(...localKm)/body.radiusKm - 1
    if (body.shape === 'asteroid' ? height <= 0.03 : Math.abs(height) <= 0.03) {
      Object.assign(pin, { containerId: body.id, containerName: body.name, localKm })
    }
  }
  return pin
}

export function fromFix(p: PlayerFix) {
  const source = p.source === 'clipboard' ? '/showlocation' : p.source === 'manual' ? 'Manual start' :
    p.source === 'log' ? 'Approximate log location' : 'Estimated · ' + p.label
  return makePin([p.x,p.y,p.z],p.at,source)
}

/** Whether a marker was set from telemetry, also one made for a death. Such a place may not be sent to other players. */
export const fromTelemetry = (place: MapPlace) => String((place as Partial<Pin>).source ?? '').startsWith('Estimated')

export function editMarker(draft: Pin | null) { useMarkers.setState({ draft }) }
export function markHere() {
  const nav = useNavStore.getState()
  if (!nav.player || !nav.ready) {
    nav.setHint('Use /showlocation or right-click a map location to place a marker.')
    return
  }
  editMarker(fromFix(nav.player))
}
/** Turn a draft into a weather sighting. The editor lets the player change the type. */
function asWeather(draft: Pin, note = ''): Pin {
  return { ...draft, icon: 'Storm', name: 'Storm', color: '#d5a1ff', note, seenAt: draft.at, lastsMin: WEATHER_MINUTES }
}
export function markWeatherHere(note = '') {
  const nav = useNavStore.getState()
  if (!nav.player || !nav.ready) return nav.setHint('Use /showlocation first, or right-click the ground on the map.')
  editMarker(asWeather(fromFix(nav.player),note))
}
export function clearFadedWeather() { return persist(useMarkers.getState().pins.filter(p => freshness(p) > 0)) }

export function markPlace(place: MapPlace) {
  const now = Date.now()
  // A copy of a position from telemetry stays one, so that it can't get into anything for other players.
  const draft = makePin(currentGlobalPosition(place,now), now, fromTelemetry(place) ? (place as Pin).source : 'Map location', place.name)
  draft.anchorId = place.id
  // Keep the catalog's own frame. Rebuilding it from XYZ could pick a neighboring body.
  const host = place.containerId ? getBody(place.containerId) : undefined
  if (host?.radiusKm && place.localKm && isSurfaceOffset(place.localKm,host)) {
    Object.assign(draft, { containerId: host.id, containerName: host.name, localKm: place.localKm })
  }
  editMarker(draft)
}
/** Mark the exact ground point of a right-click. */
export function markSurface(pick: SurfacePick, weather = false, note = '') {
  const body = getBody(pick.bodyId)
  if (!body) return
  const draft = makePin(localKmToGlobal(pick.localKm,body,pick.at), pick.at, 'Map surface', body.name, body)
  Object.assign(draft, { containerId: body.id, containerName: body.name, localKm: pick.localKm, accuracyM: pick.accuracyM, note })
  editMarker(weather ? asWeather(draft) : draft)
}
// Earlier map picks stored the orbital offset rotated by the host's angle at the
// click. Match that exact historical calculation, never a nearest-neighbor guess.
export function repairOrbitalPins() {
  const { pins } = useMarkers.getState()
  const affected = pins.filter(p => p.system === system() && p.source === 'Map location' && !p.anchorId && !p.localKm)
  if (!affected.length) return
  const orbitals = getPois().flatMap(place => {
    const host = place.containerId && getBody(place.containerId)
    if (!host || !host.rotationSpeedHours || !place.localKm || isSurfaceOffset(place.localKm,host)) return []
    return [{ place, host, offset: place.localKm }]
  })
  const repairs = new Map<string,Pin>()
  for (const pin of affected) {
    const matches = orbitals.filter(({host,offset}) =>
      distanceMeters(localKmToGlobal(offset,host,pin.at),pin.position) < 0.01)
    if (matches.length !== 1) continue
    const {place} = matches[0]
    repairs.set(pin.id, { ...pin, position: currentGlobalPosition(place,pin.at), anchorId: place.id })
  }
  if (repairs.size) persist(pins.map(pin => repairs.get(pin.id) ?? pin))
}

export function savePin(pin: Pin) {
  const { pins } = useMarkers.getState()
  if (!pin.name.trim() || pin.system !== system() || !vec(pin.position)) return false
  const existing = pins.some(p => p.id === pin.id)
  if (!persist(existing ? pins.map(p => p.id === pin.id ? pin : p) : [pin,...pins])) return false
  const nav = useNavStore.getState()
  if (nav.destination?.id === pin.id || nav.waypoints.some(w => w.id === pin.id)) {
    useNavStore.setState({
      destination: nav.destination?.id === pin.id ? { ...nav.destination, name: pin.name } : nav.destination,
      waypoints: nav.waypoints.map(w => w.id === pin.id ? { ...w, name: pin.name } : w),
    })
    nav.recomputeQtPlan()
  }
  return true
}

/** Puts a marker somewhere else on the ground, and keeps the rest of it. */
export function movePin(id: string, pick: SurfacePick) {
  const pin = useMarkers.getState().pins.find(p => p.id === id)
  const body = getBody(pick.bodyId)
  if (!pin || !body) return false
  const { anchorId: _old, ...rest } = pin
  const position = localKmToGlobal(pick.localKm,body,pick.at)
  if (!savePin({ ...rest, position, containerId: body.id, containerName: body.name, localKm: pick.localKm, accuracyM: pick.accuracyM, source: 'Survey map', at: pick.at })) return false
  // A route holds its own copy of the position.
  const nav = useNavStore.getState()
  useNavStore.setState({
    destination: nav.destination?.id === id ? { ...nav.destination, position } : nav.destination,
    waypoints: nav.waypoints.map(w => w.id === id ? { ...w, position } : w),
  })
  nav.recomputeQtPlan()
  return true
}

export function deletePin(id: string) {
  if (!persist(useMarkers.getState().pins.filter(p => p.id !== id))) return false
  const nav = useNavStore.getState()
  if (nav.destination?.id === id) nav.setDestination(null)
  if (nav.waypoints.some(w => w.id === id)) nav.removeWaypoint(id)
  if (nav.selectedBodyId === id) nav.setSelectedBodyId(null)
  if (nav.focusRequest?.id === id) useNavStore.setState({ focusRequest: null })
  return true
}

// A death event supplies no coordinates. Capture only recent, usable pre-reset data.
export function recordDeath(p: PlayerFix | null, at: number) {
  const { pins, death } = useMarkers.getState()
  if (!death) return
  const nav = useNavStore.getState()
  if (!p || at < p.at || at-p.at > 15000 ||
      !(p.source === 'clipboard' || (p.source === 'telemetry' && ['TRACKING','ESTIMATED'].includes(p.label ?? '')))) {
    nav.setHint('No recent position to save for this death.')
    return
  }
  if (pins.some(m => m.icon === 'Corpse' && m.system === system() && m.at === p.at)) return
  const pin = fromFix(p)
  pin.icon = 'Corpse'
  pin.color = '#ff837b'
  pin.name = 'Recovery · ' + new Date(at).toLocaleString()
  pin.note = 'Last known position ' + ((at-p.at)/1000).toFixed(1) + ' s before death. Verify the area.'
  if (savePin(pin)) nav.setHint('Recovery marker saved in Bookmarks · last known position')
}
