import { FlightLab } from './FlightLab'
import { FeedbackTest } from './FeedbackTest'
import { ShipProfiles, ShipProfilesTip } from './ShipProfiles'
import { groundHeight } from '@/nav/terrainMatch'
import { useState } from 'react'
import { PanelSection } from './PanelSection'
import { useTelemetry } from '@/hooks/useTelemetry'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { formatDistance } from '@/data/stanton'
import { airSource, conditions, fuelStop } from '@/nav/telemetry'
import { formatEta } from '@/nav/liveNav'
import { markWeatherHere } from '@/store/markerStore'
import type { Frame } from '../../electron/services/telemetry'
import './telemetry.css'

const pct = (n?: number) => n == null ? '—' : Math.round(n*100) + '%'
const meters = (n?: number) => n == null ? '—' : Math.round(n).toLocaleString() + ' m'
const qtStates = ['Unknown','Off','Idle','Aligning','Traveling','Cooldown']
const gear = ['—','Up','Deploying','Down','Retracting']
function mode(f: Frame) {
  if (!f.actor) return 'NO ACTOR'
  if (f.qt?.state === 4) return 'QUANTUM'
  const i = f.flight
  if (!i) return ['UNKNOWN','ON FOOT','EVA','SEATED'][f.locomotion ?? 0]
  if (i.landed) return 'PARKED'
  if (i.gear === 3 && i.altitude != null) return 'LANDING'
  return i.altitude != null ? 'PLANETARY' : 'SPACE'
}
function location(f: Frame) { return f.locations.map(p => p.name || p.id).join(' › ') || 'Unknown location' }

const FAR = 'Route exceeds estimated range. Plan a fuel stop.'

