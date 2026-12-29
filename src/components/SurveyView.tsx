import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatDistance, getBody, getBodyPois, type MapPlace } from '@/data/stanton'
import { colorOn, labelOn } from '@/data/worldTones'
import { scatters } from '@/data/surveyObjects'
import { PhotoPane, traceColor } from '@/components/PhotoTools'
import { SurveyPanel } from '@/components/SurveyPanel'
import { FlatMap, flatX, flatY, type FlatView, type Laid } from '@/map/flatMap'
import { useShown } from '@/map/known'
import { isLandmarkPoi, placePassesFilters } from '@/map/poiFilters'
import { classifyPoi, getSymbolTexture } from '@/map/poiIcons'
import { useBodyTexture } from '@/map/textures'
import { globalToLocalKm, isSurfaceOffset, latLonOf } from '@/nav/frames'
import { angleBetween, greatCircle, groundCircle, groundKm, onObject, surveyAt, wrapLon, type LatLon, type SurveyObject } from '@/nav/survey'
import { useSystemBookmarks } from '@/store/bookmarkStore'
import { useMapTools, type SurfacePick } from '@/store/mapToolsStore'
import { editMarker, useMarkers } from '@/store/markerStore'
import { measuredBetween } from '@/store/measuredStore'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { usePlaces } from '@/store/placeStore'
import { editable, weight, editObject, endStroke, moveStroke, placeObject, redoStroke, removeObject, startStroke, surveyCamera, surveyLayer, surveyNow, undoStroke, useSurvey, type SurveyTool } from '@/store/surveyStore'
import { alignmentOf, loadPhotos, markLandmark, photosOn, readBitmap, usePhotos } from '@/store/photoStore'
import { useSystemStore } from '@/store/systemStore'
import { addPoint, clearTrace, dropPoint, saveTrace, seaWidth, SHAPE_OF, rangeWidth, useTrace } from '@/store/traceStore'
import { onGround } from '@/nav/photoFit'
import './survey.css'

type Mark = LatLon & { id: string; name: string; symbol: CanvasImageSource | null; color?: string; first: boolean }
const UNROLL_MS = 900
/** Closest view, in metres of ground to a pixel. */
const FINEST_M = 0.05
/** Clicks this close to a mark, in pixels, mean the mark. */
const NEAR = 12
const STEPS = [30, 15, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001, 5e-4, 2e-4, 1e-4, 5e-5, 2e-5, 1e-5]
const OMS: [string, number, number][] = [['OM-1', 90, 0], ['OM-2', -90, 0], ['OM-3', 0, 0], ['OM-4', 0, 180], ['OM-5', 0, -90], ['OM-6', 0, 90]]

const degrees = (v: number, [plus, minus]: string, digits: number) => `${Math.abs(v).toFixed(digits)}°${Math.abs(v) < 1e-9 ? '' : v > 0 ? plus : minus}`
export const showLatLon = (p: LatLon, digits = 4) => `${degrees(p.lat, 'NS', digits)}  ${degrees(wrapLon(p.lon), 'EW', digits)}`

/** The world in view, flattened, with the tools to place, measure and paint on it. */
export function SurveyView({ paused }: { paused: boolean }) {
  const bodyId = useSurvey((s) => s.bodyId)
  const body = bodyId ? getBody(bodyId) : undefined
  return body?.radiusKm ? <Flat key={body.id} body={body} radiusKm={body.radiusKm} paused={paused} /> : null
}

