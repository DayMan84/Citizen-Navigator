import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { getBodies, getBodyPois, type MapPlace } from '@/data/stanton'
import { Sky } from '@/map/air'
import { hasClouds } from '@/map/lushWorld'
import { UniverseBackdrop } from '@/map/milkyWay'
import { hologramFor, StationHologram } from '@/map/stationHolograms'
import { ReliefBall } from '@/map/surfaceRelief'
import { useBodyTexture } from '@/map/textures'
import { AsteroidBody, CloudShell, StarHalo } from '@/map/worldBodies'
import { bodySpinRad, isSurfaceOffset, localKmToGlobal } from '@/nav/frames'
import { routeAt, spotGlobal, type Vec } from '@/nav/flight'
import { sunPosition } from '@/nav/sun'
import { useOverlayStore } from '@/store/overlayStore'
import { nearGround, type Shot } from './cameras'
import { facetRadius } from './facets'
import { SURE } from './picture'
import { shipModel } from './shipModel'
import { shapeOf } from './ships'
import { add, compass, cross, dot, lastAt, len, legAt, smooth, spanAt, unit, type Pose, type Track } from './track'

/**
 * What the camera of the replay sees. One unit is a kilometre, and the ship is always at the middle, so that a hull of
 * twenty metres stays sharp anywhere in a star system. Everything reads `stage`, which is set before each frame.
 */
export type Stage = { track: Track; pose: Pose; shot: Shot; /** Kilometres from the middle of the world to the ground as drawn under the ship. */ floor: number; length: number; ms: number; still: boolean }

/** Metres on the star's axes to kilometres on the scene's. */
export const toView = (v: Vec, out = new THREE.Vector3()) => out.set(v[0] / 1000, v[2] / 1000, -v[1] / 1000)
const facing = (v: Vec, out = new THREE.Vector3()) => out.set(v[0], v[2], -v[1])
const ROUND: [number, number] = [384, 192]

/** How the ball of a world has to be stretched to put its drawn ground at the measured height under the ship. */
export function groundOf(pose: Pose): { stretch: number; floor: number } {
  const { body, height } = pose
  const radius = body?.radiusKm
  if (!radius || body.shape === 'asteroid') return { stretch: 1, floor: radius ?? 0 }
  const close = nearGround(height)
  if (!close) return { stretch: 1, floor: radius }
  const out = add(pose.global, body.position, -1)
  const wanted = radius + ((pose.groundKm ?? Math.min(radius, len(out) / 1000 - 0.002)) - radius) * close
  return { stretch: wanted / radius / facetAt(out, body, pose.at), floor: wanted }
}
export function facetAt(out: Vec, body: MapPlace, at: number) {
  const spin = -bodySpinRad(body, at), c = Math.cos(spin), s = Math.sin(spin), d = unit(out)
  return facetRadius([d[0] * c - d[1] * s, d[2], -(d[0] * s + d[1] * c)], ...ROUND)
}

