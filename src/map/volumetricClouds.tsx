import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useOverlayStore } from '@/store/overlayStore'
import type { CloudLook } from '@/map/lushWorld'
import { pace } from '@/map/framePace'

/**
 * Volumetric clouds for a whole planet: a thin shell of air that is ray-marched on the graphics card.
 * The world's flat cloud map says where clouds are, 3D noise gives them shape, and a few extra
 * samples toward the star shade them. All distances are in planet radii.
 *
 * This is by far the heaviest thing on the map, so it is drawn small into a picture of its own, only as
 * often as the view changes, and that picture is laid over the planet.
 *
 * Decoration only: the game does not say where its clouds are.
 */
export const CLOUD_BASE = 1.0085
export const CLOUD_TOP = 1.0175
/** Where the flat layer hands over to the volumetric one, in radii from the centre. */
export const VOLUME_NEAR = 2.6
export const VOLUME_FAR = 3.4

const SIZE = 64
let noise: THREE.Data3DTexture | null = null

/** Tiling 3D noise. Red is billowy shapes, green is finer wisps. Painted in slices to avoid a hitch. */
function cloudNoise() {
  if (noise) return noise
  const data = new Uint8Array(SIZE * SIZE * SIZE * 2).fill(128)
  const texture = new THREE.Data3DTexture(data, SIZE, SIZE, SIZE)
  texture.format = THREE.RGFormat
  texture.type = THREE.UnsignedByteType
  texture.magFilter = THREE.LinearFilter
  // Smaller copies for distance, or fine wisps turn to glitter from orbit.
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping
  texture.unpackAlignment = 1
  noise = texture

  const hash = (x: number, y: number, z: number, k: number) => {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(k, 1274126177)
    n = Math.imul(n ^ (n >>> 13), 1274126177)
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296
  }
  // One feature point per cell, looked up from tables because this runs millions of times.
  const cells = new Map<number, Float32Array>()
  const pointsFor = (count: number) => {
    let points = cells.get(count)
    if (points) return points
    points = new Float32Array(count ** 3 * 3)
    for (let i = 0, z = 0; z < count; z++) for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) {
      for (let k = 0; k < 3; k++) points[i++] = hash(x, y, z, count * 7 + k)
    }
    cells.set(count, points)
    return points
  }
  /** 1 at a feature point, 0 far from any: round puffs. */
  const puffs = (u: number, v: number, w: number, count: number) => {
    const points = pointsFor(count)
    const x = u * count, y = v * count, z = w * count
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
    let best = 1
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = (xi + dx + count) % count, cy = (yi + dy + count) % count, cz = (zi + dz + count) % count
      const i = (cz * count * count + cy * count + cx) * 3
      const ex = xi + dx + points[i] - x, ey = yi + dy + points[i + 1] - y, ez = zi + dz + points[i + 2] - z
      const d = ex * ex + ey * ey + ez * ez
      if (d < best) best = d
    }
    return 1 - Math.sqrt(best)
  }
  const smooth = (t: number) => t * t * (3 - 2 * t)
  const value = (u: number, v: number, w: number, count: number) => {
    const x = u * count, y = v * count, z = w * count
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
    const fx = smooth(x - xi), fy = smooth(y - yi), fz = smooth(z - zi)
    const at = (i: number, j: number, k: number) => hash((xi + i) % count, (yi + j) % count, (zi + k) % count, count)
    const mix = (a: number, b: number, t: number) => a + (b - a) * t
    return mix(
      mix(mix(at(0, 0, 0), at(1, 0, 0), fx), mix(at(0, 1, 0), at(1, 1, 0), fx), fy),
      mix(mix(at(0, 0, 1), at(1, 0, 1), fx), mix(at(0, 1, 1), at(1, 1, 1), fx), fy),
      fz,
    )
  }
  let z = 0
  const work = () => {
    const until = performance.now() + 8
    while (z < SIZE && performance.now() < until) {
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        const u = x / SIZE, v = y / SIZE, w = z / SIZE
        const soft = value(u, v, w, 4) * 0.55 + value(u, v, w, 8) * 0.3 + value(u, v, w, 16) * 0.15
        const billow = puffs(u, v, w, 4) * 0.6 + puffs(u, v, w, 8) * 0.28 + puffs(u, v, w, 16) * 0.12
        const fine = puffs(u, v, w, 8) * 0.55 + puffs(u, v, w, 16) * 0.45
        const i = (z * SIZE * SIZE + y * SIZE + x) * 2
        data[i] = 255 * Math.min(1, Math.max(0, soft * 0.45 + billow * 0.75))
        data[i + 1] = 255 * Math.min(1, Math.max(0, fine * 1.15))
      }
      z++
    }
    if (z < SIZE) window.setTimeout(work, 4)
    else texture.needsUpdate = true
  }
  window.setTimeout(work, 0)
  return texture
}

