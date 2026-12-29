import { useMemo, useEffect } from 'react'
import * as THREE from 'three'

/**
 * The air around a world, worked out for every pixel from how much of it lies along the line of sight. That keeps the
 * horizon smooth, and it works from orbit down to the ground. `AIR_GLSL` is used twice: `Sky` draws the air in front of
 * space, and the ground (surfaceRelief.tsx) mixes in the air between it and the camera.
 */

export type Air = {
  color: string
  /** How much the air hides the ground straight below, from orbit. */
  haze?: number
  /** How high it still shows over the edge, as a share of the radius. */
  glow?: number
}

/** Air of a world that nobody has set by hand: a thin veil. */
const HAZE = 0.05
const GLOW = 0.05
/** The air gets thinner upwards. This many times the height at which it is down to a third, there is none left to see. */
const TOP = 5.5

function measures(air: Air) {
  const down = -Math.log(1 - Math.min(air.haze ?? HAZE, 0.95))
  const scale = (air.glow ?? GLOW) / 4.5
  return { down, scale }
}

const AIR_GLSL = /* glsl */ `
/** What the air does to a line of sight: x straight down from orbit, y the height it thins over, z the top, all in radii. */
uniform vec3 uAir;
uniform vec3 uAirColor;
uniform vec3 uAirStar;
/** 1 when the light is even and there is no night. */
uniform float uAirEven;
/**
 * The air between a point and the camera, and how much of it is in daylight. Both are in radii from the middle of the
 * world. It starts at the point, as a far camera has too few digits left to say where the line passes.
 */
vec2 airAlong(vec3 from, vec3 back, float span) {
  float b = dot(from, back), top = 1.0 + uAir.z, inside = b * b - dot(from, from) + top * top;
  if (inside <= 0.0) return vec2(0.0);
  float start = max(-b - sqrt(inside), 0.0), size = (min(span, sqrt(inside) - b) - start) / 16.0;
  if (size <= 0.0) return vec2(0.0);
  vec3 star = normalize(mat3(viewMatrix) * uAirStar);
  float air = 0.0, lit = 0.0;
  for (int i = 0; i < 16; i++) {
    vec3 at = from + back * (start + size * (float(i) + 0.5));
    float far = length(at), here = exp(-max(far - 1.0, 0.0) / uAir.y);
    air += here;
    lit += here * smoothstep(-0.2, 0.3, dot(at, star) / far);
  }
  return vec2(air * size * uAir.x / uAir.y, mix(lit / max(air, 1e-6), 1.0, uAirEven));
}
/** 1 on the ground, 0 above the air. */
float airLow(vec3 from, vec3 back, float span) {
  return 1.0 - smoothstep(uAir.y * 0.5, uAir.z, length(from + back * span) - 1.0);
}
`

/** Uniforms for `AIR_GLSL`. Set them with `setAir`. */
export const airUniforms = () => ({
  uAir: { value: new THREE.Vector3(0, 1, 1) },
  uAirColor: { value: new THREE.Color() },
  uAirStar: { value: new THREE.Vector3(0, 1, 0) },
  uAirEven: { value: 1 },
})

export function setAir(uniforms: ReturnType<typeof airUniforms>, air: Air | undefined, star: THREE.Vector3 | undefined, even: boolean) {
  if (!air) {
    uniforms.uAir.value.set(0, 1, 1)
    return
  }
  const { down, scale } = measures(air)
  uniforms.uAir.value.set(down, scale, scale * TOP)
  uniforms.uAirColor.value.set(air.color)
  if (star) uniforms.uAirStar.value.copy(star)
  uniforms.uAirEven.value = even ? 1 : 0
}

export const GROUND_AIR_VERTEX = 'vAirAt = mat3(modelViewMatrix) * transformed;\n'
export const GROUND_AIR_HEAD = `varying vec3 vAirAt;\nuniform float uAirRadius;\n${AIR_GLSL}`
/** Goes in before the colour is written. Close to the ground it is held back, so that the way ahead can still be read. */
export const GROUND_AIR_BODY = /* glsl */ `
if (uAir.x > 0.0) {
  vec3 at = vAirAt / uAirRadius, back = normalize(vViewPosition);
  float span = length(vViewPosition) / uAirRadius;
  vec2 air = airAlong(at, back, span);
  // Towards the edge it gets as thick as the sky behind it, so that there is no step between them.
  float edge = 2.0 - smoothstep(0.0, 0.5, dot(normalize(at), back));
  float hides = 1.0 - exp(-air.x * mix(edge, 0.3, airLow(at, back, span)));
  outgoingLight = mix(outgoingLight, uAirColor * air.y, hides * mix(0.3, 1.0, air.y));
}
`

const VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uAirRadius;
varying vec3 vAirAt;
varying vec3 vToCamera;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vAirAt = mat3(modelViewMatrix) * position / uAirRadius;
  vToCamera = -mvPosition.xyz / uAirRadius;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
}
`
const FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vAirAt;
varying vec3 vToCamera;
${AIR_GLSL}
void main() {
  #include <logdepthbuf_fragment>
  float span = length(vToCamera);
  vec3 back = vToCamera / span;
  vec2 air = airAlong(vAirAt, back, span);
  // Air over dark space shows better than air over ground. Seen from the ground even thin air hides the stars, but it stays dark overhead and is brightest along the horizon.
  float low = airLow(vAirAt, back, span), fuller = max(2.0, 4.0 / sqrt(uAir.x));
  float hides = (1.0 - exp(-air.x * mix(2.0, fuller, low))) * mix(0.06, 1.0, air.y);
  float bright = mix(1.0, mix(0.22, 1.0, 1.0 - exp(-air.x * 2.0)), low);
  if (hides < 0.002) discard;
  gl_FragColor = vec4(uAirColor * bright * air.y, hides);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/** The air in front of space. The far side of its ball is drawn, so the camera can be inside, and the ground covers the rest. */
export function Sky({ radius, air, star, even }: { radius: number; air: Air; star: THREE.Vector3; even: boolean }) {
  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...airUniforms(), uAirRadius: { value: 1 } },
    side: THREE.BackSide, transparent: true, depthWrite: false,
  }), [])
  useEffect(() => () => material.dispose(), [material])
  setAir(material.uniforms as ReturnType<typeof airUniforms>, air, star, even)
  material.uniforms.uAirRadius.value = radius
  return (
    // After the stars, and before every line, name and marker.
    <mesh raycast={() => undefined} material={material} renderOrder={-0.5}>
      <sphereGeometry args={[radius * (1 + measures(air).scale * TOP), 96, 64]} />
    </mesh>
  )
}
