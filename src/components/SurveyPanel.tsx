import { useEffect, useMemo, useRef, useState } from 'react'
import { BIOME_IDS, BIOME_GROUPS, type BiomeId } from '@/data/biomes'
import { isLiquid } from '@/map/groundMaterials'
import { colorOn, labelOn, toneOf, TONES_ESTIMATED, WORLD_TONES } from '@/data/worldTones'
import { groundOf, LANDFORMS, type LandformId } from '@/data/worldGround'
import { OBJECT_KINDS, OBJECTS, scatters } from '@/data/surveyObjects'
import { formatDistance, type MapPlace } from '@/data/stanton'
import { PhotoPanel, PhotoStrip, TracePanel, type Known } from '@/components/PhotoTools'
import { SendMap, SharedMap } from '@/components/SharedMap'
import { clampBrush, playerSpot, showLatLon } from '@/components/SurveyView'
import { surfaceBearingDeg } from '@/nav/frames'
import { greatCircle, surveyAt, angleBetween, fixFromMarkers, groundArea, groundKm, varied, wobble, wrapLon, type LatLon } from '@/nav/survey'
import { SERVICE } from '@/store/dangerStore'
import type { SurfacePick } from '@/store/mapToolsStore'
import { markSurface, movePin, useMarkers } from '@/store/markerStore'
import { useNavStore } from '@/store/navStore'
import { submitSurface } from '@/store/placeStore'
import { weight, changeLayer, editable, surveyNow, clearSurvey, closeSurvey, editObject, exportSurvey, importSurvey, openSurvey, redoStroke, removeObject, setBumps, setShown, surveyCamera, undoStroke, useSurvey, type HeightMode, type SurveyTool } from '@/store/surveyStore'
import { useSystemStore } from '@/store/systemStore'

const TOOLS: [SurveyTool, string, string][] = [
  ['move', 'Look', 'Drag to move, scroll to zoom, click a place for its details'],
  ['place', 'Place', 'Put a location on the map'],
  ['measure', 'Measure', 'Distances, bearings and areas over the ground'],
  ['photo', 'Picture', 'Lay your own screenshot over the map'],
  ['trace', 'Trace', 'Draw coastlines, lakes, mountains and biomes as outlines'],
  ['biome', 'Biome', 'Paint what kind of ground it is'],
  ['height', 'Terrain', 'Raise and lower the ground'],
  ['object', 'Objects', 'Buildings, landing pads, rocks, trees and wrecks'],
]
const HEIGHTS: [HeightMode, string][] = [['raise', 'Raise'], ['lower', 'Lower'], ['level', 'Level to'], ['smooth', 'Smooth'], ['flatten', 'Flatten'], ['erode', 'Erode'], ['ridge', 'Ridge'], ['scarp', 'Escarpment'], ['crater', 'Crater'], ['restore', 'Restore']]
const hint = (text: string) => useNavStore.getState().setHint(text)

