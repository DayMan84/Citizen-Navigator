import * as THREE from 'three'
import { create } from 'zustand'

type LoadProgressState = {
  itemsLoaded: number
  itemsTotal: number
  texturesIdle: boolean
  firstFrame: boolean
  markFirstFrame: () => void
}

export const useLoadProgress = create<LoadProgressState>((set) => ({
  itemsLoaded: 0,
  itemsTotal: 0,
  texturesIdle: false,
  firstFrame: false,
  markFirstFrame: () => set({ firstFrame: true }),
}))

let installed = false

/** Mirror THREE.DefaultLoadingManager (used by TextureLoader) into the splash store. */
export function installLoadTracking() {
  if (installed) return
  installed = true
  const manager = THREE.DefaultLoadingManager
  manager.onStart = (_url, loaded, total) =>
    useLoadProgress.setState({ itemsLoaded: loaded, itemsTotal: total, texturesIdle: false })
  manager.onProgress = (_url, loaded, total) =>
    useLoadProgress.setState({ itemsLoaded: loaded, itemsTotal: total })
  manager.onLoad = () => useLoadProgress.setState({ texturesIdle: true })
}
