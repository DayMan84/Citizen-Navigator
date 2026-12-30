import { create } from 'zustand'

/** The windows over the map. Those of the bar at the right, and the two that open from the footer. */
export type MapWindow = 'bookmarks' | 'routes' | 'ops' | 'missions' | 'expeditions' | 'journal' | 'caves' | 'passengers' | 'filters' | 'settings'

/** The open windows, with the one in front last. */
export const useWindows = create<{ open: MapWindow[] }>(() => ({ open: [] }))
const { getState: get, setState: set } = useWindows

/** Opens a window, or brings it to the front. */
export function showWindow(id: MapWindow) {
  const { open } = get()
  if (open.at(-1) !== id) set({ open: [...open.filter((w) => w !== id), id] })
}
export function closeWindow(id: MapWindow) {
  if (get().open.includes(id)) set((s) => ({ open: s.open.filter((w) => w !== id) }))
}
export const toggleWindow = (id: MapWindow) => (get().open.includes(id) ? closeWindow(id) : showWindow(id))
