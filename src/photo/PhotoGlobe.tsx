import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { getBodyPois, type MapPlace } from '@/data/stanton'
import { Sky } from '@/map/air'
import { useShown } from '@/map/known'
import { isLandmarkPoi } from '@/map/poiFilters'
import { ReliefBall } from '@/map/surfaceRelief'
import { useBodyTexture } from '@/map/textures'
import { isSurfaceOffset, latLonOf } from '@/nav/frames'
import { toGlobe } from '@/nav/globeView'
import { axes, BLUE_DEG, DAY_DEG, GOLDEN_DEG, moved, sunSight, type Vec3 } from '@/nav/photo'
import { sunDirection } from '@/nav/sun'
import { groundKm } from '@/nav/survey'
import { useOverlayStore } from '@/store/overlayStore'
import type { Place } from './plans'
import { usePhoto } from './photoStore'

const FOV = 38
const NEAREST = 0.004, FARTHEST = 4
/** `high` is the height of the camera over the ground, in radii. */
export type GlobeLook = { lat: number; lon: number; high: number }
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** From a direction on the globe to the window and back. */
function lens(look: GlobeLook, w: number, h: number) {
  const eye = groundKm(look, 1), { east, north } = axes(eye), far = 1 + look.high, f = h / 2 / Math.tan((FOV * Math.PI) / 360)
  return {
    f,
    put(km: Vec3) {
      const r = Math.hypot(...km), u = km.map((v) => v / r) as Vec3, toward = dot(u, eye)
      if (toward < 1 / far) return null
      const deep = far - toward
      return { x: w / 2 + (f * dot(u, east)) / deep, y: h / 2 - (f * dot(u, north)) / deep }
    },
    ground(x: number, y: number): Vec3 | null {
      const a = (x - w / 2) / f, b = (h / 2 - y) / f, d = eye.map((v, i) => -v + east[i] * a + north[i] * b) as Vec3
      const size = Math.hypot(...d), way = d.map((v) => v / size) as Vec3, back = far * dot(eye, way), root = back * back - far * far + 1
      if (root < 0) return null
      return eye.map((v, i) => v * far + way[i] * (-back - Math.sqrt(root))) as Vec3
    },
  }
}

/** Golden and blue hour as bands on the ground. */
function Bands({ star }: { star: THREE.Vector3 }) {
  const material = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms: { star: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 star; varying vec3 at;
      void main() {
        float high = degrees(asin(clamp(dot(normalize(at), star), -1.0, 1.0)));
        float gold = smoothstep(${GOLDEN_DEG}.0 - 0.3, ${GOLDEN_DEG}.0 + 0.3, high) * (1.0 - smoothstep(${DAY_DEG}.0 - 0.6, ${DAY_DEG}.0 + 0.6, high));
        float blue = smoothstep(${BLUE_DEG}.0 - 0.3, ${BLUE_DEG}.0 + 0.3, high) * (1.0 - smoothstep(${GOLDEN_DEG}.0 - 0.3, ${GOLDEN_DEG}.0 + 0.3, high));
        gl_FragColor = vec4(mix(vec3(0.25, 0.5, 1.0), vec3(1.0, 0.66, 0.2), gold / max(gold + blue, 1e-4)), gold * 0.34 + blue * 0.42);
      }`,
  }), [])
  useEffect(() => () => material.dispose(), [material])
  material.uniforms.star.value.copy(star)
  return <mesh material={material} renderOrder={2} raycast={() => undefined}><sphereGeometry args={[1.0008, 128, 64]} /></mesh>
}

/** A little of the ground on the night side, so that a place can still be found and clicked there. */
function NightGround({ map, star }: { map: THREE.Texture; star: THREE.Vector3 }) {
  const material = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { star: { value: new THREE.Vector3() }, map: { value: null } },
    vertexShader: 'varying vec3 at; varying vec2 spot; void main() { at = position; spot = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 star; uniform sampler2D map; varying vec3 at; varying vec2 spot;
      void main() {
        float night = 1.0 - smoothstep(-0.12, 0.1, dot(normalize(at), star));
        gl_FragColor = vec4(texture2D(map, spot).rgb * vec3(0.10, 0.13, 0.18) * night, 1.0);
        #include <colorspace_fragment>
      }`,
  }), [])
  useEffect(() => () => material.dispose(), [material])
  material.uniforms.star.value.copy(star)
  material.uniforms.map.value = map
  return <mesh material={material} renderOrder={1} raycast={() => undefined}><sphereGeometry args={[1.0004, 128, 64]} /></mesh>
}

