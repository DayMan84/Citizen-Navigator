import { useEffect, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { Billboard } from '@react-three/drei'
import * as THREE from 'three'
import { NO_ORE } from '@/data/ores'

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

  return mask && (
    <mesh raycast={() => undefined} renderOrder={2}>
      <sphereGeometry args={[radius * 1.002, 96, 64]} />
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
