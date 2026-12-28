import { useEffect, useRef, useState } from 'react'
import { BIOMES, BIOME_IDS } from '@/data/biomes'
import { formatDistance, type MapPlace } from '@/data/stanton'
import { clampBrush, playerSpot, showLatLon } from '@/components/SurveyView'
import { surfaceBearingDeg } from '@/nav/frames'
import { angleBetween, fixFromMarkers, groundArea, groundKm, wrapLon, type LatLon } from '@/nav/survey'
import { SERVICE } from '@/store/dangerStore'
import type { SurfacePick } from '@/store/mapToolsStore'
import { markSurface, movePin, useMarkers } from '@/store/markerStore'
import { useNavStore } from '@/store/navStore'
import { submitSurface } from '@/store/placeStore'
import { clearStrokes, closeSurvey, exportSurvey, importSurvey, openSurvey, redoStroke, setShown, surveyCamera, undoStroke, useSurvey, type HeightMode, type SurveyTool } from '@/store/surveyStore'
import { useSystemStore } from '@/store/systemStore'

const TOOLS: [SurveyTool, string, string][] = [
  ['move', 'Look', 'Drag to move, scroll to zoom, click a place for its details'],
  ['place', 'Place', 'Put a location on the map'],
  ['measure', 'Measure', 'Distances, bearings and areas over the ground'],
  ['biome', 'Biome', 'Paint what kind of ground it is'],
  ['height', 'Terrain', 'Raise and lower the ground'],
]
const HEIGHTS: [HeightMode, string][] = [['raise', 'Raise'], ['lower', 'Lower'], ['level', 'Level to'], ['restore', 'Restore']]
const hint = (text: string) => useNavStore.getState().setHint(text)

type Props = {
  body: MapPlace; radiusKm: number; spot: LatLon | null; how: string; route: LatLon[]
  onSpot: (p: LatLon | null, how?: string) => void; onRoute: (r: LatLon[]) => void; pickOf: (p: LatLon) => SurfacePick
}

export function SurveyPanel(props: Props) {
  const tool = useSurvey((s) => s.tool)
  return (
    <aside className="survey-panel" aria-label="Survey tools">
      <header>
        <strong>Survey · {props.body.name}</strong>
      </header>
      <div className="survey-tools" role="group" aria-label="Tool">
        {TOOLS.map(([id, label, title]) => (
          <button key={id} type="button" title={title} aria-pressed={tool === id} onClick={() => useSurvey.setState({ tool: id })}>{label}</button>
        ))}
      </div>
      {tool === 'move' && <p>Drag to move and scroll to zoom. Click a place for its details, or right-click the ground for more.</p>}
      {tool === 'place' && <Place {...props} />}
      {tool === 'measure' && <Measure {...props} />}
      {(tool === 'biome' || tool === 'height') && <Paint radiusKm={props.radiusKm} />}
    </aside>
  )
}

/** Accepts a comma for the decimals too. */
const number = (s: string) => (s.trim() ? Number(s.trim().replace(',', '.')) : NaN)