function World({ body, stage }: { body: MapPlace; stage: React.MutableRefObject<Stage> }) {
  const place = useRef<THREE.Group>(null), spin = useRef<THREE.Group>(null), sky = useRef<THREE.Group>(null)
  const [near, setNear] = useState(false)
  const radius = body.radiusKm ?? 1
  const hiRes = useOverlayStore((s) => s.hiResTextures)
  const relief = useOverlayStore((s) => s.showRelief)
  const kind = body.texture ?? 'rocky'
  const map = useBodyTexture(kind, body.id, near && hiRes ? '8k' : 'standard')
  const star = useMemo(() => facing(unit(add(sunPosition(), body.position, -1))), [body])
  const { atmosphere, haze, glow } = body
  const air = useMemo(() => (atmosphere ? { color: atmosphere, haze, glow } : undefined), [atmosphere, haze, glow])
  useFrame(() => {
    if (!place.current || !spin.current) return
    const { pose } = stage.current
    toView(add(body.position, pose.global, -1), place.current.position)
    const far = place.current.position.length() / radius
    place.current.visible = far < 5000
    if (far < 8 !== near) setNear(far < 8)
    const ground = pose.body?.id === body.id ? groundOf(pose) : { stretch: 1, floor: radius }
    place.current.scale.setScalar(ground.stretch)
    spin.current.rotation.y = bodySpinRad(body, pose.at)
    if (sky.current) {
      // The clouds count from a round ball. It has to stay under the flat ground that is drawn, or a camera standing there would be inside it.
      sky.current.scale.setScalar(((ground.floor / radius) * 0.9999) / ground.stretch)
      sky.current.rotation.y = spin.current.rotation.y
    }
  }, -1)
  return (
    <group ref={place}>
      <group ref={spin}>
        {body.shape === 'asteroid' ? <AsteroidBody body={body} radius={radius} style="textured" styleColor="#fff" bright={false} />
          : <ReliefBall radius={radius} map={map} kind={kind} enabled={relief} evenLight={false} air={air} star={star} />}
      </group>
      {near && hasClouds(body.id) && <group ref={sky}><CloudShell bodyId={body.id} radius={radius} starDirection={star} /></group>}
      {air && <Sky radius={radius} air={air} star={star} even={false} />}
    </group>
  )
}

/** Brighter than white, so that the drawn star glows instead of looking like a painted ball. */
const HOT = new THREE.Color(2.4, 2.1, 1.7)

function Star({ body, stage }: { body: MapPlace; stage: React.MutableRefObject<Stage> }) {
  const place = useRef<THREE.Group>(null), light = useRef<THREE.PointLight>(null)
  const map = useBodyTexture(body.texture ?? 'star', body.id)
  const radius = body.radiusKm ?? 1
  const white = body.texture === 'white-star'
  useFrame(() => {
    const { pose } = stage.current
    if (place.current) toView(add(body.position, pose.global, -1), place.current.position)
    if (light.current) toView(add(sunPosition(), pose.global, -1), light.current.position)
  }, -1)
  return (
    <>
      <group ref={place}>
        <mesh><sphereGeometry args={[radius, 48, 32]} /><meshBasicMaterial map={map} color={white ? '#ffffff' : HOT} toneMapped={false} /></mesh>
        <StarHalo radius={radius} />
      </group>
      <pointLight ref={light} color={white ? '#f1f7ff' : '#ffe9d2'} intensity={2.7} distance={0} decay={0} />
    </>
  )
}

