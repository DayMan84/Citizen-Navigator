import { create } from 'zustand'

/** How long a report stays on this computer first, so that the player can cancel it. */
export const HOLD_MS = 10_000

export type Hold = {
  /** The report's own id, or a fixed one while it waits for a position. */
  id: string
  text: string
  until: number
  /** Not a report yet: it still needs a position. */
  waiting?: boolean
  /** What happens at the end: sent to the service, or only kept here. */
  shared?: boolean
  cancel: () => void
  /** Called when the time is up and nobody cancelled. */
  done?: () => void
}

export const useHolds = create<{ items: Hold[] }>(() => ({ items: [] }))
const timers = new Map<string, ReturnType<typeof setTimeout>>()

export function hold(item: Hold, now = Date.now()) {
  dropHold(item.id)
  useHolds.setState((s) => ({ items: [...s.items, item] }))
  timers.set(item.id, setTimeout(() => release(item.id), Math.max(0, item.until - now)))
}

/** Forgets a hold without cancelling or finishing what it stands for. */
export function dropHold(id: string) {
  clearTimeout(timers.get(id))
  timers.delete(id)
  if (find(id)) useHolds.setState((s) => ({ items: s.items.filter((i) => i.id !== id) }))
}

const find = (id: string) => useHolds.getState().items.find((i) => i.id === id)
export const isHeld = (id: string | undefined) => useHolds.getState().items.some((i) => i.id === id && !i.waiting)

function release(id: string) {
  const item = find(id)
  dropHold(id)
  item?.done?.()
}

export function cancelHold(id: string) {
  // Cancelled first: a report that is no longer held may be sent at once.
  find(id)?.cancel()
  dropHold(id)
}

/** Ends the wait for every report at once. */
export const releaseAll = () => useHolds.getState().items.filter((i) => !i.waiting).forEach((i) => release(i.id))

/** The one a shortcut cancels: the newest, but a question on screen goes before one that only waits for a position. */
export const cancellable = (items: Hold[], asking: boolean) => {
  const last = items.at(-1)
  return last?.waiting && asking ? undefined : last
}
