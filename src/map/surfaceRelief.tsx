import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useOverlayStore } from '@/store/overlayStore'
import { detailUniforms, SurveyDetail } from '@/map/surveyDetail'
import { groundInView } from '@/map/surveyWant'
import { toGlobe } from '@/nav/globeView'
import { GROUND_GLSL } from '@/map/groundMaterials'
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

/**
 * A player's survey over the ground. `uv` has longitude 0 at OM-5 in the middle, which is also how three.js lays a
 * plain texture on a sphere. `at` is the place in the sharp square round the view (see surveyDetail.ts), from -1 to 1.
 * Shared by the globe and the flat map.
 */
export const SURVEY_GLSL = /* glsl */ `
uniform float uHeightAlpha;
uniform float uBiomeAlpha;
uniform sampler2D uPaint;
uniform sampler2D uShift;
uniform sampler2D uHeights;
/** Ground covered by one cell of the layers, in metres. 0 without a survey. */
uniform float uCell;
uniform sampler2D uFinePaint;
uniform sampler2D uFineShift;
/** Objects, drawn from above. */
uniform sampler2D uFineThings;
uniform sampler2D uFineHeights;
uniform vec2 uFine;
/** How much of the sharp square to use. It fades into the coarse layers at its rim. */
float surveyFine(vec2 at) {
  return uFine.x > 0.0 ? 1.0 - smoothstep(0.92, 0.99, max(abs(at.x), abs(at.y))) : 0.0;
}
/** A colour moved in hue and light. The same sum as varied in nav/survey.ts. */
vec3 surveyVaried(vec3 c, vec2 by) {
  float turn = by.x * 0.55, s = sin(turn) * 0.57735027, k = cos(turn);
  c = c * k + (c.brg - c.gbr) * s + dot(c, vec3(1.0 / 3.0)) * (1.0 - k) + by.x * vec3(0.045, 0.0, -0.055);
  return clamp(c * (1.0 + 0.5 * by.y), 0.0, 1.0);
}
${GROUND_GLSL}
/** Crests and gullies on ground that was raised or lowered, as a brush alone leaves it as smooth as a pillow. Bare rock has them too. */
vec4 surveyStone(vec3 dir, float footprint) {
  return groundBumps(dir + 0.053, footprint, 1.0, -0.05);
}
/** East and north part of a slope. */
vec2 surveyLie(vec3 dir, vec3 slope) {
  float ring = max(length(dir.xy), 1e-4);
  return vec2(dot(slope, vec3(-dir.y, dir.x, 0.0)), dot(slope, vec3(-dir.x * dir.z, -dir.y * dir.z, ring * ring))) / ring;
}
float surveyRough(float rise) { return smoothstep(15.0, 900.0, abs(rise)) * uHeightAlpha; }
/** What the player painted here: the ground itself, how much of it there is, and its relief to the east and north. */
struct Painted { vec3 color; float cover; vec2 slope; float shallow; };
/** bare is the untouched ground, as light. dir is the direction of the place, in the frame of groundKm in nav/survey.ts. */
Painted surveyPaint(vec3 bare, vec3 dir, vec2 uv, vec2 at, float footprint, vec2 steep, vec4 stone) {
  Painted p = Painted(bare, 0.0, vec2(0.0), 0.0);
  float lod = max(log2(max(footprint, 1e-9) * float(textureSize(uPaint, 0).x) / 6.2831853), 0.0);
  float fine = surveyFine(at);
  // The coarse layers have cells of kilometres. Shaken a little, their edges look like ground and not like steps.
  uv += clamp(surveyLie(dir, stone.xyz) * 0.7, -1.0, 1.0) / vec2(textureSize(uPaint, 0));
  vec4 paint = textureLod(uPaint, uv, lod), soft = textureLod(uShift, uv, lod);
  if (fine > 0.0) {
    paint = mix(paint, textureLod(uFinePaint, at * 0.5 + 0.5, 0.0), fine);
    soft = mix(soft, textureLod(uFineShift, at * 0.5 + 0.5, 0.0), fine);
  }
  if (soft.a < 0.004 || uBiomeAlpha <= 0.0) return p;
  // Untouched water is known by its colour only.
  float sea = smoothstep(2.0, 3.5, bare.b / (bare.r + 0.004)) * smoothstep(1.0, 1.25, bare.b / (bare.g + 0.002));
  float wet = soft.b + (1.0 - soft.a) * sea;
  p.shallow = sea * (1.0 - smoothstep(0.5, 0.97, wet)) * uBiomeAlpha;
  if (paint.a < 0.004) return p;
  // A mix of two biomes looks like a third one, so take the nearest cell where there is one.
  vec4 plain = fine > 0.5 ? texelFetch(uFinePaint, ivec2((at * 0.5 + 0.5) * vec2(textureSize(uFinePaint, 0))), 0)
    : lod < 1.0 ? texelFetch(uPaint, ivec2(fract(uv) * vec2(textureSize(uPaint, 0))), 0) : paint;
  if (plain.a < 0.004) plain = paint;
  Ground g = groundMade(plain.rgb / plain.a, clamp((soft.rg * 2.0 - soft.a) / soft.a, -1.0, 1.0), dir, footprint, uCell * float(textureSize(uPaint, 0).x) / 6.2831853, length(steep), wet, stone);
  p.color = g.color;
  p.cover = paint.a * uBiomeAlpha;
  p.slope = surveyLie(dir, g.slope);
  return p;
}
/** Untouched water gets shallows where land was painted into it. */
vec3 surveyShallow(vec3 bare, float shallow) { return mix(bare, bare * 1.6 + vec3(0.02, 0.09, 0.08), shallow * shallow); }
/** Things standing on the ground. */
vec4 surveyThings(vec2 at) { return surveyFine(at) > 0.0 ? textureLod(uFineThings, at * 0.5 + 0.5, 0.0) * surveyFine(at) : vec4(0.0); }
float surveyRise(vec2 uv, vec2 at) {
  float rise = textureLod(uHeights, uv, 0.0).r, fine = surveyFine(at);
  return (fine > 0.0 ? mix(rise, textureLod(uFineHeights, at * 0.5 + 0.5, 0.0).r, fine) : rise);
}
/** Real slopes hardly show from high up, so they are exaggerated there, and less so from nearby. */
vec2 surveySteep(vec2 rise, float metres) {
  rise *= clamp(8.0 * sqrt(metres / 3000.0), 1.0, 8.0) / (2.0 * metres);
  return rise * inversesqrt(1.0 + 3.0 * dot(rise, rise));
}
// Blend the centre gradient with wider diagonal differences. This filters
// lighting across old stroke joins without moving the measured contour lines.
vec2 terrainGradient(sampler2D field, vec2 mid, vec2 d) {
  vec2 x = vec2(d.x, 0.0), y = vec2(0.0, d.y);
  vec2 axial = vec2(
    textureLod(field, mid + x, 0.0).r - textureLod(field, mid - x, 0.0).r,
    textureLod(field, mid + y, 0.0).r - textureLod(field, mid - y, 0.0).r);
  vec2 a = (x + y) * 1.75, b = (x - y) * 1.75;
  float first = textureLod(field, mid + a, 0.0).r - textureLod(field, mid - a, 0.0).r;
  float second = textureLod(field, mid + b, 0.0).r - textureLod(field, mid - b, 0.0).r;
  return mix(axial, vec2(first + second, first - second) / 3.5, 0.62);
}
/** Rise to the east and north made by the survey. */
vec2 surveySlope(vec2 uv, vec2 at, float ring, float footprint) {
  float fine = surveyFine(at);
  vec2 slope = vec2(0.0);
  if (fine < 1.0) {
    float cells = float(textureSize(uHeights, 0).x);
    float step = max(1.0, footprint * cells / 6.2831853);
    vec2 d = vec2(step / cells / max(ring, 0.05), step * 2.0 / cells);
    slope = surveySteep(terrainGradient(uHeights, uv, d), step * uCell);
  }
  if (fine > 0.0) {
    float cells = float(textureSize(uFineHeights, 0).x);
    float step = max(1.0, footprint * cells / (2.0 * uFine.x));
    vec2 mid = at * 0.5 + 0.5;
    float d = step / cells;
    slope = mix(slope, surveySteep(terrainGradient(uFineHeights, mid, vec2(d)), step * uFine.y), fine);
  }
  return slope;
}
/** Raised ground is lighter, lowered ground and steep sides darker, as a ridge along the light would not show at all. */
float surveyTone(float rise, vec2 slope) {
  return (1.0 + 0.30 * rise / (abs(rise) + 1500.0)) * (1.0 - 0.10 * dot(slope, slope));
}
`