function Ship({ stage }: { stage: React.MutableRefObject<Stage> }) {
  const root = useRef<THREE.Group>(null), burn = useRef<THREE.Group>(null), ring = useRef<THREE.Mesh>(null), speck = useRef<THREE.Points>(null)
  const [id, setId] = useState(() => shapeOf(undefined).id)
  const { hull, lines, body, edge, mark } = useMemo(() => {
    const hull = shipModel(id)
    return {
      hull, lines: new THREE.EdgesGeometry(hull, 28),
      // Drawn after the grid on the ground, which would show through it.
      body: new THREE.MeshStandardMaterial({ color: '#b4c1cc', roughness: 0.48, metalness: 0.4, flatShading: true, emissive: '#5d7486', emissiveIntensity: 0.16, transparent: true }),
      edge: new THREE.LineBasicMaterial({ transparent: true, toneMapped: false }),
      mark: new THREE.PointsMaterial({ size: 13, sizeAttenuation: false, map: diamond(), transparent: true, depthTest: false, toneMapped: false }),
    }
  }, [id])
  useEffect(() => () => { hull.dispose(); lines.dispose(); body.dispose(); edge.dispose(); mark.dispose() }, [hull, lines, body, edge, mark])
  const basis = useMemo(() => new THREE.Matrix4(), [])
  useFrame(({ camera, size }) => {
    const { track, pose, shot, length, ms, still } = stage.current
    if (!root.current) return
    const shape = shapeOf(shipName(track, pose.t))
    if (shape.id !== id) setId(shape.id)
    const right = unit(cross(pose.forward, pose.up))
    const roof = cross(right, pose.forward)
    basis.makeBasis(facing(right), facing(roof), facing(pose.forward).negate())
    root.current.quaternion.setFromRotationMatrix(basis)
    root.current.rotateZ(-pose.bank)
    root.current.scale.setScalar(length / 1000)
    const px = (length / 1000) * size.height / (2 * Math.max(1e-9, camera.position.length()) * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360))
    root.current.visible = shot.kind !== 'cockpit' && px > 1.5
    const colour = SURE[pose.certainty].colour
    const unknown = pose.certainty === 'unknown'
    body.opacity = unknown ? 0.16 : 1
    body.depthWrite = !unknown
    edge.color.set(colour)
    edge.opacity = unknown ? 0.5 : pose.certainty === 'measured' ? 1 : 0.55
    if (speck.current) { speck.current.visible = shot.kind !== 'cockpit' && px < 14; mark.color.set(colour) }
    if (burn.current) {
      const speed = sampleSpeed(track, pose.t)
      burn.current.visible = speed > 3 && !unknown && id !== 'person' && id !== 'rover'
      const power = 0.5 + 0.5 * smooth(speed, 0, 400)
      burn.current.scale.set(power, power, power * (still ? 1 : 1 + 0.12 * Math.sin(ms * 0.045) + 0.07 * Math.sin(ms * 0.071)))
    }
    // How far out the position may be. Smaller than the ship it says nothing, and from inside it is only a line across the picture.
    if (ring.current) {
      const show = !unknown && pose.certainty !== 'measured' && pose.drift > length * 0.6 && pose.drift < 50_000 && pose.drift < camera.position.length() * 900 && shot.kind !== 'cockpit'
      ring.current.visible = show
      ring.current.scale.setScalar(pose.drift / 1000)
      ring.current.quaternion.setFromUnitVectors(UP, facing(pose.up))
      const m = ring.current.material as THREE.MeshBasicMaterial
      m.color.set(colour)
    }
  })
  return (
    <>
      <group ref={root}>
        <mesh geometry={hull} material={body} renderOrder={4} />
        <lineSegments geometry={lines} material={edge} renderOrder={5} />
        <group ref={burn} position={[0, 0, 0.47]}>
          {[-0.055, 0.055].map((x) => (
            <mesh key={x} position={[x, 0, 0.09]} rotation={[Math.PI / 2, 0, 0]} renderOrder={6}>
              <coneGeometry args={[0.03, 0.22, 12, 1, true]} />
              <meshBasicMaterial color="#7fd4ff" transparent opacity={0.55} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
            </mesh>
          ))}
        </group>
      </group>
      <mesh ref={ring} renderOrder={3}>
        <torusGeometry args={[1, 0.0022, 4, 160]} />
        <meshBasicMaterial transparent opacity={0.55} depthWrite={false} toneMapped={false} />
      </mesh>
      <points ref={speck} material={mark} renderOrder={7} frustumCulled={false}>
        <bufferGeometry><bufferAttribute attach="attributes-position" args={[new Float32Array(3), 3]} /></bufferGeometry>
      </points>
    </>
  )
}
const UP = new THREE.Vector3(0, 0, 1)
const shipName = (track: Track, t: number) => {
  let name: string | null | undefined
  for (const e of track.flight.events) { if (e.t > t) break; if (e.type === 'ship') name = e.name }
  return name
}
const sampleSpeed = (track: Track, t: number) => (legAt(track, t) ? 400 : track.flight.samples[lastAt(track.flight.samples, t)]?.speed ?? 0)

let diamondMap: THREE.CanvasTexture | undefined
function diamond() {
  if (diamondMap) return diamondMap
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const c = canvas.getContext('2d')!
  c.beginPath(); c.moveTo(32, 4); c.lineTo(60, 32); c.lineTo(32, 60); c.lineTo(4, 32); c.closePath()
  c.fillStyle = '#fff'; c.fill()
  c.lineWidth = 6; c.strokeStyle = '#04141a'; c.stroke()
  return (diamondMap = new THREE.CanvasTexture(canvas))
}

