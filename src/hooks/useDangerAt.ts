import { useMemo } from 'react'
import { useDanger } from '@/store/dangerStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useSystemStore } from '@/store/systemStore'

/** Reported areas on one world of the system on screen, or out in its space for null. Empty while they are hidden. */
export function useDangerAt(bodyId: string | null) {
  const on = useOverlayStore((s) => s.showDanger)
  const areas = useDanger((s) => s.areas)
  const system = useSystemStore((s) => s.systemId)
  return useMemo(() => (on ? areas.filter((a) => a.body === bodyId && a.system === system) : []), [on, areas, bodyId, system])
}
