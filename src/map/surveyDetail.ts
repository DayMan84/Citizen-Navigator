import * as THREE from 'three'
import { BIOME_IDS } from '@/data/biomes'
import { drawObject, OBJECT_KINDS } from '@/data/surveyObjects'
import { colorOn } from '@/data/worldTones'
import { isLiquid, settleOf } from '@/map/groundMaterials'
import { detailUniforms, type DetailUniforms } from '@/map/surveyLook'
import { angleBetween, dabsOf, greatCircle, groundKm, landShows, MAX_METRES, meltOf, MAX_RAGGED, paintEdge, onPatch, patchShows, patchAt, plainBlend, seedOf, strokeWay, type LatLon, type Patchwork, type Stroke, type SurveyObject } from '@/nav/survey'

/**
 * A survey drawn sharply for the ground in view.
 *
 * Strokes are kept as lines, so they have no resolution of their own. The painted layers of a whole world stop at
 * about 3 km a cell. This draws the same strokes again, on the graphics card, into a square of ground that is just
 * larger than the view. The closer the view, the finer the square, down to centimetres. Nothing of it is stored.
 */
export type Wanted = { centre: LatLon; /** Half the width of ground needed, as a share of the world's radius. */ reach: number }
type Survey = { controls: NonNullable<ReturnType<typeof import('@/store/surveyStore').surveyNow>>['controls']; bodyId: string; radiusKm: number; strokes: Stroke[]; objects: SurveyObject[]; /** The shared map that the first strokes belong to. */ base?: unknown; live: Stroke | null; /** Goes up with every change to `live`. */ liveRev: number }
type Frame = Patchwork & { bodyId: string; /** Half the width of the square. */ half: number }
type Area = { x0: number; y0: number; x1: number; y1: number }
type Sheet = { paint: THREE.WebGLRenderTarget; /** See `kinds` of SurveyRaster. */ kinds: THREE.WebGLRenderTarget; /** See `shift` of SurveyRaster in nav/survey.ts. */ shift: THREE.WebGLRenderTarget; heights: THREE.WebGLRenderTarget }

/** Beyond this the square would bend too far round the world, and the coarse layers are as good. */
export const MAX_REACH = 0.62
/** The square is this much larger than the view, so that small moves need no new one. */
const ROOM = 1.45
const BATCH = 512
const WHOLE: Area = { x0: -1, y0: -1, x1: 1, y1: 1 }