/** Stands in where there is no survey. */
const NO_PAINT = new THREE.DataTexture(new Uint8Array(4), 1, 1)
NO_PAINT.needsUpdate = true
export const surveyUniforms = () => ({ uHeightAlpha: { value: 1 }, uBiomeAlpha: { value: 1 }, uPaint: { value: NO_PAINT as THREE.Texture }, uShift: { value: NO_PAINT as THREE.Texture }, uHeights: { value: NO_PAINT as THREE.Texture }, uCell: { value: 0 }, ...detailUniforms() })
export function setSurvey(u: ReturnType<typeof surveyUniforms>, layer: Pick<NonNullable<ReturnType<typeof useSurveyLayer>>, 'raster' | 'paint' | 'shift' | 'relief'> | null) {
  const { biome, height } = useSurvey.getState().controls
  u.uHeightAlpha.value = weight(height)
  u.uBiomeAlpha.value = weight(biome)
  u.uPaint.value = layer?.paint ?? NO_PAINT
  u.uShift.value = layer?.shift ?? NO_PAINT
  u.uHeights.value = layer?.relief ?? NO_PAINT
  u.uCell.value = layer ? layer.raster.cellKm * 1000 : 0
}

const VERTEX_HEAD = /* glsl */ `
uniform sampler2D uHeights;
uniform float uCell;
uniform float uHeightAlpha;
varying vec3 vBall;
varying vec4 vMapAxes;
`
const VERTEX_BODY = /* glsl */ `
vBall = normalize(position);
if (uCell > 0.0 && uHeightAlpha > 0.0) {
  float worldM = uCell * float(textureSize(uHeights, 0).x) / 6.2831853;
  vec2 coord = uv;
  if (abs(vBall.y) > 0.9999999) coord.x = 0.5;
  float offsetM = textureLod(uHeights, coord, 0.0).r;
  transformed += position * uHeightAlpha * clamp(offsetM / worldM, -0.05, 0.05);
}
vMapAxes = vec4((mapTransform * vec3(1.0, 0.0, 0.0)).xy, (mapTransform * vec3(0.0, 1.0, 0.0)).xy);
`
const FRAGMENT_HEAD = /* glsl */ `
uniform mat3 normalMatrix;
uniform float uRelief;
uniform float uHill;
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
Painted painted = Painted(vec3(0.0), 0.0, vec2(0.0), 0.0);
vec2 raised = vec2(0.0);
vec4 crags = vec4(0.0);
float raisedBy = 0.0;
if (uCell > 0.0) {
  vec3 up = normalize(vBall);
  vec3 dir = vec3(up.x, -up.z, up.y);
  vec2 at = surveyAt(up), uv = surveyUv(up);
  float footprint = length(fwidth(up));
  raised = surveySlope(uv, at, sqrt(max(1.0 - up.y * up.y, 1e-6)), footprint) * uHeightAlpha;
  raisedBy = surveyRise(uv, at);
  vec4 stone = surveyStone(dir, footprint);
  crags = vec4(surveyLie(dir, stone.xyz), stone.w, 1.0) * surveyRough(raisedBy);
  painted = surveyPaint(diffuseColor.rgb, dir, uv, at, footprint, raised + crags.xy * 0.3, stone);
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
  vec2 rise = raised + crags.xy * 0.8 + painted.slope * painted.cover;
  float lit = dot(rise, vec2(0.75, -0.66));
  diffuseColor.rgb = mix(diffuseColor.rgb, painted.color, painted.cover);
  diffuseColor.rgb *= mix(1.0, surveyTone(raisedBy, raised), uHeightAlpha) * (1.0 + 0.22 * crags.z) * clamp(1.0 + clamp(uHill, 0.5, 0.95) * lit / (1.0 + abs(lit)), 0.3, 1.75);
  vec4 things = surveyThings(surveyAt(up));
  diffuseColor.rgb = diffuseColor.rgb * (1.0 - things.a) + (things.a > 0.004 ? pow(things.rgb / things.a, vec3(2.2)) * things.a : vec3(0.0));
  vec3 tilt = (vec3(up.z, 0.0, -up.x) * rise.x + vec3(-up.y * up.x, ring * ring, -up.y * up.z) * rise.y) / ring;
  normal = normalize(normal - normalMatrix * tilt * (1.0 - things.a) * 0.48 / max(length(normalMatrix * up), 1e-9));
}
`