function Flat({ body, radiusKm, paused }: { body: MapPlace; radiusKm: number; paused: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const ground = useRef<HTMLDivElement>(null)
  const lines = useRef<HTMLCanvasElement>(null)
  const readout = useRef<HTMLDivElement>(null)
  const size = useRef({ width: 1, height: 1 })
  const view = useRef<FlatView>({ ...surveyCamera.over(body.id), scale: 0 })
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const hold = useRef<{ x: number; y: number; from: FlatView; moved: boolean; painting: boolean; tracing?: boolean; object: 'move' | 'trail' | null; last?: LatLon; grab?: LatLon } | null>(null)
  const space = useRef(false)
  const tool = useSurvey((s) => s.tool)
  const systemId = useSystemStore((s) => s.systemId)
  const filters = useNavStore((s) => s.poiFilters)
  const placesRev = usePlaces((s) => s.rev)
  const pins = useMarkers((s) => s.pins)
  const shown = useShown()
  const bookmarks = useSystemBookmarks()
  const hiRes = useOverlayStore((s) => s.hiResTextures)
  const texture = useBodyTexture(body.texture ?? 'rocky', body.id, hiRes ? '8k' : 'standard')
  const [spot, setSpot] = useState<LatLon | null>(null)
  /** How the spot was found, when it was not simply clicked. */
  const [how, setHow] = useState('')
  const [route, setRoute] = useState<LatLon[]>([])

  const marks = useMemo(() => {
    const kept = new Set(bookmarks.map((b) => b.placeId))
    const onGround = (p: MapPlace) => p.localKm && isSurfaceOffset(p.localKm, body)
    const mapped: Mark[] = getBodyPois(body.id).flatMap((p) => {
      if (p.kind === 'orbital-marker' || !onGround(p) || !placePassesFilters(p, filters) || (!shown(p) && !kept.has(p.id))) return []
      const { lat, lon } = latLonOf(p.localKm!)
      return [{ id: p.id, name: p.name, lat, lon, first: isLandmarkPoi(p), symbol: getSymbolTexture(classifyPoi(p), 'ground').image as HTMLCanvasElement }]
    })
    const own: Mark[] = pins.flatMap((p) => {
      if (!p.visible || p.system !== systemId || p.containerId !== body.id || !onGround(p)) return []
      const { lat, lon } = latLonOf(p.localKm!)
      return [{ id: p.id, name: p.name, lat, lon, first: true, symbol: null, color: p.color }]
    })
    // Whatever comes first keeps its symbol where they crowd together.
    return [...own, ...mapped.sort((a, b) => Number(b.first) - Number(a.first))]
    // placesRev: players' places are kept outside React.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, filters, pins, systemId, placesRev, shown, bookmarks])

  const laid = useLaid(body.id)
  const latest = useRef({ marks, spot, route, tool, texture, laid })
  latest.current = { marks, spot, route, tool, texture, laid }

  // Nothing is left chosen when the tool changes.
  useEffect(() => { useSurvey.setState({ chosen: null }) }, [tool])

  const kmPerDegree = (Math.PI * radiusKm) / 180
  const placeAt = useCallback((x: number, y: number): LatLon | null => {
    const v = view.current, s = size.current
    const lat = v.lat + (s.height / 2 - y) / v.scale, over = (x - s.width / 2) / v.scale
    return Math.abs(lat) <= 90 && Math.abs(over) <= 180 ? { lat, lon: wrapLon(v.lon + over) } : null
  }, [])
  const nearest = useCallback((x: number, y: number): Mark | null => {
    let best: Mark | null = null, least = NEAR
    for (const m of latest.current.marks) {
      const d = Math.hypot(flatX(view.current, size.current.width, m.lon) - x, flatY(view.current, size.current.height, m.lat) - y)
      if (d < least) { best = m; least = d }
    }
    return best
  }, [])
  const settle = useCallback(() => {
    const v = view.current, s = size.current
    const whole = Math.min(s.width / 360, s.height / 180)
    v.scale = Math.min(Math.max(v.scale, whole), (kmPerDegree * 1000) / FINEST_M)
    // The poles are the edge of the map.
    const room = Math.max(0, 90 - s.height / 2 / v.scale)
    v.lat = Math.min(room, Math.max(-room, v.lat))
    v.lon = wrapLon(v.lon)
  }, [kmPerDegree])
  const goTo = useCallback((p: LatLon, kmAcross?: number) => {
    const v = view.current
    v.lat = p.lat
    v.lon = p.lon
    if (kmAcross) v.scale = Math.max(v.scale, size.current.width / (kmAcross / kmPerDegree))
    settle()
  }, [kmPerDegree, settle])
  const pickOf = useCallback((p: LatLon): SurfacePick => ({
    bodyId: body.id, localKm: groundKm(p, radiusKm), at: Date.now(), accuracyM: (kmPerDegree * 1000) / view.current.scale,
  }), [body, radiusKm, kmPerDegree])

  useEffect(() => {
    const el = box.current!
    const measure = () => {
      size.current = { width: Math.max(1, el.clientWidth), height: Math.max(1, el.clientHeight) }
      settle()
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [settle])

  // Nothing is drawn in game mode, or while the picture stays the same.
  useEffect(() => {
    if (paused) return
    const map = new FlatMap(ground.current!)
    const ctx = lines.current!.getContext('2d')!
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const start = performance.now()
    let shown = { width: 0, height: 0, ratio: 0 }
    let frame = requestAnimationFrame(function loop(now) {
      frame = requestAnimationFrame(loop)
      const s = size.current, ratio = Math.min(window.devicePixelRatio, 2)
      if (shown.width !== s.width || shown.height !== s.height || shown.ratio !== ratio) {
        shown = { ...s, ratio }
        map.resize(s.width, s.height)
        lines.current!.width = s.width * ratio
        lines.current!.height = s.height * ratio
      }
      const flat = still ? 1 : Math.min(1, (now - start) / UNROLL_MS)
      const { texture: picture, laid, ...rest } = latest.current
      const state = useSurvey.getState()
      const terrain = state.tool === 'height' ? state.terrainView : 'relief'
      const spacing = terrain === 'contours' ? contourStep((kmPerDegree * 1000) / view.current.scale) : 0
      map.draw(view.current, flat, picture, surveyLayer(body.id), surveyNow(body.id),
        terrain !== 'height' && useOverlayStore.getState().showRelief, spacing, terrain === 'height', laid, usePhotos.getState().split)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, s.width, s.height)
      if (flat < 1) return
      sketch(ctx, { ...rest, view: view.current, size: s, body, radiusKm, pointer: pointer.current })
      // Here rather than on a mouse move, as undoing and zooming change it too.
      const says = pointer.current ? tell(body.id, radiusKm, placeAt(pointer.current.x, pointer.current.y), view.current.scale) : ''
      if (readout.current && readout.current.textContent !== says) readout.current.textContent = says
    })
    return () => { cancelAnimationFrame(frame); map.dispose() }
  }, [paused, body, radiusKm, kmPerDegree, placeAt])

  // Not a React handler: those can't stop the page from scrolling.
  useEffect(() => {
    const el = lines.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const at = el.getBoundingClientRect(), v = view.current, s = size.current
      const x = e.clientX - at.left - s.width / 2, y = s.height / 2 - (e.clientY - at.top)
      const before = v.scale
      v.scale *= Math.exp(-Math.max(-240, Math.min(240, e.deltaY)) * 0.0018)
      const old = { ...v }
      settle()
      // Keep the ground under the pointer where it is.
      v.lon = wrapLon(old.lon + x / before - x / v.scale)
      v.lat = old.lat + y / before - y / v.scale
      settle()
      // A brush that covers the whole view is of no use there.
      const most = clampBrush((s.height / v.scale) * kmPerDegree * 0.3, radiusKm), { brushKm } = useSurvey.getState()
      if (brushKm > most) useSurvey.setState({ brushKm: most })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [settle, kmPerDegree, radiusKm])

  useEffect(() => { surveyCamera.flat = () => ({ lat: view.current.lat, lon: view.current.lon }) }, [])
  useEffect(() => { surveyCamera.go = (p, km) => { if (km) view.current.scale = 0; goTo(p, km) }; return () => { surveyCamera.go = () => {} } }, [goTo])
  useEffect(() => {
    if (paused) return
    const typing = (e: KeyboardEvent) => Boolean((e.target as HTMLElement).closest?.('input, textarea, select, dialog'))
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return
      const { brushKm } = useSurvey.getState()
      if (e.key === ' ') { space.current = true; if (!(e.target as HTMLElement).closest('button')) e.preventDefault() }
      else if (e.key === 'Escape' && useTrace.getState().points.length) clearTrace()
      else if (e.key === 'Escape' && usePhotos.getState().active) usePhotos.setState({ active: null })
      else if (e.key === 'Enter' && useSurvey.getState().tool === 'trace') { if (!(e.target as HTMLElement).closest('button')) saveTrace() }
      else if (e.key === 'Escape') useSurvey.setState(useSurvey.getState().chosen ? { chosen: null } : { tool: 'move' })
      else if (e.key === 'Backspace' && useSurvey.getState().tool === 'trace') dropPoint()
      else if (e.key === 'Delete' || e.key === 'Backspace') removeObject()
      else if (e.key === '[' || e.key === ']') useSurvey.setState({ brushKm: clampBrush(brushKm * (e.key === '[' ? 1 / 1.2 : 1.2), radiusKm) })
      else if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redoStroke(); else undoStroke() }
      else if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); redoStroke() }
    }
    const up = (e: KeyboardEvent) => { if (e.key === ' ') space.current = false }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); endStroke() }
  }, [paused, radiusKm])

  const local = (e: { clientX: number; clientY: number }) => {
    const at = lines.current!.getBoundingClientRect()
    return { x: e.clientX - at.left, y: e.clientY - at.top }
  }
  const click = (x: number, y: number) => {
    const p = placeAt(x, y), mark = nearest(x, y)
    useMapTools.getState().closeContextMenu()
    if (tool === 'move') {
      const nav = useNavStore.getState()
      if (mark?.id.startsWith('pin:')) { editMarker(pins.find((q) => q.id === mark.id) ?? null); return }
      nav.setSelectedBodyId(mark?.id ?? null)
      if (mark && useOverlayStore.getState().autoInfoPanel) nav.setInfoOpen(true)
    } else if (p && tool === 'place') { setSpot(p); setHow('') }
    else if (p && tool === 'photo') {
      const open = photosOn(usePhotos.getState().photos, body.id).find((q) => q.id === usePhotos.getState().openId)
      if (open) markLandmark(open, mark ? { at: { lat: mark.lat, lon: mark.lon }, name: mark.name } : { at: p })
      else useNavStore.getState().setHint('Import a screenshot first.')
    }
    // Measuring from a mapped place starts exactly there.
    else if (p && tool === 'measure') setRoute((r) => [...r, mark ? { lat: mark.lat, lon: mark.lon } : p])
  }

  return (
    <div className="survey" ref={box}>
      <div ref={ground} />
      <canvas
        ref={lines}
        className={`survey-lines tool-${tool}`}
        role="application"
        aria-label={`Flat map of ${body.name}`}
        onPointerDown={(e) => {
          if (e.button > 1) return
          e.currentTarget.setPointerCapture(e.pointerId)
          // Takes the keys back from a number field.
          ;(document.activeElement as HTMLElement | null)?.blur?.()
          const at = local(e), p = placeAt(at.x, at.y)
          const paint = e.button === 0 && !space.current && (tool === 'biome' || tool === 'height')
          if (paint && p && e.altKey) {
            const sample = surveyAt(surveyNow(body.id)?.strokes ?? [], p, radiusKm)
            if (tool === 'height') useSurvey.setState({ heightMode: 'level', levelM: Math.round(sample.metres * 10) / 10 })
            else if (sample.biome) useSurvey.setState({ biome: sample.biome })
            else useNavStore.getState().setHint('No painted biome here')
            return
          }
          hold.current = { ...at, from: { ...view.current }, moved: false, painting: paint && p !== null && startStroke(p), object: null }
          if (tool === 'trace' && e.button === 0 && !space.current && p) {
            addPoint(p)
            hold.current.tracing = true
            return
          }
          if (tool !== 'object' || !editable('object') || e.button !== 0 || space.current || !p) return
          const hit = objectAt(body.id, radiusKm, p, (kmPerDegree * 4000) / view.current.scale)
          if (hit) useSurvey.setState({ chosen: hit.id })
          const o = hit ?? placeObject(p)
          hold.current.object = !hit && scatters(o.kind) ? 'trail' : 'move'
          hold.current.last = p
          hold.current.grab = { lat: o.lat - p.lat, lon: o.lon - p.lon }
        }}
        onPointerMove={(e) => {
          const at = local(e), h = hold.current
          pointer.current = at
          const p = placeAt(at.x, at.y)
          if (h?.painting) { if (p) moveStroke(p) }
          else if (h?.tracing) {
            // A click is one point. Drawing adds more as the pointer goes.
            if (p && Math.hypot(at.x - h.x, at.y - h.y) > 7) { addPoint(p); h.x = at.x; h.y = at.y }
          }
          else if (h?.object) {
            h.moved ||= Math.hypot(at.x - h.x, at.y - h.y) > 3
            if (!p || !h.moved) return
            if (h.object === 'move') editObject({ lat: Math.max(-90, Math.min(90, p.lat + h.grab!.lat)), lon: wrapLon(p.lon + h.grab!.lon) }, true)
            else {
              const { sizes, objectKind } = useSurvey.getState()
              if (angleBetween(h.last!, p) * radiusKm * 1000 >= sizes[objectKind].long * 0.8) { placeObject(p, true); h.last = p }
            }
          }
          else if (h && (h.moved || Math.hypot(at.x - h.x, at.y - h.y) > 4)) {
            h.moved = true
            view.current.lon = h.from.lon - (at.x - h.x) / h.from.scale
            view.current.lat = h.from.lat + (at.y - h.y) / h.from.scale
            settle()
          }
        }}
        onPointerUp={(e) => {
          const h = hold.current
          hold.current = null
          if (h?.painting) {
            const at = local(e), p = placeAt(at.x, at.y)
            if (p) moveStroke(p, true)
            endStroke()
          }
          else if (h && !h.object && !h.tracing && !h.moved && e.button === 0) click(h.x, h.y)
        }}
        onPointerCancel={() => { if (hold.current?.painting) endStroke(); hold.current = null }}
        onPointerLeave={() => { pointer.current = null }}
        onContextMenu={(e) => {
          e.preventDefault()
          const at = local(e), p = placeAt(at.x, at.y)
          if (!p || hold.current?.painting) return
          useMapTools.getState().openContextMenu({ placeId: nearest(at.x, at.y)?.id ?? body.id, surface: pickOf(p), x: e.clientX, y: e.clientY })
        }}
      />
      {tool === 'photo' && <PhotoPane bodyId={body.id} />}
      <div className="survey-readout" ref={readout} />
      <SurveyPanel
        body={body} radiusKm={radiusKm} spot={spot} how={how} route={route} places={marks}
        onSpot={(p, note = '') => { setSpot(p); setHow(note); if (p) goTo(p) }}
        onRoute={setRoute} pickOf={pickOf}
      />
    </div>
  )
}

