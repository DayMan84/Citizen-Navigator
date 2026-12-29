import { useState } from 'react'
import { formatDistance, getBody, type MapPlace } from '@/data/stanton'
import { METHOD_LABELS, oresAt, useOres, type MiningMethod } from '@/data/ores'
import { currentGlobalPosition } from '@/nav/frames'
import { REACH } from '@/nav/findHeat'
import { reportAt } from '@/store/dangerStore'
import type { SurfacePick } from '@/store/mapToolsStore'
import { fromTelemetry } from '@/store/markerStore'
import { logOreAt } from '@/store/oreFindStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useSystemStore } from '@/store/systemStore'
import { RADIUS_KM } from '../../server/rules'

/** A click is easily this far from where the player meant. */
const SLIP_PX = 5
/** That may be half a PvP area. */
const PVP_PIXEL_M = (RADIUS_KM * 1000) / 2 / SLIP_PX
/** For ore it has to stay inside the patch that one find shades, which is larger on a larger world. */
const orePixelM = (bodyId: string) => ((getBody(bodyId)?.radiusKm ?? 0) * 1000 * REACH) / SLIP_PX

const isBody = (place: MapPlace) => ['planet', 'moon', 'star'].includes(place.kind)

/** Right-click entries that report something at the clicked spot, wherever the player is. */
export function ReportItems({ place, surface, onPickOre, run }: {
  place: MapPlace
  surface?: SurfacePick
  onPickOre: () => void
  run: (fn: () => void) => () => void
}) {
  // Your own marker may hold a position from telemetry, which stays on this computer. The ground under it is a map point.
  const named = !isBody(place) && !fromTelemetry(place)
  const report = (kind: 'pvp' | 'griefing') => run(() => {
    const now = Date.now()
    const system = useSystemStore.getState().systemId
    // A named place is known exactly. On open ground, the click is all there is.
    if (named) reportAt(kind, { global: currentGlobalPosition(place, now), system, at: now }, now)
    else if (surface) reportAt(kind, { system, body: surface.bodyId, km: surface.localKm }, now)
  })
  const canReport = !isBody(place) || surface
  const estimated = !named && !surface
  const farPvp = !named && surface && surface.accuracyM > PVP_PIXEL_M
  const farOre = surface && surface.accuracyM > orePixelM(surface.bodyId)
  if (!canReport) return null
  const where = !named && surface ? 'here' : `at ${place.name}`
  return (
    <>
      <div className="map-ctx-sep" />
      {(['pvp', 'griefing'] as const).map((kind) => (
        <button key={kind} type="button" disabled={farPvp || estimated} title={`Marks the ${RADIUS_KM} km around this spot for every player`} onClick={report(kind)}>
          Report {kind === 'pvp' ? 'PvP' : 'griefing'} {where}
          {farPvp && <small className="map-ctx-note">zoom in first</small>}
          {estimated && <small className="map-ctx-note">this marker is from telemetry: right-click the ground instead</small>}
        </button>
      ))}
      {surface && (
        <button type="button" disabled={farOre} title="Logs an ore you found on this ground" onClick={onPickOre}>
          Add ore find here ›
          <small className="map-ctx-note">{farOre ? 'zoom in first' : `within ${formatDistance(surface.accuracyM)} at this zoom`}</small>
        </button>
      )}
      <div className="map-ctx-sep" />
    </>
  )
}

/** Second step of an ore find: which ore. Lists what the wiki has for the world, or every ore where it has nothing. */
export function OrePicker({ surface, onBack, onCancel, run }: { surface: SurfacePick; onBack: () => void; onCancel: () => void; run: (fn: () => void) => () => void }) {
  const data = useOres()
  const system = useSystemStore((s) => s.systemId)
  const chosen = useOverlayStore((s) => s.ore)
  const [query, setQuery] = useState('')
  if (!data) return <div className="map-ctx-ores">Loading ores…</div>
  const here = oresAt(data.ores, system, surface.bodyId)
  const all = here.length ? here.map((p) => ({ name: p.ore, method: p.method })) : data.ores.map((o) => ({ name: o.name, method: o.places[0].method }))
  const list = all.filter((o) => o.name.toLowerCase().includes(query.trim().toLowerCase()))
  const log = (name: string) => run(() => void logOreAt(name, surface))
  return (
    <div className="map-ctx-ores">
      <button type="button" onClick={onBack}>‹ Which ore?</button>
      <input
        className="search-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="SEARCH ORES…" aria-label="Search ores" spellCheck={false} autoFocus
        onKeyDown={(e) => { if (e.key === 'Enter' && list[0]) log(list[0].name)() }}
      />
      {(['ship', 'vehicle', 'hand'] as MiningMethod[]).map((method) => {
        const group = list.filter((o) => o.method === method)
        return group.length > 0 && (
          <div key={method} className="ore-group">
            <span>{METHOD_LABELS[method]} mining</span>
            <div className="ovl-chips">
              {group.map((o) => <button key={o.name} type="button" className={`ovl-chip ${o.name === chosen ? 'active' : ''}`} onClick={log(o.name)}>{o.name}</button>)}
            </div>
          </div>
        )
      })}
      {!list.length && <small>No such ore on this world.</small>}
      <button type="button" className="ovl-chip" onClick={onCancel}>Cancel</button>
    </div>
  )
}