function Place({ body, radiusKm, spot, how, onSpot, pickOf }: Props) {
  const system = useSystemStore((s) => s.systemId)
  const pins = useMarkers((s) => s.pins).filter((p) => p.system === system && p.containerId === body.id && p.localKm)
  const [lat, setLat] = useState('')
  const [lon, setLon] = useState('')
  const [moving, setMoving] = useState('')
  useEffect(() => {
    setLat(spot ? spot.lat.toFixed(5) : '')
    setLon(spot ? wrapLon(spot.lon).toFixed(5) : '')
  }, [spot])
  const typed = () => {
    const p = { lat: number(lat), lon: number(lon) }
    if (!(Math.abs(p.lat) <= 90) || !(Math.abs(p.lon) <= 360)) return hint('Latitude goes from -90 to 90, and longitude from -180 to 180.')
    onSpot({ lat: p.lat, lon: wrapLon(p.lon) })
  }
  const pin = pins.find((p) => p.id === moving)
  return (
    <>
      <p>Click the ground, or give an exact position. The closer you zoom in, the finer a click is.</p>
      <form className="survey-row" onSubmit={(e) => { e.preventDefault(); typed() }}>
        <label>Latitude<input inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} /></label>
        <label>Longitude<input inputMode="decimal" value={lon} onChange={(e) => setLon(e.target.value)} /></label>
        <button type="submit">Go</button>
      </form>
      <button type="button" onClick={() => { const p = playerSpot(body); if (typeof p === 'string') hint(p); else onSpot(p, 'Measured with /showlocation.') }}>Use my /showlocation position</button>
      <Markers body={body} radiusKm={radiusKm} onSpot={onSpot} />
      {spot && (
        <section>
          <b>{showLatLon(spot, 5)}</b>
          {how && <small>{how}</small>}
          <button type="button" className="survey-main" onClick={() => markSurface(pickOf(spot), false, how)}>Save as my marker</button>
          {SERVICE && <button type="button" title="Sent for approval. Everyone sees it once it is approved." onClick={() => submitSurface(pickOf(spot), how)}>Submit for everyone’s map</button>}
          {pins.length > 0 && (
            <div className="survey-row">
              <select aria-label="Marker to move" value={moving} onChange={(e) => setMoving(e.target.value)}>
                <option value="">Move a marker here…</option>
                {pins.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button type="button" disabled={!pin} onClick={() => { if (pin && movePin(pin.id, pickOf(spot))) { hint(`Moved ${pin.name}`); setMoving('') } }}>Move</button>
            </div>
          )}
        </section>
      )}
    </>
  )
}

/** A position from the distances the game shows to orbital markers. */
function Markers({ body, radiusKm, onSpot }: Pick<Props, 'body' | 'radiusKm' | 'onSpot'>) {
  const [km, setKm] = useState<string[]>(Array(6).fill(''))
  const [answer, setAnswer] = useState('')
  if (!body.omRadiusKm) return null
  const work = () => {
    const d = km.map((s) => (s.trim() ? number(s) : null))
    if (d.some((v) => v !== null && !(v > 0))) return setAnswer('Give the distances in kilometres, such as 812.4.')
    if ([0, 2, 4].some((i) => d[i] === null && d[i + 1] === null)) return setAnswer('One of each pair is needed: OM-1 or 2, OM-3 or 4, and OM-5 or 6.')
    const fix = fixFromMarkers(d, body.omRadiusKm!, radiusKm)
    if (!fix) return setAnswer('These distances don’t meet on the ground. Check them and try again.')
    const text = `Measured from orbital markers, within about ${formatDistance(fix.accuracyKm * 1000)}.`
    setAnswer(text)
    onSpot(fix.spot, text)
  }
  return (
    <details>
      <summary>From orbital marker distances</summary>
      <form onSubmit={(e) => { e.preventDefault(); work() }}>
        <small>In the game, stand at the place, turn on quantum travel and read the distance in km to three markers, one of each pair.</small>
        <div className="survey-oms">
          {km.map((v, i) => <label key={i}>OM-{i + 1}<input inputMode="decimal" value={v} onChange={(e) => setKm(km.map((o, k) => (k === i ? e.target.value : o)))} /></label>)}
        </div>
        <button type="submit">Find the place</button>
        {answer && <small role="status">{answer}</small>}
      </form>
    </details>
  )
}

function Measure({ radiusKm, route, onRoute }: Props) {
  const legs = route.slice(1).map((p, i) => ({ m: angleBetween(route[i], p) * radiusKm * 1000, to: surfaceBearingDeg(groundKm(route[i], 1), groundKm(p, 1)) }))
  const total = legs.reduce((s, l) => s + l.m, 0)
  const area = route.length > 2 ? groundArea(route, radiusKm) : 0
  return (
    <>
      <p>Click points on the ground. Distances follow the curve of the world.</p>
      {legs.length > 0 && (
        <section>
          <b>{formatDistance(total)}</b>
          <small>{legs.length === 1 ? 'Heading' : 'Last leg'} {legs[legs.length - 1].to.toFixed(1)}°{legs.length > 1 && ` · ${formatDistance(legs[legs.length - 1].m)}`}</small>
          {area > 0 && <small>Area inside {area < 100 ? area.toFixed(2) : Math.round(area).toLocaleString()} km²</small>}
        </section>
      )}
      <div className="survey-row">
        <button type="button" disabled={!route.length} onClick={() => onRoute(route.slice(0, -1))}>Remove last</button>
        <button type="button" disabled={!route.length} onClick={() => onRoute([])}>Clear</button>
      </div>
    </>
  )
}