const VERTEX = /* glsl */ `
varying vec3 vShell;
void main() {
  vShell = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

/** Lays the finished picture over the planet, behind whatever stands in front of it. */
const LAY_VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`
const LAY_FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uPicture;
uniform vec2 uScreen;
void main() {
  #include <logdepthbuf_fragment>
  vec2 at = gl_FragCoord.xy / uScreen;
  // Four samples round the point, which blends away the grain that hides the steps.
  vec2 off = 0.8 / vec2(textureSize(uPicture, 0));
  vec4 cloud = 0.25 * (texture2D(uPicture, at + off) + texture2D(uPicture, at - off)
    + texture2D(uPicture, at + vec2(off.x, -off.y)) + texture2D(uPicture, at + vec2(-off.x, off.y)));
  if (cloud.a < 0.003) discard;
  gl_FragColor = vec4(cloud.rgb / cloud.a, cloud.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const FRAGMENT = /* glsl */ `
precision highp sampler3D;
#include <common>
uniform sampler2D uMap;
uniform sampler3D uNoise;
uniform vec3 uCamera;
uniform float uHeight;
uniform vec3 uStar;
uniform vec3 uSunlight;
uniform vec3 uSkylight;
uniform vec3 uTint;
uniform float uEven;
uniform float uAmount;
uniform float uSteps;
uniform float uPixel;
uniform vec4 uClear;
uniform float uClock;
varying vec3 vShell;

const float BASE = ${(CLOUD_BASE - 1).toFixed(5)};
const float TOP = ${(CLOUD_TOP - 1).toFixed(5)};

/** Where a ray crosses a sphere at the given height. Written in heights so it stays exact near the ground. */
bool cross_(vec3 dir, float b, float height, out float near, out float far) {
  float c = (uHeight - height) * (2.0 + uHeight + height);
  float d = b * b - c;
  if (d < 0.0) return false;
  d = sqrt(d);
  near = -b - d;
  far = -b + d;
  return true;
}

float cover(vec3 up, float lod) {
  vec2 uv = vec2(atan(up.z, -up.x) / 6.2831853, 0.5 + asin(clamp(up.y, -1.0, 1.0)) / 3.1415927);
  float c = textureLod(uMap, uv, max(lod, 0.0)).a;
  // Opens a gap over the place being looked at from above.
  if (uClear.w > 0.0) c *= smoothstep(0.55, 1.3, distance(up, uClear.xyz) / uClear.w);
  return c;
}

/** The level of detail given is for the cloud map, 204 pixels per radius. The noise has 64 per tile. */
vec2 noiseAt(vec3 q, float tiles, float lod) {
  return textureLod(uNoise, q * tiles, max(0.0, lod + log2(tiles * 64.0 / 204.0))).rg;
}

/** Thickness at a point, 0 to 1. */
float density(vec3 p, float lod, bool fine) {
  float r = length(p);
  float h = (r - 1.0 - BASE) / (TOP - BASE);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  float c = cover(p / r, lod);
  if (c < 0.03) return 0.0;
  vec3 q = p + vec3(uClock, 0.0, -uClock);
  // Broad swells decide where towers stand and where the deck stays low or breaks open.
  float swell = smoothstep(0.38, 0.78, noiseAt(q, 5.3, lod).r);
  float crown = 0.16 + 0.84 * c * (0.25 + 0.75 * swell);
  // Flat bottoms, rounded tops.
  float shape = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(crown * 0.35, crown, h));
  float billow = noiseAt(q, 33.0, lod).r * 0.68 + noiseAt(q, 79.0, lod).r * 0.32;
  float d = shape * c * (0.92 + 0.35 * swell) - (1.0 - billow) * 1.2;
  if (d <= 0.0) return 0.0;
  if (fine) d -= (1.0 - noiseAt(q, 211.0, lod).g) * 0.24 * (1.0 - smoothstep(0.0, 0.5, d));
  return clamp(d * 1.25, 0.0, 1.0);
}

float lobe(float c, float g) {
  float g2 = g * g;
  return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5);
}

void main() {
  vec3 dir = normalize(vShell - uCamera);
  float b = dot(uCamera, dir);
  float n, f, start, end;
  if (!cross_(dir, b, TOP, n, f) || f <= 0.0) discard;
  start = max(n, 0.0);
  end = f;
  float gn, gf;
  bool ground = cross_(dir, b, 0.0, gn, gf) && gn > 0.0;
  if (ground) end = min(end, gn);
  float bn, bf;
  if (cross_(dir, b, BASE, bn, bf)) {
    if (uHeight < BASE) start = max(start, bf);
    else if (bn > 0.0) end = min(end, bn);
  }
  if (end <= start) discard;
  // Toward the horizon the path runs on for ever. The far end is lost in haze anyway.
  float span = min(end - start, 0.2);

  float steps = floor(uSteps);
  // Even noise per pixel hides the steps without crawling.
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float cosine = dot(dir, uStar);
  float phase = mix(lobe(cosine, 0.55), lobe(cosine, -0.15), 0.55);
  vec3 light = vec3(0.0);
  float through = 1.0;
  float previous = 0.0;
  float reach = 0.0;
  for (float i = 0.0; i < 40.0; i += 1.0) {
    if (i >= steps || through < 0.02) break;
    float x = (i + 1.0) / steps;
    float next = span * x * mix(1.0, x, 0.55);
    float size = next - previous;
    float t = start + previous + size * jitter;
    previous = next;
    vec3 p = uCamera + dir * t;
    float lod = log2(max(t, 1e-5) * uPixel * 204.0);
    float d = density(p, lod, true);
    if (d <= 0.0) continue;
    vec3 up = normalize(p);
    float h = clamp((length(p) - 1.0 - BASE) / (TOP - BASE), 0.0, 1.0);
    // With even lighting there is no real star direction, so light every cloud from high on one side.
    vec3 star = uEven > 0.5 ? normalize(up + 1.5 * normalize(vec3(up.z, 0.35, -up.x))) : uStar;
    float shade = 0.0;
    float hop = 0.0006;
    vec3 s = p;
    for (int k = 0; k < 4; k++) {
      s += star * hop;
      shade += density(s, lod + 1.0, false) * hop;
      hop *= 1.9;
    }
    float tau = shade * 3600.0;
    // The second term stands in for light bouncing around inside the cloud.
    float direct = max(exp(-tau), 0.26 * exp(-tau * 0.16));
    float day = uEven > 0.5 ? 1.0 : smoothstep(-0.14, 0.16, dot(up, uStar));
    float scatter = uEven > 0.5 ? 1.0 : mix(1.0, phase, 0.45);
    vec3 lit = uSunlight * direct * scatter * day + uSkylight * (0.45 + 0.55 * h) * mix(0.25, 1.0, day);
    float absorbed = 1.0 - exp(-d * size * 2000.0);
    light += through * absorbed * lit;
    reach += through * absorbed * t;
    through *= 1.0 - absorbed;
  }
  float alpha = 1.0 - through;
  if (alpha < 0.004) discard;
  // Thin toward the horizon so the cut-off is never seen.
  alpha *= 1.0 - smoothstep(0.1, 0.2, reach / max(1.0 - through, 1e-4) - start);
  // Colour already multiplied by cover, so soft edges stay clean when the picture is enlarged.
  alpha *= uAmount;
  gl_FragColor = vec4(uTint * light / max(1.0 - through, 1e-4) * alpha, alpha);
}
`

/** Tallest the picture gets, in pixels, and its share of the screen below that. Clouds are soft, so more is wasted. */
const PICTURE_HEIGHT = 640
const PICTURE_SHARE = 0.5
/** How often the clouds are redrawn while the view rests, in seconds. They drift about a pixel in that time. */
const REST_S = 0.2

/**
 * Sample count shared by every world on screen. It only ever goes down from `MAX_STEPS`, on a card that
 * cannot keep up: power to spare is left for the game rather than spent on finer clouds.
 */
const MAX_STEPS = 32
const MIN_STEPS = 14
const quality = { steps: MAX_STEPS, frame: 1 / 60, at: 0 }

function tuneQuality(now: number, dt: number) {
  if (quality.at === now) return
  quality.at = now
  // A single long pause is loading, and the slower pace at rest is on purpose. Neither is a slow card.
  if (dt > 0.4 || !pace.moving) return
  quality.frame += (dt - quality.frame) * 0.04
  if (quality.frame > 1 / 34) quality.steps = Math.max(MIN_STEPS, quality.steps - dt * 14)
  else if (quality.frame < 1 / 42) quality.steps = Math.min(MAX_STEPS, quality.steps + dt * 4)
}

const _size = new THREE.Vector2()
const _clear = new THREE.Color()

/** The clouds' own small picture of what the camera sees. */
function makePicture(march: THREE.ShaderMaterial, geometry: THREE.BufferGeometry) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })
  const scene = new THREE.Scene()
  const shell = new THREE.Mesh(geometry, march)
  shell.matrixAutoUpdate = shell.matrixWorldAutoUpdate = false
  shell.frustumCulled = false
  scene.add(shell)
  const view = new THREE.Matrix4()
  const seen = new THREE.Matrix4()
  let drawnAt = -Infinity
  let steps = 0
  return {
    target,
    draw(gl: THREE.WebGLRenderer, camera: THREE.Camera, world: THREE.Matrix4, now: number) {
      gl.getDrawingBufferSize(_size)
      const share = Math.min(PICTURE_SHARE, PICTURE_HEIGHT / _size.y)
      const width = Math.max(1, Math.round(_size.x * share))
      const height = Math.max(1, Math.round(_size.y * share))
      const resized = target.width !== width || target.height !== height
      if (resized) target.setSize(width, height)
      // Any change of view shows in where the shell lands on screen.
      view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(world)
      const moved = view.elements.some((n, k) => Math.abs(n - seen.elements[k]) > 2e-4 * Math.max(Math.abs(n), Math.abs(view.elements[15]), 1e-9))
      if (!resized && !moved && steps === march.uniforms.uSteps.value && now - drawnAt < REST_S) return
      seen.copy(view)
      drawnAt = now
      steps = march.uniforms.uSteps.value
      shell.matrixWorld.copy(world)
      const before = gl.getRenderTarget()
      const alpha = gl.getClearAlpha()
      gl.getClearColor(_clear)
      gl.setRenderTarget(target)
      gl.setClearColor(0x000000, 0)
      gl.clear()
      gl.render(scene, camera)
      gl.setRenderTarget(before)
      gl.setClearColor(_clear, alpha)
    },
  }
}

