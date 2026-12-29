import type { MapPlace } from '@/data/stanton'
import { openSteps } from '@/nav/adventure'
import { giveSpot, pick, placeFrom, refused, useAdventures, useOpenOne } from '@/store/adventureStore'
import type { SurfacePick } from '@/store/mapToolsStore'
import { useNavStore } from '@/store/navStore'
import { spotAt } from '@/store/opsStore'

/** Right-click entries of the open expedition: a place its creator is choosing, or coordinates its player worked out. */
export function ExpeditionItems({ place, surface, run }: { place: MapPlace; surface?: SurfacePick; run: (fn: () => void) => () => void }) {
  const open = useOpenOne()
  const { picking, editing, runs } = useAdventures()
  if (!open) return null
  if (editing && picking) {
    const no = surface ? null : refused(place)
    if (no) return <button type="button" disabled>Use for the expedition<small className="map-ctx-note">{no}</small></button>
    return <button type="button" onClick={run(() => { const p = placeFrom(place, surface); if (p) { picking.put(p); pick(null) } })}>Use for the expedition<small className="map-ctx-note">{picking.title}</small></button>
  }
  const at = runs[open.a.id]
  if (editing || !at) return null
  return <>{openSteps(open.a, at).filter(({ stage }) => stage.goal.type === 'locate').map(({ stage }) => (
    <button key={stage.id} type="button" onClick={run(() => useNavStore.getState().setHint(giveSpot(stage.id, spotAt(place, surface)) ? `That is the place: ${stage.name}` : 'That is not the place'))}>
      This is the place<small className="map-ctx-note">{stage.name}</small>
    </button>
  ))}</>
}
