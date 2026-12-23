import { create } from 'zustand'

/** Mirror of the Electron window stacking state (owned by the main process). */
export type WindowStackState = {
  pinned: boolean
  hudMode: boolean
  onTop: boolean
  maximized: boolean
  fullscreen: boolean
  /** The flight card preview is open for dragging and resizing. */
  placing: boolean
  apply: (s: {
    pinned: boolean
    hudMode: boolean
    onTop: boolean
    maximized?: boolean
    fullscreen?: boolean
    placing?: boolean
  }) => void
}

export const useWindowStore = create<WindowStackState>()((set) => ({
  pinned: false,
  hudMode: false,
  onTop: false,
  maximized: false,
  fullscreen: false,
  placing: false,
  apply: (s) =>
    set((prev) => ({
      pinned: s.pinned,
      hudMode: s.hudMode,
      onTop: s.onTop,
      maximized: s.maximized ?? prev.maximized,
      fullscreen: s.fullscreen ?? prev.fullscreen,
      placing: s.placing ?? prev.placing,
    })),
}))

export function togglePinned() {
  const next = !useWindowStore.getState().pinned
  void window.scNav?.setAlwaysOnTop(next).then((s) => s && useWindowStore.getState().apply(s))
}