const _target = new THREE.Vector3()
const _star = new THREE.Vector3()
const _turn = new THREE.Quaternion()

export function VolumetricClouds({ look, radius, starDirection }: { look: CloudLook; radius: number; starDirection: THREE.Vector3 }) {
  const mesh = useRef<THREE.Mesh>(null)
  const even = useOverlayStore((s) => s.lighting === 'survey')
  const pictureClock = useRef(0)
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          uMap: { value: look.map },
          uNoise: { value: cloudNoise() },
          uCamera: { value: new THREE.Vector3() },
          uHeight: { value: 1 },
          uStar: { value: new THREE.Vector3(0, 1, 0) },
          uSunlight: { value: new THREE.Color() },
          uSkylight: { value: new THREE.Color() },
          uTint: { value: new THREE.Color(look.color).multiply(new THREE.Color(look.tint)) },
          uEven: { value: 0 },
          uAmount: { value: 0 },
          uSteps: { value: quality.steps },
          uPixel: { value: 0.001 },
          uClear: { value: new THREE.Vector4() },
          uClock: { value: 0 },
        },
        // Nothing else is in the picture, so there is nothing to blend with or hide behind.
        blending: THREE.NoBlending,
        depthTest: false,
        depthWrite: false,
      }),
    [look],
  )
  const geometry = useMemo(() => new THREE.SphereGeometry(CLOUD_TOP + 0.0006, 160, 96), [])
  const picture = useMemo(() => makePicture(material, geometry), [material, geometry])
  const lay = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: LAY_VERTEX,
        fragmentShader: LAY_FRAGMENT,
        uniforms: { uPicture: { value: picture.target.texture }, uScreen: { value: new THREE.Vector2() } },
        transparent: true,
        depthWrite: false,
      }),
    [picture],
  )
  useEffect(() => () => { material.dispose(); picture.target.dispose(); lay.dispose() }, [material, picture, lay])
  useEffect(() => () => geometry.dispose(), [geometry])

  useFrame(({ camera, controls, size, gl, clock }, dt) => {
    const shell = mesh.current
    if (!shell) return
    tuneQuality(clock.elapsedTime, dt)
    pictureClock.current = clock.elapsedTime
    const u = material.uniforms
    // Everything is worked out in the planet's own turning frame, in radii.
    const eye = shell.worldToLocal(u.uCamera.value.copy(camera.position))
    const distance = eye.length()
    const amount = 1 - THREE.MathUtils.smoothstep(distance, VOLUME_NEAR, VOLUME_FAR)
    shell.visible = amount > 0
    if (!shell.visible) return
    u.uHeight.value = distance - 1
    u.uAmount.value = amount * look.strength
    u.uSteps.value = quality.steps
    u.uClock.value = (clock.elapsedTime * 0.00001) % 1
    u.uEven.value = even ? 1 : 0
    u.uStar.value.copy(_star.copy(starDirection).applyQuaternion(shell.getWorldQuaternion(_turn).invert()))
    u.uSunlight.value.setScalar(even ? 0.82 : 1.25)
    u.uSkylight.value.set(even ? '#8fa2ba' : '#5f728c').multiplyScalar(even ? 0.55 : 0.4)
    const fov = THREE.MathUtils.degToRad('fov' in camera ? camera.fov : 50)
    u.uPixel.value = (2 * Math.tan(fov / 2)) / Math.max(Math.min(size.height * gl.getPixelRatio() * PICTURE_SHARE, PICTURE_HEIGHT), 1)

    // Looking down at a place on the ground, clear the air above it. From below, leave the sky alone.
    const target = (controls as { target?: THREE.Vector3 } | null)?.target
    let clear = 0
    if (target && distance > CLOUD_BASE) {
      shell.worldToLocal(_target.copy(target))
      const at = _target.length()
      if (at > 0.98 && at < 1.03) {
        const above = THREE.MathUtils.smoothstep(distance, CLOUD_BASE, CLOUD_TOP + 0.01)
        clear = Math.min(0.12, _target.distanceTo(eye) * 0.42) * above
        _target.divideScalar(at)
        u.uClear.value.set(_target.x, _target.y, _target.z, clear)
      }
    }
    if (!clear) u.uClear.value.w = 0

    // Outside, draw the near side so moons in front still cover it. Inside or close, the near side
    // is behind the camera, so draw the far side and let the shader stop rays at the ground.
    const outside = distance > CLOUD_TOP + 0.03
    const side = outside ? THREE.FrontSide : THREE.BackSide
    if (material.side !== side) {
      material.side = lay.side = side
      lay.depthTest = outside
      material.needsUpdate = lay.needsUpdate = true
    }
  })

  return (
    // Before holograms and pins, so a city is never lost behind the sky above it.
    <mesh
      ref={mesh} geometry={geometry} material={lay} scale={radius} renderOrder={0.5} raycast={() => undefined}
      // Just before it is laid down, when the camera and planet have settled for this frame.
      onBeforeRender={(gl, _scene, camera) => {
        picture.draw(gl, camera, mesh.current!.matrixWorld, pictureClock.current)
        gl.getDrawingBufferSize(lay.uniforms.uScreen.value)
      }}
    />
  )
}