function Paint({ radiusKm }: { radiusKm: number }) {
  const { tool, biome, heightMode, metres, brushKm, shown, bodyId, redo } = useSurvey()
  const count = useSurvey((s) => (bodyId ? s.strokes[bodyId]?.length ?? 0 : 0))
  const [sure, setSure] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const least = clampBrush(0, radiusKm), most = clampBrush(Infinity, radiusKm)
  useEffect(() => setSure(false), [count])
  return (
    <>
      {tool === 'biome' ? (
        <div className="survey-biomes" role="group" aria-label="Biome">
          {BIOME_IDS.map((id) => (
            <button key={id} type="button" aria-pressed={biome === id} onClick={() => useSurvey.setState({ biome: id })}><i style={{ background: BIOMES[id].color }} />{BIOMES[id].label}</button>
          ))}
          <button type="button" aria-pressed={biome === null} onClick={() => useSurvey.setState({ biome: null })}><i className="none" />Eraser</button>
        </div>
      ) : (
        <>
          <div className="survey-tools" role="group" aria-label="Terrain brush">
            {HEIGHTS.map(([id, label]) => <button key={id} type="button" aria-pressed={heightMode === id} onClick={() => useSurvey.setState({ heightMode: id })}>{label}</button>)}
          </div>
          {heightMode !== 'restore' && (
            <label className="survey-slide">
              {heightMode === 'level' ? 'Height' : 'Each stroke'} <output>{heightMode === 'level' ? metres : Math.abs(metres)} m</output>
              <input type="range" min={heightMode === 'level' ? -5000 : 50} max={5000} step={50} value={heightMode === 'level' ? metres : Math.abs(metres)} onChange={(e) => useSurvey.setState({ metres: Number(e.target.value) })} />
            </label>
          )}
          <small>Metres above or below the ground as it is on the map. While you shape, raised ground is amber and lowered ground blue, with a line every 500 m.</small>
        </>
      )}
      <label className="survey-slide">
        Brush radius <output>{brushKm < 10 ? brushKm.toFixed(1) : Math.round(brushKm)} km</output>
        <input type="range" min={0} max={1} step={0.005} value={Math.log(brushKm / least) / Math.log(most / least)} onChange={(e) => useSurvey.setState({ brushKm: least * (most / least) ** Number(e.target.value) })} />
      </label>
      <small>Hold Space and drag to move the map. The keys [ and ] change the brush.</small>
      <div className="survey-row">
        <button type="button" title="Ctrl+Z" disabled={!count} onClick={undoStroke}>Undo</button>
        <button type="button" title="Ctrl+Y" disabled={!redo.length} onClick={redoStroke}>Redo</button>
        <button type="button" disabled={!count} onClick={() => (sure ? clearStrokes() : setSure(true))}>{sure ? 'Confirm clear' : 'Clear'}</button>
      </div>
      <div className="survey-row">
        <button type="button" disabled={!count} onClick={exportSurvey}>Export</button>
        <button type="button" onClick={() => file.current?.click()}>Import</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={async (e) => {
          const picked = e.target.files?.[0]
          e.target.value = ''
          if (picked) hint(picked.size > 32e6 ? 'This file is too large.' : importSurvey(await picked.text()))
        }} />
      </div>
      <label className="survey-check"><input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} /> Show on the globe and flight card</label>
      <small>These edits stay on this computer.</small>
    </>
  )
}

/** Flattens the world in view, and brings the globe back. Only there while a planet or moon is large enough in the view. */
export function SurveySwitch() {
  const on = useSurvey((s) => s.bodyId !== null)
  const ready = useSurvey((s) => s.inView !== null)
  if (!on && !ready) return null
  return (
    <button
      type="button" role="switch" aria-checked={on} className="survey-switch"
      title={on ? 'Back to the globe' : 'Flatten this world to measure, place and paint on it'}
      onClick={() => (on ? closeSurvey(surveyCamera.flat()) : openSurvey())}
    >
      <i aria-hidden />Survey mode
    </button>
  )
}