type Props = {
  body: MapPlace; radiusKm: number; spot: LatLon | null; how: string; route: LatLon[]; places: Known[]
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
      <Layers tool={tool} />
      {props.body.id === 'nyx-i' && <AtlasExport />}
      {tool === 'move' && <p>Drag to move and scroll to zoom. Click a place for its details, or right-click the ground for more.</p>}
      {tool === 'move' && <Bumps />}
      {tool === 'move' && <SharedMap bodyId={props.body.id} />}
      {tool === 'place' && <Place {...props} />}
      {tool === 'measure' && <Measure {...props} />}
      {tool === 'photo' && <PhotoPanel body={props.body} radiusKm={props.radiusKm} places={props.places} />}
      {tool === 'trace' && <TracePanel bodyId={props.body.id} radiusKm={props.radiusKm} />}
      {(tool === 'biome' || tool === 'height' || tool === 'object') && <PhotoStrip bodyId={props.body.id} />}
      {(tool === 'biome' || tool === 'height') && <Paint key={props.body.id} bodyId={props.body.id} world={props.body.name} radiusKm={props.radiusKm} />}
      {tool === 'object' && <Objects bodyId={props.body.id} />}
      {(tool === 'biome' || tool === 'height' || tool === 'object') && <Edits />}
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

function AtlasExport() {
  const worker = useRef<Worker | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(0)
  const [strength, setStrength] = useState(1)
  useEffect(() => () => worker.current?.terminate(), [])
  function stop() {
    worker.current?.terminate()
    worker.current = null
    setBusy(false)
  }
  function start() {
    const survey = surveyNow('nyx-i')
    if (!survey || worker.current) return
    const failed = () => { stop(); hint('Could not render the Nyx I atlas. Check the local surface data.') }
    try {
      const task = new Worker(new URL('../map/atlas.worker.ts', import.meta.url), { type: 'module' })
      worker.current = task
      setBusy(true)
      setDone(0)
      task.onerror = failed
      task.onmessage = ({ data }) => {
        if (typeof data === 'number') { setDone(data); return }
        if (!(data instanceof Blob)) { failed(); return }
        const a = document.createElement('a')
        const url = URL.createObjectURL(data)
        a.href = url
        a.download = 'Nyx-I-Atlas.png'
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 30000)
        stop()
      }
      task.postMessage({ strokes: survey.strokes, biome: weight(survey.controls.biome), height: weight(survey.controls.height), strength, bumps: useSurvey.getState().bumps })
    } catch { failed() }
  }
  return <details className="survey-layers">
    <summary>Atlas export</summary>
    <small>Illustrated terrain with visible biome and height edits. With Generated bumps on, it also shades made-up ridges. Labels and objects are omitted.</small>
    <label>Relief shading {Math.round(strength * 100)}%
      <input type="range" min="0" max="1.25" step="0.05" disabled={busy} value={strength} onChange={e => setStrength(Number(e.target.value))} />
    </label>
    <button type="button" onClick={busy ? stop : start}>{busy ? `Rendering ${Math.round(done * 100)}%... Cancel` : 'Save 4096 x 2048 PNG'}</button>
  </details>
}

function Layers({ tool }: { tool: SurveyTool }) {
  const controls = useSurvey(s => s.controls)
  const blocked = (tool === 'height' || tool === 'biome' || tool === 'object') && !editable(tool)
  return <>
    <details className="survey-layers">
      <summary>Layers</summary>
      {(['height', 'biome', 'object'] as const).map(key => {
        const layer = controls[key]
        const name = { height: 'Elevation', biome: 'Biomes', object: 'Objects' }[key]
        return <div key={key}>
          <label><input type="checkbox" checked={layer.visible} onChange={e => changeLayer(key, { visible: e.target.checked })} /> {name}</label>
          <output>{Math.round(layer.opacity * 100)}%</output>
          <label><input type="checkbox" aria-label={'Lock ' + name} checked={layer.locked} onChange={e => changeLayer(key, { locked: e.target.checked })} /> Lock</label>
          <input type="range" aria-label={name + ' opacity'} min="0" max="1" step="0.01" value={layer.opacity} onChange={e => changeLayer(key, { opacity: Number(e.target.value) })} />
        </div>
      })}
      <small>Hidden and locked layers are protected. Opacity affects the view only.</small>
    </details>
    {blocked && <small role="status">Show and unlock this layer to edit it.</small>}
  </>
}