const QUAD = /* glsl */ `
uniform vec4 uArea;
varying vec2 vAt;
void main() { vAt = mix(uArea.xy, uArea.zw, position.xy + 0.5); gl_Position = vec4(vAt, 0.0, 1.0); }
`
const SEGMENT = /* glsl */ `
attribute vec3 a;
attribute vec3 b;
attribute vec2 land;
varying vec2 vLand;
uniform float uRadius;
uniform float uReach;
uniform bool uForm;
varying vec2 vAt;
varying vec3 vA;
varying vec3 vB;
void main() {
  vLand = land;
  vA = a;
  vB = b;
  // The dabs of a landform keep the way they were drawn in b.
  vec2 end = uForm ? a.xy : b.xy;
  vec2 way = end - a.xy;
  vec2 along = length(way) > 1e-6 * uRadius ? normalize(way) : vec2(1.0, 0.0);
  vec2 side = vec2(-along.y, along.x);
  float grow = uRadius * uReach * 1.01;
  vec2 at = position.x < 0.0 ? a.xy - along * grow : end + along * grow;
  vAt = at + side * sign(position.y) * grow;
  gl_Position = vec4(vAt, 0.0, 1.0);
}
`
/** More than any two places can differ in height. */
const CLIMB = '50000.0'
/** The same sum as brushShare in nav/survey.ts. */
const COVER = /* glsl */ `
uniform float uRadius;
/** How far to go, in brushes. Paint gives back how far a place is inside that. */
uniform float uReach;
uniform bool uPaint;
uniform float uHalf;
uniform float uBlend;
uniform float uStrength;
uniform bool uSoft;
uniform float uProfile;
uniform float uFlow;
uniform mat3 uBasis;
uniform bool uForm;
uniform float uRough;
uniform int uSeed;
uniform float uCellIn;
float grain(vec2 p, int seed) {
  vec2 f = floor(p), u = p - f;
  ivec2 i = ivec2(f);
  u = u * u * u * (u * (u * 6.0 - 15.0) + 10.0);
  float sum = 0.0;
  for (int c = 0; c < 4; c++) {
    int x = c & 1, y = c >> 1;
    uint n = (uint(i.x + x) * 1597334673u) ^ (uint(i.y + y) * 3812015801u) ^ (uint(seed) * 2798796415u);
    n *= 1597334673u; n ^= n >> 15;
    n *= 2246822519u; n ^= n >> 13;
    sum += (x == 1 ? u.x : 1.0 - u.x) * (y == 1 ? u.y : 1.0 - u.y) * float(n >> 16);
  }
  return sum / 65535.0;
}
float gullies(float along, float side) {
  float sum = 0.0, weight = 0.55, size = 2.2;
  float x = along + 0.24 * (grain(vec2(side * 2.3, along * 0.9), uSeed + 7) - 0.5) + 0.05 * (grain(vec2(side * 6.1, along * 3.7), uSeed + 8) - 0.5);
  for (int i = 0; i < 5; i++) {
    float show = clamp(0.5 / (size * max(uCellIn, 1e-6)) - 1.0, 0.0, 1.0);
    if (show <= 0.0) break;
    sum += (0.35 - abs(2.0 * grain(vec2(x * size, side * size * 0.3 + float(i) * 5.5), uSeed + i) - 1.0)) * weight * show;
    weight *= 0.5;
    size *= 2.13;
  }
  return sum * (0.6 + 2.0 * grain(vec2(along * 1.3, side * 1.7 + 9.0), uSeed + 9));
}
/** The ground as it is before this stroke, and which way paint settles on it. */
uniform sampler2D uLie;
uniform float uWay;
uniform float uShows;
varying vec2 vLand;
varying vec2 vAt;
varying vec3 vA;
varying vec3 vB;
void main() {
  float r2 = dot(vAt, vAt);
  float in2 = uHalf * uHalf * r2;
  if (in2 > 1.0) discard;
  vec3 p = vec3(vAt, -uHalf * r2 / (1.0 + sqrt(1.0 - in2)));
  vec3 way = uForm ? vec3(0.0) : vB - vA, from = p - vA;
  float t = clamp(dot(from, way) / max(dot(way, way), 1e-20), 0.0, 1.0);
  float chord = length(from - way * t);
  // For large brushes the way over the ground is longer than the straight line.
  float half2 = min(chord * uHalf * 0.5, 1.0);
  float d = (half2 > 0.01 ? 2.0 * asin(half2) / uHalf : chord) / uRadius;
  if (d >= uReach) discard;
  if (uPaint) {
    float climb = uShows > 0.0 ? uShows * uWay * (texture2D(uLie, vAt * 0.5 + 0.5).r - mix(vLand.x, vLand.y, t)) : 0.0;
    // Only the largest is kept, and the least climb is wanted.
    gl_FragColor = vec4(uReach - d, ${CLIMB} - climb, 0.0, 0.0);
    return;
  }
  if (uForm) {
    // The same sum as formDab in nav/survey.ts.
    float s = clamp((d - (1.0 - uBlend)) / uBlend, 0.0, 1.0), q = (sqrt(s * s + 0.01) - 0.1) / 0.90499;
    float g = vLand.y * (uProfile == 2.0 ? pow(max(1.0 - q, 0.0), 2.3) : pow(1.0 - s * s, 3.0)), w = g * g * g * g;
    if (s >= 1.0 || w <= 1e-14) discard;
    vec3 up = vec3(vA.xy * uHalf, 1.0 + vA.z * uHalf);
    float right = dot(from, cross(vB, up)) / uRadius;
    gl_FragColor = vec4(w, w * right, uRough > 0.0 ? w * gullies(vLand.x + dot(from, vB) / uRadius, right) : 0.0, 0.0);
    return;
  }
  float f = uBlend > 0.001 ? min(1.0, (1.0 - d) / uBlend) : 1.0;
  if (uFlow > 0.0) {
    vec3 q = uBasis * (p * uHalf + vec3(0.0, 0.0, 1.0)) * uFlow;
    float a = dot(q, vec3(4.,7.,-3.)), b = dot(q, vec3(-2.,5.,6.)), c = dot(q, vec3(7.,2.,9.));
    float variation = sin(a + sin(b)) * cos(c) + 0.38 * sin(2.3 * b + cos(1.7 * c));
    float tFlow = clamp((d + 0.10 * variation * d * (1.0 - d) - (1.0 - uBlend)) / uBlend, 0.0, 1.0);
    f = pow(max(0.0, 1.0 - tFlow * tFlow), uProfile == 2.0 ? 7.0 : uProfile == 4.0 ? 2.5 : 5.5);
  } else if (uProfile > 0.0) {
    f = f * f * f * (10.0 + f * (6.0 * f - 15.0));
    if (uProfile == 2.0) f *= f;
    if (uProfile == 3.0) f *= 0.5;
  } else f = uSoft ? pow(1.0 - (1.0 - f) * (1.0 - f), 2.0) : f * f * (3.0 - 2.0 * f);
  gl_FragColor = vec4(f * uStrength);
}
`

