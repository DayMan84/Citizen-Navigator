import * as THREE from 'three'
import { setSurvey, SURVEY_GLSL, surveyUniforms } from '@/map/surfaceRelief'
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
uniform float uContours;
varying vec2 vPlace;
${SURVEY_GLSL}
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
  if (uHills > 0.0 && width > 64.0) {
    float near = max(lod, 1.0);
    vec2 d = vec2(exp2(near) / width);
    vec2 east = vec2(d.x / max(ring, 0.12), 0.0), north = vec2(0.0, d.y * 2.0);
    vec2 s = vec2(land(uv + east, near) - land(uv - east, near), land(uv + north, near) - land(uv - north, near)) * 3.4;
    float lit = dot(s / (1.0 + length(s)), vec2(0.75, -0.66)) * smoothstep(0.12, 0.4, ring);
    color *= clamp(1.0 + uHills * lit, 0.4, 1.6);
  }
  if (uCell > 0.0) {
    color = surveyPaint(color, surveyDetail(uGround, uv, footprint), place, footprint);
    vec2 slope = surveySlope(place, ring, footprint);
    float lit = dot(slope, vec2(0.75, -0.66));
    color *= surveyTone(place, slope) * clamp(1.0 + 1.5 * lit / (1.0 + abs(lit)), 0.3, 1.8);
    // While shaping terrain: raised ground in amber, lowered in blue, with a line every 500 m.
    if (uContours > 0.0) {
      float rise = textureLod(uHeights, place, 0.0).r, lines = rise / 500.0, wide = max(fwidth(lines), 1e-5);
      float line = (1.0 - smoothstep(0.8, 1.6, abs(fract(lines - 0.5) - 0.5) / wide)) * (1.0 - smoothstep(0.2, 0.5, wide)) * step(100.0, abs(rise));
      vec3 tint = rise > 0.0 ? vec3(0.9, 0.42, 0.06) : vec3(0.05, 0.3, 0.85);
      color = mix(color, tint, 0.55 * abs(rise) / (abs(rise) + 500.0) + 0.35 * line);
    }
  }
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
    uView: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector2(1, 1) }, uFlat: { value: 0 }, uHills: { value: 1 }, uContours: { value: 0 },
  }
  private readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private drawn = ''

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
    this.drawn = ''
  }

  /** `flat` goes from 0, a globe, to 1, a flat map. Draws only when something changed. */
  draw(view: FlatView, flat: number, ground: THREE.Texture, layer: { raster: SurveyRaster; paint: THREE.DataTexture; relief: THREE.DataTexture } | null, hills: boolean, contours: boolean) {
    // Painted worlds fill in bit by bit, which only shows in the version of their texture.
    const now = [view.lat, view.lon, view.scale, flat, ground.uuid, ground.version, layer?.paint.version, hills, contours].join()
    if (now === this.drawn) return
    this.drawn = now
    const u = this.uniforms
    ground.updateMatrix()
    u.uGround.value = ground
    u.uGroundPlace.value.copy(ground.matrix)
    u.uView.value.set(view.lon, view.lat, view.scale)
    u.uFlat.value = flat
    u.uHills.value = hills ? 1 : 0
    u.uContours.value = contours ? 1 : 0
    setSurvey(this.survey, layer)
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
