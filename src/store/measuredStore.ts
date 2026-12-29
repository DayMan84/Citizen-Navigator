import { useNavStore, type PlayerFix } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'

/** A position the game gave with /showlocation, and the star system it is in. */
export type Measured = PlayerFix & { system: string }

/** How the place of something sent to the service was measured. */
export type From = 'showlocation' | 'map'

const KEEP = 50
let list: Measured[] = []

function note(player: PlayerFix | null) {
  // A jump leaves the old place far behind.
  if (player?.label === 'QUANTUM') list = []
  // The same reading comes back with another label when the app loses track of the player.
  if (player?.source !== 'clipboard' || list.some((m) => m.at === player.at && m.x === player.x)) return
  list = [...list, { ...player, system: useSystemStore.getState().systemId }].slice(-KEEP)
}
note(useNavStore.getState().player)
useNavStore.subscribe((s, prev) => { if (s.player !== prev.player) note(s.player) })

/**
 * The player's last /showlocation in the star system on screen, taken between `from` and `until`.
 * Anything sent to other players starts here or at a point picked on the map. Positions worked out from telemetry
 * replace `useNavStore.player` many times a second, and the game's terms keep those on the player's own device.
 */
export function measuredBetween(from: number, until = Infinity): Measured | null {
  const system = useSystemStore.getState().systemId
  return list.filter((m) => m.system === system && m.at >= from && m.at <= until).at(-1) ?? null
}
