import * as THREE from 'three'
import { BIOMES } from '@/data/biomes'
import { drawObject, OBJECT_KINDS } from '@/data/surveyObjects'
import { angleBetween, greatCircle, groundKm, MAX_METRES, onPatch, patchShows, patchAt, plainBlend, strokeWay, type LatLon, type Patchwork, type Stroke, type SurveyObject } from '@/nav/survey'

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
type Sheet = { paint: THREE.WebGLRenderTarget; /** How far the paint's hue and light are moved, multiplied by its alpha. */ shift: THREE.WebGLRenderTarget; heights: THREE.WebGLRenderTarget }

/** Beyond this the square would bend too far round the world, and the coarse layers are as good. */
export const MAX_REACH = 0.36
/** The square is this much larger than the view, so that small moves need no new one. */
const ROOM = 1.45
const BATCH = 512
const WHOLE: Area = { x0: -1, y0: -1, x1: 1, y1: 1 }

/** Uniforms for DETAIL_GLSL. Shared by reference with the materials that show the survey. */
export const detailUniforms = () => ({
  uFinePaint: { value: null as THREE.Texture | null }, uFineShift: { value: null as THREE.Texture | null }, uFineHeights: { value: null as THREE.Texture | null },
  /** Half width of the square in radii (0 for none), and the metres one of its cells covers. */
  uFine: { value: new THREE.Vector2() },
})
export type DetailUniforms = ReturnType<typeof detailUniforms>