/** The reference pictures that are lined up and shown. */
function useLaid(bodyId: string): Laid[] {
  const photos = usePhotos((s) => s.photos)
  const [bitmaps, setBitmaps] = useState<Record<string, ImageBitmap>>({})
  const held = useRef(new Map<string, ImageBitmap | null>())
  useEffect(() => {
    void loadPhotos()
    const kept = held.current
    return () => { for (const b of kept.values()) b?.close(); kept.clear() }
  }, [])
  const here = photosOn(photos, bodyId).filter((p) => p.shown && typeof alignmentOf(p) !== 'string'), ids = here.map((p) => p.id).join()
  useEffect(() => {
    const kept = held.current
    for (const id of ids.split(',')) {
      if (!id || kept.has(id)) continue
      kept.set(id, null)
      readBitmap(id).then((b) => {
        if (!b) return
        if (!kept.has(id)) return b.close()
        kept.set(id, b)
        setBitmaps((all) => ({ ...all, [id]: b }))
      }).catch(() => { kept.delete(id) })
    }
  }, [ids])
  return here.flatMap((p) => {
    const found = alignmentOf(p), bitmap = bitmaps[p.id]
    return typeof found !== 'string' && bitmap ? [{ id: p.id, bitmap, fit: found.fit, opacity: p.opacity }] : []
  })
}

