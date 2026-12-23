import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useOverlayStore } from '@/store/overlayStore'

/**
 * Relief shading for planets and moons, worked out on the graphics card in two layers:
 *
 * 1. Landforms, estimated from the shading of the surface map. Colour is only a hint of shape, so
 *    this follows the real ground pattern but is not measured height.
 * 2. Ground detail finer than the map can hold. It is invented, and each octave is only
 *    calculated once it is bigger than a pixel, so distant worlds cost almost nothing.
 *
 * To use real heights later, give `landSlope` a height map in place of the surface map.
 */
const STRENGTH: Record<string, number> = { gas: 0, city: 0.45, ice: 0.8 }

/** Smooth 3D noise with its slope, shared with the clouds. */
export const NOISE_GLSL = /* glsl */ `
float cellValue(ivec3 c) {
  uvec3 q = uvec3(c) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint n = (q.x ^ q.y ^ q.z) * 1597334673u;
  n ^= n >> 15;
  return float((n * 2246822519u) >> 8) / 16777215.0;
}
/** Value noise. x is the value, yzw its slope. */
vec4 noiseSlope(vec3 p) {
  vec3 f = floor(p);
  ivec3 i = ivec3(f);
  vec3 w = p - f;
  vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
  vec3 du = 30.0 * w * w * (w * (w - 2.0) + 1.0);
  float a = cellValue(i);
  float b = cellValue(i + ivec3(1, 0, 0));
  float c = cellValue(i + ivec3(0, 1, 0));
  float d = cellValue(i + ivec3(1, 1, 0));
  float e = cellValue(i + ivec3(0, 0, 1));
  float g = cellValue(i + ivec3(1, 0, 1));
  float h = cellValue(i + ivec3(0, 1, 1));
  float k = cellValue(i + ivec3(1, 1, 1));
  float kx = b - a, ky = c - a, kz = e - a;
  float kxy = a - b - c + d, kyz = a - c - e + h, kzx = a - b - e + g;
  float kxyz = -a + b + c - d + e - g - h + k;
  return vec4(
    a + kx * u.x + ky * u.y + kz * u.z + kxy * u.x * u.y + kyz * u.y * u.z + kzx * u.z * u.x + kxyz * u.x * u.y * u.z,
    du * vec3(
      kx + kxy * u.y + kzx * u.z + kxyz * u.y * u.z,
      ky + kyz * u.z + kxy * u.x + kxyz * u.z * u.x,
      kz + kzx * u.x + kyz * u.y + kxyz * u.x * u.y
    )
  );
}
`