/** The same sums as `paint`, wobble and ragged in nav/survey.ts. */
const PAINT = /* glsl */ `
uniform sampler2D uCover;
uniform float uEdge;
uniform float uWide;
/** How paint holds on higher or lower ground: see Settle in groundMaterials.ts. All 0 when it does not follow the land. */
uniform vec3 uSettle;
uniform float uSoftness;
/** How far the colour fades to each side of the edge. */
uniform float uFade;
/** The paint as it was before this stroke. */
uniform sampler2D uWas;
uniform float uKind;
uniform float uBrushes;
uniform float uCellAngle;
uniform float uStrength;
/** 0 for the colour, 1 for what goes beside it, 2 for the kind of ground. */
uniform int uPart;
uniform bool uRub;
uniform vec3 uColor;
uniform float uWater;
uniform vec2 uAmount;
uniform float uMany;
uniform float uHalf;
uniform mat3 uBasis;
varying vec2 vAt;
vec2 corner(ivec3 c) {
  uvec3 q = uvec3(c) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint n = (q.x ^ q.y ^ q.z) * 1597334673u;
  n ^= n >> 15;
  n *= 2246822519u;
  n ^= n >> 13;
  return vec2(float(n >> 16), float(n & 65535u)) / 65535.0;
}
vec2 lattice(vec3 p) {
  vec3 f = floor(p), u = p - f;
  ivec3 i = ivec3(f);
  u = u * u * (3.0 - 2.0 * u);
  vec2 low = mix(mix(corner(i), corner(i + ivec3(1, 0, 0)), u.x), mix(corner(i + ivec3(0, 1, 0)), corner(i + ivec3(1, 1, 0)), u.x), u.y);
  vec2 high = mix(mix(corner(i + ivec3(0, 0, 1)), corner(i + ivec3(1, 0, 1)), u.x), mix(corner(i + ivec3(0, 1, 1)), corner(i + ivec3(1, 1, 1)), u.x), u.y);
  return mix(low, high, u.z);
}
void main() {
  vec2 cover = texture2D(uCover, vAt * 0.5 + 0.5).rg;
  float seen = cover.r, in2 = uHalf * uHalf * dot(vAt, vAt);
  if (in2 > 1.0 || seen <= 0.0) discard;
  vec3 dir = uBasis * vec3(vAt * uHalf, sqrt(1.0 - in2));
  float at = seen - uEdge;
  float climb = ${CLIMB} - cover.g;
  bool hilly = uSettle.z > 0.0 && climb > 0.01;
  if (hilly || (uWide > 0.0 && abs(at) < uWide + uSoftness)) {
    float sum = 0.0, weight = 0.95, size = uBrushes * 1.3;
    for (int i = 0; i < 14; i++) {
      float show = clamp((0.6 - size * uCellAngle) / 0.3, 0.0, 1.0);
      if (show <= 0.0 || size >= ${MAX_RAGGED.toFixed(1)}) break;
      sum += (lattice(dir * size + float(i) * 17.0).x * 2.0 - 1.0) * weight * show;
      weight *= 0.6;
      size *= 2.07;
    }
    sum = clamp(sum, -1.0, 1.0);
    at += uWide * sum;
    if (hilly) at = min(at, (uSettle.x + uSettle.y * clamp(0.4 + 1.1 * sum, 0.0, 1.0) - climb) / uSettle.z + uSoftness * clamp(1.0 - climb / uSettle.x, 0.0, 1.0));
  }
  float f = uStrength * (uPart == 1 ? smoothstep(-uSoftness, uSoftness, at) : uFade > 0.0 ? smoothstep(-uFade, uFade, at) : step(0.0, at));
  if (uPart == 2) {
    if (f <= 0.0 || f < texture2D(uWas, vAt * 0.5 + 0.5).a * (1.0 - f)) discard;
    gl_FragColor = vec4(uKind / 255.0, 0.0, 0.0, 1.0);
    return;
  }
  if (uRub) { gl_FragColor = vec4(0.0, 0.0, 0.0, f); return; }
  if (uPart == 0) { gl_FragColor = vec4(uColor * f, f); return; }
  vec2 w = vec2(0.0);
  if (uAmount != vec2(0.0)) {
    vec3 p = dir * uMany;
    w = clamp(((lattice(p) + 0.5 * lattice(p * 2.17 + vec3(19.0, 7.0, 31.0))) / 1.5 - 0.5) * 3.4, -1.0, 1.0);
  }
  gl_FragColor = vec4((w * uAmount * 0.5 + 0.5) * f, uWater * f, f);
}
`

const cornerQuad = () => new THREE.PlaneGeometry(1, 1)
const flatMaterial = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({
  vertexShader: QUAD, fragmentShader, uniforms: { uArea: { value: new THREE.Vector4(-1, -1, 1, 1) }, ...uniforms },
  depthTest: false, depthWrite: false, toneMapped: false, ...extra,
})
const over = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const
const color = (hex: string) => new THREE.Vector3(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255))

/** The drawings of all kinds of objects, side by side. */
const SPRITE = 256
function atlas() {
  const canvas = document.createElement('canvas')
  canvas.width = SPRITE * OBJECT_KINDS.length
  canvas.height = SPRITE
  const ctx = canvas.getContext('2d')!
  OBJECT_KINDS.forEach((kind, i) => {
    ctx.save()
    ctx.beginPath(); ctx.rect(i * SPRITE, 0, SPRITE, SPRITE); ctx.clip()
    drawObject(ctx, kind, i * SPRITE, 0, SPRITE)
    ctx.restore()
  })
  const tex = new THREE.CanvasTexture(canvas)
  tex.anisotropy = 4
  return tex
}