const DASHES = 56
const BANDS = 12
const MOST = DASHES * BANDS * 2 + 1

/**
 * The path, always in dashes, as all of it between two fixes is an estimate. Each dash is a round piece of flight time,
 * so they do not swim, and pieces get longer further from now. Solid diamonds are the measured positions.
 */
function Path({ stage }: { stage: React.MutableRefObject<Stage> }) {
  const { lines, dots } = useMemo(() => {
    const geometry = new LineSegmentsGeometry()
    geometry.setPositions(new Float32Array(MOST * 6))
    geometry.setColors(new Float32Array(MOST * 6))
    const material = new LineMaterial({ linewidth: 2.4, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false })
    const lines = new LineSegments2(geometry, material)
    lines.frustumCulled = false
    lines.renderOrder = 2
    const at = new THREE.BufferGeometry()
    at.setAttribute('position', new THREE.BufferAttribute(new Float32Array(400 * 3), 3))
    const dots = new THREE.Points(at, new THREE.PointsMaterial({ size: 15, sizeAttenuation: false, map: diamond(), color: SURE.measured.colour, transparent: true, depthWrite: false, toneMapped: false }))
    dots.frustumCulled = false
    dots.renderOrder = 2.5
    return { lines, dots }
  }, [])
  useEffect(() => () => { lines.geometry.dispose(); lines.material.dispose(); dots.geometry.dispose(); (dots.material as THREE.Material).dispose() }, [lines, dots])
  const colours = useMemo(() => Object.fromEntries(Object.entries(SURE).map(([k, v]) => [k, new THREE.Color(v.colour)])) as Record<keyof typeof SURE, THREE.Color>, [])
  useFrame(() => {
    const { track, pose, length, floor, shot } = stage.current
    const { flight, route, duration } = track
    const place = (lines.geometry.attributes.instanceStart as THREE.InterleavedBufferAttribute).data
    const paint = (lines.geometry.attributes.instanceColorStart as THREE.InterleavedBufferAttribute).data
    let n = 0
    const put = (a: THREE.Vector3, b: THREE.Vector3, colour: THREE.Color, strength: number) => {
      place.array.set([a.x, a.y, a.z, b.x, b.y, b.z], n * 6)
      const c = [colour.r * strength, colour.g * strength, colour.b * strength]
      paint.array.set([...c, ...c], n * 6)
      n++
    }
    // Positions are taken on the ground as it lies now, so the path stays with the land that turns.
    const at = (t: number, out: THREE.Vector3) => {
      const p = routeAt(flight, route, t)
      if (!p) return null
      const body = pose.body
      const moved = body && Math.abs(t - pose.t) > 1 && isSurfaceOffset(add([0, 0, 0], add(p.global, body.position, -1), 1e-3), body) ? carried(p.global, body, flight.startedAt + t, pose.at) : p.global
      return toView(add(moved, pose.global, -1), out)
    }
    for (const way of [-1, 1]) {
      let edge = pose.t, long = 500
      for (let band = 0; band < BANDS; band++, long *= 2) {
        let i = way < 0 ? Math.floor(edge / long) : Math.ceil(edge / long)
        for (let k = 0; k < DASHES; k++, i += way) {
          const from = i * long, to = from + long * 0.62
          if (to < 0 || from > duration) break
          const a = at(from, _a), b = a && at(Math.min(to, duration), _b)
          if (!a || !b || (way < 0 ? to > pose.t : from < pose.t)) continue
          if (a.length() < length * 0.0007 || b.length() < length * 0.0007) continue
          put(a, b, colours[spanAt(track, (from + to) / 2)?.kind ?? 'tracking'], way < 0 ? 1 : 0.42)
        }
        edge = i * long
        if (edge < 0 || edge > duration) break
      }
    }
    // A thread down to the ground shows the height.
    if (pose.body && pose.height != null && pose.height > length && pose.height < 20_000 && shot.kind !== 'cockpit') {
      const drop = len(add(pose.global, pose.body.position, -1)) - floor * 1000
      put(_a.set(0, 0, 0), toView(add([0, 0, 0], pose.up, -drop), _b), colours.unknown, 0.5)
    }
    lines.geometry.instanceCount = n
    place.needsUpdate = paint.needsUpdate = true

    const near = dots.geometry.getAttribute('position') as THREE.BufferAttribute
    const first = Math.max(0, lastAt(flight.fixes, pose.t) - 200)
    let m = 0
    for (const fix of flight.fixes.slice(first, first + 400)) {
      const g = spotGlobal(fix.spot, pose.at)
      if (!g) continue
      toView(add(g, pose.global, -1), _a)
      near.setXYZ(m++, _a.x, _a.y, _a.z)
    }
    dots.geometry.setDrawRange(0, m)
    near.needsUpdate = true
  })
  return <><primitive object={lines} /><primitive object={dots} /></>
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3()
/** Where a point fixed to the ground of `body` at `from` is at `to`. */
function carried(global: Vec, body: MapPlace, from: number, to: number): Vec {
  const turned = bodySpinRad(body, to) - bodySpinRad(body, from), c = Math.cos(turned), s = Math.sin(turned)
  const v = add(global, body.position, -1)
  return add([v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]], body.position)
}

