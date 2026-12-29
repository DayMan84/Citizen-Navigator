import { useEffect, useMemo, useRef, useState } from 'react'
import { BIOME_IDS } from '@/data/biomes'
import { formatDistance, type MapPlace } from '@/data/stanton'
import { colorOn, labelOn } from '@/data/worldTones'
import { groundOf } from '@/data/worldGround'
import { inPhoto, LEAST, LEAST_FOV, onGround, trust, type Checked, type PhotoKind } from '@/nav/photoFit'
import { angleBetween, type LatLon } from '@/nav/survey'
import { useNavStore } from '@/store/navStore'
import { alignmentOf, changePhoto, dropLandmark, finished, importPhoto, loadPhotos, markLandmark, photosOn, PICTURES, readUrl, removePhoto, usePhotos, type Photo } from '@/store/photoStore'
import { surveyCamera, undoStroke, useSurvey } from '@/store/surveyStore'
import { clearTrace, dropPoint, rangeWidth, saveTrace, seaWidth, SHAPE_OF, useTrace, type TraceKind } from '@/store/traceStore'
import { showLatLon } from '@/components/SurveyView'

/** A place on the flat map that can be chosen as a landmark. */
export type Known = LatLon & { id: string; name: string }
const share = (v: number) => `${Math.round(v * 100)}%`

export function useOpenPhoto(bodyId: string) {
  const photos = usePhotos((s) => s.photos), openId = usePhotos((s) => s.openId)
  useEffect(() => { void loadPhotos() }, [])
  const here = photosOn(photos, bodyId)
  return { here, photo: here.find((p) => p.id === openId) ?? null }
}

