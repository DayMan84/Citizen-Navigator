import type { MapPlace } from '@/data/types'
import { classifyPoi, type PoiIconType } from '@/map/poiIcons'

export type PoiFilterKey =
  | 'city'
  | 'station'
  | 'outpost'
  | 'mining'
  | 'wreck'
  | 'race'
  | 'comm'
  | 'shelter'
  | 'facility'
  | 'cave'
  | 'data'
  | 'lagrange'
  | 'qt'
  | 'mission'
  | 'orbital'
  | 'generic'

export const POI_FILTER_LABELS: Record<PoiFilterKey, string> = {
  city: 'Landing zones / cities',
  station: 'Stations / rest stops',
  outpost: 'Outposts / distribution',
  mining: 'Mining (HDMS)',
  wreck: 'Wrecks / derelicts',
  race: 'Racetracks',
  comm: 'Comm arrays',
  shelter: 'Bunkers / FOBs / drug labs',
  facility: 'Facilities (Onyx / UGF / PAF)',
  cave: 'Caves',
  data: 'Research / data',
  lagrange: 'Lagrange / jump points',
  qt: 'QT markers',
  mission: 'Mission areas / events',
  orbital: 'Orbital markers',
  generic: 'Other POIs',
}

export const DEFAULT_POI_FILTERS: Record<PoiFilterKey, boolean> = {
  city: true,
  station: true,
  outpost: true,
  mining: true,
  wreck: true,
  race: true,
  comm: true,
  shelter: true,
  facility: true,
  cave: true,
  data: true,
  lagrange: true,
  qt: true,
  mission: true,
  orbital: false,
  generic: true,
}

const MISSION_TYPES = new Set(['mission area', 'event', 'easteregg', 'object container', 'animal area'])

export function isMissionPoi(place: MapPlace): boolean {
  if (place.poiType) return MISSION_TYPES.has(place.poiType.toLowerCase())
  const n = `${place.name} ${(place.tags ?? []).join(' ')}`.toLowerCase()
  return /mission|bounty|contingent|contested|occupied/i.test(n)
}

export function poiFilterKey(place: MapPlace): PoiFilterKey {
  if (place.kind === 'orbital-marker') return 'orbital'
  if (isMissionPoi(place)) return 'mission'
  const icon = classifyPoi(place)
  const map: Record<PoiIconType, PoiFilterKey> = {
    city: 'city',
    station: 'station',
    outpost: 'outpost',
    mining: 'mining',
    wreck: 'wreck',
    race: 'race',
    comm: 'comm',
    shelter: 'shelter',
    facility: 'facility',
    cave: 'cave',
    data: 'data',
    lagrange: 'lagrange',
    jump: 'lagrange',
    qt: 'qt',
    generic: 'generic',
  }
  return map[icon]
}

export function placePassesFilters(
  place: MapPlace,
  filters: Record<PoiFilterKey, boolean>,
): boolean {
  return Boolean(filters[poiFilterKey(place)])
}

/** Any POI / station / lagrange / jump point can be zoomed into (bodies use family/surface views). */
export function isSiteZoomable(place: MapPlace | undefined | null): boolean {
  if (!place) return false
  return place.kind !== 'planet' && place.kind !== 'moon' && place.kind !== 'star'
}

/** Cities, outposts, mines, facilities, comm arrays, and stations. The rest are close-in sites. */
export function isLandmarkPoi(place: MapPlace) {
  return ['city', 'outpost', 'mining', 'facility', 'comm', 'station'].includes(classifyPoi(place))
}
