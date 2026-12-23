import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useThree } from '@react-three/fiber'

/** Darkens the half of the flight card's globe that faces away from the sun, with a soft edge for twilight. */
export function NightShade({ sun }: { sun: THREE.Vector3 }) {
  const invalidate = useThree((s) => s.invalidate)
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uSun: { value: new THREE.Vector3(1, 0, 0) } },
        vertexShader: 'varying vec3 vUp; void main() { vUp = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader:
          'uniform vec3 uSun; varying vec3 vUp; void main() { float h = dot(normalize(vUp), uSun); gl_FragColor = vec4(0.0, 0.01, 0.04, 0.72 * smoothstep(0.03, -0.12, h)); }',
      }),
    [],
  )
  useEffect(() => () => material.dispose(), [material])
  useEffect(() => {
    material.uniforms.uSun.value.copy(sun)
    invalidate()
  }, [material, sun, invalidate])
  return (
    <mesh material={material} renderOrder={5}>
      <sphereGeometry args={[1.02, 96, 64]} />
    </mesh>
  )
}
