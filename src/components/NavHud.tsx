import { useEffect, useMemo, useState } from 'react'
import { FlightLine } from './Telemetry'
import { useTelemetry } from '@/hooks/useTelemetry'
import { formatDistance } from '@/data/stanton'
import { fixReadout, FIX_LIFE_S, computeNavStatus, formatEta, formatSpeed, remainingTargets, shownDistanceM } from '@/nav/liveNav'
import { formatClock, formatWait, lightChangeS, sunAt } from '@/nav/sun'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'

const ROLE_LABEL: Record<string, string> = {
  waypoint: 'WAYPOINT',
  qt: 'QUANTUM',
  approach: 'QUANTUM',
  detour: 'QT DETOUR',
  final: 'FLY TO',
  destination: 'DESTINATION',
}

function useTick(ms: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms)
    return () => window.clearInterval(t)
  }, [ms])
  return now
}

function compass(deg: number) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return dirs[Math.round(deg / 45) % 8]
}

/** Live in-game navigation readout: next leg, distance, ETA, bearing, fix age. */
export function NavHud() {
  const track = useNavStore((s) => s.track)
  const destination = useNavStore((s) => s.destination)
  const waypoints = useNavStore((s) => s.waypoints)
  const qtPlan = useNavStore((s) => s.qtPlan)
  const arrivedId = useNavStore((s) => s.arrivedId)
  const interactive = useNavStore((s) => s.interactive)
  const placement = useOverlayStore((s) => s.navHudPlacement)
  const corner = useOverlayStore((s) => s.hudCorner)
  const followPlayer = useOverlayStore((s) => s.followPlayer)
  const toggle = useOverlayStore((s) => s.toggle)
  const showSun = useOverlayStore((s) => s.showSun)
  const now = useTick(500)

  const status = useMemo(() => {
    const targets = remainingTargets(waypoints, destination, qtPlan)
    return computeNavStatus(track, targets, now)
  }, [track, waypoints, destination, qtPlan, now])

  const player = useNavStore(s => s.player)
  const telemetry = useTelemetry()
  const live = telemetry.frame
  if (!track.length && !destination && !(live && telemetry.hud)) return null

  const active = status?.active
  const stale = player?.label === 'LAST KNOWN' || (live ? ['LOST','APPROXIMATE','ESTIMATED'].includes(telemetry.confidence) : status ? status.fixAgeSeconds > FIX_LIFE_S : true)
  const arrived = Boolean(destination && arrivedId === destination.id)
  const role = arrived ? '✓ ARRIVED' : active ? ROLE_LABEL[active.role] ?? 'NEXT' : 'POSITION'
  const dist = active ? formatDistance(shownDistanceM(active, status?.container?.id, live?.flight?.radar) ?? active.distanceM) : null
  const eta = live?.qt?.state === 4 ? formatEta(live.qt.eta ?? null) : status ? formatEta(status.etaSeconds) : '—'
  const speed = formatSpeed(live?.flight?.speed ?? status?.motion?.speedMps)
  const fix = live || player?.label === 'LAST KNOWN' ? fixReadout(now,player,telemetry.confidence,telemetry.measuredAt).text + (telemetry.drift != null ? ' · drift ~' + formatDistance(telemetry.drift) : '') :
    status
      ? `FIX ${Math.round(status.fixAgeSeconds)}s${stale ? ' · refresh /showlocation' : ''}`
      : 'NO FIX · /showlocation'
  const where =
    status?.container && status.lat != null && status.lon != null
      ? `${status.container.name.toUpperCase()} ALT ${
          status.altitudeKm != null ? status.altitudeKm.toFixed(status.altitudeKm < 10 ? 2 : 0) : '—'
        } km · ${status.lat.toFixed(2)}°, ${status.lon.toFixed(2)}°`
      : status?.container
        ? status.container.name.toUpperCase()
        : null
  const bearing =
    status?.bearingDeg != null
      ? `BRG ${Math.round(status.bearingDeg).toString().padStart(3, '0')}° ${compass(status.bearingDeg)}`
      : null

  const sun = showSun && status?.container && status.localKm ? sunAt(status.localKm, status.container, now) : null
  const daylight = sun
    ? `${formatClock(sun)} ${sun.phase.toUpperCase()} · SUN ${String(Math.round(sun.bearingDeg) % 360).padStart(3, '0')}° · ${sun.up ? 'DARK' : 'LIGHT'} IN ${formatWait(
        lightChangeS(status!.localKm!, status!.container!, live?.flight?.heading ?? null, live?.flight?.landed ? 0 : live?.flight?.speed ?? null, now),
      )}`
    : null

  const followBtn = interactive ? (
    <button
      type="button"
      className={`nav-hud-follow ${followPlayer ? 'on' : ''}`}
      title="Camera follows your position"
      onClick={() => toggle('followPlayer')}
    >
      FOLLOW
    </button>
  ) : null

  if (placement !== 'panel') {
    return (
      <div className={`nav-hud-strip place-${placement}${stale ? ' stale' : ''}`}>
        <span className="nav-hud-strip-role">{role}</span>
        {active && (
          <>
            <span className="nav-hud-strip-target">{active.name}</span>
            <span className="nav-hud-strip-dist">
              {dist}
              {status?.withinArrival && (!live || telemetry.confidence === 'FIXED') ? ' · IN RANGE' : ''}
            </span>
          </>
        )}
        {bearing && <span className="nav-hud-strip-meta">{bearing}</span>}
        <span className="nav-hud-strip-meta">{live?.qt?.state === 4 ? 'QT ETA' : 'ETA'} {eta}</span>
        <span className="nav-hud-strip-meta">{speed}</span>
        {where && <span className="nav-hud-strip-meta">{where}</span>}
        {daylight && <span className="nav-hud-strip-meta" title="Local time, direction of the sun, and when the light changes if you keep going as you are">{daylight}</span>}
        <span className={`nav-hud-strip-fix${stale ? ' stale' : ''}`}>{fix}</span>
        <FlightLine bearing={status?.bearingDeg} />
        {followBtn}
      </div>
    )
  }

  return (
    <div className={`nav-hud corner-${corner}`}>
      <div className="nav-hud-head">
        <span className="nav-hud-role">{role}</span>
        {followBtn}
      </div>

      {active ? (
        <>
          <div className="nav-hud-target" title={active.name}>
            {active.name}
          </div>
          <div className="nav-hud-dist">
            {dist}
            {status?.withinArrival && (!live || telemetry.confidence === 'FIXED') && <span className="nav-hud-in">IN RANGE</span>}
          </div>
        </>
      ) : (
        !track.length && <div className="nav-hud-target muted">Waiting for /showlocation</div>
      )}

      {status?.bearingDeg != null && (
        <div className="nav-hud-bearing">
          <div className="nav-hud-compass" style={{ transform: `rotate(${status.bearingDeg}deg)` }}>
            ▲
          </div>
          <span>
            BRG {Math.round(status.bearingDeg).toString().padStart(3, '0')}° {compass(status.bearingDeg)}
          </span>
          {status.groundDistanceM != null && (
            <span className="muted">· ground {formatDistance(status.groundDistanceM)}</span>
          )}
        </div>
      )}

      {status && (
        <div className="nav-hud-grid">
          <span>{live?.qt?.state === 4 ? 'QT ETA' : 'ETA'}</span>
          <strong>{eta}</strong>
          <span>SPEED</span>
          <strong>{speed}</strong>
          {status.legs.length > 1 && (
            <>
              <span>TOTAL</span>
              <strong>
                {formatDistance(status.totalRemainingM)} · {status.legs.length} legs
              </strong>
            </>
          )}
          {where && (
            <>
              <span>POS</span>
              <strong>{where}</strong>
            </>
          )}
          {daylight && (
            <>
              <span>LOCAL</span>
              <strong>{daylight}</strong>
            </>
          )}
        </div>
      )}

      <FlightLine bearing={status?.bearingDeg} />
      <div className={`nav-hud-fix ${stale ? 'stale' : ''}`}>{fix}</div>
    </div>
  )
}