/** Steps to line a screenshot up with the ground. */
export function PhotoPanel({ body, radiusKm, places }: { body: MapPlace; radiusKm: number; places: Known[] }) {
  const { here, photo } = useOpenPhoto(body.id)
  const file = useRef<HTMLInputElement>(null)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => setSure(false), [photo?.id])
  // The first picture of a world is opened by itself.
  useEffect(() => { if (!photo && here.length) usePhotos.setState({ openId: here[here.length - 1].id, active: null }) }, [photo, here])
  return (
    <>
      <p>Lay your own screenshot over the map, then trace it. Pictures stay on this PC and are never sent or exported.</p>
      <div className="survey-row">
        {here.length > 0 && (
          <select aria-label="Reference picture" value={photo?.id ?? ''} onChange={(e) => usePhotos.setState({ openId: e.target.value, active: null })}>
            {here.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <button type="button" className={here.length ? '' : 'survey-main'} disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Reading…' : here.length ? 'Add another' : 'Import a screenshot'}</button>
        <input ref={file} type="file" accept={PICTURES} hidden onChange={async (e) => {
          const picked = e.target.files?.[0]
          e.target.value = ''
          if (!picked) return
          setBusy(true)
          const wrong = await importPhoto(picked, body.id)
          setBusy(false)
          if (wrong) useNavStore.getState().setHint(wrong)
        }} />
      </div>
      {photo && <Align key={photo.id} photo={photo} radiusKm={radiusKm} places={places} />}
      {photo && (
        <button type="button" onClick={() => (sure ? void removePhoto(photo.id) : setSure(true))}>{sure ? 'Confirm: delete this picture' : 'Delete this picture'}</button>
      )}
    </>
  )
}

function Align({ photo, radiusKm, places }: { photo: Photo; radiusKm: number; places: Known[] }) {
  const active = usePhotos((s) => s.active), pane = usePhotos((s) => s.pane)
  const found = alignmentOf(photo), done = finished(photo), now = photo.landmarks.find((l) => l.id === active)
  const least = photo.kind === 'shot' && photo.fov === null ? LEAST_FOV : LEAST
  const sorted = useMemo(() => [...places].sort((a, b) => a.name.localeCompare(b.name)), [places])
  const step = now?.spot && now.at ? 'Click the picture or the map to move this landmark.'
    : now?.spot ? 'Now click the same place on the map, or choose it below.'
      : now?.at ? 'Now click the same place in the picture.'
        : done.length < least ? `Click something in the picture that you can also find on the map. ${done.length} of ${least} done.`
          : 'Lined up. More landmarks make it more exact and check the others.'
  const checked = typeof found === 'string' ? null : found
  const gap = (v: number | null | undefined) => (v === undefined ? '' : v === null ? 'far off' : formatDistance(v * radiusKm * 1000))
  return (
    <>
      <label>What kind of picture is it?
        <select value={photo.kind} onChange={(e) => changePhoto(photo.id, { kind: e.target.value as PhotoKind, choice: 0 })}>
          <option value="shot">Screenshot from space or the air</option>
          <option value="map">Map, seen straight from above</option>
        </select>
      </label>
      {photo.kind === 'shot' && <Fov photo={photo} found={checked} />}
      <section>
        <b>Landmarks</b>
        <p role="status">{step}</p>
        {now && !now.at && places.length > 0 && (
          <select aria-label="Known place" value="" onChange={(e) => { const p = places.find((q) => q.id === e.target.value); if (p) markLandmark(photo, { at: { lat: p.lat, lon: p.lon }, name: p.name }) }}>
            <option value="">Choose a known place…</option>
            {sorted.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <ol className="photo-landmarks">
          {photo.landmarks.map((l, i) => {
            const k = done.findIndex((d) => d.id === l.id), wrong = checked?.suspect != null && checked.suspect === k
            return (
              <li key={l.id} className={wrong ? 'wrong' : ''}>
                <button type="button" aria-pressed={l.id === active} title="Choose it to mark it again" onClick={() => usePhotos.setState({ active: l.id === active ? null : l.id })}>
                  {i + 1}. {l.name || (l.at ? showLatLon(l.at, 2) : 'Not on the map yet')}
                  <small>{!l.spot ? 'Not in the picture yet' : wrong ? 'Probably marked at the wrong place' : checked && k >= 0 && (checked.left.length || photo.kind === 'map') ? `Off by ${gap(checked.left[k] ?? checked.misses[k])}` : ''}</small>
                </button>
                <button type="button" aria-label={`Remove landmark ${i + 1}`} onClick={() => dropLandmark(photo, l.id)}>×</button>
              </li>
            )
          })}
        </ol>
        {!pane && <button type="button" onClick={() => usePhotos.setState({ pane: true })}>Show the picture window</button>}
      </section>
      {typeof found === 'string' ? done.length >= least && <p role="alert">{found}</p> : <Accuracy photo={photo} found={found} radiusKm={radiusKm} />}
      <Show photo={photo} found={checked} />
    </>
  )
}

function Fov({ photo, found }: { photo: Photo; found: Checked | null }) {
  const [text, setText] = useState(String(photo.fov ?? 90))
  return (
    <div>
      <label>Field of view, side to side (°)
        <input inputMode="decimal" disabled={photo.fov === null} value={photo.fov === null ? (found?.fit.fov ? found.fit.fov.toFixed(1) : '') : text} onChange={(e) => {
          setText(e.target.value)
          const v = Number(e.target.value.replace(',', '.'))
          if (v >= 10 && v <= 150) changePhoto(photo.id, { fov: v, choice: 0 })
        }} />
      </label>
      <label className="survey-check"><input type="checkbox" checked={photo.fov === null} onChange={(e) => {
        const fov = Math.round(found?.fit.fov ?? 90)
        if (!e.target.checked) setText(String(fov))
        changePhoto(photo.id, { fov: e.target.checked ? null : fov, choice: 0 })
      }} /> Work it out ({LEAST_FOV} landmarks)</label>
      <small>Use the whole screenshot, not cut off. If you don’t know the field of view, let the app work it out. A wrong one puts the picture in the wrong place.</small>
    </div>
  )
}

function Accuracy({ photo, found, radiusKm }: { photo: Photo; found: Checked; radiusKm: number }) {
  const { off, checked } = trust(found), far = Math.max(off, found.wobble?.far ?? 0)
  // Measured against how much ground the picture shows.
  const across = groundAcross(photo, found), part = across ? off / across : 1
  const grade = part > 0.03 ? 'poor' : !checked ? 'open' : part > 0.008 ? 'fair' : 'good'
  const length = (v: number) => (v * radiusKm > radiusKm * 0.5 ? 'more than half the world' : formatDistance(v * radiusKm * 1000))
  return (
    <section className={`photo-fit ${grade}`}>
      <b>{{ good: 'Good match', fair: 'Fair match', poor: 'Poor match', open: 'Not checked yet' }[grade]} · about {length(off)}</b>
      <small>{checked
        ? 'Measured by leaving out each landmark in turn and looking for it with the others.'
        : `This is only how far a few pixels of error move the ground. Nothing checks the landmarks themselves until there are ${(photo.kind === 'shot' && photo.fov === null ? LEAST_FOV : LEAST) + 1}.`}
      {far > off * 1.5 && ` Towards the edges of the picture it can be ${length(far)}.`}</small>
      {found.choices > 1 && <>
        <small>Three landmarks fit {found.choices} different cameras. Check which one looks right, or add a fourth landmark.</small>
        <button type="button" onClick={() => changePhoto(photo.id, { choice: (photo.choice + 1) % found.choices })}>Try the next one ({(photo.choice % found.choices) + 1} of {found.choices})</button>
      </>}
      {found.fit.height !== undefined && <small>Taken from about {formatDistance(found.fit.height * radiusKm * 1000)} up.</small>}
    </section>
  )
}
/** The widest stretch of ground between places in the picture, in radii. */
function groundAcross(photo: Photo, { fit }: Checked) {
  const spots = [0.1, 0.5, 0.9].flatMap((x) => [0.1, 0.5, 0.9].map((y) => onGround(fit, { x, y }))).concat(finished(photo).map((l) => l.at))
  let most = 0
  for (const a of spots) for (const b of spots) if (a && b) most = Math.max(most, angleBetween(a, b))
  return most
}

function Show({ photo, found }: { photo: Photo; found: Checked | null }) {
  const split = usePhotos((s) => s.split)
  if (!found) return null
  const middle = onGround(found.fit, { x: 0.5, y: 0.5 }) ?? finished(photo)[0].at
  return (
    <section>
      <label className="survey-check"><input type="checkbox" checked={photo.shown} onChange={(e) => changePhoto(photo.id, { shown: e.target.checked })} /> Show on the map</label>
      <label className="survey-slide">Opacity <output>{share(photo.opacity)}</output>
        <input type="range" min={0} max={1} step={0.01} value={photo.opacity} onChange={(e) => changePhoto(photo.id, { opacity: Number(e.target.value), shown: true })} />
      </label>
      <label className="survey-slide">Compare with the map <output>{split >= 1 ? 'Off' : share(split)}</output>
        <input type="range" min={0} max={1} step={0.005} value={split} onChange={(e) => usePhotos.setState({ split: Number(e.target.value) })} />
      </label>
      <div className="survey-row">
        <button type="button" onClick={() => surveyCamera.go(middle)}>Go to it</button>
        <button type="button" className="survey-main" onClick={() => useSurvey.setState({ tool: 'trace' })}>Trace it</button>
      </div>
    </section>
  )
}

/** The opacity of the pictures, for while something is drawn over them. */
export function PhotoStrip({ bodyId }: { bodyId: string }) {
  const { here } = useOpenPhoto(bodyId), split = usePhotos((s) => s.split)
  const laid = here.filter((p) => typeof alignmentOf(p) !== 'string')
  if (!laid.length) return null
  return (
    <details className="survey-layers" open>
      <summary>Reference pictures</summary>
      {laid.map((p) => (
        <div key={p.id}>
          <label><input type="checkbox" checked={p.shown} onChange={(e) => changePhoto(p.id, { shown: e.target.checked })} /> {p.name}</label>
          <output>{share(p.opacity)}</output>
          <input type="range" aria-label={`Opacity of ${p.name}`} min={0} max={1} step={0.01} value={p.opacity} onChange={(e) => changePhoto(p.id, { opacity: Number(e.target.value) })} />
        </div>
      ))}
      <label className="survey-slide">Compare with the map <output>{split >= 1 ? 'Off' : share(split)}</output>
        <input type="range" min={0} max={1} step={0.005} value={split} onChange={(e) => usePhotos.setState({ split: Number(e.target.value) })} />
      </label>
    </details>
  )
}

/** The picture itself, to mark landmarks in. */
export function PhotoPane({ bodyId }: { bodyId: string }) {
  const { photo } = useOpenPhoto(bodyId), pane = usePhotos((s) => s.pane), active = usePhotos((s) => s.active)
  const [large, setLarge] = useState(false)
  const [url, setUrl] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const hold = useRef<{ x: number; y: number; from: { x: number; y: number }; moved: boolean } | null>(null)
  const [room, setRoom] = useState({ width: 1, height: 1 })
  /** How much larger than fitting the window, and which place of the picture is in its middle. */
  const [view, setView] = useState({ zoom: 1, x: 0.5, y: 0.5 })
  const id = photo?.id
  useEffect(() => {
    if (!id) return
    let url: string | null = null, gone = false
    setView({ zoom: 1, x: 0.5, y: 0.5 })
    readUrl(id).then((u) => { if (gone) { if (u) URL.revokeObjectURL(u) } else { url = u; setUrl(u) } }).catch(() => {})
    return () => { gone = true; setUrl(null); if (url) URL.revokeObjectURL(url) }
  }, [id])
  const shown = Boolean(photo && pane)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const watch = new ResizeObserver(() => setRoom({ width: Math.max(1, el.clientWidth), height: Math.max(1, el.clientHeight) }))
    watch.observe(el)
    return () => watch.disconnect()
  }, [shown])
  const fit = photo ? Math.min(room.width / photo.width, room.height / photo.height) : 1
  const wide = (photo?.width ?? 1) * fit * view.zoom, tall = (photo?.height ?? 1) * fit * view.zoom
  const left = room.width / 2 - view.x * wide, top = room.height / 2 - view.y * tall
  const latest = useRef({ wide, tall, left, top, fit })
  latest.current = { wide, tall, left, top, fit }
  const place = (e: { clientX: number; clientY: number }) => {
    const at = box.current!.getBoundingClientRect(), zoomed = at.width / box.current!.clientWidth, n = latest.current
    const px = (e.clientX - at.left) / zoomed, py = (e.clientY - at.top) / zoomed
    return { px, py, x: (px - n.left) / n.wide, y: (py - n.top) / n.tall }
  }
  // Not a React handler: those can't stop the page from scrolling.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const at = place(e), grow = Math.exp(-Math.max(-240, Math.min(240, e.deltaY)) * 0.0018)
      setView((v) => {
        const zoom = Math.min(Math.max(1, 6 / latest.current.fit), Math.max(1, v.zoom * grow)), k = v.zoom / zoom
        // Keep what is under the pointer where it is.
        return zoom === 1 ? { zoom, x: 0.5, y: 0.5 } : { zoom, x: at.x + (v.x - at.x) * k, y: at.y + (v.y - at.y) * k }
      })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [shown])
  if (!photo || !pane) return null
  const found = alignmentOf(photo)
  return (
    <aside className={`photo-pane${large ? ' large' : ''}`} aria-label="Reference picture">
      <header>
        <strong>{photo.name}</strong>
        <button type="button" onClick={() => setLarge(!large)}>{large ? 'Smaller' : 'Larger'}</button>
        <button type="button" onClick={() => usePhotos.setState({ pane: false })}>Hide</button>
      </header>
      <div
        ref={box} role="application" aria-label="Click to mark a landmark, drag to move, scroll to zoom"
        onPointerDown={(e) => {
          if (e.button > 1) return
          e.currentTarget.setPointerCapture(e.pointerId)
          const { px, py } = place(e)
          hold.current = { x: px, y: py, from: { x: view.x, y: view.y }, moved: false }
        }}
        onPointerMove={(e) => {
          const h = hold.current
          if (!h) return
          const { px, py } = place(e)
          h.moved ||= Math.hypot(px - h.x, py - h.y) > 4
          if (h.moved && view.zoom > 1) setView((v) => ({ ...v, x: h.from.x - (px - h.x) / wide, y: h.from.y - (py - h.y) / tall }))
        }}
        onPointerUp={(e) => {
          const h = hold.current, { x, y } = place(e)
          hold.current = null
          if (h && !h.moved && e.button === 0 && x >= 0 && x <= 1 && y >= 0 && y <= 1) markLandmark(photo, { spot: { x, y } })
        }}
        onPointerCancel={() => { hold.current = null }}
      >
        {url && <img src={url} alt="" draggable={false} style={{ left, top, width: wide, height: tall }} />}
        {photo.landmarks.map((l, i) => {
          const from = l.at && typeof found !== 'string' ? inPhoto(found.fit, l.at) : null
          return <span key={l.id}>
            {from && l.spot && <i className="photo-from" style={{ left: left + from.x * wide, top: top + from.y * tall }} />}
            {l.spot && <i className={`photo-mark${l.id === active ? ' active' : ''}`} style={{ left: left + l.spot.x * wide, top: top + l.spot.y * tall }}><b>{i + 1}</b></i>}
          </span>
        })}
      </div>
    </aside>
  )
}

const KINDS: [TraceKind, string][] = [['coast', 'Coastline'], ['lake', 'Lake'], ['range', 'Mountains'], ['biome', 'Biome area']]

export function TracePanel({ bodyId, radiusKm }: { bodyId: string; radiusKm: number }) {
  const s = useTrace(), shape = SHAPE_OF[s.kind], least = shape === 'area' ? 3 : 2
  const suggested = groundOf(bodyId).biomes
  const steps = useSurvey((v) => v.past.length)
  const width = shape === 'range' ? rangeWidth(radiusKm, s) : seaWidth(radiusKm, s)
  // Sliders that give small and large values the same room.
  const slide = (label: string, value: number, low: number, high: number, text: string, onChange: (v: number) => void) => (
    <label className="survey-slide">{label} <output>{text}</output>
      <input type="range" min={0} max={1} step={0.002} value={Math.log(value / low) / Math.log(high / low)} onChange={(e) => onChange(Number((low * (high / low) ** Number(e.target.value)).toPrecision(2)))} />
    </label>
  )
  return (
    <>
      <PhotoStrip bodyId={bodyId} />
      <div className="survey-tools two" role="group" aria-label="What to trace">
        {KINDS.map(([id, label]) => <button key={id} type="button" aria-pressed={s.kind === id} onClick={() => useTrace.setState({ kind: id })}>{label}</button>)}
      </div>
      <p>{{
        coast: 'Click along the shore, or hold the mouse button and draw. The sea is added on the side that is shaded.',
        lake: 'Click round the water, or hold the mouse button and draw. The outline closes by itself.',
        range: 'Click along the crest, or hold the mouse button and draw.',
        biome: 'Click round the area, or hold the mouse button and draw. The outline closes by itself.',
      }[s.kind]}</p>
      {s.kind === 'biome' && (
        <label>Ground
          <select value={s.biome} onChange={(e) => useTrace.setState({ biome: e.target.value as typeof s.biome })}>
            {suggested.length > 0 && <optgroup label="Suggested here">{suggested.map((id) => <option key={id} value={id}>{labelOn(bodyId, id)}</option>)}</optgroup>}
            <optgroup label={suggested.length ? 'Others' : 'All'}>{BIOME_IDS.filter((id) => !suggested.includes(id)).map((id) => <option key={id} value={id}>{labelOn(bodyId, id)}</option>)}</optgroup>
          </select>
        </label>
      )}
      {s.kind === 'coast' && <>
        {slide('Width of the sea', width, radiusKm * 0.0005, radiusKm * 0.5, formatDistance(width * 1000), (seaKm) => useTrace.setState({ seaKm }))}
        <button type="button" onClick={() => useTrace.setState({ left: !s.left })}>Put the sea on the other side</button>
      </>}
      {s.kind === 'range' && <>
        {slide('Width', width, radiusKm * 0.0005, radiusKm * 0.3, formatDistance(width * 1000), (rangeKm) => useTrace.setState({ rangeKm }))}
        {slide('Height', s.metres, 10, 5000, formatDistance(s.metres), (metres) => useTrace.setState({ metres }))}
      </>}
      <div className="survey-row">
        <button type="button" className="survey-main" title="Enter" disabled={s.points.length < least} onClick={saveTrace}>Add to my map</button>
        <button type="button" title="Backspace" disabled={!s.points.length} onClick={dropPoint}>Remove last</button>
        <button type="button" disabled={!s.points.length} onClick={clearTrace}>Clear</button>
      </div>
      {steps > 0 && !s.points.length && <button type="button" title="Ctrl+Z" onClick={undoStroke}>Undo the last change</button>}
      <small>Traced ground becomes part of your own map: it is saved, shows on the globe, and can be painted over, exported or shared like the rest. Hold Space and drag to move the map.</small>
    </>
  )
}

/** The colour an outline is drawn in. */
export const traceColor = (bodyId: string) => { const { kind, biome } = useTrace.getState(); return kind === 'range' ? '#ffb45c' : kind === 'biome' ? colorOn(bodyId, biome) : '#4fc3ff' }
