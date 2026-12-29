import * as THREE from 'three'

/** Haze over a world on the flight card, lit like the ground under it. The big map works its air out per pixel, in air.tsx. */
export function Haze({ radius, color, amount }: { radius: number; color: string; amount: number }) {
  return (
    // The same sphere as the ore colours, drawn just before them, so the two never flicker.
    <mesh raycast={() => undefined} renderOrder={1}>
      <sphereGeometry args={[radius * 1.002, 96, 64]} />
      <meshLambertMaterial color={color} transparent opacity={amount} depthWrite={false} side={THREE.FrontSide} />
    </mesh>
  )
}
