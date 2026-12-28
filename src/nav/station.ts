import type { Frame } from '../../electron/services/telemetry'
import { getAllPlaces, getDataVersion, type MapPlace } from '@/data/stanton'
import { hologramFor, type HologramId } from '@/map/stationHolograms'
import { currentGlobalPosition } from './frames'
import { resolve } from './telemetry'

export type StationHere = { code?: string; name: string; model: HologramId }

/** Sites in space you can dock at. Cities stay on the globe, where the ground around them matters. */
const DOCKS = new Set<HologramId>(['ring', 'gateway', 'hideout', 'levski', 'asteroid', 'shipyard'])
/** Counts as being at a station when only a /showlocation position is known. */
const NEAR_M = 4000

function modelOf(place: MapPlace) {
  // A Lagrange point has a station in it, but being there is not being at the station.
  const model = place.kind === 'lagrange' ? null : hologramFor(place)
  return model && DOCKS.has(model) ? model : null
}

/** "R&R HUR-L1 Green Glade Station" is shown as HUR-L1 over Green Glade Station. */
function describe(name: string, model: HologramId): StationHere {
  const [, code, rest] = name.replace(/^R&R /, '').match(/^(?:([A-Z]{3}\d?-L\d)(?:-[A-Z])? )?(.+)$/)!
  return { code, name: rest, model }
}

/** The station at a place, if it is one you can dock at. */
export function stationAt(place: MapPlace): StationHere | null {
  const model = modelOf(place)
  return model && describe(place.name, model)
}

/** The station the game says the player is at. */
export function currentStation(f: Pick<Frame, 'locations' | 'qt'>): StationHere | null {
  if (f.qt?.state === 4) return null
  // Innermost first, so a hangar or shop inside a station still counts.
  for (const at of [...f.locations].reverse()) {
    const place = resolve(at)
    if (place?.kind === 'planet' || place?.kind === 'moon') return null
    const model = place && modelOf(place)
    if (model) return describe(place.name, model)
    if (!place && /\bstation\b/i.test(at.name)) return describe(at.name, 'ring')
  }
  return null
}

let version = -1
let docks: { place: MapPlace; model: HologramId }[] = []

/** The station next to a position, for players without telemetry. */
export function stationNear(pos: [number, number, number], now: number): StationHere | null {
  if (version !== getDataVersion()) {
    version = getDataVersion()
    docks = getAllPlaces().flatMap((place) => {
      const model = modelOf(place)
      return model ? [{ place, model }] : []
    })
  }
  const hit = docks.find(({ place }) => {
    const at = currentGlobalPosition(place, now)
    return Math.hypot(at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]) < NEAR_M
  })
  return hit ? describe(hit.place.name, hit.model) : null
}
