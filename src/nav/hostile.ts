import { distanceMeters, getAllPlaces, getDataVersion, type MapPlace } from '@/data/stanton'

/**
 * Places that may shoot at a ship with passengers. The map data rarely says so, which is why this goes by the kind of
 * place, and by a list for the rest. When in doubt a place counts as hostile: John wants no flight to a fight.
 *
 * Underground facilities fire at anyone without a mission there, even without a crime stat (Star Citizen Wiki:
 * HDSF-Barnabas, Shubin Processing Facility SPAL-7). Forts, caches and security posts on Nyx I are where its turrets
 * are, and nothing says which of them are friendly.
 *
 * Not listed: The First River. starmap.space has pirates in a ruin on its bank, but John flew there and met nobody.
 */
const KINDS = new Set(['Underground Facility', 'Druglab', 'Fort', 'Supply Cache', 'Security Outpost', 'Forward Operating Base', 'Orbital Laser Platform', 'Onyx Facility'])
/** The map's own word for caves and ruins with armed people in them, and the Farro data centers with their turrets. */
const NAMED = /\boccupied\b|^farro data center/i
const LISTED = new Set([
  // Outlaws hold this station.
  'yela__grim-hex',
  // A machine gun and two sniper towers (starmap.space).
  'fairo__derelict-outpost-01',
  // XenoThreat shoots at everyone. Player reports of 2025 (saltscommand.com) and the Star Citizen Wiki.
  'terminus__ruin-station', 'monox__last-ditch', 'bloom__shadowfall', 'terminus__scarper-s-turn', 'terminus__stonetree',
  // Headhunters, a criminal gang. They let strangers land by those reports, so this is caution.
  'pyro-i__rustville', 'monox__arid-reach', 'monox__ostler-s-claim', 'bloom__carver-s-ridge', 'bloom__the-golden-riviera', 'bloom__the-yard', 'bloom__windfall',
  'ignis__ashland', 'vatra__seer-s-canyon', 'pyro-iv__fallow-field', 'pyro-iv__goner-s-deal', 'terminus__kinder-plots', 'terminus__last-landings', 'terminus__rough-landing',
])
/** Ours to choose: as near as a tour flies past a sight. */
export const HOSTILE_M = 5000

const armed = (p: MapPlace) => LISTED.has(p.id) || KINDS.has(p.poiType ?? '') || NAMED.test(p.name)

/** For each map that is loaded. */
const known = new Map<number, Map<string, MapPlace[]>>()
/** Whether a place, or one close to it, may be hostile. */
export function isHostile(p: MapPlace): boolean {
  if (armed(p)) return true
  let byWorld = known.get(getDataVersion())
  if (!byWorld) {
    byWorld = new Map()
    for (const q of getAllPlaces()) if (q.containerId && armed(q)) byWorld.set(q.containerId, [...(byWorld.get(q.containerId) ?? []), q])
    if (known.size > 8) known.clear()
    known.set(getDataVersion(), byWorld)
  }
  return Boolean(p.containerId && byWorld.get(p.containerId)?.some((q) => distanceMeters(p.position, q.position) < HOSTILE_M))
}