/** A measuring grid on the ground, and the ship's shadow. The land itself has too little detail this close to show motion. */
function Ground({ stage }: { stage: React.MutableRefObject<Stage> }) {
  const mesh = useRef<THREE.Mesh>(null)
  const { geometry, material } = useMemo(() => ({
    geometry: new THREE.RingGeometry(0, 1, 72, 40),
    material: new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, side: THREE.FrontSide,
      uniforms: { reach: { value: 1 }, bend: { value: 1000 }, offset: { value: new THREE.Vector2() }, cell: { value: 0.1 }, mix1: { value: 0 }, strength: { value: 0 }, shade: { value: 0 }, wide: { value: 0.02 } },
      vertexShader: `
        uniform float reach, bend; varying vec2 at; varying vec3 seen; varying vec3 out1;
        void main() {
          at = position.xy * position.xy.length() * reach;
          vec3 p = vec3(at, sqrt(max(bend * bend - dot(at, at), 0.0)) - bend);
          vec4 v = modelViewMatrix * vec4(p, 1.0);
          seen = -v.xyz; out1 = normalMatrix * normalize(vec3(at, p.z + bend));
          gl_Position = projectionMatrix * v;
        }`.replace('position.xy.length()', 'length(position.xy)'),
      fragmentShader: `
        uniform float reach, cell, mix1, strength, shade, wide; uniform vec2 offset; varying vec2 at; varying vec3 seen; varying vec3 out1;
        float lines(vec2 p, float size) {
          vec2 q = p / size, w = fwidth(q);
          vec2 d = abs(fract(q - 0.5) - 0.5) / max(w, 1e-6);
          float clear = 1.0 - smoothstep(0.15, 0.5, max(w.x, w.y));
          return (1.0 - min(min(d.x, d.y), 1.0)) * clear;
        }
        void main() {
          float over = dot(normalize(seen), normalize(out1));
          if (over <= 0.0) discard;
          vec2 p = at + offset;
          float r = length(at) / reach;
          float grid = max(lines(p, cell) * (1.0 - mix1) * 0.6, lines(p, cell * 10.0)) * strength * (1.0 - smoothstep(0.35, 1.0, r));
          float dark = shade * exp(-dot(at, at) / (wide * wide));
          float a = max(grid, dark);
          gl_FragColor = vec4(vec3(0.62, 0.86, 1.0) * grid / max(a, 1e-4), a);
          #include <colorspace_fragment>
        }`,
    }),
  }), [])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
  const basis = useMemo(() => new THREE.Matrix4(), [])
  useFrame(() => {
    if (!mesh.current) return
    const { pose, floor, length } = stage.current
    const { body, height } = pose
    const strength = body && body.texture !== 'gas' && body.shape !== 'asteroid' && height != null ? nearGround(height) : 0
    mesh.current.visible = strength > 0 && pose.certainty !== 'unknown'
    if (!mesh.current.visible || !body || height == null) return
    const u = material.uniforms
    const out = unit(add(pose.global, body.position, -1))
    // Counted from a nearby whole degree, in the ground's own turning frame.
    const spin = bodySpinRad(body, pose.at)
    const spun = (v: Vec, a: number): Vec => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]]
    const here = spun(out, -spin)
    const lat = (Math.round((Math.asin(here[2]) * 180) / Math.PI / 2) * 2 * Math.PI) / 180, lon = (Math.round((Math.atan2(here[1], here[0]) * 180) / Math.PI / 2) * 2 * Math.PI) / 180
    const from: Vec = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]
    const east = compass(from, 90), north = compass(from, 0)
    const way = add(here, from, -1)
    const x = dot(way, east) * floor, y = dot(way, north) * floor
    const level = Math.log10(Math.max(height, 12) / 1000) + 0.35
    const cell = 10 ** Math.floor(level)
    u.cell.value = cell
    u.mix1.value = level - Math.floor(level)
    ;(u.offset.value as THREE.Vector2).set(x % (cell * 10), y % (cell * 10))
    u.reach.value = Math.min(Math.max(1.5, (height / 1000) * 14), floor * 0.35)
    u.bend.value = floor
    u.strength.value = strength * 0.42
    u.shade.value = 0.55 * (1 - smooth(height, length * 0.5, length * 12))
    u.wide.value = (length / 1000) * (0.42 + height / (length * 30))
    const across = spun(east, spin)
    const right = unit(add(across, out, -dot(across, out)))
    basis.makeBasis(facing(right), facing(cross(out, right)), facing(out))
    mesh.current.quaternion.setFromRotationMatrix(basis)
    toView(add([0, 0, 0], out, floor * 1000 - len(add(pose.global, body.position, -1)) + 0.05), mesh.current.position)
  })
  return <mesh ref={mesh} geometry={geometry} material={material} renderOrder={1} frustumCulled={false} />
}