const VERTEX_HEAD = /* glsl */ `
varying vec3 vBall;
varying vec4 vMapAxes;
`
const VERTEX_BODY = /* glsl */ `
vBall = normalize(position);
vMapAxes = vec4((mapTransform * vec3(1.0, 0.0, 0.0)).xy, (mapTransform * vec3(0.0, 1.0, 0.0)).xy);
`
const FRAGMENT_HEAD = /* glsl */ `
uniform mat3 normalMatrix;
uniform float uRelief;
uniform float uHill;
varying vec3 vBall;
varying vec4 vMapAxes;

const mat3 TURN = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);

${NOISE_GLSL}float landHeight(vec2 uv, float lod) {
  return sqrt(dot(textureLod(map, uv, lod).rgb, vec3(0.3, 0.59, 0.11)));
}
/** Rise to the east and north across a couple of map pixels. */
vec2 landSlope(vec2 uv, vec2 east, vec2 north, float lod) {
  return vec2(
    landHeight(uv + east, lod) - landHeight(uv - east, lod),
    landHeight(uv + north, lod) - landHeight(uv - north, lod)
  );
}
`
const FRAGMENT_BODY = /* glsl */ `
if (uRelief > 0.0) {
  vec3 up = normalize(vBall);
  vec3 ball = up;
  float ring = sqrt(max(1.0 - ball.y * ball.y, 1e-6));
  vec3 eastDir = vec3(ball.z, 0.0, -ball.x) / ring;
  vec3 northDir = vec3(-ball.y * ball.x / ring, ring, -ball.y * ball.z / ring);
  vec3 tilt = vec3(0.0);
  float footprint = length(fwidth(ball)) + 1e-9;

  float mapWidth = float(textureSize(map, 0).x);
  if (mapWidth > 64.0) {
    float texel = 6.2831853 / mapWidth;
    // The map squeezes together at the poles, where east-west slopes would turn into spokes.
    float polar = smoothstep(0.12, 0.4, ring);
    for (int i = 0; i < 2; i++) {
      float lod = max(log2(footprint / texel), 1.0) + float(i) * 2.0;
      float reach = texel * exp2(lod);
      vec2 east = vMapAxes.xy * (reach / (6.2831853 * max(ring, 0.12)));
      vec2 north = vMapAxes.zw * (reach / 3.1415927);
      vec2 s = landSlope(vMapUv, east, north, lod) * (i == 0 ? 3.4 : 2.4);
      s /= 1.0 + length(s) * 1.1;
      tilt += (eastDir * s.x + northDir * s.y) * polar;
    }
    // Detail starts where the map runs out and gets finer all the way down.
    float cells = mapWidth / 34.0;
    // Some regions are rough and others smooth, or the whole world looks like cobbles.
    float rough = smoothstep(0.3, 0.72, noiseSlope(ball * 23.0).x * 0.6 + noiseSlope(ball * 71.0 + 5.0).x * 0.4);
    float weight = mix(0.1, 0.36, rough);
    float grain = 0.0;
    // Each octave is turned, or the noise grid shows up as square blocks.
    mat3 turn = TURN;
    for (int i = 0; i < 9; i++) {
      float shown = 1.0 - smoothstep(0.16, 0.42, footprint * cells);
      if (shown <= 0.0) break;
      vec4 n = noiseSlope(turn * ball * cells + float(i) * 17.3);
      n.yzw = n.yzw * turn;
      turn = turn * TURN;
      // Folding the noise turns round bumps into ridge lines and gullies.
      float fold = n.x - 0.5;
      float side = clamp(fold * 9.0, -1.0, 1.0);
      vec3 ridge = -side * n.yzw;
      tilt += mix(n.yzw * 0.55, ridge * 0.95, i < 5 ? 0.75 : 0.35) * weight * shown;
      grain += (0.25 - abs(fold)) * weight * shown;
      // Let the next octave lean on this one so the pattern does not repeat at every size.
      ball += n.yzw * (0.1 / cells) * shown;
      cells *= 2.17;
      weight *= 0.87;
    }
    diffuseColor.rgb *= clamp(1.0 + grain * 0.42, 0.6, 1.4);
  }
  tilt -= up * dot(tilt, up);
  // Map-style hill shading, lit from the north-west. It keeps relief readable when the light is flat.
  float lit = dot(tilt, eastDir * 0.75 - northDir * 0.66) * uRelief;
  diffuseColor.rgb *= clamp(1.0 + uHill * lit / (1.0 + abs(lit)), 0.35, 1.7);
  normal = normalize(normal - normalMatrix * tilt * uRelief / max(length(normalMatrix * up), 1e-9));
}
`

type Surface = {
  map: THREE.Texture
  kind: string
  enabled: boolean
  /** Shade hills like a printed map, whatever the map's lighting setting. */
  evenLight?: boolean
}

function ReliefMaterial({ map, kind, enabled, evenLight = false }: Surface) {
  const strength = enabled ? (STRENGTH[kind] ?? 1) : 0
  const flatLight = useOverlayStore((s) => s.lighting === 'survey') || evenLight
  const uniform = useMemo(() => ({ value: 0 }), [])
  const hill = useMemo(() => ({ value: 0 }), [])
  uniform.value = strength
  hill.value = flatLight ? 1.5 : 0.35
  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.62, metalness: 0.06 })
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uRelief = uniform
      shader.uniforms.uHill = hill
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>' + VERTEX_HEAD)
        .replace('#include <begin_vertex>', '#include <begin_vertex>' + VERTEX_BODY)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>' + FRAGMENT_HEAD)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + FRAGMENT_BODY)
    }
    m.map = map
    m.customProgramCacheKey = () => 'surface-relief-4'
    return m
    // The map is swapped in below without a rebuild.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniform, hill])
  useEffect(() => () => material.dispose(), [material])
  // Relief-shaded ground reads as rock and dust, so it should not shine like a polished ball.
  material.roughness = strength > 0 ? 0.92 : 0.62
  material.metalness = strength > 0 ? 0 : 0.06
  material.map = map
  return <primitive object={material} attach="material" />
}

const _at = new THREE.Vector3()

/** The ground itself. Close views get a rounder ball, because the coarse one shows flat facets there. */
export function ReliefBall({ radius, ...material }: { radius: number } & Surface) {
  const mesh = useRef<THREE.Mesh>(null)
  const [near, setNear] = useState(false)
  useFrame(({ camera }) => {
    if (!mesh.current) return
    const distance = camera.position.distanceTo(mesh.current.getWorldPosition(_at)) / radius
    if (near ? distance > 3.4 : distance < 3) setNear(!near)
  })
  return (
    <mesh ref={mesh} raycast={() => undefined}>
      <sphereGeometry args={near ? [radius, 384, 192] : [radius, 64, 64]} />
      <ReliefMaterial {...material} />
    </mesh>
  )
}
