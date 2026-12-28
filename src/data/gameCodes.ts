import { getAllPlaces, resolvePlaceName, type MapPlace } from './stanton'

const PLANETS = ['Hurston', 'Crusader', 'ArcCorp', 'microTech']
const PREFIX = ['HUR', 'CRU', 'ARC', 'MIC']
/** The large station in low orbit over each planet. */
const ORBIT = ['Everus Harbor', 'Seraphim Station', 'Baijini Point', 'Port Tressler']

/**
 * The place behind one of Game.log's internal names, such as LOC_RR_S2_L1 or RR_ARC_LEO. Names with a planet's
 * number in them must never be guessed at, or they turn into the star "Stanton".
 */
export function placeFromCode(code: string): MapPlace | undefined {
  const named = (name: string) => getAllPlaces().find((p) => p.name.toLowerCase().replace(/\s/g, '') === name.toLowerCase().replace(/[\s_]/g, ''))
  const stop = code.match(/^(?:LOC_)?RR_(?:S([1-4])|(HUR|CRU|ARC|MIC))_(L[1-5]|LEO)$/i)
  if (stop) {
    const n = stop[1] ? Number(stop[1]) - 1 : PREFIX.indexOf(stop[2].toUpperCase())
    if (/LEO/i.test(stop[3])) return named(ORBIT[n])
    const point = `${PREFIX[n]}-${stop[3].toUpperCase()}`
    return getAllPlaces().find((p) => p.name.startsWith(`R&R ${point} `)) ?? named(point)
  }
  // The station on this side of a jump point: "RR_JP_StantonTerra" is Terra Gateway, in Stanton.
  const gate = code.match(/^RR_JP_(Stanton|Pyro|Nyx)(Stanton|Pyro|Nyx|Terra)$/i)
  if (gate) return getAllPlaces().some((p) => p.kind === 'star' && p.name.toLowerCase() === gate[1].toLowerCase()) ? named(`${gate[2]} Gateway`) : undefined
  const world = code.match(/^OOC_Stanton_\d[a-z]?_(\w+)$/i) ?? code.match(/^Stanton\d_(\w+)$/i)
  if (world) return named(world[1])
  if (/stanton\d|^ab_|^rs_|^OOC_|^RR_|^LOC_|^destination$/i.test(code)) return
  return resolvePlaceName(code.replace(/_LOC$/i, ''))
}

/** Whether being at a place says where the player is. Quantum travel to a world or a city ends far above it. */
export const pinpoints = (place: MapPlace) => !['planet', 'moon', 'star'].includes(place.kind)