function Profile({ bodyId, a, b, radiusKm }: { bodyId: string; a: LatLon; b: LatLon; radiusKm: number }) {
  const rev = useSurvey(s => s.rev)
  const angle = angleBetween(a, b)
  const heights = useMemo(() => {
    const strokes = surveyNow(bodyId)?.strokes.filter(s => s.kind === 'height') ?? []
    return greatCircle(a, b, Math.max(angle / 96, 1e-10)).map(p => surveyAt(strokes, p, radiusKm).metres)
  }, [bodyId, a, b, radiusKm, angle, rev])
  const [cursor, setCursor] = useState<number | null>(null)
  const low = Math.min(...heights), high = Math.max(...heights)
  const y = (h: number) => high === low ? 44 : 80 - 72 * (h - low) / (high - low)
  const x = (i: number) => i * 260 / (heights.length - 1)
  const i = Math.min(cursor ?? heights.length - 1, heights.length - 1)
  return <div className="survey-profile">
    <b>Elevation offset · last leg</b>
    <svg viewBox="0 0 260 88" role="img" aria-label={'Survey offsets from ' + low.toFixed(1) + ' to ' + high.toFixed(1) + ' metres'}
      onPointerLeave={() => setCursor(null)} onPointerMove={e => {
        const r = e.currentTarget.getBoundingClientRect()
        setCursor(Math.max(0, Math.round((e.clientX - r.left) / r.width * (heights.length - 1))))
      }}>
      {low <= 0 && high >= 0 && <path d={'M0 ' + y(0) + 'h260'} stroke="#668799" strokeDasharray="4 4" />}
      <polyline fill="none" stroke="#67dbff" strokeWidth="2" points={heights.map((h,j) => x(j) + ',' + y(h)).join(' ')} />
      <path stroke="#ffbc6a" d={'M' + x(i) + ' 0v88'} />
      <circle fill="#ffbc6a" cx={x(i)} cy={y(heights[i])} r="3" />
    </svg>
    <small>Min {low.toFixed(1)} m · Max {high.toFixed(1)} m</small>
    <small>{formatDistance(angle * radiusKm * 1000 * i / (heights.length - 1))} from start · {heights[i].toFixed(1)} m offset</small>
  </div>
}