const QUAD = /* glsl */ `
uniform vec4 uArea;
varying vec2 vAt;
void main() { vAt = mix(uArea.xy, uArea.zw, position.xy + 0.5); gl_Position = vec4(vAt, 0.0, 1.0); }
`
const SEGMENT = /* glsl */ `
attribute vec3 a;
attribute vec3 b;
uniform float uRadius;
varying vec2 vAt;
varying vec3 vA;
varying vec3 vB;
void main() {
  vA = a;
  vB = b;
  vec2 way = b.xy - a.xy;
  vec2 along = length(way) > 1e-6 * uRadius ? normalize(way) : vec2(1.0, 0.0);
  vec2 side = vec2(-along.y, along.x);
  float grow = uRadius * 1.01;
  vec2 at = position.x < 0.0 ? a.xy - along * grow : b.xy + along * grow;
  vAt = at + side * sign(position.y) * grow;
  gl_Position = vec4(vAt, 0.0, 1.0);
}
`
/** The same sum as brushShare in nav/survey.ts. */
const COVER = /* glsl */ `
uniform float uRadius;
uniform float uHalf;
uniform float uBlend;
uniform float uStrength;
uniform bool uSoft;
uniform float uProfile;
uniform float uFlow;
uniform mat3 uBasis;
varying vec2 vAt;
varying vec3 vA;
varying vec3 vB;
void main() {
  float r2 = dot(vAt, vAt);
  float in2 = uHalf * uHalf * r2;
  if (in2 > 1.0) discard;
  vec3 p = vec3(vAt, -uHalf * r2 / (1.0 + sqrt(1.0 - in2)));
  vec3 way = vB - vA, from = p - vA;
  float t = clamp(dot(from, way) / max(dot(way, way), 1e-20), 0.0, 1.0);
  float chord = length(from - way * t);
  // For large brushes the way over the ground is longer than the straight line.
  float half2 = min(chord * uHalf * 0.5, 1.0);
  float d = (half2 > 0.01 ? 2.0 * asin(half2) / uHalf : chord) / uRadius;
  if (d >= 1.0) discard;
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

/** The same sum as wobble in nav/survey.ts. */
const SHIFT = /* glsl */ `
uniform sampler2D uCover;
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
  float f = texture2D(uCover, vAt * 0.5 + 0.5).r, in2 = uHalf * uHalf * dot(vAt, vAt);
  if (in2 > 1.0) discard;
  vec3 p = uBasis * vec3(vAt * uHalf, sqrt(1.0 - in2)) * uMany;
  vec2 w = clamp(((lattice(p) + 0.5 * lattice(p * 2.17 + vec3(19.0, 7.0, 31.0))) / 1.5 - 0.5) * 3.4, -1.0, 1.0);
  gl_FragColor = vec4(w * uAmount * f, 0.0, f);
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
  private readonly ends = new THREE.InstancedInterleavedBuffer(new Float32Array(BATCH * 6), 6)
  private readonly sprites = new THREE.InstancedBufferGeometry()
  private readonly placed = new THREE.InstancedInterleavedBuffer(new Float32Array(BATCH * 7), 7)
  /** `done` has the finished strokes. `show` is a copy with the stroke in hand and the objects on top. */
  private readonly done: Sheet
  private readonly show: Sheet
  private readonly cover: THREE.WebGLRenderTarget
  private readonly pictures = atlas()
  private readonly brush = new THREE.ShaderMaterial({
    vertexShader: SEGMENT, fragmentShader: COVER, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    uniforms: { uRadius: { value: 1 }, uHalf: { value: 1 }, uBlend: { value: 1 }, uStrength: { value: 1 }, uSoft: { value: false }, uProfile: { value: 0 }, uFlow: { value: 0 }, uBasis: { value: new THREE.Matrix3() } },
  })
  private readonly apply: Record<'paint' | 'shift' | 'rub' | 'crater' | 'raise' | 'level', THREE.ShaderMaterial>
  private readonly copy = flatMaterial('uniform sampler2D uFrom; varying vec2 vAt; void main() { gl_FragColor = texture2D(uFrom, vAt * 0.5 + 0.5); }', { uFrom: { value: null } }, { blending: THREE.NoBlending })
  private readonly fade = flatMaterial('uniform float uOpacity; void main() { gl_FragColor = vec4(uOpacity); }', { uOpacity: { value: 1 } }, { ...over, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcAlphaFactor })
  private readonly stamp: THREE.ShaderMaterial
  /** Takes the variation away under an object, which has its own colours. */
  private readonly unshift: THREE.ShaderMaterial
  /** Whether any stroke drawn since the last start has varied colours. Until then the shift stays empty. */
  private varies = false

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
      shift: this.target(THREE.RGFormat, THREE.HalfFloatType),
      heights: this.target(THREE.RedFormat, full ? THREE.FloatType : THREE.HalfFloatType),
    })
    this.done = sheet()
    this.show = sheet()
    this.cover = this.target(THREE.RedFormat, THREE.HalfFloatType)
    const uCover = { value: this.cover.texture }, head = 'uniform sampler2D uCover; uniform vec3 uColor; uniform float uMetres; varying vec2 vAt; void main() { float f = texture2D(uCover, vAt * 0.5 + 0.5).r; gl_FragColor = '
    const mix = (out: string, extra: object) => flatMaterial(`${head}${out}; }`, { uCover, uColor: { value: new THREE.Vector3() }, uMetres: { value: 0 } }, { ...over, ...extra })
    this.apply = {
      paint: mix('vec4(uColor * f, f)', {}),
      shift: flatMaterial(SHIFT, { uCover, uAmount: { value: new THREE.Vector2() }, uMany: { value: 1 }, uHalf: { value: 1 }, uBasis: { value: new THREE.Matrix3() } }, over),
      rub: mix('vec4(0.0, 0.0, 0.0, f)', { blendSrc: THREE.ZeroFactor }),
      crater: mix('vec4(uMetres * f * (1.8 - 2.8 * f))', { blendDst: THREE.OneFactor }),
      raise: mix('vec4(uMetres * f)', { blendDst: THREE.OneFactor }),
      level: mix('vec4(uMetres * f, 0.0, 0.0, f)', {}),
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
    this.unshift = this.stamp.clone()
    this.unshift.uniforms = this.stamp.uniforms
    this.unshift.blendSrc = THREE.ZeroFactor
    for (const [geometry, buffer, names] of [[this.segments, this.ends, [['a', 3, 0], ['b', 3, 3]]], [this.sprites, this.placed, [['spot', 4, 0], ['look', 3, 4]]]] as const) {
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
      this.frame = { ...patchAt(want.centre), bodyId: survey.bodyId, half: Math.min(want.reach * ROOM, 0.5) }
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
      for (const t of [this.done.paint, this.done.shift, this.done.heights]) this.clear(t, this.area)
      if (this.area === WHOLE) this.varies = false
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
    const { biome, object } = survey.controls
    this.stamp.uniforms.uObjects.value = object.visible ? object.opacity : 0
    for (const [from, to] of [[this.done.paint, this.show.paint], [this.done.shift, this.show.shift], [this.done.heights, this.show.heights]]) {
      this.copy.uniforms.uFrom.value = from.texture
      this.run(this.quad, this.copy, to, WHOLE)
    }
    const before = this.varies
    if (survey.live) this.draw(survey.live, this.show, survey.radiusKm)
    if (!biome.visible || biome.opacity < 1) {
      this.fade.uniforms.uOpacity.value = biome.visible ? biome.opacity : 0
      this.run(this.quad, this.fade, this.show.paint, WHOLE)
      this.run(this.quad, this.fade, this.show.shift, WHOLE)
    }
    this.objects = survey.objects
    this.liveRev = survey.liveRev
    this.drawObjects(survey.objects, survey.radiusKm)
    // The stroke in hand is only on the copy.
    this.varies = before
    const f = this.shown = this.frame!
    this.uniforms.uFinePaint.value = this.show.paint.texture
    this.uniforms.uFineShift.value = this.show.shift.texture
    this.uniforms.uFineHeights.value = this.show.heights.texture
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
    const spare = way.reach + this.radius(s) * f.half
    // Seen from above, a cap never looks larger than its angle.
    if (way.reach > 1.5) return WHOLE
    if (z < -1 - Math.sin(Math.min(spare, 1.5))) return { x0: 1, y0: 1, x1: -1, y1: -1 }
    const pad = 2 / this.cells
    return meet(WHOLE, { x0: (x - spare) / f.half - pad, y0: (y - spare) / f.half - pad, x1: (x + spare) / f.half + pad, y1: (y + spare) / f.half + pad })
  }
  /** A brush in half widths of the square, at least wide enough to leave a mark. */
  private radius(s: Stroke) { return Math.max(s.radiusKm / this.radiusKm / this.frame!.half, 1.5 / this.cells) }
  private radiusKm = 1

  /** Gives back how much of the square was touched, from 0 to 1. */
  private draw(s: Stroke, sheet: Sheet, radiusKm: number) {
    this.radiusKm = radiusKm
    const f = this.frame!, area = sheet === this.done ? meet(this.area, this.bounds(s)) : this.bounds(s)
    if (area.x0 >= area.x1 || area.y0 >= area.y1) return 0
    const radius = this.radius(s), real = s.radiusKm / radiusKm / f.half
    const u = this.brush.uniforms
    u.uRadius.value = radius
    u.uHalf.value = f.half
    u.uBlend.value = s.blend ?? plainBlend(s.kind)
    const crater = s.kind === 'height' && s.profile === 'crater'
    // Attenuate a subpixel crater after shaping, or the bowl turns into a mound.
    const flow = s.kind === 'height' && s.flow
    this.brush.blendEquation = flow ? THREE.AddEquation : THREE.MaxEquation
    this.brush.blendDst = flow ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor
    u.uFlow.value = flow ? Math.min(10000, 0.48 * radiusKm / s.radiusKm) : 0
    if (flow) {
      u.uBlend.value = Math.max(0.15, u.uBlend.value)
      u.uBasis.value.fromArray([...f.east, ...f.north, ...f.up])
    }
    u.uStrength.value = crater || flow ? 1 : real / radius
    u.uSoft.value = s.kind === 'height'
    const profile = s.kind === 'height' && s.profile
    u.uProfile.value = crater ? 4 : profile === 'ridge' ? 2 : profile === 'smooth' ? 3 : profile ? 1 : 0
    this.clear(this.cover, area)
    const data = this.ends.array as Float32Array
    let n = 0
    const flush = () => {
      if (!n) return
      this.segments.instanceCount = n
      this.ends.clearUpdateRanges()
      this.ends.addUpdateRange(0, n * 6)
      this.ends.needsUpdate = true
      this.run(this.segments, this.brush, this.cover, area)
      n = 0
    }
    const scaled = (p: [number, number, number]) => onPatch(f, p).map((v) => v / f.half)
    const add = (a: number[], b: number[]) => {
      if (Math.max(a[0], b[0]) < area.x0 - radius || Math.min(a[0], b[0]) > area.x1 + radius || Math.max(a[1], b[1]) < area.y0 - radius || Math.min(a[1], b[1]) > area.y1 + radius) return
      // The far side of the world.
      if (Math.max(a[2], b[2]) * f.half < -1) return
      data.set(a, n * 6)
      data.set(b, n * 6 + 3)
      if (++n === BATCH) flush()
    }
    // Short enough that a straight line stays close to the curve of the ground.
    const longest = Math.min(0.3, Math.sqrt(0.16 * radius * f.half))
    const { points } = strokeWay(s.path)
    let last = scaled(points[0])
    if (flow) {
      for (const point of points) {
        const centre = scaled(point)
        add(centre, centre)
      }
    } else if (points.length === 1) add(last, last)
    else for (let i = 1; i < points.length; i++) {
      const to = scaled(points[i])
      if (Math.hypot(to[0] - last[0], to[1] - last[1], to[2] - last[2]) * f.half <= longest) add(last, to)
      else {
        const at = (k: number): LatLon => ({ lat: s.path[k * 2], lon: s.path[k * 2 + 1] })
        const way = greatCircle(at(i - 1), at(i), longest).map((p) => scaled(groundKm(p, 1)))
        for (let k = 1; k < way.length; k++) add(way[k - 1], way[k])
      }
      last = to
    }
    flush()
    const how = s.kind === 'biome' ? (s.biome ? 'paint' : 'rub') : s.profile === 'crater' ? 'crater' : s.op, m = this.apply[how]
    if (s.kind === 'biome') { if (s.biome) m.uniforms.uColor.value.copy(color(BIOMES[s.biome].color)) }
    else m.uniforms.uMetres.value = Math.max(-MAX_METRES, Math.min(MAX_METRES, s.metres)) * (crater || flow ? real / radius : 1)
    m.uniforms.uArea.value.set(area.x0, area.y0, area.x1, area.y1)
    this.run(this.quad, m, s.kind === 'biome' ? sheet.paint : sheet.heights, area)
    if (s.kind === 'biome' && (s.vary || this.varies)) {
      // Plain paint covers the variation of what was there.
      const vary = s.biome ? s.vary : undefined, shift = vary ? this.apply.shift : this.apply.rub
      if (vary) {
        const seen = patchShows(vary.sizeKm, (2 * f.half * radiusKm) / this.cells), v = shift.uniforms
        v.uAmount.value.set(vary.hue * seen, vary.light * seen)
        v.uMany.value = radiusKm / vary.sizeKm
        v.uHalf.value = f.half
        v.uBasis.value.fromArray([...f.east, ...f.north, ...f.up])
        this.varies = true
      }
      shift.uniforms.uArea.value.set(area.x0, area.y0, area.x1, area.y1)
      this.run(this.quad, shift, sheet.shift, area)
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
      this.run(this.sprites, this.stamp, this.show.paint, WHOLE)
      if (this.varies) this.run(this.sprites, this.unshift, this.show.shift, WHOLE)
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
    for (const t of [...Object.values(this.done), ...Object.values(this.show), this.cover]) t.dispose()
    for (const m of [this.brush, this.copy, this.fade, this.stamp, this.unshift, ...Object.values(this.apply)]) m.dispose()
    for (const g of [this.quad, this.segments, this.sprites]) g.dispose()
    this.pictures.dispose()
    this.uniforms.uFine.value.set(0, 0)
  }
}

const join = (a: Area, b: Area): Area => (b.x0 >= b.x1 || b.y0 >= b.y1 ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) })
const meet = (a: Area, b: Area): Area => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) })
