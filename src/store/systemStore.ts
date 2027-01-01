import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useNavStore } from '@/store/navStore'
import { useMapTools } from '@/store/mapToolsStore'
import type { SystemId } from '@/data/systems'

type SystemState = {
  systemId: SystemId
  galaxyOpen: boolean
  setGalaxyOpen: (open: boolean) => void
  /** Set when arriving through a jump point: the system we came from (selects its gate). */
  arrivalFrom: SystemId | null
  /** Switch the active system; clears selection, focus and route (they belong to the old system). */
  setSystem: (id: SystemId, opts?: { viaJump?: boolean }) => void
  clearArrival: () => void
}

export const useSystemStore = create<SystemState>()(
  persist(
    (set, get) => ({
      systemId: 'stanton',
      galaxyOpen: false,
      arrivalFrom: null,
      setGalaxyOpen: (galaxyOpen) => set({ galaxyOpen }),
      clearArrival: () => set({ arrivalFrom: null }),
      setSystem: (id, opts) => {
        if (id === get().systemId) {
          set({ galaxyOpen: false })
          return
        }
        useMapTools.getState().closeContextMenu()
        useMapTools.getState().stopMeasure()
        useNavStore.setState({
          ready: false, player: null, track: [],
          selectedBodyId: null,
          focusRequest: null,
          destination: null,
          waypoints: [],
          qtPlan: null,
          chosen: null,
          infoOpen: false,
          arrivedId: null,
          lead: 'own',
          aside: null,
          gameGoal: null,
          gameStops: [],
          gameUnknown: false,
          gameDone: false,
        })
        set({ systemId: id, galaxyOpen: false, arrivalFrom: opts?.viaJump ? get().systemId : null })
      },
    }),
    {
      name: 'sc-nav-system',
      partialize: ({ systemId }) => ({ systemId }),
    },
  ),
)