/** Stations near the path in space, and sites on the ground near the ship, as the map's own projections. */
function Sites({ stage }: { stage: React.MutableRefObject<Stage> }) {
  const [near, setNear] = useState<MapPlace[]>([])
  const all = useMemo(() => getBodies().filter((b) => b.kind !== 'star').flatMap((b) => getBodyPois(b.id)).filter((p) => hologramFor(p)), [])
  const looked = useRef(-Infinity)
  useFrame(() => {
    const { pose } = stage.current
    if (Math.abs(pose.t - looked.current) < 1500) return
    looked.current = pose.t
    const list = all.map((p) => ({ p, d: len(add(siteAt(p, pose.at), pose.global, -1)) })).filter((x) => x.d < 120_000).sort((a, b) => a.d - b.d).slice(0, 4).map((x) => x.p)
    if (list.length !== near.length || list.some((p, i) => p !== near[i])) setNear(list)
  })
  return <>{near.map((p) => <Site key={p.id} place={p} stage={stage} />)}</>
}
const hostOf = (p: MapPlace) => getBodies().find((b) => b.id === p.containerId)
const onGround = (p: MapPlace, host = hostOf(p)) => !!(p.localKm && host && (host.kind === 'planet' || host.kind === 'moon') && isSurfaceOffset(p.localKm, host))
export function siteAt(p: MapPlace, at: number): Vec {
  const host = hostOf(p)
  return host && onGround(p, host) ? localKmToGlobal(p.localKm!, host, at) : p.position
}
function Site({ place, stage }: { place: MapPlace; stage: React.MutableRefObject<Stage> }) {
  const group = useRef<THREE.Group>(null), shown = useRef(0), up = useRef(new THREE.Vector3(0, 1, 0))
  const host = useMemo(() => hostOf(place), [place])
  const ground = onGround(place, host)
  const id = hologramFor(place)
  useFrame(() => {
    const { pose, floor } = stage.current
    let at = siteAt(place, pose.at)
    if (ground && host) {
      const out = unit(add(at, host.position, -1))
      // It stands on the ground as drawn here, and near the ship that is where the radar puts it.
      if (pose.body?.id === host.id && nearGround(pose.height) > 0) at = add(host.position, out, floor * 1000)
      facing(out, up.current)
    }
    if (group.current) toView(add(at, pose.global, -1), group.current.position)
  }, -1)
  if (!id) return null
  const big = id === 'levski' ? (host?.radiusKm ?? 1) * 0.2 : id === 'city' ? 1.2 : ground ? 0.14 : 1.6
  return <group ref={group}><StationHologram id={id} radius={big} viewDistance={big * 7} shown={shown} highlight={0} up={ground ? up : undefined} /></group>
}

