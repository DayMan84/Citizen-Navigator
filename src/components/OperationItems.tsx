import type { MapPlace } from '@/data/stanton'
import type { SurfacePick } from '@/store/mapToolsStore'
import { addPoint, setZone, spotAt, useOpenPlan, useOps } from '@/store/opsStore'
import { FINDS } from '../../server/live'
import { fromTelemetry } from '@/store/markerStore'
import { POINTS, type PointKind } from '../../server/ops'

/** Right-click entries that add to the open operation. Nothing shows without one. */
export function OperationItems({ place, surface, open, onOpen, run }: { place: MapPlace; surface?: SurfacePick; open: boolean; onOpen: (open: boolean) => void; run: (fn: () => void) => () => void }) {
  const plan = useOpenPlan()
  const guest = useOps((s) => s.live !== null)
  if (!plan) return null
  const kinds = guest ? FINDS : (Object.keys(POINTS) as PointKind[])
  // Operations go to other players, and a position from telemetry may not.
  if (!surface && fromTelemetry(place)) return <button type="button" disabled>Add to {plan.name}<small className="map-ctx-note">this marker is from telemetry: right-click the ground instead</small></button>
  const spot = () => spotAt(place, surface)
  // The ground has no name of its own.
  const name = surface ? '' : place.name
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => onOpen(!open)}>Add to {plan.name} {open ? '▾' : '▸'}</button>
      {open && (
        <div className="op-menu">
          {kinds.map((kind) => <button key={kind} type="button" onClick={run(() => addPoint(kind, spot(), name))}>{POINTS[kind]}</button>)}
          {!guest && <button type="button" onClick={run(() => setZone(spot()))}>Middle of the area</button>}
        </div>
      )}
    </>
  )
}