function World({ body, star, bands }: { body: MapPlace; star: THREE.Vector3; bands: boolean }) {
  const relief = useOverlayStore((s) => s.showRelief), hiRes = useOverlayStore((s) => s.hiResTextures)
  const kind = body.texture ?? 'rocky', map = useBodyTexture(kind, body.id, hiRes ? '8k' : 'standard')
  const { atmosphere, haze, glow } = body
  const air = useMemo(() => (atmosphere ? { color: atmosphere, haze, glow } : undefined), [atmosphere, haze, glow])
  return (
    <>
      <ambientLight intensity={0.16} />
      <directionalLight position={star.clone().multiplyScalar(50)} intensity={2.7} color="#ffe9d2" />
      <ReliefBall radius={1} bodyId={body.id} map={map} kind={kind} enabled={relief} evenLight={false} air={air} star={star} />
      {air && <Sky radius={1} air={air} star={star} even={false} />}
      {bands && map && <NightGround map={map} star={star} />}
      {bands && <Bands star={star} />}
    </>
  )
}
function Eye({ look }: { look: GlobeLook }) {
  const { camera, invalidate, size } = useThree()
  useEffect(() => {
    const eye = groundKm(look, 1)
    camera.position.copy(toGlobe(eye)).multiplyScalar(1 + look.high)
    camera.up.copy(toGlobe(axes(eye).north))
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    invalidate()
  }, [camera, invalidate, look, size])
  return null
}

type Props = { body: MapPlace; /** Null where nobody knows how the light falls. */ lit: MapPlace | null; look: GlobeLook; onLook: (change: (l: GlobeLook) => GlobeLook) => void; onPick: (p: Place) => void; paused: boolean }