type Surface = {
  /** Whose survey to draw over it. */
  bodyId?: string
  map: THREE.Texture
  kind: string
  enabled: boolean
  /** Shade hills like a printed map, whatever the map's lighting setting. */
  evenLight?: boolean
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

function ReliefMaterial({ ball, radius, bodyId, map, kind, enabled, evenLight = false }: Surface & { ball: React.RefObject<THREE.Mesh>; radius: number }) {
  const survey = useMemo(() => ({ ...surveyUniforms(), uFineUp: { value: new THREE.Vector3() }, uFineEast: { value: new THREE.Vector3() }, uFineNorth: { value: new THREE.Vector3() } }), [])
  const layer = useSurveyLayer(bodyId)
  setSurvey(survey, layer)
  useSharpSurvey(ball, radius, layer ? bodyId : undefined, survey)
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
      Object.assign(shader.uniforms, survey)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>' + VERTEX_HEAD)
        .replace('#include <begin_vertex>', '#include <begin_vertex>' + VERTEX_BODY)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>' + FRAGMENT_HEAD)
        .replace('#include <map_fragment>', '#include <map_fragment>' + FRAGMENT_PAINT)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + FRAGMENT_BODY)
    }
    m.map = map
    m.customProgramCacheKey = () => 'surface-relief-10'
    return m
    // The map is swapped in below without a rebuild.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniform, hill, survey])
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
  const sculpted = useSurvey(s => {
    const id = material.bodyId
    return !!(id && s.shown && weight(s.controls.height) && (s.strokes[id]?.some(t => t.kind === 'height') || s.shared[id]?.strokes.some(t => t.kind === 'height')))
  })
  const [near, setNear] = useState(false)
  useFrame(({ camera }) => {
    if (!mesh.current) return
    const distance = camera.position.distanceTo(mesh.current.getWorldPosition(_at)) / radius
    if (near ? distance > 3.4 : distance < 3) setNear(!near)
  })
  return (
    <mesh ref={mesh} raycast={() => undefined}>
      <sphereGeometry args={near && sculpted ? [radius, 768, 384] : near ? [radius, 384, 192] : [radius, 64, 64]} />
      <ReliefMaterial ball={mesh} radius={radius} {...material} />
    </mesh>
  )
}
