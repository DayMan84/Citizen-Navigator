import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useOverlayStore } from '@/store/overlayStore'
import { airUniforms, GROUND_AIR_BODY, GROUND_AIR_HEAD, GROUND_AIR_VERTEX, setAir, type Air } from '@/map/air'
import { SurveyDetail } from '@/map/surveyDetail'
import { setSurvey, surveyUniforms } from '@/map/surveyShown'
import { groundInView } from '@/map/surveyWant'
import { toGlobe } from '@/nav/globeView'
import { NOISE_GLSL, SURVEY_GLSL } from '@/map/surveyGlsl'
import { useSurvey, weight, surveyNow, useSurveyLayer } from '@/store/surveyStore'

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

const VERTEX_HEAD = /* glsl */ `
uniform sampler2D uHeights;
uniform float uCell;
uniform float uHeightAlpha;
uniform sampler2D uFog;
varying vec2 vFogUv;
varying vec3 vBall;
varying vec4 vMapAxes;
`
const VERTEX_BODY = /* glsl */ `
vBall = normalize(position);
vFogUv = uv;
if (uCell > 0.0 && uHeightAlpha > 0.0) {
  float worldM = uCell * float(textureSize(uHeights, 0).x) / 6.2831853;
  vec2 coord = uv;
  if (abs(vBall.y) > 0.9999999) coord.x = 0.5;
  float offsetM = textureLod(uHeights, coord, 0.0).r;
  // Under the fog the ground is flat, or hills would show along the edge of the globe.
  transformed += position * uHeightAlpha * clamp(offsetM / worldM, -0.05, 0.05) * (1.0 - textureLod(uFog, uv, 0.0).a);
}
vMapAxes = vec4((mapTransform * vec3(1.0, 0.0, 0.0)).xy, (mapTransform * vec3(0.0, 1.0, 0.0)).xy);
`
const FRAGMENT_HEAD = /* glsl */ `
uniform mat3 normalMatrix;
uniform float uRelief;
uniform float uHill;
uniform sampler2D uFog;
varying vec2 vFogUv;
varying vec3 vBall;
varying vec4 vMapAxes;

const mat3 TURN = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);

${NOISE_GLSL}${SURVEY_GLSL}
/** The middle of the sharp square, and east and north there. */
uniform vec3 uFineUp;
uniform vec3 uFineEast;
uniform vec3 uFineNorth;
vec2 surveyAt(vec3 ball) {
  if (uFine.x <= 0.0 || dot(ball, uFineUp) < 0.5) return vec2(2.0);
  vec3 d = ball - uFineUp;
  return vec2(dot(d, uFineEast), dot(d, uFineNorth)) / uFine.x;
}
vec2 surveyUv(vec3 ball) {
  return vec2(atan(-ball.z, ball.x) / 6.2831853 + 0.5, asin(clamp(ball.y, -1.0, 1.0)) / 3.1415927 + 0.5);
}
float landHeight(vec2 uv, float lod) {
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
const FRAGMENT_PAINT = /* glsl */ `
Painted painted = Painted(vec3(0.0), 0.0, vec2(0.0), 0.0, 0.0);
vec3 climb = vec3(0.0);
vec2 own = vec2(0.0);
float kept = 1.0, stands = 0.0;
vec4 crags = vec4(0.0);
float raisedBy = 0.0;
if (uCell > 0.0) {
  vec3 up = normalize(vBall);
  vec3 dir = vec3(up.x, -up.z, up.y);
  vec2 at = surveyAt(up), uv = surveyUv(up);
  float footprint = length(fwidth(up));
  float ring = sqrt(max(1.0 - up.y * up.y, 1e-6));
  climb = surveyClimb(uv, at, ring, footprint) * vec3(vec2(uHeightAlpha), 1.0);
  stands = surveyStands(uv, at, ring, footprint) * uHeightAlpha;
  kept = surveyKept(uv, at);
  // The picture has light and shadow of its own relief in it. Where that is worn down, they have to go too.
  if (kept < 0.995) diffuseColor.rgb = mix(textureLod(map, vMapUv, max(log2(footprint * float(textureSize(map, 0).x) / 6.2831853), 0.0) + 4.5).rgb, diffuseColor.rgb, kept);
  raisedBy = surveyRise(uv, at);
  vec4 stone = surveyStone(dir, footprint);
  crags = vec4(surveyLie(dir, stone.xyz), stone.w, 1.0) * surveyRough(raisedBy);
  painted = surveyPaint(diffuseColor.rgb, dir, uv, at, footprint, surveySteep(climb) + crags.xy * 0.3, stone);
  diffuseColor.rgb = surveyShallow(diffuseColor.rgb, painted.shallow);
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
      // On a surveyed world the survey can change it, so it is lit together with that.
      if (uCell > 0.0) own += s * polar * uRelief * 0.4;
      else tilt += (eastDir * s.x + northDir * s.y) * polar;
    }
    // Detail starts where the map runs out and gets finer all the way down.
    float cells = mapWidth / 34.0;
    // Some regions are rough and others smooth, or the whole world looks like cobbles.
    float rough = smoothstep(0.3, 0.72, noiseSlope(ball * 23.0).x * 0.6 + noiseSlope(ball * 71.0 + 5.0).x * 0.4);
    float weight = mix(0.1, 0.36, rough);
    float grain = 0.0;
    // Each octave is turned, or the noise grid shows up as square blocks.
    mat3 turn = TURN;
    for (int i = 0; i < 9 && (uBumps > 0.0 || uCell <= 0.0); i++) {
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
  // Painted ground takes the place of the old one, with its hills and all.
  tilt *= 1.0 - painted.cover;
  // Map-style hill shading, lit from the north-west. It keeps relief readable when the light is flat.
  float lit = dot(tilt, eastDir * 0.75 - northDir * 0.66) * uRelief;
  diffuseColor.rgb *= clamp(1.0 + uHill * lit / (1.0 + abs(lit)), 0.35, 1.7);
  normal = normalize(normal - normalMatrix * tilt * uRelief / max(length(normalMatrix * up), 1e-9));
}
// The player's own terrain shows even with relief shading off, or the brush would seem to do nothing.
if (uCell > 0.0) {
  vec3 up = normalize(vBall);
  float ring = sqrt(max(1.0 - up.y * up.y, 1e-6));
  vec2 rise = surveyBend(surveyShown(climb) + own * kept * (1.0 - painted.wet)) + crags.xy * 0.8 + painted.slope * painted.cover;
  diffuseColor.rgb = mix(diffuseColor.rgb, painted.color, painted.cover);
  diffuseColor.rgb *= (1.0 + 0.45 * stands) * (1.0 + 0.22 * crags.z);
  diffuseColor.rgb = surveyLit(diffuseColor.rgb, rise, clamp(uHill, 0.5, 0.95));
  vec4 things = surveyThings(surveyAt(up));
  diffuseColor.rgb = diffuseColor.rgb * (1.0 - things.a) + (things.a > 0.004 ? pow(things.rgb / things.a, vec3(2.2)) * things.a : vec3(0.0));
  vec3 tilt = (vec3(up.z, 0.0, -up.x) * rise.x + vec3(-up.y * up.x, ring * ring, -up.y * up.z) * rise.y) / ring;
  normal = normalize(normal - normalMatrix * tilt * (1.0 - things.a) * 0.48 / max(length(normalMatrix * up), 1e-9));
}
`

/** The fog takes the place of the lit ground, so that no colour, light or shadow of it is left. It lies over the haze near the ground too, which would make it pale. */
const FRAGMENT_FOG = /* glsl */ `
vec4 fogHere = textureLod(uFog, vFogUv, 0.0);
// A little lighter towards the edge, so that it still looks like a globe and not like a hole. That follows the ball, not the land.
float fogEdge = 1.0 - clamp(dot(normalize(normalMatrix * normalize(vBall)), normalize(vViewPosition)), 0.0, 1.0);
outgoingLight = mix(outgoingLight, fogHere.rgb * (1.0 + 1.5 * fogEdge * fogEdge * fogEdge), fogHere.a);
`
const CLEAR = new THREE.DataTexture(new Uint8Array(4), 1, 1)
CLEAR.needsUpdate = true

type Surface = {
  /** Whose survey to draw over it. */
  bodyId?: string
  map: THREE.Texture
  kind: string
  enabled: boolean
  /** Shade hills like a printed map, or by the star alone, whatever the map's lighting setting. */
  evenLight?: boolean
  /** The air over it, and where the light comes from. */
  air?: Air
  star?: THREE.Vector3
  /** The fog of exploration. It hides the ground where it is opaque. */
  fog?: THREE.Texture | null
}

type SharpUniforms = ReturnType<typeof surveyUniforms> & Record<'uFineUp' | 'uFineEast' | 'uFineNorth', { value: THREE.Vector3 }>
/** Keeps the survey sharp on the ground that the camera looks at. */
function useSharpSurvey(ball: React.RefObject<THREE.Mesh>, radius: number, bodyId: string | undefined, uniforms: SharpUniforms) {
  const { gl, invalidate } = useThree()
  const detail = useRef<SurveyDetail | null>(null)
  useEffect(() => () => { detail.current?.dispose(); detail.current = null }, [gl])
  useFrame(({ camera, size }) => {
    const survey = bodyId ? surveyNow(bodyId) : null
    if (!ball.current || (!survey && !detail.current)) return
    detail.current ??= new SurveyDetail(gl, size.width > 700 ? 2048 : 1024, uniforms)
    const busy = detail.current.update(survey, survey && groundInView(camera, ball.current, radius))
    const { shown } = detail.current
    if (shown) {
      uniforms.uFineUp.value.copy(toGlobe(shown.up))
      uniforms.uFineEast.value.copy(toGlobe(shown.east))
      uniforms.uFineNorth.value.copy(toGlobe(shown.north))
    }
    if (busy) invalidate()
  })
}

function ReliefMaterial({ ball, radius, bodyId, map, kind, enabled, evenLight, air, star, fog }: Surface & { ball: React.RefObject<THREE.Mesh>; radius: number }) {
  const survey = useMemo(() => ({ ...surveyUniforms(), uFineUp: { value: new THREE.Vector3() }, uFineEast: { value: new THREE.Vector3() }, uFineNorth: { value: new THREE.Vector3() } }), [])
  const layer = useSurveyLayer(bodyId)
  setSurvey(survey, layer)
  useSharpSurvey(ball, radius, layer ? bodyId : undefined, survey)
  const strength = enabled ? (STRENGTH[kind] ?? 1) : 0
  const mapLight = useOverlayStore((s) => s.lighting === 'survey')
  const flatLight = evenLight ?? mapLight
  const uniform = useMemo(() => ({ value: 0 }), [])
  const hill = useMemo(() => ({ value: 0 }), [])
  const cover = useMemo(() => ({ value: CLEAR as THREE.Texture }), [])
  cover.value = fog ?? CLEAR
  uniform.value = strength
  hill.value = flatLight ? 1.5 : 0.35
  const veil = useMemo(() => ({ ...airUniforms(), uAirRadius: { value: 1 } }), [])
  setAir(veil, air, star, flatLight)
  veil.uAirRadius.value = radius
  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.62, metalness: 0.06 })
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uRelief = uniform
      shader.uniforms.uHill = hill
      shader.uniforms.uFog = cover
      Object.assign(shader.uniforms, survey, veil)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>' + VERTEX_HEAD + 'varying vec3 vAirAt;\n')
        .replace('#include <begin_vertex>', '#include <begin_vertex>' + VERTEX_BODY + GROUND_AIR_VERTEX)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>' + FRAGMENT_HEAD + GROUND_AIR_HEAD)
        .replace('#include <map_fragment>', '#include <map_fragment>' + FRAGMENT_PAINT)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + FRAGMENT_BODY)
        .replace('#include <opaque_fragment>', GROUND_AIR_BODY + FRAGMENT_FOG + '#include <opaque_fragment>')
    }
    m.map = map
    m.customProgramCacheKey = () => 'surface-relief-22'
    return m
    // The map is swapped in below without a rebuild.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniform, hill, cover, survey, veil])
  useEffect(() => () => material.dispose(), [material])
  // Relief-shaded ground reads as rock and dust, so it should not shine like a polished ball.
  material.roughness = strength > 0 ? 0.92 : 0.62
  material.metalness = strength > 0 ? 0 : 0.06
  material.map = map
  return <primitive object={material} attach="material" />
}

const _at = new THREE.Vector3()

/** Whether the camera is close to a ball. Close views need rounder balls, because coarse ones show flat facets there. */
export function useNear(mesh: React.RefObject<THREE.Object3D>, radius: number) {
  const [near, setNear] = useState(false)
  useFrame(({ camera }) => {
    if (!mesh.current) return
    const distance = camera.position.distanceTo(mesh.current.getWorldPosition(_at)) / radius
    if (near ? distance > 3.4 : distance < 3) setNear(!near)
  })
  return near
}

/** The ground itself. */
export function ReliefBall({ radius, ...material }: { radius: number } & Surface) {
  const mesh = useRef<THREE.Mesh>(null)
  const sculpted = useSurvey(s => {
    const id = material.bodyId
    return !!(id && s.shown && weight(s.controls.height) && (s.strokes[id]?.some(t => t.kind === 'height') || s.shared[id]?.strokes.some(t => t.kind === 'height')))
  })
  const near = useNear(mesh, radius)
  return (
    <mesh ref={mesh} raycast={() => undefined}>
      <sphereGeometry args={near && sculpted ? [radius, 768, 384] : near ? [radius, 384, 192] : [radius, 64, 64]} />
      <ReliefMaterial ball={mesh} radius={radius} {...material} />
    </mesh>
  )
}