export class SurveyDetail {
  readonly uniforms: DetailUniforms
  /** The square that is on show, or null. */
  shown: Frame | null = null
  /** Goes up whenever the picture changes. */
  version = 0
  private readonly camera = new THREE.Camera()
  private readonly scene = new THREE.Scene()
  private readonly mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>()
  private readonly quad = cornerQuad()
  private readonly segments = new THREE.InstancedBufferGeometry()
  private readonly ends = new THREE.InstancedInterleavedBuffer(new Float32Array(BATCH * 8), 8)
  private readonly sprites = new THREE.InstancedBufferGeometry()
  private readonly placed = new THREE.InstancedInterleavedBuffer(new Float32Array(BATCH * 7), 7)
  /** `done` has the finished strokes. `show` is a copy with the stroke in hand and the objects on top. */
  private readonly done: Sheet
  private readonly show: Sheet
  /** The objects, which lie on top of everything. */
  private readonly things: THREE.WebGLRenderTarget
  private readonly cover: THREE.WebGLRenderTarget
  private readonly pictures = atlas()
  private readonly brush = new THREE.ShaderMaterial({
    vertexShader: SEGMENT, fragmentShader: COVER, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    uniforms: { uReach: { value: 1 }, uPaint: { value: false }, uRadius: { value: 1 }, uHalf: { value: 1 }, uBlend: { value: 1 }, uStrength: { value: 1 }, uSoft: { value: false }, uProfile: { value: 0 }, uFlow: { value: 0 }, uForm: { value: false }, uRough: { value: 0 }, uSeed: { value: 0 }, uCellIn: { value: 0 }, uLie: { value: null }, uWay: { value: 0 }, uShows: { value: 0 }, uBasis: { value: new THREE.Matrix3() } },
  })
  private readonly apply: Record<'paint' | 'crater' | 'raise' | 'level' | 'form' | 'wear', THREE.ShaderMaterial>
  private readonly copy = flatMaterial('uniform sampler2D uFrom; varying vec2 vAt; void main() { gl_FragColor = texture2D(uFrom, vAt * 0.5 + 0.5); }', { uFrom: { value: null } }, { blending: THREE.NoBlending })
  private readonly stamp: THREE.ShaderMaterial

