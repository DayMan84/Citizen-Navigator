import { PanelSection } from '@/components/PanelSection'
import { RoutePlanner } from '@/components/RoutePlanner'
import { currentGlobalPosition } from '@/nav/frames'
import { toSurfaceM } from '@/nav/liveNav'
import { getBody, distanceMeters, formatDistance } from '@/data/stanton'
import { useBeside } from '@/hooks/useBeside'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'

/** The other ways the player is going, each with a button that lets it lead. */
function BesideList() {
  const beside = useBeside()
  if (!beside.length) return null
  return (
    <PanelSection title="Also under way" tip="These stay marked on the flight card while the route above leads. Lead here switches to one of them.">
      <ol className="leg-list">
        {beside.map((b) => (
          <li key={b.place.id} className="leg-item">
            <span className="leg-idx" style={{ color: b.colour }}>◆</span>
            <div className="leg-main"><strong>{b.name}</strong><span className="muted">{b.label}</span></div>
            <div className="leg-actions"><button type="button" className="leg-lead" onClick={b.lead}>Lead here</button></div>
          </li>
        ))}
      </ol>
    </PanelSection>
  )
}

export function WaypointPanel() {
  const player = useNavStore((s) => s.player)
  const destination = useNavStore((s) => s.destination)
  const waypoints = useNavStore((s) => s.waypoints)
  const qtPlan = useNavStore((s) => s.qtPlan)
  const moveWaypoint = useNavStore((s) => s.moveWaypoint)
  const removeWaypoint = useNavStore((s) => s.removeWaypoint)
  const clearRoute = useNavStore((s) => s.clearRoute)
  const setDestination = useNavStore((s) => s.setDestination)
  const addWaypoint = useNavStore((s) => s.addWaypoint)
  const autoAdvance = useNavStore((s) => s.autoAdvance)
  const setAutoAdvance = useNavStore((s) => s.setAutoAdvance)
  const routeColor = useOverlayStore((s) => s.routeColor)

  if (!destination && waypoints.length === 0) {
    return (
      <div className="waypoint-panel empty panel-stack">
        <PanelSection
          title="Route"
          tip="Select an object, then use Route to / Add stop in the info pane (or right-click). Search + WP also adds stops."
        >
          <p className="muted">No active route.</p>
        </PanelSection>
        <BesideList />
      </div>
    )
  }

  const legs: { id: string; name: string; position: [number, number, number]; kind: 'wp' | 'dest' }[] = [
    ...waypoints.map((w) => ({ id: w.id, name: w.name, position: w.position, kind: 'wp' as const })),
  ]
  if (destination) {
    legs.push({
      id: destination.id,
      name: destination.name,
      position: destination.position,
      kind: 'dest',
    })
  }

  let prev = player ? ([player.x, player.y, player.z] as [number, number, number]) : null

  return (
    <div className="waypoint-panel panel-stack">
      <PanelSection
        title="Multi-leg route"
        hint="Reorder stops, clear the path, or demote the destination."
        actions={
          <div className="panel-section-actions">
            <label className="inline-toggle" title="Drop each waypoint automatically once you reach it">
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => setAutoAdvance(e.target.checked)}
              />
              Auto-advance
            </label>
            <button type="button" className="ghost-btn" onClick={clearRoute}>
              Clear
            </button>
          </div>
        }
      >
        <ol className="leg-list">
          <li className="leg-item you">
            <span className="leg-idx">0</span>
            <div className="leg-main">
              <strong>You</strong>
              <span className="muted">{player ? player.label ?? player.source : 'no fix yet'}</span>
            </div>
          </li>
          {legs.map((leg, i) => {
            const place = getBody(leg.id)
            const position = place ? currentGlobalPosition(place) : leg.position
            const dist = prev ? formatDistance(toSurfaceM(place, distanceMeters(prev, position))) : '—'
            prev = position
            return (
              <li key={`${leg.kind}-${leg.id}`} className={`leg-item ${leg.kind}`}>
                <span className="leg-idx">{i + 1}</span>
                <div className="leg-main">
                  <strong>{leg.name}</strong>
                  <span className="muted">
                    {leg.kind === 'dest' ? 'Destination' : 'Waypoint'} · {dist}
                  </span>
                </div>
                <div className="leg-actions">
                  {leg.kind === 'wp' && (
                    <>
                      <button type="button" title="Move up" onClick={() => moveWaypoint(leg.id, -1)}>
                        ↑
                      </button>
                      <button type="button" title="Move down" onClick={() => moveWaypoint(leg.id, 1)}>
                        ↓
                      </button>
                      <button type="button" title="Remove" onClick={() => removeWaypoint(leg.id)}>
                        ×
                      </button>
                    </>
                  )}
                  {leg.kind === 'dest' && waypoints.length > 0 && (
                    <button
                      type="button"
                      title="Demote destination to waypoint"
                      onClick={() => {
                        addWaypoint(destination!)
                        setDestination(null)
                      }}
                    >
                      ⤵
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      </PanelSection>

      <BesideList />

      {destination && <RoutePlanner />}

      {qtPlan && (
        <PanelSection title="QT plan" hint="What is left of the route you follow, or the app's own suggestion.">
          <p className="qt-summary">{qtPlan.summary}</p>
          {qtPlan.obstructions.map((o) => (
            <p key={`obs-${o.bodyId}-${o.toName}`} className="qt-obstruction">
              {o.bodyName} blocks {o.fromName} → {o.toName}
              {o.resolvedVia ? ` · detour via ${o.resolvedVia}` : ' · no clear OM found'}
            </p>
          ))}
          <ol className="qt-list">
            {qtPlan.hops
              .filter((h) => h.role !== 'start')
              .map((h) => (
                <li key={`qt-${h.id}-${h.role}`}>
                  <span className={`qt-role ${h.role}`}>{h.role}</span>
                  <span className="qt-name">{h.name}</span>
                  <span className="qt-dist">{formatDistance(h.distanceFromPrev)}</span>
                  {h.note && <span className="muted qt-note">{h.note}</span>}
                </li>
              ))}
          </ol>
          <div className="map-legend">
            <span className="swatch" style={{ background: routeColor }} /> Active leg (solid) · later legs
            (dashed)
          </div>
        </PanelSection>
      )}
    </div>
  )
}
