import { create } from 'zustand'
import type { Frame } from '../../electron/services/telemetry'
import { currentWorld } from '@/nav/telemetry'
import { ShipLearner, isProfile, newProfile, type ShipProfile } from '@/nav/shipProfile'
import { useOverlayStore } from './overlayStore'

/** On this computer only. See `src/nav/shipProfile.ts` for why. */
const KEY = 'sc-nav-ships-v1'
const SAVE_MS = 5000

function load(): Record<string, ShipProfile> {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (Array.isArray(list)) return Object.fromEntries(list.filter(isProfile).map((p) => [p.id, p]))
  } catch { /* Start again. */ }
  return {}
}

/** `rev` goes up when something was learned. The profiles themselves are changed in place. */
export const useShips = create<{ ships: Record<string, ShipProfile>; rev: number; unsaved: boolean }>(() => ({ ships: load(), rev: 0, unsaved: false }))

let timer: ReturnType<typeof setTimeout> | undefined
export function saveShips() {
  clearTimeout(timer)
  timer = undefined
  let unsaved = false
  // A ship that was only sat in is not worth a line.
  const list = Object.values(useShips.getState().ships).filter((p) => p.updatedAt)
  try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { unsaved = true }
  if (unsaved !== useShips.getState().unsaved) useShips.setState({ unsaved })
}

const learner = new ShipLearner(
  (id, name) => (useShips.getState().ships[id] ??= newProfile(id, name)),
  (p) => {
    p.updatedAt = Date.now()
    useShips.setState((s) => ({ rev: s.rev + 1 }))
    timer ??= setTimeout(saveShips, SAVE_MS)
  },
)

/** Every new frame, whichever system the map shows. */
export function learnFrame(f: Frame) {
  if (!useOverlayStore.getState().learnShips) return learner.reset()
  learner.add(f, f.flight?.altitude != null ? currentWorld(f)?.id : undefined)
}
export const stopLearning = () => learner.reset()

export function forgetShip(id: string) {
  learner.reset()
  useShips.setState((s) => {
    const { [id]: _, ...ships } = s.ships
    return { ships, rev: s.rev + 1 }
  })
  saveShips()
}
