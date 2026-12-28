import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { SCENE_KM_PER_UNIT } from '@/data/stanton'
import { projectWorldPoint } from '@/map/localView'
import { DANGER } from '@/nav/danger'
import { toGlobe } from '@/nav/globeView'
import { useDangerAt } from '@/hooks/useDangerAt'
import { RADIUS_KM, levelOf, type Area } from '../../server/rules'

const RINGS = 14
const SIDES = 48

/**
 * One patch of ground for each area, solid in the middle and fading out at its edge. Patches that overlap add up,
 * so the places with the most reports are the strongest. Drawn as ground instead of a picture of the whole
 * world, which would be too coarse for 50 km on the larger planets.
 */
export function patches(areas: Area[], radiusKm: number) {
  const position: number[] = [], color: number[] = [], index: number[] = []
  const reach = Math.min(RADIUS_KM / radiusKm, Math.PI / 2)
  // Yellow first, so red shows over it.
  for (const area of [...areas].sort((a, b) => b.gone - a.gone)) {
    const centre = toGlobe(area.km)
    const side = new THREE.Vector3(0, 1, 0).cross(centre)
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0)
    side.normalize()
    const up = centre.clone().cross(side)
    const { r, g, b } = new THREE.Color(DANGER[levelOf(area)])
    const start = position.length / 3
    for (let ring = 0; ring <= RINGS; ring++) {
      const t = ring / RINGS
      const alpha = 0.6 * (1 - THREE.MathUtils.smoothstep(t, 0.35, 1))
      for (let i = 0; i < SIDES; i++) {
        const turn = (i / SIDES) * Math.PI * 2
        const p = centre.clone().multiplyScalar(Math.cos(t * reach))
          .addScaledVector(side, Math.sin(t * reach) * Math.cos(turn)).addScaledVector(up, Math.sin(t * reach) * Math.sin(turn))
        position.push(p.x, p.y, p.z)
        color.push(r, g, b, alpha)
        if (ring === RINGS) continue
        const a = start + ring * SIDES + i, next = start + ring * SIDES + ((i + 1) % SIDES)
        index.push(a, a + SIDES, next, next, a + SIDES, next + SIDES)
      }
    }
  }
  return { position, color, index }
}

/** Reported areas on one world's ground. Goes inside the group that turns with it. */
export function DangerGround({ bodyId, bodyKm, radius, dots = false }: { bodyId: string; bodyKm: number; radius: number; dots?: boolean }) {
  const areas = useDangerAt(bodyId)
  const geometry = useMemo(() => {
    const { position, color, index } = patches(areas, bodyKm)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 4))
    g.setIndex(index)
    return g
  }, [areas, bodyKm])
  useEffect(() => () => geometry.dispose(), [geometry])
  // The flight card only draws when asked.
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [geometry, invalidate])
  if (!areas.length) return null
  return (
    <>
      <mesh geometry={geometry} scale={radius * 1.0035} raycast={() => undefined} renderOrder={6.5}>
        <meshBasicMaterial vertexColors transparent depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      {dots && <Dots areas={areas} at={(a) => toGlobe(a.km).multiplyScalar(radius * 1.004).toArray()} />}
    </>
  )
}

/** A mark of the same size at any distance, so an area can be found from far out. */
function Dots({ areas, at }: { areas: Area[]; at: (a: Area) => number[] }) {
  return areas.map((a) => (
    <points key={a.id} position={at(a) as [number, number, number]} raycast={() => undefined} renderOrder={7} frustumCulled={false}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[ORIGIN, 3]} /></bufferGeometry>
      <pointsMaterial color={DANGER[levelOf(a)]} size={7} sizeAttenuation={false} depthWrite={false} toneMapped={false} />
    </points>
  ))
}
const ORIGIN = new Float32Array(3)

/** Reported areas away from the ground of any world. */
export function DangerInSpace() {
  const areas = useDangerAt(null)
  return areas.map((a) => {
    const at = projectWorldPoint(a.km.map((v) => v * 1000) as [number, number, number])
    return (
      <group key={a.id}>
        <mesh position={at} raycast={() => undefined} renderOrder={6.5}>
          <sphereGeometry args={[RADIUS_KM / SCENE_KM_PER_UNIT, 32, 24]} />
          <meshBasicMaterial color={DANGER[levelOf(a)]} transparent opacity={0.28} depthWrite={false} toneMapped={false} />
        </mesh>
        <Dots areas={[a]} at={() => at} />
      </group>
    )
  })
}
