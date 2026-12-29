import * as THREE from 'three'
import { setSurveyLook, surveyUniforms } from '@/map/surveyLook'
import { NOISE_GLSL, SURVEY_GLSL } from '@/map/surveyGlsl'
import type { SurveyRaster } from '@/nav/survey'

const FRAGMENT = /* glsl */ `
uniform sampler2D uBase;
uniform float uStrength;
uniform float uFootprint;
varying vec2 vAt;
${NOISE_GLSL}${SURVEY_GLSL}
void main() {
  // North up, with OM-5 in the middle. The app counts longitude from OM-3, a quarter turn on.
  float lon = (vAt.x - 0.5) * 6.2831853, lat = (vAt.y - 0.5) * 3.1415927, ring = cos(lat);
  vec3 dir = vec3(cos(lon) * ring, sin(lon) * ring, sin(lat));
  vec3 color = texture2D(uBase, vec2(vAt.x, 1.0 - vAt.y)).rgb;
  vec2 away = vec2(2.0), slope;
  vec3 climb = surveyClimb(vAt, away, ring, uFootprint);
  slope = surveyBend(surveyShown(climb)) * uHeightAlpha;
  float rise = surveyRise(vAt, away);
  vec4 stone = surveyStone(dir, uFootprint);
  vec4 crags = vec4(surveyLie(dir, stone.xyz), stone.w, 1.0) * surveyRough(rise);
  Painted painted = surveyPaint(color, dir, vAt, away, uFootprint, surveySteep(climb) * uHeightAlpha + crags.xy * 0.3, stone);
  // The atlas has softer colours than the app.
  vec3 ink = pow(painted.color, vec3(1.0 / 2.2));
  ink = pow(mix(vec3(dot(ink, vec3(0.3, 0.59, 0.11))), ink, 0.62) * 0.76 + 0.15, vec3(2.2));
  vec3 ground = surveyLit(ink * (1.0 + 0.45 * uHeightAlpha * surveyStands(vAt, away, ring, uFootprint)) * (1.0 + 0.22 * crags.z), (slope + crags.xy * 0.8 + painted.slope) * uStrength, 0.95);
  gl_FragColor = vec4(mix(surveyShallow(color, painted.shallow), ground, painted.cover), 1.0);
  #include <colorspace_fragment>
}
`

/** Lays painted ground over a finished atlas, with the same look as in the app. Works in a worker. Throws without a graphics card. */
export function paintAtlas(canvas: OffscreenCanvas, pixels: Uint8ClampedArray, edits: SurveyRaster, biome: number, height: number, strength: number, bumps: boolean) {
  const { width, height: rows } = canvas
  const renderer = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true })
  if (renderer.capabilities.maxTextureSize < width) throw Error('The atlas is too large for this graphics card')
  const errors: string[] = []
  renderer.debug.onShaderError = (gl, program) => errors.push(gl.getProgramInfoLog(program) ?? 'shader')
  renderer.setSize(width, rows, false)
  const picture = (data: ArrayBufferView, w: number, h: number, format: THREE.PixelFormat, type: THREE.TextureDataType, mips: boolean) => {
    const t = new THREE.DataTexture(data as BufferSource, w, h, format, type)
    t.wrapS = THREE.RepeatWrapping
    t.magFilter = THREE.LinearFilter
    t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
    t.generateMipmaps = mips
    t.needsUpdate = true
    return t
  }
  const base = picture(new Uint8Array(pixels.buffer as ArrayBuffer), width, rows, THREE.RGBAFormat, THREE.UnsignedByteType, false)
  base.colorSpace = THREE.SRGBColorSpace
  const layers = (['rgba', 'shift'] as const).map((k) => picture(edits[k], edits.width, edits.height, THREE.RGBAFormat, THREE.UnsignedByteType, true))
  const kinds = picture(edits.kinds, edits.width, edits.height, THREE.RedFormat, THREE.UnsignedByteType, false)
  const relief = picture(edits.half, edits.width, edits.height, THREE.RGFormat, THREE.HalfFloatType, false)
  const survey = surveyUniforms()
  setSurveyLook(survey, { raster: edits, paint: layers[0], kinds, shift: layers[1], relief, body: edits.body }, biome, height, bumps)
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAGMENT, depthTest: false,
    uniforms: { ...survey, uBase: { value: base }, uStrength: { value: strength }, uFootprint: { value: Math.PI / rows } },
  }))
  mesh.frustumCulled = false
  const scene = new THREE.Scene()
  scene.add(mesh)
  renderer.render(scene, new THREE.Camera())
  if (errors.length || renderer.getContext().isContextLost()) throw Error(errors[0] ?? 'The graphics card gave up')
}
