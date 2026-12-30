import { Line } from '@react-three/drei'
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { getBody, toScene, type MapPlace } from '@/data/stanton'
import { absoluteSceneToRelative, getSceneOriginVersion, subscribeSceneOrigin } from '@/map/sceneOrigin'
import { useShown } from '@/map/known'
import { traffic } from '@/nav/passengerFlights'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { nextBoardMs } from '@/store/passengerStore'
import { useSystemStore } from '@/store/systemStore'

/** Cells along each side of the texture. The shader smooths them away. */
const CELLS = 144
const ARCS = 26
const none = () => undefined

type Vec = [number, number, number]
type Busy = ReturnType<typeof traffic>

/** The world a port belongs to, whose own dot is where the traffic gathers from this far out. */
function hubOf(p: MapPlace): MapPlace {
  let at = p
  for (let i = 0; i < 4; i++) {
    const up = getBody(at.kind === 'moon' ? at.parentId ?? '' : at.containerId ?? '')
    if (!up || up.kind === 'star') break
    at = up
  }
  return at
}

/** How busy each cell of the system's plane is, from 0 to 1, and the busiest ways between worlds. */
export function gridOf(busy: Busy) {
  const spots = busy.map((b) => ({ ...b, at: toScene(b.port.place.position) }))
  const half = Math.max(1, ...spots.map((s) => Math.max(Math.abs(s.at[0]), Math.abs(s.at[2])))) * 1.12
  const cell = (2 * half) / CELLS
  const heat = new Float32Array(CELLS * CELLS)
  const blob = (x: number, z: number, amount: number, spread: number) => {
    const cx = (x + half) / cell - 0.5, cz = (z + half) / cell - 0.5, reach = Math.ceil(spread * 3)
    for (let i = Math.max(0, Math.round(cz) - reach); i <= Math.min(CELLS - 1, Math.round(cz) + reach); i++)
      for (let k = Math.max(0, Math.round(cx) - reach); k <= Math.min(CELLS - 1, Math.round(cx) + reach); k++)
        heat[i * CELLS + k] += amount * Math.exp(-((i - cz) ** 2 + (k - cx) ** 2) / (2 * spread * spread))
  }
  const ways = new Map<string, { from: Vec; to: Vec; weight: number }>()
  for (const s of spots) {
    // The more flights leave a place, the brighter it is and the wider it glows.
    blob(s.at[0], s.at[2], s.flights * 0.12, 1.1)
    blob(s.at[0], s.at[2], s.flights * 0.022, 4)
    const home = hubOf(s.port.place)
    for (const r of s.routes) {
      const to = toScene(r.to.place.position), away = hubOf(r.to.place)
      const steps = Math.max(1, Math.round(Math.hypot(to[0] - s.at[0], to[2] - s.at[2]) / cell))
      for (let i = 1; i < steps; i++) blob(s.at[0] + ((to[0] - s.at[0]) * i) / steps, s.at[2] + ((to[2] - s.at[2]) * i) / steps, r.weight * 0.035, 0.9)
      if (home.id === away.id) continue
      const [a, b] = [home, away].sort((x, y) => (x.id < y.id ? -1 : 1)), key = `${a.id}|${b.id}`
      const way = ways.get(key) ?? { from: toScene(a.position), to: toScene(b.position), weight: 0 }
      way.weight += r.weight
      ways.set(key, way)
    }
  }
  // Half floats, because 256 steps would show as rings in a wide glow.
  const data = Uint16Array.from(heat, (h) => THREE.DataUtils.toHalfFloat(1 - Math.exp(-h * 0.6)))
  const arcs = [...ways.values()].sort((a, b) => b.weight - a.weight).slice(0, ARCS)
  return { half, data, arcs, most: Math.max(0.001, ...arcs.map((a) => a.weight)) }
}

const vertexShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
}`
const fragmentShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D heat;
uniform float cells;
varying vec2 vUv;
// Cubic smoothing from four linear samples, so the cells of the texture never show.
float smoothHeat(vec2 uv) {
  vec2 at = uv * cells - 0.5, base = floor(at), f = at - base;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 low = w0 + w1, high = w2 + w3;
  vec2 a = (base - 0.5 + w1 / low) / cells, b = (base + 1.5 + w3 / high) / cells;
  return low.y * (low.x * texture2D(heat, a).r + high.x * texture2D(heat, vec2(b.x, a.y)).r)
    + high.y * (low.x * texture2D(heat, vec2(a.x, b.y)).r + high.x * texture2D(heat, b).r);
}
void main() {
  #include <logdepthbuf_fragment>
  float h = smoothHeat(vUv);
  if (h < 0.002) discard;
  vec3 colour = mix(vec3(0.02, 0.30, 0.15), vec3(0.10, 0.80, 0.36), smoothstep(0.0, 0.45, h));
  colour = mix(colour, vec3(0.55, 1.0, 0.72), smoothstep(0.45, 0.75, h));
  colour = mix(colour, vec3(1.0), smoothstep(0.75, 0.97, h));
  float alpha = 0.14 * smoothstep(0.0, 0.12, h) + 0.5 * smoothstep(0.0, 0.8, h);
  gl_FragColor = vec4(colour, alpha);
}`

/** Where virtual passengers are waiting and which way they fly, as a glow on the system's plane. */
export function PassengerTraffic() {
  const on = useOverlayStore((s) => s.passengers && s.showTraffic)
  // Near one world the plane would only cut through it.
  const away = useNavStore((s) => Boolean(s.focusRequest))
  return on && !away ? <Traffic /> : null
}

function Traffic() {
  const system = useSystemStore((s) => s.systemId)
  const shown = useShown()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setTimeout(() => setNow(Date.now()), nextBoardMs(Date.now()) + 50)
    return () => window.clearTimeout(timer)
  }, [now])
  const [origin, setOrigin] = useState(getSceneOriginVersion)
  useEffect(() => subscribeSceneOrigin(() => setOrigin(getSceneOriginVersion())), [])
  const grid = useMemo(() => {
    void system
    // A place still under the fog must not give itself away by its lights.
    return gridOf(traffic(now).filter((b) => shown(b.port.place)).map((b) => ({ ...b, routes: b.routes.filter((r) => shown(r.to.place)) })))
  }, [now, system, shown])
  const material = useMemo(() => {
    const heat = new THREE.DataTexture(grid.data, CELLS, CELLS, THREE.RedFormat, THREE.HalfFloatType)
    heat.minFilter = heat.magFilter = THREE.LinearFilter
    heat.needsUpdate = true
    return new THREE.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending,
      uniforms: { heat: { value: heat }, cells: { value: CELLS } } })
  }, [grid])
  useEffect(() => () => { (material.uniforms.heat.value as THREE.Texture).dispose(); material.dispose() }, [material])
  // Rows of the grid run along +z of the map.
  const geometry = useMemo(() => {
    const h = grid.half
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-h, 0, -h, h, 0, -h, h, 0, h, -h, 0, h], 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
    g.setIndex([0, 2, 1, 0, 3, 2])
    return g
  }, [grid])
  useEffect(() => () => geometry.dispose(), [geometry])
  const arcs = useMemo(() => grid.arcs.map(({ from, to, weight }) => {
    const span = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
    const middle = new THREE.Vector3((from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + span * 0.32, (from[2] + to[2]) / 2)
    return { points: new THREE.QuadraticBezierCurve3(new THREE.Vector3(...from), middle, new THREE.Vector3(...to)).getPoints(40), share: weight / grid.most }
  }), [grid])
  void origin
  return (
    <group position={absoluteSceneToRelative([0, 0, 0])}>
      <mesh geometry={geometry} material={material} raycast={none} renderOrder={-2} frustumCulled={false} />
      {arcs.map(({ points, share }, i) => <Line key={i} points={points} color="#4dff9a" transparent opacity={0.16 + 0.5 * share} lineWidth={0.8 + 1.2 * share} depthWrite={false} raycast={none} renderOrder={-1} />)}
    </group>
  )
}
