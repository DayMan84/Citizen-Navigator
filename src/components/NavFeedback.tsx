import { PanelSection } from '@/components/PanelSection'
import { toSurfaceM } from '@/nav/liveNav'
import { distanceMeters, formatDistance, getBodies, getBody, getDumpMeta } from '@/data/stanton'
import { useNavStore } from '@/store/navStore'

export function NavFeedback() {
  const player = useNavStore((s) => s.player)
  const destination = useNavStore((s) => s.destination)
  const selectedBodyId = useNavStore((s) => s.selectedBodyId)
  const logStatus = useNavStore((s) => s.logStatus)
  const hint = useNavStore((s) => s.hint)
  const dataNote = useNavStore((s) => s.dataNote)
  const setPlayer = useNavStore((s) => s.setPlayer)
  const appendPlaceAsWaypoint = useNavStore((s) => s.appendPlaceAsWaypoint)

  const selected = selectedBodyId ? getBody(selectedBodyId) : null
  const meta = getDumpMeta()
  const dist =
    player && destination
      ? formatDistance(toSurfaceM(getBody(destination.id), distanceMeters([player.x, player.y, player.z], destination.position)))
      : null

  return (
    <PanelSection title="Nav status" hint="Live fix, destination, and watcher messages.">
      <div className="nav-feedback">
        <div className="nav-row">
          <span className="nav-label">Position</span>
          <span className="nav-value">
            {player
              ? `${player.source === 'clipboard' ? 'Live fix' : player.source === 'log' ? 'Log estimate' : 'Demo'}${
                  player.label ? ` · ${player.label}` : ''
                }`
              : 'Waiting for /showlocation or game.log'}
          </span>
        </div>
        {player && (
          <div className="nav-coords">
            X {player.x.toFixed(0)} · Y {player.y.toFixed(0)} · Z {player.z.toFixed(0)}
          </div>
        )}
        <div className="nav-row">
          <span className="nav-label">Destination</span>
          <span className="nav-value">
            {destination ? (
              <>
                {destination.name}
                {destination.qtMarker ? ' · QT' : ''}
              </>
            ) : (
              'Select an object → Route to in info'
            )}
          </span>
        </div>
        {dist && (
          <div className="nav-distance">
            <span>Straight-line</span>
            <strong>{dist}</strong>
          </div>
        )}
        {selected?.description && <p className="nav-desc">{selected.description}</p>}
        <div className="nav-actions">
          {selected && (
            <button type="button" className="ghost-btn" onClick={() => appendPlaceAsWaypoint(selected)}>
              + Add stop
            </button>
          )}
          {!player && (
            <button
              type="button"
              className="ghost-btn"
              onClick={() => {
                const planet = getBodies().find((b) => b.kind === 'planet')
                if (!planet) return
                setPlayer({
                  x: planet.position[0] + 20_000_000,
                  y: planet.position[1],
                  z: planet.position[2] + 8_000_000,
                  source: 'manual',
                  at: Date.now(),
                  label: `demo near ${planet.name}`,
                })
              }}
            >
              Demo position
            </button>
          )}
        </div>
        {(hint || logStatus || dataNote) && (
          <div className="nav-status">
            {hint && <div>{hint}</div>}
            {logStatus && <div className="muted">{logStatus}</div>}
            {dataNote && <div className="muted">{dataNote}</div>}
          </div>
        )}
        {meta && (
          <div className="data-meta muted">
            Dataset · {meta.bodyCount} bodies · {meta.poiCount} POIs · {meta.qtCount} QT
          </div>
        )}
      </div>
    </PanelSection>
  )
}
