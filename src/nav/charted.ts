import type { MapPlace } from '@/data/types'

/** Stations, which the game's map shows also where the data has no quantum marker for them. */
const STATIONS = /^(reststop|orbital station)$/i
/** Event sites, wrecks and the ASD laser platforms, which it does not show to everyone. */
const SECRET = /^(wreck|event|mission area|object container|druglab|orbital laser platform)$/i
/** Exceptions by name: all RAB bases of Pyro are alike, and the Moraine bases of Nyx look like hideouts. */
const SHOWN = /^RAB-/, NOT_SHOWN = /^Moraine Base\b/

/**
 * Whether the game's own map shows a place in space. The map data does not say so. A quantum travel marker is the best
 * sign of it. This is a judgement: change it here when the game shows otherwise.
 */
export function isCharted(p: Pick<MapPlace, 'name' | 'kind' | 'poiType' | 'qtMarker'>): boolean {
  if (p.kind === 'lagrange' || p.kind === 'jumppoint') return true
  const type = p.poiType ?? ''
  if (SECRET.test(type) || NOT_SHOWN.test(p.name)) return false
  return (!!p.qtMarker || SHOWN.test(p.name) || STATIONS.test(type))
}
