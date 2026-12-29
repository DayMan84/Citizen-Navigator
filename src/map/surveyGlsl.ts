import { GROUND_GLSL, PLACE_OF_WATER } from '@/map/groundMaterials'

/* Shaders for the globe, the flat map and the atlas. Nothing here may need the page, as the atlas is drawn in a worker. */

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
/** 1 for fine bumps that the app makes up, 0 for only the relief of the map and the heights that were set. */
uniform float uBumps;
uniform sampler2D uPaint;
/** Which ground there is, counted from 1 in steps of 1 / 255. */
uniform sampler2D uKinds;
uniform sampler2D uShift;
uniform sampler2D uHeights;
/** Ground covered by one cell of the layers, in metres. 0 without a survey. */
uniform float uCell;
uniform sampler2D uFinePaint;
uniform sampler2D uFineKinds;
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
float surveyRough(float rise) { return smoothstep(15.0, 900.0, abs(rise)) * uHeightAlpha * uBumps; }
/** The kind of ground at a place. Next to the edge of the paint the nearest cell can be empty, and then one beside it counts. */
int surveyKind(sampler2D kinds, vec2 at, float spread) {
  ivec2 size = textureSize(kinds, 0);
  vec2 cell = at * vec2(size);
  float k = 0.0;
  for (int i = 0; i < 9 && k < 0.002; i++) {
    ivec2 c = ivec2(floor(cell + (i == 0 ? vec2(0.0) : vec2(i % 3 - 1, i / 3 - 1) * spread)));
    if (i == 4) c = ivec2(floor(cell + spread));
    k = texelFetch(kinds, ivec2((c.x + size.x) % size.x, clamp(c.y, 0, size.y - 1)), 0).r;
  }
  return int(k * 255.0 + 0.5) - 1;
}
/** What the player painted here: the ground itself, how much of it there is, and its relief to the east and north. */
struct Painted { vec3 color; float cover; vec2 slope; float shallow; float wet; };
/** bare is the untouched ground, as light. dir is the direction of the place, in the frame of groundKm in nav/survey.ts. */
Painted surveyPaint(vec3 bare, vec3 dir, vec2 uv, vec2 at, float footprint, vec2 steep, vec4 stone) {
  Painted p = Painted(bare, 0.0, vec2(0.0), 0.0, 0.0);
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
  float sea = groundSea(bare);
  float wet = soft.b + (1.0 - soft.a) * sea;
  p.shallow = sea * (1.0 - smoothstep(0.5, 0.97, wet)) * uBiomeAlpha;
  if (paint.a < 0.004) return p;
  // The colour is a mix where one ground fades into another. What it is made of is the one there is most of.
  int kind = fine > 0.5 ? surveyKind(uFineKinds, at * 0.5 + 0.5, 1.0) : surveyKind(uKinds, uv, max(1.0, exp2(lod) * 0.5));
  if (kind < 0) return p;
  Ground g = groundMade(kind, clamp(paint.rgb / paint.a, 0.0, 1.0), clamp((soft.rg * 2.0 - soft.a) / max(soft.a, 0.01), -1.0, 1.0), dir, footprint, uCell * float(textureSize(uPaint, 0).x) / 6.2831853, length(steep), wet, stone);
  p.color = g.color;
  p.cover = paint.a * uBiomeAlpha;
  // Water painted into the sea of the map is that sea, or its outline would show.
  if (kind == ${PLACE_OF_WATER}) p.cover *= 1.0 - sea;
  p.wet = p.cover * wet;
  p.slope = surveyLie(dir, g.slope) * uBumps;
  return p;
}
/** Untouched water gets shallows where land was painted into it. */
vec3 surveyShallow(vec3 bare, float shallow) { return mix(bare, bare * 1.6 + vec3(0.02, 0.09, 0.08) * groundTeal(), shallow * shallow); }
/** Things standing on the ground. */
vec4 surveyThings(vec2 at) { return surveyFine(at) > 0.0 ? textureLod(uFineThings, at * 0.5 + 0.5, 0.0) * surveyFine(at) : vec4(0.0); }
float surveyRise(vec2 uv, vec2 at) {
  float rise = textureLod(uHeights, uv, 0.0).r, fine = surveyFine(at);
  return (fine > 0.0 ? mix(rise, textureLod(uFineHeights, at * 0.5 + 0.5, 0.0).r, fine) : rise);
}
/** How much of the map's own relief is left. */
float surveyKept(vec2 uv, vec2 at) {
  float worn = textureLod(uHeights, uv, 0.0).g, fine = surveyFine(at);
  return 1.0 - uHeightAlpha * (fine > 0.0 ? mix(worn, textureLod(uFineHeights, at * 0.5 + 0.5, 0.0).g, fine) : worn);
}
/** Real slopes hardly show from high up, so they are exaggerated there, and less so from nearby. */
float surveyTall(float metres) { return clamp(8.0 * pow(metres / 3000.0, 0.35), 1.0, 14.0); }
/** Keeps the steepest sides from going all black or white. */
vec2 surveyBend(vec2 rise) { return rise * inversesqrt(1.0 + 3.0 * dot(rise, rise)); }
/**
 * The slope from surveyClimb as it is lit. From high up a wide slope is far gentler than a small one of the same height,
 * and would look like flat ground, so gentle slopes are exaggerated more. That levels off near flat, or valley floors
 * would get hard edges.
 */
