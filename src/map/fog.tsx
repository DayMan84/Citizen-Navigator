import { useEffect, useMemo, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { MapPlace } from '@/data/stanton'
import { useNear } from '@/map/surfaceRelief'
import { toGlobe } from '@/nav/globeView'
import { GRID, MOST_RADIUS_KM, fogPixels, strokeCells } from '@/nav/ground'
import type { Stroke } from '@/nav/survey'
import { useJournal } from '@/store/journalStore'
import { usePlaces } from '@/store/placeStore'
import { useSurvey } from '@/store/surveyStore'
import { useSystemStore } from '@/store/systemStore'

/** Places that wait for the map owner's approval. */
export const WAITING = '#ffc14d'

const covered = new WeakMap<Stroke[], Uint8Array>()
/** The ground that shared maps cover. Worked out once for each map. */
function sharedCells(strokes: Stroke[], radiusKm: number) {
  let cells = covered.get(strokes)
  if (!cells) covered.set(strokes, (cells = strokeCells(strokes, radiusKm)))
  return cells
}

/** The fog of exploration over one world. Goes inside the group that turns with it. */
export function FogGround({ body, radius, dots = false }: { body: MapPlace; radius: number; dots?: boolean }) {
  const on = useJournal((s) => s.fog && s.state === 'ready')
  return on && body.shape !== 'asteroid' && body.radiusKm && body.radiusKm <= MOST_RADIUS_KM ? <Fog body={body} radius={radius} dots={dots} /> : null
}

function Fog({ body, radius, dots }: { body: MapPlace; radius: number; dots: boolean }) {
  const system = useSystemStore((s) => s.systemId)
  const key = `${system}/${body.id}`
  // The cells are changed in place, so their area tells when to draw them again.
  const km2 = useJournal((s) => s.journal.worlds[key]?.km2 ?? 0)
  const cells = useJournal((s) => s.journal.worlds[key]?.cells)
  const strokes = useSurvey((s) => s.shared[body.id]?.strokes)
  const map = useMemo(() => {
    const tex = new THREE.DataTexture(fogPixels(cells, strokes && sharedCells(strokes, body.radiusKm!)), GRID.width, GRID.height)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.wrapS = THREE.RepeatWrapping
    tex.minFilter = tex.magFilter = THREE.LinearFilter
    tex.needsUpdate = true
    return tex
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cells, km2, strokes, body])
  useEffect(() => () => map.dispose(), [map])
  // The flight card only draws when asked.
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => { invalidate(); return () => invalidate() }, [map, invalidate])
  const mesh = useRef<THREE.Mesh>(null)
  const near = useNear(mesh, radius)
  return (
    <>
      <mesh ref={mesh} raycast={() => undefined} renderOrder={5.5}>
        <sphereGeometry args={[radius * 1.0025, near ? 384 : 96, near ? 192 : 64]} />
        <meshBasicMaterial map={map} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      {dots && <Waiting bodyId={body.id} system={system} radius={radius} />}
    </>
  )
}

/**
 * A round dot with a dark rim. It is transparent, so that it is drawn after the fog and not under it. It is moved
 * towards the camera, which keeps its place on the screen, so that hills do not cover it. The far side stays hidden.
 */
const DOT = {
  uniforms: { color: { value: new THREE.Color(WAITING) }, radius: { value: 1 }, size: { value: 13 } },
  vertexShader: `
    uniform float radius; uniform float size;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      vec3 centre = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      float away = length(mvPosition.xyz);
      bool front = dot(mvPosition.xyz - centre, -mvPosition.xyz) > 0.0;
      mvPosition.xyz *= 1.0 - min(0.5, 0.04 * radius / away);
      gl_Position = front ? projectionMatrix * mvPosition : vec4(2.0, 2.0, 2.0, 1.0);
      // Smaller on a globe that is itself small.
      gl_PointSize = size * clamp(radius / length(centre) * 8.0, 0.3, 1.0);
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: `
    uniform vec3 color;
    #include <common>
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      float r = length(gl_PointCoord - 0.5) * 2.0;
      float soft = fwidth(r);
      gl_FragColor = vec4(mix(color, vec3(0.01, 0.02, 0.04), smoothstep(0.7 - soft, 0.7, r)), 1.0 - smoothstep(1.0 - soft, 1.0, r));
      #include <colorspace_fragment>
    }`,
}
function Waiting({ bodyId, system, radius }: { bodyId: string; system: string; radius: number }) {
  const mine = usePlaces((s) => s.mine)
  const review = usePlaces((s) => s.toReview)
  const points = useMemo(() => {
    const own = mine.filter((p) => p.state === 'waiting' || p.state === 'unsent'), known = new Set(own.map((p) => p.id))
    const all = [...own, ...review.filter((p) => p.state === 'waiting' && !known.has(p.id))].filter((p) => p.system === system && p.body === bodyId && p.frame === 'ground')
    return new Float32Array(all.flatMap((p) => toGlobe(p.km).multiplyScalar(radius).toArray()))
  }, [mine, review, bodyId, system, radius])
  const dpr = useThree((s) => s.viewport.dpr)
  const dot = useMemo(() => ({ ...DOT, uniforms: THREE.UniformsUtils.clone(DOT.uniforms) }), [])
  if (!points.length) return null
  return (
    <points key={points.join()} raycast={() => undefined} renderOrder={7} frustumCulled={false}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[points, 3]} /></bufferGeometry>
      <shaderMaterial args={[dot]} uniforms-radius-value={radius} uniforms-size-value={13 * dpr} transparent depthWrite={false} toneMapped={false} />
    </points>
  )
}
