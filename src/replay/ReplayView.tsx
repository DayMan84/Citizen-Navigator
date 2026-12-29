import { useCallback, useEffect, useRef, useState } from 'react'
import { Canvas, useThree, type RootState } from '@react-three/fiber'
import * as THREE from 'three'
import { getBodies, getBodyPois, type MapPlace } from '@/data/stanton'
import { systemName } from '@/data/systems'
import { isLandmarkPoi } from '@/map/poiFilters'
import { isSurfaceOffset } from '@/nav/frames'
import { spotGlobal, spotOf, type Spot, type Vec } from '@/nav/flight'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { NO_AIM, shotOf, type Aim, type CameraKind } from './cameras'
import { exportFilm, saveFile, sizeOf, type Export } from './exportFilm'
import { drawPicture, near, type Label, type Picture } from './picture'
import { filmAt, filmOf, statusAt, titleAt, type Film, type Scene } from './recap'
import { groundOf, facetAt, ReplayScene, siteAt, toView, type Stage } from './ReplayScene'
import { clock, closeReplay, prepare, tick, useReplay } from './replayStore'
import { ReplayControls } from './ReplayControls'
import { shapeOf } from './ships'
import { add, legAt, len, poseAt, readingAt, smooth, spanAt, unit, type Track } from './track'
import './replay.css'

/** One picture: a moment, a camera, and what is written over it. */
type Look = { t: number; ms: number; camera: CameraKind; aim: Aim; reach?: number; dark: number; bars: boolean; title: Picture['title']; caption?: Picture['caption'] }

const DIP = 380

/** What a film shows `ms` in. */
function lookOfFilm(film: Film, ms: number, aim: Aim = NO_AIM): Look {
  const { index, scene, gone, left, t } = filmAt(film, ms)
  const first = index === 0, last = index === film.scenes.length - 1
  return {
    t, ms: ms + index * 9000, camera: scene.camera, aim, reach: scene.reach, bars: true,
    dark: Math.max(1 - gone / (first ? 1200 : DIP), 1 - left / (last ? 1400 : DIP), 0),
    title: scene.title ? { card: scene.title, ms: gone - 350 } : null,
    caption: scene.caption ? { text: scene.caption, ms: gone, left } : undefined,
  }
}

/** The view as the player has it, as a film from a moment on. Times without a recording are left out. */
function plainFilm(track: Track, from: number, to: number, rate: number, camera: CameraKind): Film {
  const scenes: Scene[] = []
  for (const s of track.spans) {
    const a = Math.max(from, s.from), b = Math.min(to, s.to)
    if (b <= a || (s.kind === 'unknown' && s.to - s.from > 4000 && !legAt(track, (s.from + s.to) / 2))) continue
    const last = scenes.at(-1)
    if (last?.to === a) last.to = b
    else scenes.push({ from: a, to: b, rate, camera })
  }
  return filmOf(scenes.length ? scenes : [{ from, to: from, rate, camera, hold: 2000 }])
}