export function TelemetryPanel() {
  const t = useTelemetry()
  const autoSystem = useOverlayStore(s => s.autoSystem)
  const [key,setKey] = useState('')
  const f = t.frame, i = f?.flight, q = f?.qt
  const plan = useNavStore(s => s.qtPlan)
  const player = useNavStore(s => s.player)
  const dest = useNavStore(s => s.destination)
  const legs = useNavStore(s => s.waypoints)
  const stop = player && dest && !legs.length && t.range && i?.quantum && q?.state !== 4 &&
    t.confidence !== 'LOST' && t.confidence !== 'APPROXIMATE'
    ? fuelStop([player.x,player.y,player.z],dest.position,t.range,i.quantum) : undefined
  const far = Boolean(f && plan && t.range != null && plan.totalDistance > t.range)
  const rows = f && {
    Frame: f.sequence, Mode: mode(f), Ship: f.ship || '—',
    'Master mode': ['—','NAV','SCM','Stealth'][f.master ?? 0],
    'Hull / shield': pct(f.hull) + ' / ' + pct(f.shields),
    'H₂ / QT fuel': pct(i?.hydrogen) + ' / ' + pct(i?.quantum),
    'IFCS / gear': (i?.coupled == null ? '—' : i.coupled ? 'Coupled' : 'Decoupled') + ' / ' + gear[i?.gear ?? 0],
    'Heading / speed': i ? Math.round(i.heading) + '° / ' + Math.round(i.speed) + ' m/s' : '—',
    'Last correction': meters(t.correction),
    'Ground elevation': meters(groundHeight(i)),
    'Terrain course': t.course == null ? '-' : t.course + ' deg (estimate)',
    'ASL / terrain': meters(i?.altitude) + ' / ' + meters(i?.radar),
    'Climb / G': i ? i.climb.toFixed(1) + ' m/s / ' + (i.g?.toFixed(1) ?? '—') : '—',
    [{ cabin: 'Cabin', indoor: 'Indoor', outside: 'Outside' }[airSource(f)] + ' temperature']: !f.air ? '—' : f.air.temperature == null ? 'No atmosphere' : f.air.temperature.toFixed(1) + ' °C',
    'Pressure / gravity': (f.air?.pressure == null ? '—' : f.air.pressure.toFixed(2) + ' atm') + ' / ' +
      (f.air?.gravity == null ? '—' : f.air.gravity.toFixed(2) + ' G'),
    'Air / radiation': !f.air ? '—' : (f.air.breathable ? 'Breathable' : 'Not breathable') + ' / ' + f.air.radiation.toFixed(1),
    'Air density': i ? i.density.toFixed(3) + ' kg/m³' : '—',
    Quantum: qtStates[q?.state ?? 0], Target: q?.target?.name || q?.target?.id || '—',
    'Spool / calibration': pct(q?.spool) + ' / ' + pct(q?.calibration),
    'Remaining / ETA': (q?.remaining == null ? '—' : formatDistance(q.remaining)) + ' / ' + formatEta(q?.eta ?? null),
    'Est. QT range': t.range == null ? 'Needs fuel sample' : formatDistance(t.range),
  }
  return <>
    <div className="set-col">
      <PanelSection title="Game telemetry" alert={!t.active && t.status !== 'Disconnected' && t.status} tip={<>
        <p>Enable Game Telemetry in Comms. The passphrase is saved encrypted on this computer once it works, and the overlay reconnects by itself. Use /showlocation for a precise fix.</p>
        <p>Local only · 127.0.0.1:2942 · SDK 5.0.4</p>
      </>}>
        <div className="sc-feed">
          <strong>{t.status} {f && ' · ' + t.confidence}</strong>
          {!window.scNav?.telemetry ? <p>Open the desktop overlay to connect.</p> :
            t.active ? <button onClick={() => window.scNav.telemetry(null)}>Disconnect</button> :
            <form onSubmit={e => {
              e.preventDefault()
              window.scNav.telemetry(key)
              setKey('')
            }}>
              <input type="password" value={key} autoComplete="off" maxLength={128}
                placeholder="Game Telemetry Passphrase" aria-label="Game Telemetry Passphrase"
                onChange={e => setKey(e.target.value)} onKeyDown={e => e.stopPropagation()} />
              <button disabled={!key.trim()}>Connect</button>
            </form>}
          {t.saved && <div className="sc-saved">
            {!t.active && <button onClick={() => window.scNav.telemetryResume()}>Connect with saved passphrase</button>}
            <button onClick={() => window.scNav.telemetryForget()}>Forget passphrase</button>
          </div>}
          <label><input type="checkbox" checked={t.hud} onChange={e => useTelemetry.setState({ hud: e.target.checked })}/> Flight instruments in navigation HUD</label>
          <label><input type="checkbox" checked={autoSystem} onChange={e => useOverlayStore.getState().set({ autoSystem: e.target.checked })}/> Follow me to other star systems (arriving in one clears a route in the last)</label>
        </div>
      </PanelSection>
      <PanelSection title="Ship handling" tip={<ShipProfilesTip />}>
        <ShipProfiles />
      </PanelSection>
    </div>
    <div className="set-col">
      <PanelSection title="Live instruments" alert={far && FAR}>
        <div className="sc-feed">
          {!f && <p className="muted">Connect to the game to see location, flight and environmental readings.</p>}
          {f && rows && <>
            <strong>{location(f)} {f.armistice && ' · Armistice'}</strong>
            <dl>{Object.entries(rows).map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            {player && <button onClick={() => markWeatherHere(airSource(f) === 'outside' ? conditions(f) ?? '' : '')}>Mark weather here</button>}
            {far && <b>{FAR}</b>}
            {stop && <button onClick={() => useNavStore.getState().appendPlaceAsWaypoint(stop)}>
              Add possible fuel stop · {stop.name}
            </button>}
            <details><summary>Live navigation fields</summary><pre>{JSON.stringify(f,null,2)}</pre></details>
          </>}
        </div>
      </PanelSection>
      <PanelSection title="Recordings & history">
        <div className="sc-feed">
          <FlightLab live={!!f} />
          <FeedbackTest frame={f} />
          <details><summary>Local fixes ({t.history.length}/100)</summary>
            <small>Last 100 clipboard fixes during telemetry sessions. Never restored as live positions.</small>
            <button onClick={t.clear}>Clear history</button>
            <div className="sc-history">{[...t.history].reverse().map((p,k) =>
              <p key={k}>{p.system} · {new Date(p.at).toLocaleString()}<br/>{[p.x,p.y,p.z].join(', ')} m</p>)}</div>
          </details>
        </div>
      </PanelSection>
    </div>
  </>
}

export function FlightLine({ bearing }: { bearing?: number | null }) {
  const { frame:f, hud, progress, range, course } = useTelemetry()
  if (!hud || !f) return null
  const i = f.flight, q = f.qt
  const danger = i && !i.landed && i.altitude != null && i.climb < -2 && i.radar >= 0 && i.radar < -i.climb*8
  const turn = i && bearing != null ? Math.round((bearing-i.heading+540)%360-180) : null
  return <div className="sc-flight">
    <span>{mode(f)} · {f.locations.at(-1)?.name || '—'}</span>
    {q && (q.state === 4 || q.state === 3) ? <>
      <span>QT → {q.target?.name || 'Unnamed'} · {q.state === 3 ? 'CAL ' + pct(q.calibration) :
        (q.remaining == null ? '—' : formatDistance(q.remaining)) + ' · ' + formatEta(q.eta ?? null)}</span>
      {progress != null && <progress value={progress} max={1}/>}
      {range != null && q.remaining != null && q.remaining > range && <b>CHECK QT FUEL</b>}
    </> : i && <>
      {i.altitude != null && <div className="sc-compass" aria-label="Compass">
        {Array.from({length: 7}, (_,k) => {
          const angle = (Math.round(i.heading/15)*15 + 15*(k-3) + 360)%360
          return <span key={angle} style={{ transform: 'translateX(' + ((Math.round(i.heading/15)-i.heading/15)*100) + '%)' }}>
            {angle%45 === 0 ? ['N','NE','E','SE','S','SW','W','NW'][angle/45] : angle}
          </span>
        })}
      </div>}
      <span>HDG {Math.round(i.heading)}° · {Math.round(i.speed)} m/s {turn != null && (turn === 0 ? '· ON COURSE' : '· ' + (turn < 0 ? '◀ ' : '▶ ') + Math.abs(turn) + '°')}</span>
      {i.altitude != null && <span>AGL {meters(i.radar)} · {i.climb.toFixed(1)} m/s · GEAR {gear[i.gear ?? 0]}</span>}
      {danger && <b>TERRAIN · CHECK DESCENT</b>}
      {i.coupled === false && <b>{course == null ? 'DECOUPLED · GPS PAUSED' : 'TERRAIN COURSE ~' + course + '°'}</b>}
    </>}
    {conditions(f) && <span>{airSource(f) === 'cabin' ? 'Cabin ' : ''}{conditions(f)}</span>}
    {i && <span>H₂ {pct(i.hydrogen)} · QT {pct(i.quantum)} · SHD {pct(f.shields)}</span>}
  </div>
}
