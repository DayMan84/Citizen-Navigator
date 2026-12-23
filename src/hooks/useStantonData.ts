import { useEffect } from 'react'
import { getDumpMeta, getJumpPoints, loadSystemDump } from '@/data/stanton'
import { repairOrbitalPins } from '@/store/markerStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'

/** Loads the active system's map data, reloading whenever the system changes. */
export function useStantonData() {
  const systemId = useSystemStore((s) => s.systemId)
  const setReady = useNavStore((s) => s.setReady)
  const setDataNote = useNavStore((s) => s.setDataNote)
  const setHint = useNavStore((s) => s.setHint)

  useEffect(() => {
    let cancelled = false
    setReady(false)
    ;(async () => {
      try {
        await loadSystemDump(systemId)
        if (cancelled) return
        const meta = getDumpMeta()
        repairOrbitalPins()
        setReady(true)
        const { arrivalFrom, clearArrival } = useSystemStore.getState()
        if (arrivalFrom) {
          const gate = getJumpPoints().find((j) => j.linkSystem === arrivalFrom)
          if (gate) useNavStore.getState().setSelectedBodyId(gate.id)
          clearArrival()
        }
        if (meta?.starmapApiNote) setDataNote(meta.starmapApiNote)
        setHint(`Loaded ${meta?.poiCount ?? 0} ${meta?.system ?? ''} POIs`)
      } catch (err) {
        if (cancelled) return
        setReady(false)
        setDataNote(`Failed to load map data: ${String(err)}`)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [systemId, setDataNote, setHint, setReady])
}
