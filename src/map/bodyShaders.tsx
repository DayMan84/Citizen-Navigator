import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useNear } from '@/map/surfaceRelief'

const VERT = /* glsl */ `
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vWorldNormal;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * mv;
}
`

const NIGHT_FRAG = /* glsl */ `
uniform vec3 uLight;
uniform vec3 uColor;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vWorldNormal;
void main() {
  float ndl = dot(vWorldNormal, uLight);
  float night = smoothstep(0.08, -0.45, ndl);
  float rim = pow(1.0 - max(dot(vNormal, vView), 0.0), 1.6);
  float depth = 0.35 + 0.65 * smoothstep(0.0, -1.0, ndl);
  float a = night * (0.07 * depth + rim * 0.32);
  gl_FragColor = vec4(uColor, a);
}
`

/** Teal survey-scan tint over the night hemisphere (stellar lighting only). */
export function NightScanShell({ radius, lightDir }: { radius: number; lightDir: THREE.Vector3 }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: NIGHT_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uLight: { value: lightDir.clone() },
          uColor: { value: new THREE.Color('#2fe6d0') },
        },
      }),
    [lightDir],
  )
  const mesh = useRef<THREE.Mesh>(null)
  const near = useNear(mesh, radius)
  return (
    <mesh ref={mesh} raycast={() => undefined} material={material}>
      <sphereGeometry args={[radius * 1.004, near ? 384 : 48, near ? 192 : 32]} />
    </mesh>
  )
}