function Measure({ body, radiusKm, route, onRoute }: Props) {
  const legs = route.slice(1).map((p, i) => ({ m: angleBetween(route[i], p) * radiusKm * 1000, to: surfaceBearingDeg(groundKm(route[i], 1), groundKm(p, 1)) }))
  const total = legs.reduce((s, l) => s + l.m, 0)
  const area = route.length > 2 ? groundArea(route, radiusKm) : 0
  return (
    <>
      <p>Click points on the ground. Distances follow the curve of the world.</p>
      {legs.length > 0 && (
        <section>
          <b>{formatDistance(total)}</b>
          <Profile bodyId={body.id} a={route[route.length - 2]} b={route[route.length - 1]} radiusKm={radiusKm} />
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

const metresText = (m: number) => (m < 10 ? `${Math.round(m * 10) / 10} m` : m < 1000 ? `${Math.round(m)} m` : `${m < 10_000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)} km`)
/** A slider that gives small and large values the same room. */
function Slide({ label, value, least, most, onChange }: { label: string; value: number; least: number; most: number; onChange: (v: number) => void }) {
  return (
    <label className="survey-slide">
      {label} <output>{metresText(value)}</output>
      <input type="range" min={0} max={1} step={0.002} value={Math.log(value / least) / Math.log(most / least)} onChange={(e) => onChange(least * (most / least) ** Number(e.target.value))} />
    </label>
  )
}

/** What the brush will paint, from one side to the other. */
function Swatch({ bodyId, biome }: { bodyId: string; biome: BiomeId }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { varyHue, varyLight, varySize } = useSurvey()
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const { width, height } = ctx.canvas, image = ctx.createImageData(width, height)
    const plain = [1, 3, 5].map((i) => parseInt(colorOn(bodyId, biome).slice(i, i + 2), 16) / 255)
    for (let i = 0; i < width * height; i++) {
      const [hue, light] = wobble(((i % width) / width) * 2 / varySize + 5, Math.floor(i / width) / width * 2 / varySize + 9, 0.5)
      varied(plain, hue * varyHue, light * varyLight).forEach((v, k) => { image.data[i * 4 + k] = v * 255 })
      image.data[i * 4 + 3] = 255
    }
    ctx.putImageData(image, 0, 0)
  }, [bodyId, biome, varyHue, varyLight, varySize])
  return <canvas ref={ref} className="survey-swatch" width={258} height={30} role="img" aria-label="Preview of the varied colour" />
}

function Paint({ bodyId, world, radiusKm }: { bodyId: string; world: string; radiusKm: number }) {
  const { tool, biome, heightMode, metres, levelM, terrainView, brushKm, biomeBlend, edgeRough, followLand, varyHue, varyLight, varySize, heightBlend, levelBlend, rough, hollowLeft } = useSurvey()
  const ground = groundOf(bodyId)
  const [group, setGroup] = useState(ground.biomes.length ? 'suggested' : '')
  const palette = group === 'suggested' ? ground.biomes : BIOME_GROUPS[group] ?? BIOME_IDS
  const guessed = ground.biomes.filter((id) => !toneOf(bodyId, id)).map((id) => labelOn(bodyId, id))
  useEffect(() => {
    if (group !== 'suggested' && biome && !palette.includes(biome)) setGroup('')
  }, [biome])
  const least = clampBrush(0, radiusKm), most = clampBrush(Infinity, radiusKm)
  const grading = heightMode === 'level' || heightMode === 'flatten' || heightMode === 'restore'
  const blend = tool === 'biome' ? biomeBlend : grading ? levelBlend : heightBlend
  return (
    <>
      {tool === 'biome' ? (
        <>
          <label>Biome group
            <select value={group} onChange={e => setGroup(e.target.value)}>
              {ground.biomes.length > 0 && <option value="suggested">Suggested for {world}</option>}
              <option value="">All biomes ({BIOME_IDS.length})</option>
              {Object.keys(BIOME_GROUPS).map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          <Why ground={ground} />
          {WORLD_TONES[bodyId] && <small>{TONES_ESTIMATED.has(bodyId) ? `Colors are estimates from screenshots, as there is no surface map of ${world} yet. The shapes on it are made up.` : `Colors come from the surface map of ${world}.`}{guessed.length > 0 && ` These are not on it, so their colors are guesses: ${guessed.join(', ')}.`}</small>}
          <small>Selected: {biome ? labelOn(bodyId, biome) : 'Eraser'}. Alt-click to sample a painted biome.</small>
          <div className="survey-biomes" role="group" aria-label="Biome">
            {palette.map((id) => (
              <button key={id} type="button" aria-pressed={biome === id} onClick={() => useSurvey.setState({ biome: id })}><i style={{ background: colorOn(bodyId, id) }} />{labelOn(bodyId, id)}</button>
            ))}
            <button type="button" aria-pressed={biome === null} onClick={() => useSurvey.setState({ biome: null })}><i className="none" />Eraser</button>
          </div>
        </>
      ) : (
        <>
          <label>Terrain view
            <select value={terrainView} onChange={e => useSurvey.setState({ terrainView: e.target.value as typeof terrainView })}>
              <option value="contours">Relief with contours</option>
              <option value="relief">Relief only</option>
              <option value="height">Height map only</option>
            </select>
          </label>
          {terrainView === 'height' && <small>Black is lower, grey is unchanged and white is higher. The scale is logarithmic.</small>}
          {ground.land.length > 0 && <b>Suggested for {world}</b>}
          {ground.land.length > 0 && <div className="survey-tools" role="group" aria-label={`Land on ${world}`}>
            {ground.land.map((id) => <button key={id} type="button" title="Sets the brush, its size and its height" onClick={() => pickLandform(id, radiusKm)}>{LANDFORMS[id].label}</button>)}
          </div>}
          <Why ground={ground} />
          <div className="survey-tools" role="group" aria-label="Terrain brush">
            {HEIGHTS.map(([id, label]) => <button key={id} type="button" aria-pressed={heightMode === id} onClick={() => useSurvey.setState({ heightMode: id })}>{label}</button>)}
          </div>
          {heightMode === 'level' && <label>Target offset (m)
            <input type="number" min={-20000} max={20000} step="any" value={levelM}
              onChange={e => useSurvey.setState({ levelM: Math.max(-20000, Math.min(20000, Number(e.target.value) || 0)) })} />
          </label>}
          {(['raise', 'lower', 'ridge', 'scarp', 'crater', 'erode'].includes(heightMode)) && <Slide label={heightMode === 'crater' ? 'Depth' : heightMode === 'erode' ? 'Maximum cut' : 'Each stroke'} value={metres} least={0.5} most={5000} onChange={v => useSurvey.setState({ metres: Number(v.toPrecision(2)) })} />}
          {['raise', 'lower', 'ridge', 'scarp'].includes(heightMode) && <Share label="Gullies" value={rough} onChange={(v) => useSurvey.setState({ rough: v })} />}
          {heightMode === 'scarp' && <label className="survey-check"><input type="checkbox" checked={hollowLeft} onChange={(e) => useSurvey.setState({ hollowLeft: e.target.checked })} /> Hollow on the left of the stroke</label>}
          {heightMode === 'scarp' && <small>A crest with sunken ground beside it. The hollow is on the right of the way you draw, unless you tick the box.</small>}
          {heightMode === 'flatten' && <small>Drag to extend the elevation under the first click.</small>}
          {heightMode === 'smooth' && <small>Drag to blend toward the local average. Repeat to soften further.</small>}
          {heightMode === 'erode' && <small>Drag across peaks to wear them down toward nearby ground.</small>}
          {heightMode === 'crater' && <small>Click for a bowl or drag to carve a trough with raised edges.</small>}
          <small>These brushes reshape the map’s own relief. Level to, Smooth, Flatten and Erode wear it down, and Restore brings it back. Heights are relative to the original surface. Alt-click to sample one for Level to.</small>
        </>
      )}
      <Slide label="Brush radius" value={brushKm * 1000} least={least * 1000} most={most * 1000} onChange={(v) => useSurvey.setState({ brushKm: v / 1000 })} />
      <label className="survey-slide">
        {tool === 'biome' ? 'Blend' : 'Slope'} <output>{blend > 0 ? `${Math.round(blend * 100)}% · ${metresText(blend * brushKm * 1000)}` : 'Hard edge'}</output>
        <input type="range" min={tool === 'biome' ? 0 : 0.15} max={1} step={0.01} value={blend} onChange={(e) => useSurvey.setState({ [tool === 'biome' ? 'biomeBlend' : grading ? 'levelBlend' : 'heightBlend']: Number(e.target.value) })} />
      </label>
      {tool === 'biome' && biome && (
        <>
          {blend > 0 && !isLiquid(biome) && <Share label="Edge roughness" value={edgeRough} onChange={(v) => useSurvey.setState({ edgeRough: v })} />}
          <label className="survey-check"><input type="checkbox" checked={followLand} onChange={(e) => useSurvey.setState({ followLand: e.target.checked })} /> Follow the terrain</label>
          {followLand && <small>Water stays low, plants stop at high ridges and snow stays high. It follows terrain that is already shaped, so shape it first.</small>}
          <Share label="Hue variation" value={varyHue} onChange={(v) => useSurvey.setState({ varyHue: v })} />
          <Share label="Brightness variation" value={varyLight} onChange={(v) => useSurvey.setState({ varyLight: v })} />
          {(varyHue > 0 || varyLight > 0) && <Slide label="Patch size" value={varySize * brushKm * 1000} least={brushKm * 50} most={brushKm * 2000} onChange={(v) => useSurvey.setState({ varySize: v / 1000 / brushKm })} />}
          {(varyHue > 0 || varyLight > 0) && <Swatch bodyId={bodyId} biome={biome} />}
        </>
      )}
      <small>{tool === 'biome' ? 'Blend is how far the colors fade into what is next to them. Edge roughness makes that border more broken and less faded. Water keeps a shore.' : 'Wider slopes blend more gradually.'} Hold Space and drag to move the map. The keys [ and ] change the brush.</small>
    </>
  )
}

function Share({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="survey-slide">
      {label} <output>{value > 0 ? `${Math.round(value * 100)}%` : 'Off'}</output>
      <input type="range" min={0} max={1} step={0.01} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}
const SURE = { yes: '', part: 'Partly confirmed. ', no: 'Not confirmed. ' }
const Why = ({ ground }: { ground: ReturnType<typeof groundOf> }) => <small>{SURE[ground.sure]}{ground.why}</small>
/** Gets the brush ready for a kind of land. Everything can still be changed after. */
function pickLandform(id: LandformId, radiusKm: number) {
  const { mode, metres, size, blend } = LANDFORMS[id]
  const brushKm = clampBrush(Number((size * radiusKm).toPrecision(2)), radiusKm)
  useSurvey.setState({ heightMode: mode, brushKm, ...(mode === 'level' ? { levelM: metres, levelBlend: blend } : mode === 'flatten' ? { levelBlend: blend } : { metres, heightBlend: blend }) })
}

function Objects({ bodyId }: { bodyId: string }) {
  const { objectKind, sizes, chosen, objects } = useSurvey()
  const held = chosen ? objects[bodyId]?.find((o) => o.id === chosen) : undefined
  const kind = held?.kind ?? objectKind, now = held ?? sizes[kind], even = scatters(kind)
  const change = (patch: Partial<{ long: number; wide: number; turn: number }>) => {
    useSurvey.setState({ sizes: { ...sizes, [kind]: { long: now.long, wide: now.wide, turn: now.turn, ...patch } } })
    if (held) editObject(patch)
  }
  return (
    <>
      <div className="survey-biomes" role="group" aria-label="Object">
        {OBJECT_KINDS.map((id) => <button key={id} type="button" aria-pressed={kind === id} onClick={() => useSurvey.setState({ objectKind: id, chosen: null })}>{OBJECTS[id].label}</button>)}
      </div>
      {even
        ? <Slide label="Size" value={now.long} least={1} most={1000} onChange={(v) => change({ long: v, wide: (v * now.wide) / now.long })} />
        : <><Slide label="Length" value={now.long} least={1} most={1000} onChange={(long) => change({ long })} /><Slide label="Width" value={now.wide} least={1} most={1000} onChange={(wide) => change({ wide })} /></>}
      {(!even || held) && (
        <label className="survey-slide">
          Heading <output>{Math.round(now.turn)}°</output>
          <input type="range" min={0} max={359} step={1} value={now.turn} onChange={(e) => change({ turn: Number(e.target.value) })} />
        </label>
      )}
      <small>{even ? 'Click to put one down, or drag to leave a trail of them.' : 'Click to put one down.'} Click one on the map to change it, and drag it to move it. They are drawn to scale, so zoom in to see them.</small>
      {held && <button type="button" title="Delete" onClick={removeObject}>Remove this {OBJECTS[kind].label.toLowerCase()}</button>}
    </>
  )
}

function Bumps() {
  const bumps = useSurvey((s) => s.bumps)
  return (
    <>
      <label className="survey-check"><input type="checkbox" checked={bumps} onChange={(e) => setBumps(e.target.checked)} /> Generated bumps</label>
      <small>{bumps ? 'Also shades fine roughness that the app makes up. It is not measured.' : 'Light and shadow come from the map’s own relief and the heights you set. That relief is worked out from the surface picture and is not measured.'}</small>
    </>
  )
}

/** What can be done with all edits of a world. */
function Edits() {
  const { shown, bodyId, redo, past: steps, strokes, objects } = useSurvey()
  const own = bodyId ? strokes[bodyId] ?? [] : []
  const last = steps.at(-1), next = redo.at(-1)
  const canUndo = last ? editable('stroke' in last ? last.stroke.kind : 'object') : editable(own.at(-1)?.kind ?? 'height')
  const canRedo = next && editable('stroke' in next ? next.stroke.kind : 'object')
  const canClear = own.every(s => editable(s.kind)) && (!bodyId || !objects[bodyId]?.length || editable('object'))
  const count = useSurvey((s) => (bodyId ? (s.strokes[bodyId]?.length ?? 0) + (s.objects[bodyId]?.length ?? 0) : 0))
  const past = useSurvey((s) => s.past.length > 0 || Boolean(bodyId && s.strokes[bodyId]?.length))
  const [sure, setSure] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => setSure(false), [count])
  return (
    <>
      <div className="survey-row">
        <button type="button" title="Ctrl+Z" disabled={!past || !canUndo} onClick={undoStroke}>Undo</button>
        <button type="button" title="Ctrl+Y" disabled={!canRedo} onClick={redoStroke}>Redo</button>
        <button type="button" disabled={!count || !canClear} onClick={() => (sure ? clearSurvey() : setSure(true))}>{sure ? 'Confirm clear' : 'Clear'}</button>
      </div>
      <div className="survey-row">
        <button type="button" disabled={!count} onClick={exportSurvey}>Export</button>
        <button type="button" onClick={() => file.current?.click()}>Import</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={async (e) => {
          const picked = e.target.files?.[0]
          e.target.value = ''
          if (picked) hint(picked.size > 64e6 ? 'This file is too large.' : importSurvey(await picked.text()))
        }} />
      </div>
      <label className="survey-check"><input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} /> Show on the globe and flight card</label>
      <Bumps />
      {bodyId && <SendMap bodyId={bodyId} />}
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
