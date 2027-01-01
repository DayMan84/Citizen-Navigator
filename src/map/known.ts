import { useMemo } from 'react'
import { getBody, type MapPlace } from '@/data/stanton'
import { isOrbitalAroundContainer } from '@/map/localView'
import { discovered, inTheOpen } from '@/nav/journal'
import { useJournal } from '@/store/journalStore'
import { useNavStore } from '@/store/navStore'
import { usePassengers } from '@/store/passengerStore'
import { usePlaces } from '@/store/placeStore'
import { useSystemStore } from '@/store/systemStore'

/** True while the fog hides what the game's own map does not have. */
export const useHiding = () => useJournal((s) => s.fog && !s.known && s.state !== 'failed')

/** Whether a place is not on the ground of a world. */
function inSpace(p: MapPlace) {
  const host = p.containerId ? getBody(p.containerId) : undefined
  return !host || (host.kind !== 'planet' && host.kind !== 'moon') || isOrbitalAroundContainer(p, host)
}

/** Tells which places to show. Without the fog, or with known places switched on, that is all of them. */
export function useShown(): (p: MapPlace) => boolean {
  const system = useSystemStore((s) => s.systemId), shownIn = useShownIn()
  return useMemo(() => (p) => shownIn(system, p), [system, shownIn])
}
/** The same for a place in any system, asked while the map of that system is in place. */
export function useShownIn(): (system: string, p: MapPlace) => boolean {
  const hiding = useHiding()
  const journal = useJournal((s) => s.journal)
  const marks = useJournal((s) => s.journal.marks)
  // The journal is changed in place, so its number of places tells when to look again.
  const count = useJournal((s) => (hiding ? Object.keys(s.journal.places).length : 0))
  const selected = useNavStore((s) => s.selectedBodyId)
  const destination = useNavStore((s) => s.destination)
  const waypoints = useNavStore((s) => s.waypoints)
  const mine = usePlaces((s) => s.mine)
  // Taking a tour gives away where its sights are.
  const tour = usePassengers((s) => s.trip?.offer.tour)
  return useMemo(() => {
    if (!hiding) return () => true
    const own = new Set([selected, destination?.id, ...waypoints.map((w) => w.id), ...mine.map((p) => `player:${p.id}`), ...(tour?.sights.map((s) => s.id) ?? [])].filter((id): id is string => !!id))
    return (system, p) => inTheOpen(p, inSpace(p), { journal, system, own })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiding, journal, marks, count, selected, destination, waypoints, mine, tour])
}

/** Whether the player discovered a place. Null where that says nothing: without the fog, and for what always shows. */
export function useDiscovered(p: MapPlace | null | undefined): boolean | null {
  const system = useSystemStore((s) => s.systemId)
  const found = useJournal((s) => !!p && discovered(`${system}/${p.id}`, s.journal))
  const fog = useJournal((s) => s.fog && s.state === 'ready')
  if (!p || !fog || p.fromPlayers || p.id.startsWith('pin:')) return null
  return inTheOpen(p, inSpace(p), { journal: { places: {}, marks: {} }, system, own: new Set() }) ? null : found
}