/** Where the pointer is, and what was drawn there. */
function tell(bodyId: string, radiusKm: number, p: LatLon | null, scale: number) {
  if (!p) return ''
  const now = surveyNow(bodyId)
  const { biome, metres } = surveyAt(now ? (now.live ? [...now.strokes, now.live] : now.strokes) : [], p, radiusKm)
  const rise = Math.abs(metres) < 10 ? Math.round(metres * 10) / 10 : Math.round(metres)
  // As many decimals as one pixel can tell apart.
  const digits = Math.min(7, Math.max(4, Math.ceil(Math.log10(scale))))
  return [showLatLon(p, digits), biome && labelOn(bodyId, biome), (useSurvey.getState().tool === 'height' || rise !== 0) && `${rise > 0 ? '+' : ''}${rise} m`].filter(Boolean).join('  ·  ')
}

/** The object under a point. The smallest one wins, so that a rock on a landing pad can still be picked. */
function objectAt(bodyId: string, radiusKm: number, p: LatLon, spareM: number): SurveyObject | null {
  let best: SurveyObject | null = null
  for (const o of useSurvey.getState().objects[bodyId] ?? []) {
    if (Math.abs(o.lat - p.lat) > 5 || onObject(o, p, radiusKm, spareM) === null) continue
    if (!best || o.long * o.wide <= best.long * best.wide) best = o
  }
  return best
}

