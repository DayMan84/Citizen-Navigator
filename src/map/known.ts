import { useMemo } from 'react'
import type { MapPlace } from '@/data/stanton'
import { inTheOpen } from '@/nav/journal'
import { useJournal } from '@/store/journalStore'
import { useNavStore } from '@/store/navStore'
import { usePlaces } from '@/store/placeStore'
import { useSystemStore } from '@/store/systemStore'

/** True while the fog hides the places that the player has not discovered. */
export const useHiding = () => useJournal((s) => s.fog && !s.known && s.state !== 'failed')

/** Tells which places to show. With the fog off, or known places switched on, that is all of them. */
export function useShown(): (p: Pick<MapPlace, 'id' | 'kind'>) => boolean {
  const hiding = useHiding()
  const system = useSystemStore((s) => s.systemId)
  const places = useJournal((s) => s.journal.places)
  // The journal is changed in place, so its number of places tells when to look again.
  const count = useJournal((s) => (hiding ? Object.keys(s.journal.places).length : 0))
  const selected = useNavStore((s) => s.selectedBodyId)
  const destination = useNavStore((s) => s.destination)
  const waypoints = useNavStore((s) => s.waypoints)
  const mine = usePlaces((s) => s.mine)
  return useMemo(() => {
    if (!hiding) return () => true
    const own = new Set([selected, destination?.id, ...waypoints.map((w) => w.id), ...mine.map((p) => `player:${p.id}`)].filter((id): id is string => !!id))
    return (p) => inTheOpen(p, { places, system, own })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiding, system, places, count, selected, destination, waypoints, mine])
}