vec2 surveyShown(vec3 climb) {
  return climb.xy * climb.z * mix(1.0, 0.3 * pow(dot(climb.xy, climb.xy) + 0.0012, -0.3), smoothstep(1.2, 3.0, climb.z));
}
/** The slope that decides where rock shows through. It is exaggerated less than the light, or most painted hills would be bare. */
vec2 surveySteep(vec3 climb) { return surveyBend(climb.xy * clamp(8.0 * pow(climb.z / 8.0, 1.43), 1.0, 8.0)); }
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
/**
 * Rise to the east and north made by the survey, in metres for each metre. The relief of the map is added to it before
 * it goes through surveyBend, so that both are one ground in one light. z is how much to exaggerate it.
 */
vec3 surveyClimb(vec2 uv, vec2 at, float ring, float footprint) {
  float fine = surveyFine(at);
  vec3 slope = vec3(0.0);
  if (fine < 1.0) {
    float cells = float(textureSize(uHeights, 0).x);
    float step = max(1.0, footprint * cells / 6.2831853);
    vec2 d = vec2(step / cells / max(ring, 0.05), step * 2.0 / cells);
    slope = vec3(terrainGradient(uHeights, uv, d) / (2.0 * step * uCell), surveyTall(step * uCell));
  }
  if (fine > 0.0) {
    float cells = float(textureSize(uFineHeights, 0).x);
    float step = max(1.0, footprint * cells / (2.0 * uFine.x));
    vec2 mid = at * 0.5 + 0.5;
    float d = step / cells;
    slope = mix(slope, vec3(terrainGradient(uFineHeights, mid, vec2(d)) / (2.0 * step * uFine.y), surveyTall(step * uFine.y)), fine);
  }
  return slope;
}
/** How far a place stands out from the ground around it, from -1 in a hollow to 1 on a crest. */
float surveyStands(vec2 uv, vec2 at, float ring, float footprint) {
  float world = uCell * float(textureSize(uHeights, 0).x) / 6.2831853, reach = max(footprint * 22.0, 3.0 * (surveyFine(at) > 0.0 ? uFine.y : uCell) / world);
  vec2 far = reach * vec2(0.15915494 / max(ring, 0.05), 0.31830989), near = uFine.x > 0.0 ? vec2(reach / uFine.x) : vec2(0.0);
  // A second ring far out, as a wide slope hardly bends within the first one.
  float around = 0.0, wide = 0.0;
  for (int i = 0; i < 8; i++) {
    float turn = float(i) * 0.78539816;
    vec2 way = vec2(cos(turn), sin(turn)) * (i % 2 == 0 ? 1.0 : 0.6);
    around += surveyRise(uv + way * far, at + way * near);
    way = vec2(cos(turn + 0.4), sin(turn + 0.4)) * (i % 2 == 0 ? 4.5 : 3.0);
    wide += surveyRise(uv + way * far, at + way * near);
  }
  float here = surveyRise(uv, at);
  float up = ((here - around / 8.0) + (here - wide / 8.0) * 0.4) * surveyTall(reach * world * 0.1) * 5.0 / (reach * world);
  return up / (1.0 + abs(up));
}
/**
 * Ground in light from the north-west. rise is its slope to the east and north, and most how strong the light is.
 * A side along the light would not show, so a weaker light from the north-east and the dark of steep sides help there.
 */
vec3 surveyLit(vec3 color, vec2 rise, float most) {
  float lit = dot(rise, vec2(0.75, -0.66)) * mix(2.6, 1.8, uBumps), side = dot(rise, vec2(-0.66, -0.75));
  lit += 0.5 * max(side, 0.0) - 0.9 * max(-side, 0.0);
  // The same share of light hardly shows on dark ground such as forest, so its bright sides get more.
  if (lit > 0.0) lit *= 1.0 + 1.2 * (1.0 - smoothstep(0.02, 0.22, dot(color, vec3(0.3, 0.59, 0.11))));
  color *= clamp(exp2(1.6 * most * lit / (1.0 + abs(lit))), 0.3, 2.4) * (1.0 - 0.25 * smoothstep(0.0, 0.35, dot(rise, rise)) * (1.0 - smoothstep(0.0, 0.5, lit)));
  float top = max(max(color.r, color.g), max(color.b, 1e-4)), over = max(top - 0.6, 0.0);
  return color * (min(top, 0.6) + 0.4 * (1.0 - exp(-over / 0.4))) / top;
}
`