/** From two metres across up to most of the world. */
export const clampBrush = (km: number, radiusKm: number) => Math.min(radiusKm * 0.6, Math.max(0.001, km))
const contourStep = (metresPerPixel: number) => (metresPerPixel > 200 ? 500 : metresPerPixel > 40 ? 100 : metresPerPixel > 8 ? 25 : metresPerPixel > 1.5 ? 5 : 1)

/** Everything on top of the ground: lines, places, measurements and the brush. */
function sketch(ctx: CanvasRenderingContext2D, o: {
  view: FlatView; size: { width: number; height: number }; body: MapPlace; radiusKm: number; pointer: { x: number; y: number } | null
  marks: Mark[]; spot: LatLon | null; route: LatLon[]; tool: SurveyTool
}) {
  const { view: v, size: { width, height } } = o
  const X = (lon: number) => flatX(v, width, lon), Y = (lat: number) => flatY(v, height, lat)
  const kmPerDegree = (Math.PI * o.radiusKm) / 180
  const left = Math.max(0, width / 2 - 180 * v.scale), right = Math.min(width, width / 2 + 180 * v.scale)
  const top = Math.max(0, Y(90)), bottom = Math.min(height, Y(-90))
  const text = (s: string, x: number, y: number, color: string) => {
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(0, 8, 18, 0.85)'
    ctx.strokeText(s, x, y)
    ctx.fillStyle = color
    ctx.fillText(s, x, y)
  }
  /** A line over the ground. It breaks where it leaves one side of the map and comes back at the other. */
  const trace = (points: LatLon[]) => {
    ctx.beginPath()
    let before: number | null = null
    for (const p of points) {
      const x = X(p.lon), y = Y(p.lat)
      if (before === null || Math.abs(x - before) > 180 * v.scale) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
      before = x
    }
  }

  // Latitude and longitude.
  ctx.font = '500 11px Rajdhani, "Segoe UI", sans-serif'
  ctx.textBaseline = 'middle'
  const step = STEPS.reduce((a, b) => (b * v.scale >= 70 ? b : a))
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
  ctx.lineWidth = 1
  const lats: number[] = [], lons: number[] = []
  for (let i = Math.ceil(Math.max(-90, v.lat - height / 2 / v.scale) / step); i * step <= Math.min(90, v.lat + height / 2 / v.scale); i++) lats.push(i * step)
  const half = Math.min(180, width / 2 / v.scale)
  for (let i = Math.ceil((v.lon - half) / step); i * step <= v.lon + half; i++) lons.push(i * step)
  for (const [list, across] of [[lats, true], [lons, false]] as const) for (const d of list) {
    const main = Math.abs(across ? d : wrapLon(d)) < 1e-9
    ctx.strokeStyle = main ? 'rgba(61, 214, 255, 0.55)' : 'rgba(150, 205, 230, 0.2)'
    const at = across ? Y(d) : width / 2 + (d - v.lon) * v.scale
    ctx.beginPath()
    if (across) { ctx.moveTo(left, at); ctx.lineTo(right, at) } else { ctx.moveTo(at, top); ctx.lineTo(at, bottom) }
    ctx.stroke()
  }
  ctx.textAlign = 'right'
  for (const d of lats) text(degrees(d, 'NS', digits), right - 6, Math.min(bottom - 8, Math.max(top + 8, Y(d) - 7)), 'rgba(190, 225, 240, 0.9)')
  ctx.textAlign = 'center'
  for (const d of lons) text(degrees(wrapLon(d), 'EW', digits), width / 2 + (d - v.lon) * v.scale, bottom - 9, 'rgba(190, 225, 240, 0.9)')
  if (step >= 5) for (const [name, lat, lon] of OMS) {
    const x = lat ? width / 2 : X(lon), y = Y(lat)
    text(name, x, Math.min(bottom - 24, Math.max(top + 12, y - 9)), '#ffc86a')
  }

  // Objects too small to see are dots. The one being changed has a frame.
  const { objects, chosen: held } = useSurvey.getState(), perMetre = v.scale / kmPerDegree / 1000, mine = objects[o.body.id]
  ctx.fillStyle = 'rgba(255, 200, 106, 0.85)'
  ctx.save()
  ctx.globalAlpha *= weight(useSurvey.getState().controls.object)
  for (const o of mine ?? []) {
    if (Math.max(o.long, o.wide) * perMetre > 3 && o.id !== held) continue
    const x = X(o.lon), y = Y(o.lat)
    if (x < -50 || y < -50 || x > width + 50 || y > height + 50) continue
    if (o.id !== held) { ctx.fillRect(x - 1, y - 1, 2, 2); continue }
    const t = (o.turn * Math.PI) / 180, stretch = 1 / Math.max(0.01, Math.cos((o.lat * Math.PI) / 180))
    const spare = 4 / perMetre, a = Math.max(o.long / 2 + spare, spare * 2), b = Math.max(o.wide / 2 + spare, spare * 2)
    const at = (ahead: number, aside: number): [number, number] => [x + (ahead * Math.sin(t) + aside * Math.cos(t)) * perMetre * stretch, y - (ahead * Math.cos(t) - aside * Math.sin(t)) * perMetre]
    ctx.beginPath()
    for (const p of [at(a, -b), at(a, b), at(-a, b), at(-a, -b)]) ctx.lineTo(...p)
    ctx.closePath()
    ctx.moveTo(...at(a, 0)); ctx.lineTo(...at(a + spare * 3, 0))
    ctx.lineWidth = 1.5
    ctx.strokeStyle = '#3dd6ff'
    ctx.stroke()
  }

  ctx.restore()
  // Places. Where they crowd together only the first keeps its symbol, and the rest are dots.
  const taken = new Set<number>()
  const cell = (x: number, y: number) => Math.floor(x / 20) * 10_000 + Math.floor(y / 20)
  const chosen = useNavStore.getState().selectedBodyId
  const hovered = o.pointer
  let over: { m: Mark; x: number; y: number } | null = null, least = NEAR
  const named: { m: Mark; x: number; y: number }[] = []
  for (const m of o.marks) {
    const x = X(m.lon), y = Y(m.lat)
    if (x < -20 || y < -20 || x > width + 20 || y > height + 20) continue
    if (hovered) { const d = Math.hypot(hovered.x - x, hovered.y - y); if (d < least) { least = d; over = { m, x, y } } }
    const full = !taken.has(cell(x, y)) || m.id === chosen
    if (!full) {
      ctx.fillStyle = 'rgba(230, 246, 255, 0.75)'
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3)
      continue
    }
    for (const dx of [-10, 0, 10]) for (const dy of [-10, 0, 10]) taken.add(cell(x + dx, y + dy))
    if (m.symbol) ctx.drawImage(m.symbol, x - 10, y - 10, 20, 20)
    else {
      ctx.beginPath()
      ctx.arc(x, y, 6, 0, Math.PI * 2)
      ctx.fillStyle = m.color!
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = '#04131f'
      ctx.stroke()
    }
    if (m.id === chosen) {
      ctx.beginPath()
      ctx.arc(x, y, 15, 0, Math.PI * 2)
      ctx.lineWidth = 2
      ctx.strokeStyle = '#3dd6ff'
      ctx.stroke()
    }
    named.push({ m, x, y })
  }
  // Names, once there is room for them.
  ctx.font = '600 12px Rajdhani, "Segoe UI", sans-serif'
  ctx.textAlign = 'left'
  const boxes: number[][] = []
  const name = (n: { m: Mark; x: number; y: number }, always = false) => {
    const w = ctx.measureText(n.m.name).width, b = [n.x + 12, n.y - 8, n.x + 14 + w, n.y + 8]
    if (!always && boxes.some((c) => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1])) return
    boxes.push(b)
    text(n.m.name, n.x + 13, n.y, always ? '#ffffff' : n.m.color ?? '#d6ecf7')
  }
  if (over) name(over, true)
  for (const n of named) if (n.m.id === chosen && n.m !== over?.m) name(n, true)
  if (v.scale * 360 > width * 2.5 || named.length < 30) for (const n of named) if (n.m !== over?.m && n.m.id !== chosen) name(n)

  // The player, where the app knows how this world turns.
  const fix = useNavStore.getState().player
  if (fix && o.body.rotationSpeedHours) {
    const km = globalToLocalKm([fix.x, fix.y, fix.z], o.body, fix.at)
    if (isSurfaceOffset(km, o.body)) {
      const p = latLonOf(km), x = X(p.lon), y = Y(p.lat)
      ctx.beginPath()
      ctx.arc(x, y, 7, 0, Math.PI * 2)
      ctx.fillStyle = '#39ff9c'
      ctx.fill()
      ctx.lineWidth = 3
      ctx.strokeStyle = '#04131f'
      ctx.stroke()
      text('You', x + 12, y, '#39ff9c')
    }
  }

  // Measuring.
  const at = o.pointer && { lat: v.lat + (height / 2 - o.pointer.y) / v.scale, lon: v.lon + (o.pointer.x - width / 2) / v.scale }
  if (o.route.length) {
    const next = o.tool === 'measure' && at && Math.abs(at.lat) <= 90 ? [at] : []
    ;[...o.route, ...next].forEach((p, i, all) => {
      const from = all[i - 1]
      if (!from) return
      const drawn = i < o.route.length
      ctx.setLineDash(drawn ? [] : [5, 5])
      trace(greatCircle(from, p, 0.01))
      ctx.lineWidth = 2
      ctx.strokeStyle = '#ffd84a'
      ctx.stroke()
      ctx.setLineDash([])
      const mid = greatCircle(from, p, angleBetween(from, p) / 2 + 1e-12)[1]
      ctx.textAlign = 'center'
      text(formatDistance(angleBetween(from, p) * o.radiusKm * 1000), X(mid.lon), Y(mid.lat) - 10, '#ffe27a')
    })
    for (const p of o.route) {
      ctx.beginPath()
      ctx.arc(X(p.lon), Y(p.lat), 4, 0, Math.PI * 2)
      ctx.fillStyle = '#ffd84a'
      ctx.fill()
    }
  }

  // The spot to place something on.
  if (o.spot) {
    const x = X(o.spot.lon), y = Y(o.spot.lat)
    ctx.lineWidth = 1.5
    ctx.strokeStyle = '#ff8a2a'
    ctx.beginPath()
    ctx.arc(x, y, 11, 0, Math.PI * 2)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * 4, y + dy * 4); ctx.lineTo(x + dx * 18, y + dy * 18) }
    ctx.stroke()
  }

  // An outline that is being traced.
  const { points, left: onLeft, kind } = useTrace.getState()
  if (points.length && o.tool === 'trace') {
    const next = at && Math.abs(at.lat) <= 90 ? [at] : [], shape = SHAPE_OF[kind], line = [...points, ...next]
    const along = line.flatMap((p, i) => (i ? greatCircle(line[i - 1], p, 0.01).slice(1) : [p]))
    const wide = shape === 'area' ? 0 : ((shape === 'shore' ? seaWidth(o.radiusKm) : rangeWidth(o.radiusKm) / 2) / kmPerDegree) * v.scale
    ctx.lineJoin = 'round'
    if (wide) {
      // Shading beside a shore, and on both sides of a crest.
      ctx.globalAlpha = 0.28
      ctx.fillStyle = traceColor(o.body.id)
      for (let i = 1; i < along.length; i++) {
        const [x0, y0, x1, y1] = [X(along[i - 1].lon), Y(along[i - 1].lat), X(along[i].lon), Y(along[i].lat)], long = Math.hypot(x1 - x0, y1 - y0)
        if (!long || long > 180 * v.scale) continue
        const side = onLeft ? 1 : -1, nx = ((y1 - y0) / long) * wide * side, ny = (-(x1 - x0) / long) * wide * side
        ctx.beginPath()
        ctx.moveTo(x0 - (shape === 'range' ? nx : 0), y0 - (shape === 'range' ? ny : 0)); ctx.lineTo(x0 + nx, y0 + ny); ctx.lineTo(x1 + nx, y1 + ny); ctx.lineTo(x1 - (shape === 'range' ? nx : 0), y1 - (shape === 'range' ? ny : 0))
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }
    for (const [width, color] of [[5, 'rgba(0, 8, 18, 0.8)'], [2.5, traceColor(o.body.id)]] as const) {
      trace(along)
      ctx.lineWidth = width
      ctx.strokeStyle = color
      ctx.stroke()
    }
    if (shape === 'area' && line.length > 2) {
      trace(greatCircle(line[line.length - 1], line[0], 0.01))
      ctx.setLineDash([5, 5])
      ctx.stroke()
      ctx.setLineDash([])
    }
    ctx.fillStyle = '#ffffff'
    if (points.length < 200) for (const p of points) ctx.fillRect(X(p.lon) - 2, Y(p.lat) - 2, 4, 4)
  }

  // Landmarks of the picture that is open, and where the picture puts them.
  const { photos, openId, active } = usePhotos.getState(), photo = o.tool === 'photo' && photosOn(photos, o.body.id).find((p) => p.id === openId)
  if (photo) {
    const found = alignmentOf(photo)
    ctx.textAlign = 'center'
    photo.landmarks.forEach((l, i) => {
      if (!l.at) return
      const x = X(l.at.lon), y = Y(l.at.lat), from = l.spot && typeof found !== 'string' ? onGround(found.fit, l.spot) : null
      const color = l.id === active ? '#ffffff' : '#ff9ae0'
      ctx.lineWidth = 2
      ctx.strokeStyle = color
      if (from && Math.abs(X(from.lon) - x) < 180 * v.scale) {
        ctx.beginPath()
        ctx.moveTo(x, y); ctx.lineTo(X(from.lon), Y(from.lat))
        ctx.stroke()
      }
      ctx.beginPath()
      ctx.arc(x, y, 9, 0, Math.PI * 2)
      ctx.stroke()
      text(String(i + 1), x, y - 17, color)
    })
  }

  // The brush, with the ground it really covers.
  if (at && (o.tool === 'biome' || o.tool === 'height') && Math.abs(at.lat) <= 90) {
    const { brushKm, biome, tool, biomeBlend, heightBlend, heightMode, levelBlend } = useSurvey.getState()
    trace(groundCircle(at, brushKm / o.radiusKm))
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(0, 8, 18, 0.7)'
    ctx.stroke()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = tool === 'biome' && biome ? colorOn(useSurvey.getState().bodyId, biome) : '#ffffff'
    ctx.stroke()
    // Inside this it works at full strength.
    const slope = heightMode === 'level' || heightMode === 'flatten' || heightMode === 'restore' ? levelBlend : heightBlend
    const core = brushKm * (1 - (tool === 'biome' ? biomeBlend : Math.max(0.15, slope)))
    if (core / kmPerDegree * v.scale > 3) {
      trace(groundCircle(at, core / o.radiusKm))
      ctx.setLineDash([3, 4])
      ctx.stroke()
      ctx.setLineDash([])
    }
    if (brushKm / kmPerDegree * v.scale < 4) {
      const { x, y } = o.pointer!
      ctx.beginPath()
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * 6, y + dy * 6); ctx.lineTo(x + dx * 12, y + dy * 12) }
      ctx.stroke()
    }
  }

  // Scale, right for the middle of the view.
  const across = kmPerDegree * Math.cos((v.lat * Math.PI) / 180) / v.scale
  const raw = across * 120, ten = 10 ** Math.floor(Math.log10(raw))
  const nice = (raw >= ten * 5 ? 5 : raw >= ten * 2 ? 2 : 1) * ten, w = nice / across
  const x = right - 70 - w, y = bottom - 30
  ctx.strokeStyle = '#e8f6ff'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(x, y - 5); ctx.lineTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y - 5)
  ctx.stroke()
  ctx.textAlign = 'center'
  text(formatDistance(nice * 1000), x + w / 2, y - 10, '#e8f6ff')
}

/** Where the player's last /showlocation was on this world, or why it can't be told. A place from here can be submitted for everyone's map. */
export function playerSpot(body: MapPlace): LatLon | string {
  const fix = measuredBetween(0)
  if (!body.rotationSpeedHours) return `The app does not know yet how ${body.name} turns, so /showlocation can't be placed on it. Use distances to orbital markers.`
  if (!fix) return 'Use /showlocation in the game first.'
  const km = globalToLocalKm([fix.x, fix.y, fix.z], body, fix.at)
  return isSurfaceOffset(km, body) ? latLonOf(km) : `You are not on ${body.name}.`
}
