import { create } from 'zustand'

/** Ground point under a right-click, fixed to its body at the moment of the click. */
export type SurfacePick = {
  bodyId: string
  /** Body frame, so it stays put however long the menu is open while the body turns. */
  localKm: [number, number, number]
  at: number
  /** Ground covered by one screen pixel there, in metres. */
  accuracyM: number
}

export type ContextMenuState = { placeId: string; surface?: SurfacePick; x: number; y: number } | null

type MapToolsState = {
  /** Measure mode: next clicks pick A then B. */
  measuring: boolean
  measureA: string | null
  measureB: string | null
  contextMenu: ContextMenuState
  /** Bumped to ask the camera to re-frame the current view. */
  resetNonce: number
  startMeasure: (fromId?: string) => void
  stopMeasure: () => void
  pickMeasure: (id: string) => void
  openContextMenu: (m: NonNullable<ContextMenuState>) => void
  closeContextMenu: () => void
  resetView: () => void
}

export const useMapTools = create<MapToolsState>()((set) => ({
  measuring: false,
  measureA: null,
  measureB: null,
  contextMenu: null,
  resetNonce: 0,
  startMeasure: (fromId) => set({ measuring: true, measureA: fromId ?? null, measureB: null }),
  stopMeasure: () => set({ measuring: false, measureA: null, measureB: null }),
  pickMeasure: (id) =>
    set((s) => {
      if (!s.measureA || s.measureB) return { measureA: id, measureB: null }
      if (id === s.measureA) return s
      return { measureB: id }
    }),
  openContextMenu: (contextMenu) => set({ contextMenu }),
  closeContextMenu: () => set({ contextMenu: null }),
  resetView: () => set((s) => ({ resetNonce: s.resetNonce + 1 })),
}))
