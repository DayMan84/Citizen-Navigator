import * as THREE from 'three'
import { setSurvey, surveyUniforms } from '@/map/surveyShown'
import { NOISE_GLSL, SURVEY_GLSL } from '@/map/surveyGlsl'
import { MAX_REACH, SurveyDetail, type Wanted } from '@/map/surveyDetail'
import { groundKm, onPatch, patchAt } from '@/nav/survey'
import { useSurvey, type surveyNow } from '@/store/surveyStore'
import type { SurveyRaster } from '@/nav/survey'

/** Middle of the flat map, and its size in screen pixels for each degree. Longitudes are the ones the app shows. */
export type FlatView = { lat: number; lon: number; scale: number }

/** Where a longitude is drawn: always the copy nearest to the middle of the view. */
export const flatX = (v: FlatView, width: number, lon: number) => width / 2 + ((((lon - v.lon + 180) % 360) + 360) % 360 - 180) * v.scale
export const flatY = (v: FlatView, height: number, lat: number) => height / 2 - (lat - v.lat) * v.scale

const VERTEX = /* glsl */ `
uniform vec3 uView;
uniform vec2 uSize;
uniform float uFlat;
varying vec2 vPlace;
void main() {
  vPlace = vec2(uView.x + position.x * 360.0, position.y * 180.0);
  vec2 sheet = vec2(position.x * 360.0, vPlace.y - uView.y) * uView.z;
  // The same spot on a ball that faces the middle of the view.
  float lon = radians(position.x * 360.0), lat = radians(vPlace.y), mid = radians(uView.y);
  vec3 ball = vec3(cos(lat) * sin(lon), sin(lat) * cos(mid) - cos(lat) * cos(lon) * sin(mid), sin(lat) * sin(mid) + cos(lat) * cos(lon) * cos(mid));
  float radius = min(uView.z * 57.29578, uSize.y * 0.42);
  // Unrolls from the middle outward, so it never folds through itself.
  float t = smoothstep(0.0, 1.0, clamp(uFlat * 1.6 - (1.0 - ball.z) * 0.3, 0.0, 1.0));
  vec2 at = mix(ball.xy * radius, sheet, t);
  float depth = mix(ball.z, 0.0, t);
  gl_Position = vec4(at / uSize * 2.0, -depth * 0.5, 1.0);
}
`
const FRAGMENT = /* glsl */ `
uniform sampler2D uGround;
uniform mat3 uGroundPlace;
uniform vec3 uView;
uniform float uHills;
/** Metres between contour lines, or 0 for none. */
uniform float uContours;
uniform bool uHeightOnly;
uniform vec2 uSize;
uniform float uRatio;
/** Longitude and latitude from the middle of the sharp square to the middle of the view, and the square's latitude. */
uniform vec4 uFineView;
uniform vec3 uFineUp;
uniform vec3 uFineEast;
uniform vec3 uFineNorth;
varying vec2 vPlace;
${NOISE_GLSL}${SURVEY_GLSL}
/**
 * The place in radii from the middle of the sharp square. Worked out from the pixel, because degrees counted from
 * the edge of the map are too coarse a number for metres.
 */
vec3 fromSquare() {
  vec2 d = radians((gl_FragCoord.xy / uRatio - uSize * 0.5) / uView.z) + uFineView.xy;
  float lat = uFineView.z + d.y, halfX = sin(d.x * 0.5), halfY = sin(d.y * 0.5), bend = 2.0 * halfX * halfX * cos(lat);
  return vec3(cos(lat) * sin(d.x), sin(d.y) + bend * sin(uFineView.z), -2.0 * halfY * halfY - bend * cos(uFineView.z));
}
float land(vec2 uv, float lod) { return sqrt(dot(textureLod(uGround, uv, lod).rgb, vec3(0.3, 0.59, 0.11))); }
void main() {
  if (abs(vPlace.y) > 90.0) discard;
  // Stored maps have longitude 0 at OM-5, a quarter turn from the one the app shows.
  vec2 place = vec2((vPlace.x + 90.0) / 360.0 + 0.5, vPlace.y / 180.0 + 0.5);
  vec2 uv = (uGroundPlace * vec3(place, 1.0)).xy;
  float footprint = radians(1.0 / uView.z);
  float width = float(textureSize(uGround, 0).x);
  float lod = max(log2(footprint * width / 6.2831853), 0.0);
  vec3 color = textureLod(uGround, uv, lod).rgb;
  float ring = max(cos(radians(vPlace.y)), 0.05);
  vec2 own = vec2(0.0);
  if (uHills > 0.0 && width > 64.0) {
    float near = max(lod, 1.0);
    vec2 d = vec2(exp2(near) / width);
    vec2 east = vec2(d.x / max(ring, 0.12), 0.0), north = vec2(0.0, d.y * 2.0);
    vec2 s = vec2(land(uv + east, near) - land(uv - east, near), land(uv + north, near) - land(uv - north, near)) * 3.4;
    // On a surveyed world the survey can change it, so it is lit further down.
    own = s * smoothstep(0.12, 0.4, ring);
    if (uCell <= 0.0) color *= clamp(1.0 + dot(s / (1.0 + length(s)), vec2(0.75, -0.66)) * smoothstep(0.12, 0.4, ring), 0.4, 1.6);
  }
  vec2 at = vec2(2.0);
  float grit = 1.0;
  float lat = radians(vPlace.y), lon = radians(vPlace.x);
  vec3 dir = vec3(-sin(lon) * cos(lat), cos(lon) * cos(lat), sin(lat));
  if (uFineView.w > 0.0) {
    vec3 off = fromSquare();
    if (uFine.x > 0.0) at = off.z > -0.5 ? off.xy / uFine.x : vec2(2.0);
    dir = uFineUp + uFineEast * off.x + uFineNorth * off.y + uFineUp * off.z;
    // The picture of the ground runs out long before this. As on the globe, finer grain is made up.
    if (uHills > 0.0 && uBumps > 0.0 && width > 64.0) {
      vec3 ball = dir;
      float cells = width / 34.0, weight = 0.3, grain = 0.0;
      vec3 tilt = vec3(0.0);
      for (int i = 0; i < 13; i++) {
        float show = 1.0 - smoothstep(0.16, 0.42, footprint * cells);
        if (show <= 0.0) break;
        vec4 n = noiseSlope(ball * cells + float(i) * 17.3);
        grain += (0.25 - abs(n.x - 0.5)) * weight * show;
        tilt += n.yzw * weight * show * 0.5;
        cells *= 2.17;
        weight *= 0.87;
      }
      float side = dot(tilt, uFineEast * 0.75 - uFineNorth * 0.66);
      grit = clamp(1.0 + grain * 0.42 + 0.5 * side / (1.0 + abs(side)), 0.6, 1.4);
    }
  }
  if (uHeightOnly) {
    // Signed logarithmic display of survey offsets only. No albedo, grain or biome colours.
    float h = uCell > 0.0 ? surveyRise(place, at) : 0.0;
    float grey = 0.5 + 0.5 * sign(h) * log(1.0 + abs(h)) / log(20001.0);
    color = vec3(pow(mix(0.5, grey, uHeightAlpha), 2.2));
  } else if (uCell > 0.0) {
    vec3 climb = surveyClimb(place, at, ring, footprint) * vec3(vec2(uHeightAlpha), 1.0);
    vec2 slope = surveySteep(climb);
    float rise = surveyRise(place, at), kept = surveyKept(place, at);
    // The picture has light and shadow of its own relief in it. Where that is worn down, they have to go too.
    if (kept < 0.995) color = mix(textureLod(uGround, uv, max(lod, 0.0) + 4.5).rgb, color, kept);
    vec4 stone = surveyStone(dir, footprint);
    vec4 crags = vec4(surveyLie(dir, stone.xyz), stone.w, 1.0) * surveyRough(rise);
    Painted painted = surveyPaint(color, dir, place, at, footprint, slope + crags.xy * 0.3, stone);
    // Painted ground takes the place of the old one, with its hills and grain.
    color = mix(surveyShallow(color, painted.shallow) * grit, painted.color, painted.cover);
    color *= (1.0 + 0.45 * uHeightAlpha * surveyStands(place, at, ring, footprint)) * (1.0 + 0.22 * crags.z);
    slope = surveyBend(surveyShown(climb) + own * 0.55 * kept * (1.0 - painted.wet));
    color = surveyLit(color, slope + crags.xy * 0.8 + painted.slope * painted.cover, 0.95);
    vec4 things = surveyThings(at);
    if (things.a > 0.004) color = color * (1.0 - things.a) + pow(things.rgb / things.a, vec3(2.2)) * things.a;
    vec3 baseColor = color;
    // Draw isolines only on slopes. A plateau exactly on a contour is not a filled polygon.
    if (uContours > 0.0) {
      // Widths come from the slope itself. Taken from the pixels next door, lines on steep sides break up into dots.
      float across = length(climb.xy) * footprint * uCell * float(textureSize(uHeights, 0).x) / 6.2831853, line = 0.0;
      for (int i = 0; i < 2; i++) {
        float each = uContours * (i == 0 ? 1.0 : 5.0), wide = max(across / each, 1e-5);
        line = max(line, (1.0 - smoothstep(0.5, 1.3, abs(fract(rise / each - 0.5) - 0.5) / wide)) * (1.0 - smoothstep(0.12, 0.2, wide)) * (i == 0 ? 0.7 : 1.0) * smoothstep(0.0001, 0.001, wide));
      }
      line *= step(uContours * 0.2, abs(rise));
      vec3 ink = rise > 0.0 ? vec3(1.0, 0.72, 0.34) : vec3(0.28, 0.76, 1.0);
      color = mix(color, ink, 0.5 * line);
    }
    color = mix(baseColor, color, uHeightAlpha);
  } else color *= grit;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`

