import { create } from 'zustand'
import type { UpdateState } from '../../electron/services/updater'

/** The update check, run by the main process. */
export const useUpdate = create<{ state: UpdateState | null; /** The question has been put off until the next start. */ later: boolean }>(() => ({ state: null, later: false }))
