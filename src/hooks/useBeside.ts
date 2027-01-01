import { useMemo } from 'react'
import { getBody, type MapPlace } from '@/data/stanton'
import { goalOf } from '@/nav/passengers'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { routeFlight, usePassengers } from '@/store/passengerStore'

export type Beside = { name: string; kind: 'flight' | 'own' | 'game'; label: string; place: MapPlace; colour: string; /** Lets it lead the way. */ lead: () => void }

/** Where else the player is going, next to the route that leads: the passenger flight, a route that waits, and the game's own navigation. */
export function useBeside(): Beside[] {
  const lead = useNavStore((s) => s.lead)
  const next = useNavStore((s) => s.waypoints[0]?.id ?? s.destination?.id)
  const own = useNavStore((s) => s.aside && (s.aside.waypoints[0] ?? s.aside.destination)?.id)
  const game = useNavStore((s) => s.gameGoal?.id)
  const on = useOverlayStore((s) => s.passengers)
  const flight = usePassengers((s) => s.trip && (s.trip.gate ?? goalOf(s.trip)).id)
  const name = usePassengers((s) => s.trip && (s.trip.gate ?? goalOf(s.trip)).name)
  return useMemo(() => {
    const seen = new Set([next])
    const item = (kind: Beside['kind'], label: string, id: string | null | undefined, colour: string, go: (place: MapPlace) => void): Beside[] => {
      const place = id && !seen.has(id) ? getBody(id) : undefined
      if (!place) return []
      seen.add(place.id)
      return [{ name: (kind === 'flight' && name) || place.name, kind, label, place, colour, lead: () => go(place) }]
    }
    const nav = useNavStore.getState()
    return [
      ...item('flight', 'Passenger flight', on && lead !== 'flight' ? flight : null, '#5dffa0', routeFlight),
      ...item('own', 'Your route', own, '#ffffff', nav.resumeAside),
      ...item('game', 'Set in the game', game, '#c8a4ff', nav.setDestinationFromPlace),
    ]
  }, [lead, next, own, game, on, flight, name])
}