/** Draws a world's surface unrolled, from the same pictures as the globe. */
export class FlatMap {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.Camera()
  private readonly survey = surveyUniforms()
  private readonly uniforms = {
    ...this.survey, uGround: { value: null as THREE.Texture | null }, uGroundPlace: { value: new THREE.Matrix3() },
    uView: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector2(1, 1) }, uFlat: { value: 0 }, uHills: { value: 1 }, uContours: { value: 0 }, uHeightOnly: { value: false },
    uRatio: { value: 1 }, uFineView: { value: new THREE.Vector4() }, uFineUp: { value: new THREE.Vector3() }, uFineEast: { value: new THREE.Vector3() }, uFineNorth: { value: new THREE.Vector3() },
  }
  private readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private drawn = ''
  private detail: SurveyDetail | null = null

  /** Makes its own canvas in `host`, because one that was given up can't be drawn on again. */
  constructor(host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 180, 90), new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: this.uniforms, side: THREE.DoubleSide }))
    this.mesh.frustumCulled = false
    host.append(this.renderer.domElement)
    this.scene.add(this.mesh)
  }

  resize(width: number, height: number) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(width, height, false)
    this.uniforms.uSize.value.set(width, height)
    this.uniforms.uRatio.value = this.renderer.getPixelRatio()
    this.drawn = ''
  }

  /** The ground in the view, or null when it is too much for one square. */
  private wanted(v: FlatView): Wanted | null {
    const { x: width, y: height } = this.uniforms.uSize.value
    const across = width / 2 / v.scale, up = height / 2 / v.scale
    if (across > 60 || up > 30) return null
    const patch = patchAt(v)
    let reach = 0
    for (const dx of [-across, 0, across]) for (const dy of [-up, 0, up]) {
      const lat = v.lat + dy
      if (Math.abs(lat) > 90) continue
      const [x, y] = onPatch(patch, groundKm({ lat, lon: v.lon + dx }, 1))
      reach = Math.max(reach, Math.abs(x), Math.abs(y))
    }
    return reach > MAX_REACH ? null : { centre: { lat: v.lat, lon: v.lon }, reach }
  }

  /** `flat` goes from 0, a globe, to 1, a flat map. Draws only when something changed. `contours` is in metres, 0 for none. */
  draw(view: FlatView, flat: number, ground: THREE.Texture, layer: { raster: SurveyRaster; paint: THREE.DataTexture; kinds: THREE.DataTexture; shift: THREE.DataTexture; relief: THREE.DataTexture; body?: string } | null, survey: ReturnType<typeof surveyNow>, relief: boolean, contours: number, heightOnly = false) {
    const { bumps } = useSurvey.getState(), hills = relief
    const want = flat < 1 ? null : this.wanted(view)
    if (want && survey) this.detail ??= new SurveyDetail(this.renderer, this.uniforms.uSize.value.x * this.uniforms.uRatio.value > 2000 ? 3072 : 2048, this.survey)
    this.detail?.update(survey, want)
    // Painted worlds fill in bit by bit, which only shows in the version of their texture.
    const now = [view.lat, view.lon, view.scale, flat, ground.uuid, ground.version, layer?.paint.uuid, layer?.paint.version, layer?.shift.version, layer?.relief.version, this.detail?.version, hills, bumps, contours, heightOnly, survey?.controls.height.visible, survey?.controls.height.opacity, survey?.controls.biome.visible, survey?.controls.biome.opacity].join()
    if (now === this.drawn) return
    this.drawn = now
    const u = this.uniforms
    ground.updateMatrix()
    u.uGround.value = ground
    u.uGroundPlace.value.copy(ground.matrix)
    u.uView.value.set(view.lon, view.lat, view.scale)
    u.uFlat.value = flat
    u.uHills.value = hills ? 1 : 0
    u.uContours.value = contours
    u.uHeightOnly.value = heightOnly
    const square = this.detail?.shown ?? (want && patchAt(want.centre))
    if (square) {
      const turn = ((((view.lon - square.centre.lon + 180) % 360) + 360) % 360) - 180
      u.uFineView.value.set((turn * Math.PI) / 180, ((view.lat - square.centre.lat) * Math.PI) / 180, (square.centre.lat * Math.PI) / 180, 1)
      u.uFineUp.value.set(...square.up)
      u.uFineEast.value.set(...square.east)
      u.uFineNorth.value.set(...square.north)
    } else u.uFineView.value.w = 0
    setSurvey(this.survey, layer)
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.detail?.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
