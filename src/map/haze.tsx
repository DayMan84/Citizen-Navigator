import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

const _centre = new THREE.Vector3()

/**
 * Air thick enough to colour a world seen from orbit, lit like the ground under it.
 * `clears` thins it as the camera comes down, so the ground can still be read up close.
 */
export function Haze({ radius, color, amount, clears = false }: { radius: number; color: string; amount: number; clears?: boolean }) {
  const mesh = useRef<THREE.Mesh>(null)
  useFrame(({ camera }) => {
    if (!clears || !mesh.current) return
    const height = camera.position.distanceTo(mesh.current.getWorldPosition(_centre)) / radius - 1
    ;(mesh.current.material as THREE.Material).opacity = amount * (0.3 + 0.7 * THREE.MathUtils.smoothstep(height, 0.1, 1.2))
  })
  return (
    // The same sphere as the ore colours, drawn just before them, so the two never flicker.
    <mesh ref={mesh} raycast={() => undefined} renderOrder={1}>
      <sphereGeometry args={[radius * 1.002, 96, 64]} />
      <meshLambertMaterial color={color} transparent opacity={amount} depthWrite={false} />
    </mesh>
  )
}
