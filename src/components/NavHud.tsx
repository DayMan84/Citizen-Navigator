import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FlightLine } from './Telemetry'
import { NAV_STATUS_TIP, NavFeedback } from './NavFeedback'
import { NameButton } from './NameButton'
import { Tip } from './Tip'
import { useTelemetry } from '@/hooks/useTelemetry'
import { formatDistance } from '@/data/stanton'
import { fixReadout, FIX_LIFE_S, computeNavStatus, formatEta, formatSpeed, remainingTargets, shownDistanceM } from '@/nav/liveNav'
import { groundStop } from '@/nav/spaceNav'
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

const Arrow = ({ up }: { up: boolean }) => <svg viewBox="0 0 12 12" aria-hidden><path d={up ? 'M2 8l4-4 4 4' : 'M2 4l4 4 4-4'} fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>

/** Live in-game navigation readout: next leg, distance, ETA, bearing, fix age. */
export function NavHud({ idle = false }: { /** Stay in sight without a position or destination, so that the nav status can be opened. */ idle?: boolean }) {
  const track = useNavStore((s) => s.track)
  const destination = useNavStore((s) => s.destination)
  const waypoints = useNavStore((s) => s.waypoints)
  const qtPlan = useNavStore((s) => s.qtPlan)
  const arrivedId = useNavStore((s) => s.arrivedId)
  const interactive = useNavStore((s) => s.interactive)
  const placement = useOverlayStore((s) => s.navHudPlacement)
  const corner = useOverlayStore((s) => s.hudCorner)
  const folded = useOverlayStore((s) => s.navHudFolded)
  const set = useOverlayStore((s) => s.set)
  const followPlayer = useOverlayStore((s) => s.followPlayer)
  const toggle = useOverlayStore((s) => s.toggle)
  const showSun = useOverlayStore((s) => s.showSun)
  const now = useTick(500)
  const [more, setMore] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const atTop = placement === 'top' || (placement === 'panel' && corner === 'tc')

  const jumping = useTelemetry((s) => s.frame?.qt?.state === 4)
  const status = useMemo(() => {
    const targets = remainingTargets(waypoints, destination, qtPlan)
    // The same stop as on the flight card.
    const ground = jumping || qtPlan?.chosen ? null : groundStop(targets, track.at(-1)?.global)
    return computeNavStatus(track, ground ? [ground] : targets, now)
  }, [track, waypoints, destination, qtPlan, now, jumping])

  const player = useNavStore(s => s.player)
  const telemetry = useTelemetry()
  const live = telemetry.frame
  const empty = !track.length && !destination && !(live && telemetry.hud)
  const hidden = empty && !idle
  // Warnings and the measuring bar stand below the block. With the nav status open they lie over it instead, or they would end up at the bottom.
  useLayoutEffect(() => {
    const el = root.current, map = el?.parentElement
    if (!el || !map || !atTop || more) return
    const watch = new ResizeObserver(() => map.style.setProperty('--hud-bottom', `${el.getBoundingClientRect().bottom - map.getBoundingClientRect().top}px`))
    watch.observe(el)
    return () => { watch.disconnect(); map.style.removeProperty('--hud-bottom') }
  }, [atTop, more, hidden, placement, folded])
  if (hidden) return null

  // It folds towards the edge it stands at.
  const low = placement === 'bottom' || (placement === 'panel' && (corner === 'bl' || corner === 'br'))
  const foldBtn = interactive ? (
    <NameButton side={low ? 'above' : 'below'} name={folded ? 'Show position' : 'Hide position'} className="nav-hud-fold" onClick={() => { setMore(false); set({ navHudFolded: !folded }) }}>
      <Arrow up={folded === low} />
    </NameButton>
  ) : null
  if (folded) return <div ref={root} className={`${placement === 'panel' ? `nav-hud corner-${corner}` : `nav-hud-strip place-${placement}`} folded`}>{foldBtn}</div>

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
    <NameButton
      side="below"
      name="Follow"
      note="Camera follows your position"
      className={`nav-hud-follow ${followPlayer ? 'on' : ''}`}
      onClick={() => toggle('followPlayer')}
    >
      FOLLOW
    </NameButton>
  ) : null

  const moreBtn = interactive ? (
    <div className="nav-hud-status"><button type="button" className="nav-hud-more" aria-expanded={more} aria-controls="nav-more" onClick={() => setMore(!more)}>
      Nav status <Arrow up={more} />
    </button><Tip about="Nav status" tip={NAV_STATUS_TIP} /></div>
  ) : null
  const details = interactive && more && (
    <div className="nav-more" id="nav-more">
      <NavFeedback />
    </div>
  )

  if (placement !== 'panel') {
    return (
      <div ref={root} className={`nav-hud-strip place-${placement}${stale ? ' stale' : ''}`}>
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
        {moreBtn}
        {foldBtn}
        {details}
      </div>
    )
  }

  return (
    <div ref={root} className={`nav-hud corner-${corner}${details ? ' open' : ''}`}>
      <div className="nav-hud-head">
        <span className="nav-hud-role">{role}</span>
        <span className="nav-hud-btns">{followBtn}{foldBtn}</span>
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
      {moreBtn}
      {details}
    </div>
  )
}