const gone = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`)
const EVENTS = new Set(['takeoff', 'landing', 'damage', 'jump-start', 'jump-end'])

/** Draws single pictures of a flight. The view on screen and the film file both come from here. */
class Painter {
  private three: RootState | null = null
  private readonly spots: { t: number; spot: Spot; text: string; note?: string }[]
  private places: { body: string; list: MapPlace[] } = { body: '', list: [] }
  private readonly worlds = getBodies().filter((b) => b.radiusKm && b.kind !== 'star')
  private seconds = 0
  private readonly v = new THREE.Vector3()

  constructor(readonly track: Track, readonly stage: { current: Stage }) {
    const { startedAt } = track.flight
    this.spots = track.marks.flatMap((m) => {
      const p = EVENTS.has(m.type) ? poseAt(track, m.t) : null
      return p && p.certainty !== 'unknown' ? [{ t: m.t, spot: spotOf(p.global, startedAt + m.t), text: m.label, note: m.detail }] : []
    })
  }
  attach(three: RootState | null) { this.three = three }
  get ready() { return !!this.three }

  /** Sets the scene for a moment. False when the flight has no place for it. */
  private pose(look: Look, still: boolean) {
    const { track } = this
    const pose = poseAt(track, look.t)
    if (!pose) return false
    const { length } = shapeOf(statusAt(track, look.t).ship)
    const shot = shotOf(track, pose, look.camera, length, look.aim, still ? 0 : look.ms, look.reach)
    const { floor, stretch } = groundOf(pose)
    if (shot.kind === 'ground' && pose.body) {
      // Stand on the ground as it is drawn there.
      const at = add(add(pose.global, shot.eye), pose.body.position, -1)
      const high = floor === pose.body.radiusKm ? floor : (pose.body.radiusKm ?? 1) * stretch * facetAt(at, pose.body, pose.at)
      shot.eye = add(add(pose.body.position, unit(at), high * 1000 + 3), pose.global, -1)
    }
    Object.assign(this.stage.current, { track, pose, shot, floor, length, ms: look.ms, still })
    return true
  }

  /** Draws the scene on the 3D canvas, and everything written over it on `flat`. */
  draw(look: Look, flat: CanvasRenderingContext2D, dt: number, still: boolean, readouts: boolean, copy = false) {
    if (!this.three || !this.pose(look, still)) return false
    const { camera, gl } = this.three
    const { shot, pose } = this.stage.current
    const eye = camera as THREE.PerspectiveCamera
    toView(shot.eye, eye.position)
    eye.up.set(shot.up[0], shot.up[2], -shot.up[1])
    eye.lookAt(toView(shot.look, this.v))
    eye.fov = shot.fov
    eye.near = 0.0003
    eye.far = 1e10
    eye.updateProjectionMatrix()
    eye.updateMatrixWorld()
    this.three.advance((this.seconds += Math.max(dt, 0) / 1000))
    const { width: w, height: h } = flat.canvas
    if (copy) flat.drawImage(gl.domElement, 0, 0, w, h)
    else flat.clearRect(0, 0, w, h)

    const { track } = this
    const now = statusAt(track, look.t)
    const leg = legAt(track, look.t)
    const span = spanAt(track, look.t)
    const edge = leg ? Math.min(look.t - leg.from, leg.to - look.t) : Infinity
    const mps = (v: number) => `${Math.round(v)} m/s`
    drawPicture(flat, w, h, {
      title: look.title && look.title.ms >= 0 && look.title.ms < 5500 ? look.title : null, caption: look.caption, dark: look.dark, bars: look.bars, still,
      flash: still ? 0 : 0.75 * (1 - smooth(edge, 0, 420)),
      certainty: pose.certainty, drift: pose.drift,
      note: pose.certainty === 'unknown' && span ? (leg ? 'in quantum travel, the last known place is shown' : `nothing recorded for ${gone(span.to - span.from)}, the last known place is shown`) : undefined,
      instruments: !readouts ? [] : [
        { name: 'SPEED', value: leg ? 'QUANTUM' : now.speed == null ? '' : mps(now.speed) },
        { name: 'ALTITUDE', value: now.altitude == null || leg ? '' : near(Math.max(1, now.altitude)) },
        { name: 'ABOVE GROUND', value: now.radar == null || leg ? '' : near(now.radar) },
        { name: 'HULL', value: now.hull == null || now.hull >= 0.995 ? '' : `${Math.round(now.hull * 100)}%` },
      ].filter((i) => i.value),
      labels: look.title && look.bars ? [] : this.labels(w, h, look.t),
      cockpit: shot.kind === 'cockpit' ? { heading: leg ? null : readingAt(track.flight, look.t, 'heading'), horizon: this.horizon(w, h) } : null,
    })
    return true
  }

  private project(m: Vec, w: number, h: number) {
    const eye = this.three!.camera
    const v = toView(m, this.v)
    const deep = v.clone().applyMatrix4(eye.matrixWorldInverse).z
    if (deep >= 0) return null
    v.project(eye)
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h }
  }

  private horizon(w: number, h: number) {
    const { pose, shot } = this.stage.current
    if (!pose.body || pose.height == null) return null
    const ahead = add(shot.look, shot.eye, -1)
    const up = pose.up
    const flat = unit(add(ahead, up, -(ahead[0] * up[0] + ahead[1] * up[1] + ahead[2] * up[2])))
    const side: Vec = [flat[1] * up[2] - flat[2] * up[1], flat[2] * up[0] - flat[0] * up[2], flat[0] * up[1] - flat[1] * up[0]]
    const a = this.project(add(shot.eye, flat, 1e6), w, h), b = this.project(add(shot.eye, unit(add(flat, side, 0.05)), 1e6), w, h)
    return a && b ? { ...a, tilt: Math.atan2(b.y - a.y, b.x - a.x) } : null
  }

  /** Names for what is in view. Those behind a world, too far away or on top of another one are left out. */
  private labels(w: number, h: number, t: number): Label[] {
    const { pose, shot, length, floor } = this.stage.current
    const out: Label[] = []
    const eye = add(pose.global, shot.eye)
    const hidden = (at: Vec, own?: string) => this.worlds.some((b) => {
      if (b.id === own) return false
      const to = add(at, eye, -1), l = len(to), d = unit(to), c = add(b.position, eye, -1)
      const along = c[0] * d[0] + c[1] * d[1] + c[2] * d[2]
      return along > 0 && along < l && len(add(c, d, -along)) < b.radiusKm! * 995
    })
    const put = (at: Vec, text: string, note: string | undefined, colour: string, strength: number, own?: string) => {
      if (strength < 0.05 || out.length > 9) return
      const p = this.project(add(at, pose.global, -1), w, h)
      if (!p || p.x < w * 0.03 || p.x > w * 0.86 || p.y < h * 0.1 || p.y > h * 0.8) return
      if (Math.hypot(p.x - w / 2, p.y - h / 2) < h * 0.05 && shot.kind !== 'cockpit') return
      if (out.some((o) => Math.abs(o.x - p.x) < w * 0.13 && Math.abs(o.y - p.y) < h * 0.05) || hidden(at, own)) return
      out.push({ ...p, text, note, colour, strength })
    }
    for (const s of this.spots) {
      const at = spotGlobal(s.spot, pose.at)
      if (!at) continue
      const d = len(add(at, eye, -1))
      if (d > length * 1.5) put(at, s.text, s.note, '#9fc6da', (1 - smooth(d, 15_000, 40_000)) * (Math.abs(s.t - t) < 90_000 ? 1 : 0.5))
    }
    const { body } = pose
    if (body && pose.height != null && pose.height < 80_000) {
      if (this.places.body !== body.id) this.places = { body: body.id, list: getBodyPois(body.id).filter((p) => p.localKm && p.kind !== 'orbital-marker' && isSurfaceOffset(p.localKm, body) && isLandmarkPoi(p)) }
      for (const x of this.places.list.map((p) => { const g = siteAt(p, pose.at); return { p, g, d: len(add(g, eye, -1)) } }).filter((x) => x.d < 70_000).sort((a, b) => a.d - b.d).slice(0, 4)) {
        const at = add(body.position, unit(add(x.g, body.position, -1)), floor * 1000 + 60)
        put(at, x.p.name, near(x.d), '#7fd3f5', 1 - smooth(x.d, 45_000, 70_000))
      }
    }
    if (pose.height == null || pose.height > 15_000) {
      for (const x of this.worlds.map((b) => ({ b, d: len(add(b.position, eye, -1)) })).sort((a, b) => b.b.radiusKm! / b.d - a.b.radiusKm! / a.d).slice(0, 7)) {
        const wide = (x.b.radiusKm! * 1000) / x.d
        if (wide < 0.12) put(x.b.position, x.b.name, near(x.d), '#7fd3f5', smooth(wide, 5e-6, 4e-5), x.b.id)
      }
    }
    return out
  }

  /** Makes the 3D canvas a size that does not depend on the window, for a film. */
  resize(width: number, height: number, dpr: number) {
    this.three?.setDpr(dpr)
    this.three?.setSize(width, height)
  }
  get size() { const s = this.three!; return { ...s.size, dpr: s.viewport.dpr } }
}

function Attach({ painter, onReady }: { painter: Painter; onReady: () => void }) {
  const get = useThree((s) => s.get)
  useEffect(() => { painter.attach(get()); onReady(); return () => painter.attach(null) }, [painter, get, onReady])
  // The size and camera are replaced when the window changes.
  useThree((s) => { if (painter.ready) painter.attach(s); return s.size })
  return null
}

export function ReplayView({ paused }: { paused: boolean }) {
  const { wanted, shown, problem } = useReplay()
  const ready = useNavStore((s) => s.ready)
  const system = useSystemStore((s) => s.systemId)
  useEffect(prepare, [ready, wanted, system])
  // Someone who opens another system, or jumps there in the game, leaves the replay.
  const opened = useRef(system)
  useEffect(() => { opened.current = useSystemStore.getState().systemId }, [wanted])
  useEffect(() => { if (system !== opened.current && wanted) closeReplay() }, [system, wanted])
  if (!wanted) return null
  if (!shown || problem) {
    return <div className="replay replay-wait"><p role={problem ? 'alert' : 'status'}>{problem || `Loading the map of ${wanted === 'demonstration' ? 'Stanton' : systemName(wanted.system)}…`}</p><button type="button" className="ghost-btn" onClick={closeReplay}>Close</button></div>
  }
  return <Player key={shown.track.flight.id} track={shown.track} film={shown.film} paused={paused} />
}

function Player({ track, film, paused }: { track: Track; film: Film; paused: boolean }) {
  const box = useRef<HTMLDivElement>(null), flat = useRef<HTMLCanvasElement>(null)
  const start = useRef<Stage | null>(null)
  if (!start.current) {
    const pose = poseAt(track, track.route[0].t)!
    start.current = { track, pose, shot: shotOf(track, pose, 'chase', 30, NO_AIM, 0), floor: 1, length: 30, ms: 0, still: false }
  }
  const stage = start as React.MutableRefObject<Stage>
  const [painter] = useState(() => new Painter(track, stage))
  const [live, setLive] = useState(false)
  const [making, setMaking] = useState<{ share: number; stop: AbortController } | null>(null)
  const [notice, setNotice] = useState('')
  const busy = useRef(false)
  const hidden = useRef(paused)
  hidden.current = paused
  const reduced = useRef(window.matchMedia('(prefers-reduced-motion: reduce)'))
  const onReady = useCallback(() => setLive(true), [])

  useEffect(() => {
    if (!live) return
    let last = performance.now(), drawn = 0
    let frame = requestAnimationFrame(function loop(now) {
      frame = requestAnimationFrame(loop)
      if (hidden.current || busy.current) { last = now; return }
      // About 60 a second at most, also on faster screens.
      if (now - drawn < 13) return
      drawn = now
      // The first frame can carry a time from before the start.
      const dt = Math.min(200, Math.max(0, now - last))
      last = now
      tick(dt)
      const canvas = flat.current, el = box.current
      if (!canvas || !el) return
      const ratio = Math.min(window.devicePixelRatio || 1, 1.75)
      const w = Math.max(1, Math.round(el.clientWidth * ratio)), h = Math.max(1, Math.round(el.clientHeight * ratio))
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      const { mode, camera, rate, readouts } = useReplay.getState()
      const still = reduced.current.matches
      const look: Look = mode === 'recap' ? lookOfFilm(film, clock.film)
        : { t: clock.t, ms: clock.ms, camera, aim: clock.aim, dark: 0, bars: false, title: cardOf(titleAt(track, clock.t, rate)) }
      painter.draw(look, canvas.getContext('2d')!, dt, still, readouts)
    })
    return () => cancelAnimationFrame(frame)
  }, [live, painter, film, track])

  // Drag to turn, scroll to move away.
  useEffect(() => {
    const el = box.current!
    let from: { x: number; y: number } | null = null
    const down = (e: PointerEvent) => { if (e.button === 0 && useReplay.getState().mode === 'flight') { from = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId) } }
    const move = (e: PointerEvent) => {
      if (!from) return
      const slow = useReplay.getState().camera === 'cockpit' ? 0.0022 : 0.006
      clock.aim = { ...clock.aim, yaw: clock.aim.yaw + (e.clientX - from.x) * slow, pitch: Math.max(-1.7, Math.min(1.2, clock.aim.pitch + (e.clientY - from.y) * slow)) }
      from = { x: e.clientX, y: e.clientY }
    }
    const up = () => { from = null }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const { mode, camera } = useReplay.getState()
      if (mode !== 'flight') return
      const [least, most] = camera === 'orbit' ? [0.3, 5e5] : camera === 'chase' ? [0.35, 60] : [0.3, 1.45]
      clock.aim = { ...clock.aim, zoom: Math.min(most, Math.max(least, clock.aim.zoom * Math.exp(e.deltaY * 0.0012))) }
    }
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('wheel', wheel, { passive: false })
    return () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('wheel', wheel) }
  }, [])

  const make = async (what: 'recap' | number, size: Pick<Export, 'width' | 'height' | 'fps'>) => {
    const { rate, camera, readouts } = useReplay.getState()
    const plain = what === 'recap' ? null : plainFilm(track, clock.t, Math.min(track.duration, clock.t + what * rate), rate, camera)
    const cut = plain ?? film
    const aim = plain ? { ...clock.aim } : NO_AIM
    const stop = new AbortController()
    const canvas = flat.current!
    const before = painter.size
    busy.current = true
    useReplay.setState({ playing: false })
    setNotice('')
    setMaking({ share: 0, stop })
    try {
      painter.resize(size.width, size.height, 1)
      canvas.width = size.width; canvas.height = size.height
      const ctx = canvas.getContext('2d')!
      const still = reduced.current.matches
      const blob = await exportFilm({ ...size, length: cut.length }, (ms) => {
        const look = lookOfFilm(cut, ms, aim)
        if (plain) Object.assign(look, { bars: false, ms, title: cardOf(titleAt(track, look.t, rate)) })
        painter.draw(look, ctx, 1000 / size.fps, still, readouts, true)
        return canvas
      }, (share) => setMaking({ share, stop }), stop.signal)
      if (blob) {
        saveFile(blob, `${what === 'recap' ? 'recap' : 'flight'}-${new Date(track.flight.startedAt).toISOString().slice(0, 16).replace(/[T:]/g, '-')}.webm`)
        setNotice(`Movie saved (${Math.max(1, Math.round(blob.size / 1e6))} MB). It is only on this computer.`)
      }
    } catch (err) {
      console.warn(err)
      setNotice(err instanceof Error && /^This computer/.test(err.message) ? err.message : 'The movie could not be made. Try a smaller size or a shorter part.')
    } finally {
      painter.resize(before.width, before.height, before.dpr)
      busy.current = false
      setMaking(null)
    }
  }

  return (
    <div className="replay" onContextMenu={(e) => e.preventDefault()}>
      <div className={`replay-stage ${making ? 'making' : ''}`} ref={box}>
        <Canvas frameloop="never" dpr={[1, 1.75]} camera={{ fov: 50, near: 0.0003, far: 1e10 }} gl={{ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance', preserveDrawingBuffer: false }}>
          <Attach painter={painter} onReady={onReady} />
          <ReplayScene stage={stage} />
        </Canvas>
        <canvas ref={flat} className="replay-flat" aria-hidden />
        {making && (
          <div className="replay-making" role="status">
            <strong>Making the movie: {Math.floor(making.share * 100)}%</strong>
            <progress value={making.share} max={1} />
            <button type="button" className="ghost-btn" onClick={() => making.stop.abort()}>Cancel</button>
          </div>
        )}
      </div>
      <ReplayControls track={track} film={film} busy={!!making} notice={notice} onNotice={setNotice} onExport={make} sizeOf={sizeOf} />
    </div>
  )
}

const cardOf = (t: ReturnType<typeof titleAt>): Picture['title'] => (t ? { card: t.title, ms: t.ms } : null)

/** Whether the replay covers the map. */
export const useReplaying = () => useReplay((s) => s.wanted !== null)
