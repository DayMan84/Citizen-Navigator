import { getAllPlaces, resolvePlaceName, type MapPlace } from './stanton'

const PLANETS = ['Hurston', 'Crusader', 'ArcCorp', 'microTech']
const PREFIX = ['HUR', 'CRU', 'ARC', 'MIC']
/** The large station in low orbit over each planet. */
const ORBIT = ['Everus Harbor', 'Seraphim Station', 'Baijini Point', 'Port Tressler']
const PYRO = ['Pyro I', 'Monox', 'Bloom', 'Pyro IV', 'Pyro V', 'Terminus']
const PYRO_MOONS = ['Ignis', 'Vatra', 'Adir', 'Fairo', 'Fuego', 'Vuur']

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
  // Pyro and Nyx go by number: "pyro4" is Pyro IV, "pyro5a" its first moon, and RR_P6_L5 the station at PYR6-L5.
  const far = code.match(/^(?:OOC_)?(Pyro|Nyx)_?(\d)([a-f])?$/i)
  if (far) return named(far[1].toLowerCase() === 'nyx' ? far[3] ? '' : `Nyx ${'I'.repeat(Number(far[2]))}` : far[3] ? far[2] === '5' ? PYRO_MOONS['abcdef'.indexOf(far[3].toLowerCase())] : '' : PYRO[Number(far[2]) - 1] ?? '')
  const rest = code.match(/^(?:(?:LOC_)?RR_P|rs_ext_pyro)([1-6])_(L[1-5]|LEO)$/i)
  if (rest) {
    if (/LEO/i.test(rest[2])) return named({ 3: 'Orbituary', 6: 'Ruin Station' }[rest[1]] ?? '')
    const point = named(`PYR${rest[1]}-${rest[2].toUpperCase()}`), there = getAllPlaces().filter((p) => point && p.containerId === point.id)
    return there.length === 1 ? there[0] : point
  }
  const world = code.match(/^OOC_Stanton_\d[a-z]?_(\w+)$/i) ?? code.match(/^Stanton\d_(\w+)$/i)
  if (world) return named(world[1])
  if (/stanton\d|pyro\d|nyx\d|^ab_|^rs_|^OOC_|^RR_|^LOC_|^destination$/i.test(code)) return
  return resolvePlaceName(code.replace(/_LOC$/i, ''))
}

/** Whether being at a place says where the player is. Quantum travel to a world or a city ends far above it. */
export const pinpoints = (place: MapPlace) => !['planet', 'moon', 'star'].includes(place.kind)
