import { useMemo } from 'react'
import * as THREE from 'three'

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

const ATMO_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uLight;
uniform float uStellar;
uniform float uIntensity;
uniform float uGlow;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vWorldNormal;
void main() {
  float rim = pow(1.0 - max(dot(vNormal, vView), 0.0), 2.4);
  float day = mix(1.0, smoothstep(-0.3, 0.35, dot(vWorldNormal, uLight)), uStellar);
  if (uGlow > 0.0) {
    // How far this line of sight passes from the middle of the world, in its radii.
    float c = max(dot(vNormal, vView), 0.0), past = (1.0 + uGlow) * sqrt(max(1.0 - c * c, 0.0));
    float over = clamp((past - 1.0) / uGlow, 0.0, 1.0);
    rim = past > 1.0 ? (1.0 - over) * (1.0 - over) : 0.6 * pow(past, 14.0);
  }
  float a = rim * uIntensity * (0.18 + 0.82 * day);
  gl_FragColor = vec4(uColor * (0.6 + 0.6 * day), a);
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

/** Fresnel atmosphere shell; in stellar lighting it fades toward the night side. */
export function AtmosphereShell({
  radius,
  color,
  lightDir,
  stellar,
  intensity = 0.95,
  glow = 0,
}: {
  radius: number
  color: string
  lightDir: THREE.Vector3
  stellar: boolean
  intensity?: number
  /** See `glow` of a body. */
  glow?: number
}) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: ATMO_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color(color) },
          uLight: { value: lightDir.clone() },
          uStellar: { value: stellar ? 1 : 0 },
          uIntensity: { value: intensity },
          uGlow: { value: glow },
        },
      }),
    [color, lightDir, stellar, intensity, glow],
  )
  return (
    <mesh raycast={() => undefined} material={material}>
      <sphereGeometry args={[radius * (1 + (glow || 0.05)), glow ? 128 : 48, glow ? 96 : 32]} />
    </mesh>
  )
}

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
  return (
    <mesh raycast={() => undefined} material={material}>
      <sphereGeometry args={[radius * 1.004, 48, 32]} />
    </mesh>
  )
}
