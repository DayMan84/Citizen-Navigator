import { useEffect, useMemo, useRef, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { Billboard } from '@react-three/drei'
import * as THREE from 'three'
import { NO_ORE } from '@/data/ores'
import { HEAT_SIZE, OTHERS, heatPixels } from '@/nav/findHeat'
import { useNear } from '@/map/surfaceRelief'
import { toGlobe } from '@/nav/globeView'
import type { OreSpot } from '@/store/sharedOreStore'

const masks = new Map<string, Promise<THREE.Texture | null>>()

function loadMask(bodyId: string) {
  const hit = masks.get(bodyId)
  if (hit) return hit
  const mask = new THREE.TextureLoader().loadAsync(`/data/ore-zones/${bodyId}.png`).then(
    (tex) => {
      tex.wrapS = THREE.RepeatWrapping
      // Same alignment as the surface maps (see applyScEquirectAlignment).
      tex.offset.x = -0.25
      tex.anisotropy = 8
      return tex
    },
    () => {
      console.warn(`Ore zones for ${bodyId} did not load`)
      masks.delete(bodyId)
      return null
    },
  )
  masks.set(bodyId, mask)
  return mask
}

const grey = new THREE.Color(NO_ORE)
const others = new THREE.Color(OTHERS).toArray()

/** Paint the marked ground grey instead of the ore's colour. */
function greyZones(shader: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }) {
  shader.uniforms.noOre = { value: grey }
  shader.fragmentShader = `uniform vec3 noOre;\n${shader.fragmentShader}`.replace(
    '#include <alphamap_fragment>',
    'diffuseColor = mix(diffuseColor, vec4(noOre, 0.8), texture2D(alphaMap, vAlphaMapUv).g);',
  )
}

/**
 * Ore colour over the ground known to have it, and grey over the ground known not to.
 * Only for worlds with a zone map: anywhere else a tint would claim the ore is everywhere.
 */
export function OreTint({ bodyId, radius, color }: { bodyId: string; radius: number; color: string }) {
  const [mask, setMask] = useState<THREE.Texture | null>(null)
  useEffect(() => {
    setMask(null)
    let on = true
    void loadMask(bodyId).then((tex) => on && setMask(tex))
    return () => { on = false }
  }, [bodyId])
  // The flight card only draws when asked.
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [mask, color, invalidate])

  const mesh = useRef<THREE.Mesh>(null)
  const near = useNear(mesh, radius)
  return mask && (
    <mesh ref={mesh} raycast={() => undefined} renderOrder={2}>
      <sphereGeometry args={[radius * 1.002, near ? 384 : 96, near ? 192 : 64]} />
      <meshBasicMaterial color={color} alphaMap={mask} onBeforeCompile={greyZones} transparent opacity={0.34} depthWrite={false} toneMapped={false} />
    </mesh>
  )
}

/** A ring in the ore's colour round a world that has it somewhere, leaving the ground as it is. */
export function OreRing({ radius, color }: { radius: number; color: string }) {
  return (
    <Billboard>
      <mesh raycast={() => undefined}>
        <ringGeometry args={[radius * 1.1, radius * 1.14, 96]} />
        <meshBasicMaterial color={color} transparent opacity={0.9} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
    </Billboard>
  )
}

/** Finds by this player and others, shaded from blue for a lone one to red where several are close together. */
export function FoundOre({ finds, radius, opacity = 0.6, dots = false }: { finds: OreSpot[]; radius: number; opacity?: number; dots?: boolean }) {
  const spots = useMemo(() => finds.map((f) => toGlobe(f.localKm)), [finds])
  const map = useMemo(() => {
    const tex = new THREE.DataTexture(heatPixels(spots.map(({ x, y, z }, i) => ({ x, y, z, w: finds[i].weight }))), HEAT_SIZE.width, HEAT_SIZE.height)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.wrapS = THREE.RepeatWrapping
    tex.minFilter = tex.magFilter = THREE.LinearFilter
    tex.needsUpdate = true
    return tex
  }, [spots, finds])
  useEffect(() => () => map.dispose(), [map])
  const points = useMemo(() => new Float32Array(spots.flatMap((p) => p.clone().multiplyScalar(radius * 1.004).toArray())), [spots, radius])
  // White for the player's own, pink for everyone else's.
  const shades = useMemo(() => new Float32Array(finds.flatMap((f) => (f.mine ? [1, 1, 1] : others))), [finds])
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [map, opacity, invalidate])
  const mesh = useRef<THREE.Mesh>(null)
  const near = useNear(mesh, radius)
  return (
    <>
      {/* Above the night side's shading, which would hide the colours. */}
      <mesh ref={mesh} raycast={() => undefined} renderOrder={6}>
        <sphereGeometry args={[radius * 1.003, near ? 384 : 96, near ? 192 : 64]} />
        <meshBasicMaterial map={map} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
      </mesh>
      {dots && (
        <points key={map.uuid} raycast={() => undefined} renderOrder={7} frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[points, 3]} />
            <bufferAttribute attach="attributes-color" args={[shades, 3]} />
          </bufferGeometry>
          <pointsMaterial vertexColors transparent size={4} sizeAttenuation={false} depthWrite={false} toneMapped={false} />
        </points>
      )}
    </>
  )
}
