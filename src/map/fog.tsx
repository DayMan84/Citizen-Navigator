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

function Waiting({ bodyId, system, radius }: { bodyId: string; system: string; radius: number }) {
  const mine = usePlaces((s) => s.mine)
  const review = usePlaces((s) => s.toReview)
  const points = useMemo(() => {
    const own = mine.filter((p) => p.state === 'waiting' || p.state === 'unsent'), known = new Set(own.map((p) => p.id))
    const all = [...own, ...review.filter((p) => p.state === 'waiting' && !known.has(p.id))].filter((p) => p.system === system && p.body === bodyId && p.frame === 'ground')
    return new Float32Array(all.flatMap((p) => toGlobe(p.km).multiplyScalar(radius * 1.004).toArray()))
  }, [mine, review, bodyId, system, radius])
  if (!points.length) return null
  return (
    <points key={points.join()} raycast={() => undefined} renderOrder={7} frustumCulled={false}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[points, 3]} /></bufferGeometry>
      <pointsMaterial color={WAITING} size={8} sizeAttenuation={false} depthWrite={false} toneMapped={false} />
    </points>
  )
}