  private frame: Frame | null = null
  private strokes: Stroke[] = []
  private base: unknown
  private next = 0
  /** What still has to be drawn again after a stroke was taken back. */
  private area = WHOLE
  private controls?: Survey['controls']
  private stale = true
  private objects: SurveyObject[] | null = null
  private liveRev = -1

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly cells = 2048, uniforms = detailUniforms()) {
    this.uniforms = uniforms
    const full = renderer.extensions.has('EXT_color_buffer_float') && renderer.extensions.has('EXT_float_blend') && renderer.extensions.has('OES_texture_float_linear')
    const sheet = (): Sheet => ({
      paint: this.target(THREE.RGBAFormat, THREE.UnsignedByteType),
      kinds: this.target(THREE.RedFormat, THREE.UnsignedByteType),
      shift: this.target(THREE.RGBAFormat, THREE.HalfFloatType),
      heights: this.target(THREE.RGFormat, full ? THREE.FloatType : THREE.HalfFloatType),
    })
    this.done = sheet()
    this.show = sheet()
    this.things = this.target(THREE.RGBAFormat, THREE.UnsignedByteType)
    // Wide brushes have edges far finer than half a float can tell.
    this.cover = this.target(THREE.RGBAFormat, full ? THREE.FloatType : THREE.HalfFloatType)
    const uCover = { value: this.cover.texture }, head = 'uniform sampler2D uCover; uniform float uMetres; varying vec2 vAt; void main() { float f = texture2D(uCover, vAt * 0.5 + 0.5).r; gl_FragColor = '
    const mix = (out: string, extra: object) => flatMaterial(`${head}${out}; }`, { uCover, uMetres: { value: 0 } }, { ...over, ...extra })
    this.apply = {
      paint: flatMaterial(PAINT, {
        uCover, uEdge: { value: 0 }, uWide: { value: 0 }, uSettle: { value: new THREE.Vector3() }, uSoftness: { value: 1 }, uFade: { value: 0 }, uWas: { value: null }, uKind: { value: 0 }, uBrushes: { value: 1 }, uCellAngle: { value: 1 }, uStrength: { value: 1 }, uPart: { value: 0 }, uRub: { value: false },
        uColor: { value: new THREE.Vector3() }, uWater: { value: 0 }, uAmount: { value: new THREE.Vector2() }, uMany: { value: 1 }, uHalf: { value: 1 }, uBasis: { value: new THREE.Matrix3() },
      }, over),
      crater: mix('vec4(uMetres * f * (1.8 - 2.8 * f))', { blendDst: THREE.OneFactor }),
      raise: mix('vec4(uMetres * f)', { blendDst: THREE.OneFactor }),
      level: mix('vec4(uMetres * f, 0.0, 0.0, f)', {}),
      // The same sum as wearOff in nav/survey.ts, with uMetres for the wear.
      wear: mix('vec4(0.0, max(uMetres, 0.0) * f, 0.0, abs(uMetres) * f)', {}),
      // The same sum as formHeight.
      form: flatMaterial(`uniform sampler2D uCover; uniform float uMetres; uniform vec2 uShape; uniform float uMelt; varying vec2 vAt;
void main() {
  vec3 c = texture2D(uCover, vAt * 0.5 + 0.5).rgb;
  if (c.r <= 1e-14) discard;
  float raw = uMelt * sqrt(sqrt(c.r)), p = uMelt < 1.0 ? raw / pow(0.5 + 0.5 * pow(raw, 16.0), 0.0625) : raw;
  float beside = smoothstep(0.0, 0.75, c.g / c.r * sign(uShape.y));
  gl_FragColor = vec4(uMetres * (p * (1.0 - 2.2 * abs(uShape.y) * beside) + uShape.x * 0.32 * (c.b / c.r) * 4.0 * p * max(0.0, 1.0 - p)));
}`, { uCover, uMetres: { value: 0 }, uShape: { value: new THREE.Vector2() }, uMelt: { value: 0 } }, { ...over, blendDst: THREE.OneFactor }),
    }
    this.stamp = new THREE.ShaderMaterial({
      ...over, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, uniforms: { uObjects: { value: 1 }, uPictures: { value: this.pictures } },
      vertexShader: `attribute vec4 spot; attribute vec3 look; varying vec2 vUv;
void main() {
  vec2 part = position.xy * spot.zw;
  vUv = vec2((look.z + position.x + 0.5) / ${OBJECT_KINDS.length}.0, position.y + 0.5);
  gl_Position = vec4(spot.xy + vec2(part.x * look.x + part.y * look.y, part.y * look.x - part.x * look.y), 0.0, 1.0);
}`,
      fragmentShader: 'uniform float uObjects; uniform sampler2D uPictures; varying vec2 vUv; void main() { vec4 c = texture2D(uPictures, vUv); gl_FragColor = uObjects * vec4(c.rgb * c.a, c.a); }',
    })
    for (const [geometry, buffer, names] of [[this.segments, this.ends, [['a', 3, 0], ['b', 3, 3], ['land', 2, 6]]], [this.sprites, this.placed, [['spot', 4, 0], ['look', 3, 4]]]] as const) {
      geometry.index = this.quad.index
      geometry.setAttribute('position', this.quad.attributes.position)
      buffer.setUsage(THREE.DynamicDrawUsage)
      for (const [name, size, offset] of names) geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, size, offset))
    }
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
  }
  private target(format: THREE.PixelFormat, type: THREE.TextureDataType) {
    return new THREE.WebGLRenderTarget(this.cells, this.cells, { format, type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false })
  }

  /** Brings the picture up to date, for at most about `budgetMs` at a time. Gives back whether there is more to do. */
  update(survey: Survey | null, want: Wanted | null, budgetMs = 7): boolean {
    if (!survey || !want || want.reach > MAX_REACH || (!survey.strokes.length && !survey.objects.length && !survey.live)) {
      if (this.shown) this.version++
      this.shown = null
      this.uniforms.uFine.value.set(0, 0)
      return false
    }
    this.radiusKm = survey.radiusKm
    const fits = (f: Frame | null) => f && f.bodyId === survey.bodyId && angleBetween(f.centre, want.centre) + want.reach <= f.half * 1.02 && f.half <= want.reach * ROOM * 1.7
    if (!fits(this.frame)) {
      this.frame = { ...patchAt(want.centre), bodyId: survey.bodyId, half: Math.min(want.reach * ROOM, 0.84) }
      this.strokes = survey.strokes
      this.restart(WHOLE)
    } else if (survey.base !== this.base) {
      this.strokes = survey.strokes
      this.restart(WHOLE)
    } else if (survey.strokes !== this.strokes) {
      const old = this.strokes, now = survey.strokes, n = Math.min(old.length, now.length)
      this.strokes = now
      if (n && old[n - 1] !== now[n - 1]) this.restart(WHOLE)
      else if (now.length < old.length) this.restart(old.slice(n).reduce<Area>((a, s) => join(a, this.bounds(s)), { x0: 1, y0: 1, x1: -1, y1: -1 }))
    }
    this.base = survey.base
    const ready = this.next >= this.strokes.length
    if (ready && this.controls === survey.controls && !this.stale && survey.objects === this.objects && survey.liveRev === this.liveRev && this.shown === this.frame) return false

    const r = this.renderer
    const before = { target: r.getRenderTarget(), auto: r.autoClear, alpha: r.getClearAlpha(), color: r.getClearColor(new THREE.Color()) }
    r.autoClear = false
    r.setClearColor(0x000000, 0)
    const start = performance.now()
    if (this.stale && this.next === 0) {
      for (const t of [this.done.paint, this.done.kinds, this.done.shift, this.done.heights]) this.clear(t, this.area)
    }
    // The clock only sees this side of the work. For the graphics card, large brushes count by the ground they cover.
    let count = 0, covered = 0
    while (this.next < this.strokes.length && (count++ % 8 || performance.now() - start < budgetMs) && covered < budgetMs * 5) covered += this.draw(this.strokes[this.next++], this.done, survey.radiusKm)
    if (this.next >= this.strokes.length) {
      this.area = WHOLE
      this.stale = false
      this.compose(survey)
    }
    r.setRenderTarget(before.target)
    r.autoClear = before.auto
    r.setClearColor(before.color, before.alpha)
    return this.next < this.strokes.length
  }

  private restart(area: Area) {
    // Whatever was left over from an unfinished round has to be done as well.
    this.area = this.next < this.strokes.length || this.stale ? WHOLE : area
    this.next = 0
    this.stale = true
  }

  private compose(survey: Survey) {
    this.controls = survey.controls
    const { object } = survey.controls
    this.stamp.uniforms.uObjects.value = object.visible ? object.opacity : 0
    for (const [from, to] of [[this.done.paint, this.show.paint], [this.done.kinds, this.show.kinds], [this.done.shift, this.show.shift], [this.done.heights, this.show.heights]]) {
      this.copy.uniforms.uFrom.value = from.texture
      this.run(this.quad, this.copy, to, WHOLE)
    }
    if (survey.live) this.draw(survey.live, this.show, survey.radiusKm)
    this.objects = survey.objects
    this.liveRev = survey.liveRev
    this.clear(this.things, WHOLE)
    this.drawObjects(survey.objects, survey.radiusKm)
    const f = this.shown = this.frame!
    this.uniforms.uFinePaint.value = this.show.paint.texture
    this.uniforms.uFineKinds.value = this.show.kinds.texture
    this.uniforms.uFineShift.value = this.show.shift.texture
    this.uniforms.uFineHeights.value = this.show.heights.texture
    this.uniforms.uFineThings.value = this.things.texture
    this.uniforms.uFine.value.set(f.half, (2 * f.half * survey.radiusKm * 1000) / this.cells)
    this.version++
  }

  private run(geometry: THREE.BufferGeometry, material: THREE.Material, target: THREE.WebGLRenderTarget, area: Area) {
    this.scissor(target, area)
    this.mesh.geometry = geometry
    this.mesh.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, this.camera)
  }
  /** Changes only the heights (1), or only how much of the map's own relief is gone (2). */
  private masked(part: 1 | 2, material: THREE.Material, target: THREE.WebGLRenderTarget, area: Area) {
    const gl = this.renderer.getContext()
    // three.js can only switch all parts of a colour, and leaves this alone while it does not change.
    this.renderer.state.buffers.color.setMask(true)
    gl.colorMask(part === 1, part === 2, false, false)
    this.run(this.quad, material, target, area)
    gl.colorMask(true, true, true, true)
  }
  private scissor(target: THREE.WebGLRenderTarget, a: Area) {
    const cell = (v: number) => Math.min(this.cells, Math.max(0, (v * 0.5 + 0.5) * this.cells))
    const x = Math.floor(cell(a.x0)), y = Math.floor(cell(a.y0))
    target.scissorTest = true
    target.scissor.set(x, y, Math.max(0, Math.ceil(cell(a.x1)) - x), Math.max(0, Math.ceil(cell(a.y1)) - y))
  }
  private clear(target: THREE.WebGLRenderTarget, area: Area) {
    this.scissor(target, area)
    this.renderer.setRenderTarget(target)
    this.renderer.clear(true, false, false)
  }

  /** The part of the square a stroke can touch. Empty when it is elsewhere. */
  private bounds(s: Stroke): Area {
    const f = this.frame!, way = strokeWay(s.path)
    const [x, y, z] = onPatch(f, way.middle)
    const spare = way.reach + this.radius(s) * f.half * (this.edge(s)?.reach ?? 1)
    // Seen from above, a cap never looks larger than its angle.
    if (way.reach > 1.5) return WHOLE
    if (z < -1 - Math.sin(Math.min(spare, 1.5))) return { x0: 1, y0: 1, x1: -1, y1: -1 }
    const pad = 2 / this.cells
    return meet(WHOLE, { x0: (x - spare) / f.half - pad, y0: (y - spare) / f.half - pad, x1: (x + spare) / f.half + pad, y1: (y + spare) / f.half + pad })
  }
  /** A brush in half widths of the square, at least wide enough to leave a mark. */
  private radius(s: Stroke) { return Math.max(s.radiusKm / this.radiusKm / this.frame!.half, 1.5 / this.cells) }
  private radiusKm = 1
  /** The edge of painted ground, and how far from the middle of the brush it can still be seen. */
  private edge(s: Stroke) {
    if (s.kind !== 'biome') return null
    const edge = paintEdge(s, 2 / this.cells / this.radius(s))
    return { ...edge, reach: 1 + edge.soft }
  }

  /** Gives back how much of the square was touched, from 0 to 1. */
  private draw(s: Stroke, sheet: Sheet, radiusKm: number) {
    this.radiusKm = radiusKm
    const f = this.frame!, area = sheet === this.done ? meet(this.area, this.bounds(s)) : this.bounds(s)
    if (area.x0 >= area.x1 || area.y0 >= area.y1) return 0
    const radius = this.radius(s), real = s.radiusKm / radiusKm / f.half
    const u = this.brush.uniforms
    const edge = this.edge(s), far = radius * (edge?.reach ?? 1)
    u.uRadius.value = radius
    u.uReach.value = edge?.reach ?? 1
    u.uPaint.value = !!edge
    u.uHalf.value = f.half
    u.uBlend.value = s.blend ?? plainBlend(s.kind)
    const crater = s.kind === 'height' && s.profile === 'crater'
    // Attenuate a subpixel crater after shaping, or the bowl turns into a mound.
    const flow = s.kind === 'height' && s.flow
    const form = s.kind === 'height' ? s.form : undefined
    this.brush.blendEquation = flow || form ? THREE.AddEquation : THREE.MaxEquation
    this.brush.blendDst = flow ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor
    u.uForm.value = !!form
    if (form) {
      u.uBlend.value = Math.max(0.15, u.uBlend.value)
      u.uRough.value = form.rough
      u.uSeed.value = seedOf(s.path)
      u.uCellIn.value = 2 / this.cells / radius
    }
    u.uFlow.value = flow ? Math.min(10000, 0.48 * radiusKm / s.radiusKm) : 0
    if (flow) {
      u.uBlend.value = Math.max(0.15, u.uBlend.value)
      u.uBasis.value.fromArray([...f.east, ...f.north, ...f.up])
    }
    u.uStrength.value = crater || flow ? 1 : real / radius
    u.uSoft.value = s.kind === 'height'
    const profile = s.kind === 'height' && s.profile
    u.uProfile.value = crater ? 4 : profile === 'ridge' ? 2 : profile === 'smooth' ? 3 : profile ? 1 : 0
    const land = s.kind === 'biome' ? s.land : undefined, settle = settleOf(s.kind === 'biome' ? s.biome : null)
    u.uShows.value = land && settle.way ? landShows((real * this.cells) / 2) : 0
    u.uWay.value = settle.way
    // Paint leaves the heights as they are, so the finished ones also hold for the stroke in hand.
    u.uLie.value = this.done.heights.texture
    this.clear(this.cover, area)
    const data = this.ends.array as Float32Array
    let n = 0
    const flush = () => {
      if (!n) return
      this.segments.instanceCount = n
      this.ends.clearUpdateRanges()
      this.ends.addUpdateRange(0, n * 8)
      this.ends.needsUpdate = true
      this.run(this.segments, this.brush, this.cover, area)
      n = 0
    }
    const scaled = (p: [number, number, number]) => onPatch(f, p).map((v) => v / f.half)
    const add = (a: number[], b: number[], from = 0, to = 0, dab = false) => {
      const e = dab ? a : b
      if (Math.max(a[0], e[0]) < area.x0 - far || Math.min(a[0], e[0]) > area.x1 + far || Math.max(a[1], e[1]) < area.y0 - far || Math.min(a[1], e[1]) > area.y1 + far) return
      // The far side of the world.
      if (Math.max(a[2], e[2]) * f.half < -1) return
      data.set(a, n * 8)
      data.set(b, n * 8 + 3)
      data[n * 8 + 6] = from
      data[n * 8 + 7] = to
      if (++n === BATCH) flush()
    }
    // Short enough that a straight line stays close to the curve of the ground.
    const longest = Math.min(0.3, Math.sqrt(0.16 * radius * f.half))
    const { points } = strokeWay(s.path)
    let last = scaled(points[0])
    if (form) {
      const dabs = dabsOf(s.path, Math.min(s.radiusKm / radiusKm, Math.PI))
      points.forEach((point, i) => { const { way, along, tall } = dabs[i]; add(scaled(point), [dot(way, f.east), dot(way, f.north), dot(way, f.up)], along, tall, true) })
    } else if (flow) {
      for (const point of points) {
        const centre = scaled(point)
        add(centre, centre)
      }
    } else if (points.length === 1) add(last, last, land?.[0], land?.[0])
    else for (let i = 1; i < points.length; i++) {
      const to = scaled(points[i]), was = land?.[i - 1] ?? 0, is = land?.[i] ?? 0
      if (Math.hypot(to[0] - last[0], to[1] - last[1], to[2] - last[2]) * f.half <= longest) add(last, to, was, is)
      else {
        const at = (k: number): LatLon => ({ lat: s.path[k * 2], lon: s.path[k * 2 + 1] })
        const way = greatCircle(at(i - 1), at(i), longest).map((p) => scaled(groundKm(p, 1)))
        for (let k = 1; k < way.length; k++) add(way[k - 1], way[k], was + ((is - was) * (k - 1)) / (way.length - 1), was + ((is - was) * k) / (way.length - 1))
      }
      last = to
    }
    flush()
    const m = this.apply[s.kind === 'biome' ? 'paint' : s.form ? 'form' : s.profile === 'crater' ? 'crater' : s.op], v = m.uniforms
    v.uArea.value.set(area.x0, area.y0, area.x1, area.y1)
    if (s.kind === 'height') {
      v.uMetres.value = Math.max(-MAX_METRES, Math.min(MAX_METRES, s.metres)) * (crater || flow || form ? real / radius : 1)
      if (form) { v.uShape.value.set(form.rough, form.hollow); v.uMelt.value = meltOf(dabsOf(s.path, Math.min(s.radiusKm / radiusKm, Math.PI)), s.profile) }
      this.masked(1, m, sheet.heights, area)
      if (s.wear) {
        const { uMetres, uArea } = this.apply.wear.uniforms
        uMetres.value = s.wear * (flow ? real / radius : 1)
        uArea.value.copy(v.uArea.value)
        this.masked(2, this.apply.wear, sheet.heights, area)
      }
    } else {
      const cell = (2 * f.half) / this.cells
      v.uEdge.value = edge!.reach - edge!.at
      v.uWide.value = edge!.wide
      v.uSoftness.value = edge!.soft
      v.uFade.value = edge!.fade
      if (u.uShows.value > 0) v.uSettle.value.set(settle.free, settle.more, settle.over)
      else v.uSettle.value.set(0, 0, 0)
      v.uBrushes.value = radiusKm / s.radiusKm
      v.uCellAngle.value = cell
      v.uStrength.value = real / radius
      v.uRub.value = !s.biome
      v.uHalf.value = f.half
      v.uBasis.value.fromArray([...f.east, ...f.north, ...f.up])
      if (s.biome) v.uColor.value.copy(color(colorOn(f.bodyId, s.biome)))
      v.uWater.value = isLiquid(s.biome) ? 1 : 0
      const seen = s.vary ? patchShows(s.vary.sizeKm, cell * radiusKm) : 0
      v.uAmount.value.set((s.vary?.hue ?? 0) * seen, (s.vary?.light ?? 0) * seen)
      v.uMany.value = s.vary ? radiusKm / s.vary.sizeKm : 1
      // The kind goes first, as it depends on how much paint there was.
      if (s.biome) {
        v.uPart.value = 2
        v.uKind.value = BIOME_IDS.indexOf(s.biome) + 1
        v.uWas.value = sheet.paint.texture
        this.run(this.quad, m, sheet.kinds, area)
        v.uWas.value = null
      }
      v.uPart.value = 0
      this.run(this.quad, m, sheet.paint, area)
      v.uPart.value = 1
      this.run(this.quad, m, sheet.shift, area)
    }
    return ((area.x1 - area.x0) * (area.y1 - area.y0)) / 4
  }

  private drawObjects(objects: SurveyObject[], radiusKm: number) {
    const f = this.frame!, half = f.half * radiusKm * 1000, data = this.placed.array as Float32Array
    let n = 0
    const flush = () => {
      if (!n) return
      this.sprites.instanceCount = n
      this.placed.clearUpdateRanges()
      this.placed.addUpdateRange(0, n * 7)
      this.placed.needsUpdate = true
      this.run(this.sprites, this.stamp, this.things, WHOLE)
      n = 0
    }
    const least = (half * 2 / this.cells) * 1.5
    OBJECT_KINDS.forEach((kind, k) => {
      for (const o of objects) {
        if (o.kind !== kind || Math.max(o.long, o.wide) < least) continue
        const p = patchAt(o), [x, y, z] = onPatch(f, p.up).map((v) => v / f.half), spare = Math.max(o.long, o.wide) / half
        if (Math.abs(x) > 1 + spare || Math.abs(y) > 1 + spare || z * f.half < -1) continue
        // North is not quite up away from the middle of the square.
        const north = Math.atan2(p.north[0] * f.east[0] + p.north[1] * f.east[1], p.north[0] * f.north[0] + p.north[1] * f.north[1] + p.north[2] * f.north[2])
        const turn = (o.turn * Math.PI) / 180 + north
        data.set([x, y, o.wide / half, o.long / half, Math.cos(turn), Math.sin(turn), k], n * 7)
        if (++n === BATCH) flush()
      }
      flush()
    })
  }

  dispose() {
    for (const t of [...Object.values(this.done), ...Object.values(this.show), this.things, this.cover]) t.dispose()
    for (const m of [this.brush, this.copy, this.stamp, ...Object.values(this.apply)]) m.dispose()
    for (const g of [this.quad, this.segments, this.sprites]) g.dispose()
    this.pictures.dispose()
    this.uniforms.uFine.value.set(0, 0)
  }
}

const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const join = (a: Area, b: Area): Area => (b.x0 >= b.x1 || b.y0 >= b.y1 ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) })
const meet = (a: Area, b: Area): Area => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) })