export function PhotoGlobe({ body, lit, look, onLook, onPick, paused }: Props) {
  const box = useRef<HTMLDivElement>(null), flat = useRef<HTMLCanvasElement>(null)
  const { subject, spot, bearing, lens: width, wayKm, at, picking } = usePhoto()
  const [size, setSize] = useState({ w: 1, h: 1 })
  const shown = useShown()
  const places = useMemo(() => getBodyPois(body.id).filter((p) => p.localKm && isSurfaceOffset(p.localKm, body) && isLandmarkPoi(p) && shown(p)), [body, shown])
  const star = useMemo(() => { const v = lit && sunDirection(lit, at); return v ? toGlobe(v) : toGlobe(groundKm(look, 1)) }, [lit, at, lit ? null : look])
  const view = useMemo(() => lens(look, size.w, size.h), [look, size])
  const drawn = useRef<{ x: number; y: number; place: MapPlace }[]>([])

  useEffect(() => {
    const el = box.current!, watch = new ResizeObserver(() => setSize({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) }))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  useEffect(() => {
    const canvas = flat.current!, ratio = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(size.w * ratio); canvas.height = Math.round(size.h * ratio)
    const c = canvas.getContext('2d')!
    c.scale(ratio, ratio)
    const taken: [number, number, number, number][] = []
    const text = (x: number, y: number, words: string, colour: string, weight = 500) => {
      c.font = `${weight} 12px 'Saira', 'Segoe UI', sans-serif`
      const wide = c.measureText(words).width, here: [number, number, number, number] = [x + 9, y - 8, x + 11 + wide, y + 8]
      if (taken.some((t) => here[0] < t[2] && here[2] > t[0] && here[1] < t[3] && here[3] > t[1])) return
      taken.push(here)
      c.lineWidth = 3; c.strokeStyle = 'rgba(2,10,18,.85)'; c.lineJoin = 'round'; c.textBaseline = 'middle'
      c.strokeText(words, x + 10, y); c.fillStyle = colour; c.fillText(words, x + 10, y)
    }
    const line = (points: Vec3[], colour: string, thick: number, dash: number[] = []) => {
      c.beginPath(); c.setLineDash(dash); c.lineWidth = thick; c.strokeStyle = colour
      let pen = false
      for (const p of points) { const q = view.put(p); if (!q) { pen = false; continue } if (pen) c.lineTo(q.x, q.y); else c.moveTo(q.x, q.y); pen = true }
      c.stroke(); c.setLineDash([])
    }
    const ray = (from: Vec3, way: number, km: number) => Array.from({ length: 25 }, (_, i) => moved(from, way, (km * i) / 24))

    if (spot) {
      const seen = Math.max(wayKm * 1.7, (look.high * body.radiusKm!) / 6)
      const left = ray(spot.km, bearing - width / 2, seen), right = ray(spot.km, bearing + width / 2, seen)
      const rim = Array.from({ length: 17 }, (_, i) => moved(spot.km, bearing + width * (i / 16 - 0.5), seen))
      const area = [...left, ...rim, ...right.reverse()].map((p) => view.put(p))
      if (area.every(Boolean)) { c.beginPath(); area.forEach((q, i) => (i ? c.lineTo(q!.x, q!.y) : c.moveTo(q!.x, q!.y))); c.fillStyle = 'rgba(110,231,255,.16)'; c.fill() }
      line(left, '#6ee7ff', 1.5); line(right, '#6ee7ff', 1.5)
      if (lit) { const sun = sunSight(spot.km, lit, at); if (sun.el > -8) line(ray(spot.km, sun.az, seen * 1.1), '#ffcf5a', 2.5, sun.el < 0 ? [5, 5] : []) }
    }
    const dotAt = (p: Place, draw: (x: number, y: number) => void, colour: string, name: string) => { const q = view.put(p.km); if (q) { draw(q.x, q.y); text(q.x, q.y, p.name || name, colour, 600) } }
    if (subject) dotAt(subject, (x, y) => { c.beginPath(); c.moveTo(x, y - 9); c.lineTo(x + 8, y + 6); c.lineTo(x - 8, y + 6); c.closePath(); c.fillStyle = '#ffb35c'; c.strokeStyle = '#1b0f02'; c.lineWidth = 1.5; c.fill(); c.stroke() }, '#ffd9ab', 'Subject')
    if (spot) dotAt(spot, (x, y) => { c.beginPath(); c.arc(x, y, 6, 0, 7); c.fillStyle = '#6ee7ff'; c.strokeStyle = '#04131f'; c.lineWidth = 2; c.fill(); c.stroke() }, '#c9f5ff', 'Camera')
    drawn.current = []
    for (const p of places) {
      const q = view.put(p.localKm!)
      if (!q || q.x < 0 || q.y < 0 || q.x > size.w || q.y > size.h) continue
      drawn.current.push({ ...q, place: p })
      c.fillStyle = '#dff4ff'; c.strokeStyle = 'rgba(2,10,18,.9)'; c.lineWidth = 1
      c.fillRect(q.x - 2.5, q.y - 2.5, 5, 5); c.strokeRect(q.x - 2.5, q.y - 2.5, 5, 5)
      if (look.high < 1.6 && taken.length < 36) text(q.x, q.y, p.name, '#cfe6f2')
    }
  }, [size, view, look, spot, subject, bearing, width, wayKm, at, places, body, lit])

  // Drag to turn, scroll to come closer, click to choose.
  const now = useRef({ look, view, onPick, onLook })
  now.current = { look, view, onPick, onLook }
  useEffect(() => {
    const el = box.current!
    let from: { x: number; y: number; far: number } | null = null
    const down = (e: PointerEvent) => { if (e.button === 0) { from = { x: e.clientX, y: e.clientY, far: 0 }; el.setPointerCapture(e.pointerId) } }
    const move = (e: PointerEvent) => {
      if (!from) return
      const dx = e.clientX - from.x, dy = e.clientY - from.y, far = from.far + Math.hypot(dx, dy)
      from = { x: e.clientX, y: e.clientY, far }
      if (far < 4) return
      now.current.onLook((l) => {
        const k = Math.min(0.5, (l.high / now.current.view.f) * (180 / Math.PI)), lat = Math.max(-89, Math.min(89, l.lat + dy * k))
        return { ...l, lat, lon: ((((l.lon - (dx * k) / Math.max(0.15, Math.cos((lat * Math.PI) / 180)) + 180) % 360) + 360) % 360) - 180 }
      })
    }
    const up = (e: PointerEvent) => {
      const click = from && from.far < 4
      from = null
      if (!click) return
      const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top
      const near = drawn.current.map((d) => ({ d, far: Math.hypot(d.x - x, d.y - y) })).filter((n) => n.far < 10).sort((a, b) => a.far - b.far)[0]
      if (near) return now.current.onPick({ km: near.d.place.localKm as Vec3, name: near.d.place.name })
      const u = now.current.view.ground(x, y)
      if (u) now.current.onPick({ km: u.map((v) => v * body.radiusKm!) as Vec3, name: '' })
    }
    const cancel = () => { from = null }
    const wheel = (e: WheelEvent) => { e.preventDefault(); now.current.onLook((l) => ({ ...l, high: Math.min(FARTHEST, Math.max(NEAREST, l.high * Math.exp(e.deltaY * 0.0013))) })) }
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', cancel); el.addEventListener('wheel', wheel, { passive: false })
    return () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', cancel); el.removeEventListener('wheel', wheel) }
  }, [body])

  return (
    <div ref={box} className="photo-globe" role="img" aria-label={`Globe of ${body.name} with its light. A click sets the ${picking === 'subject' ? 'subject' : 'camera'}.`}>
      <Canvas frameloop={paused ? 'never' : 'demand'} dpr={[1, 2]} camera={{ fov: FOV, near: 0.0005, far: 200 }} gl={{ antialias: true, logarithmicDepthBuffer: true }}>
        <World body={body} star={star} bands={!!lit} />
        <Eye look={look} />
      </Canvas>
      <canvas ref={flat} aria-hidden />
    </div>
  )
}

/** Shows a spot with its surroundings. */
export function lookAtPlace(km: Vec3, body: MapPlace, wayKm: number): GlobeLook {
  const { lat, lon } = latLonOf(km)
  return { lat, lon, high: Math.min(1.5, Math.max(NEAREST * 2, (wayKm * 5) / body.radiusKm!)) }
}