/** Light rushing past in quantum travel. */
function Quantum({ stage }: { stage: React.MutableRefObject<Stage> }) {
  const root = useRef<THREE.LineSegments>(null)
  const { geometry, material } = useMemo(() => {
    const COUNT = 900
    const at = new Float32Array(COUNT * 6), end = new Float32Array(COUNT * 2), seed = new Float32Array(COUNT * 2)
    for (let i = 0; i < COUNT; i++) {
      const angle = i * 2.399963, r = 3 + 60 * ((i * 0.618034) % 1) ** 1.6
      for (const k of [0, 1]) { at.set([Math.cos(angle) * r, Math.sin(angle) * r, 0], i * 6 + k * 3); end[i * 2 + k] = k; seed[i * 2 + k] = (i * 0.7548777) % 1 }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(at, 3))
    geometry.setAttribute('end', new THREE.BufferAttribute(end, 1))
    geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 1))
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, power: { value: 0 } },
      vertexShader: `attribute float end, seed; uniform float time, power; varying float a; varying float hue;
        void main() {
          float z = mod(seed * 900.0 + time * (260.0 + 240.0 * fract(seed * 7.3)), 900.0) - 450.0;
          a = (1.0 - end * 0.95) * (1.0 - smoothstep(280.0, 450.0, abs(z))) * power * (0.35 + 0.65 * fract(seed * 13.7));
          hue = fract(seed * 5.1);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, z - end * (8.0 + 70.0 * power), 1.0);
        }`,
      fragmentShader: `varying float a; varying float hue; void main() { gl_FragColor = vec4(mix(vec3(0.42, 0.7, 1.0), vec3(0.86, 0.95, 1.0), hue) * a, a); }`,
    })
    return { geometry, material }
  }, [])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
  useFrame(() => {
    if (!root.current) return
    const { track, pose, length, ms, still } = stage.current
    const leg = legAt(track, pose.t)
    root.current.visible = !!leg
    if (!leg) return
    material.uniforms.time.value = still ? 0 : ms / 1000
    material.uniforms.power.value = Math.min(smooth(pose.t, leg.from, leg.from + 900), 1 - smooth(pose.t, leg.to - 700, leg.to))
    root.current.scale.setScalar((length / 1000) * 0.5)
    root.current.quaternion.setFromUnitVectors(UP, facing(pose.forward).negate())
  })
  return <lineSegments ref={root} geometry={geometry} material={material} renderOrder={3} frustumCulled={false} />
}

export function ReplayScene({ stage }: { stage: React.MutableRefObject<Stage> }) {
  const brightness = useOverlayStore((s) => s.skyBrightness)
  const worlds = useMemo(() => getBodies().filter((b) => (b.kind === 'planet' || b.kind === 'moon') && b.radiusKm), [])
  const star = useMemo(() => getBodies().find((b) => b.kind === 'star'), [])
  return (
    <>
      <color attach="background" args={['#02050a']} />
      <ambientLight intensity={0.09} />
      <Suspense fallback={null}><UniverseBackdrop galaxy brightness={brightness} /></Suspense>
      {star && <Star body={star} stage={stage} />}
      {worlds.map((b) => <World key={b.id} body={b} stage={stage} />)}
      <Ground stage={stage} />
      <Path stage={stage} />
      <Sites stage={stage} />
      <Quantum stage={stage} />
      <Ship stage={stage} />
    </>
  )
}
