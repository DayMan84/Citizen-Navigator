import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { getJumpPoints, type MapPlace } from '@/data/stanton'
import type { SystemId } from '@/data/systems'
import { displayPos } from '@/map/localView'
import { getSceneOriginVersion, subscribeSceneOrigin } from '@/map/sceneOrigin'
import { useSystemStore } from '@/store/systemStore'

type NebulaStyle = {
  /** Gas that fills most of the cloud (sRGB). */
  main: string
  /** Second shade of the main gas, for variation inside it. */
  mainAlt: string
  /** Smaller patch of the contrasting gas. */
  accent: string
  /** Bright knot at the gateway, and the gas it lights. */
  core: string
  /** Colour of the knot itself, when it differs from the light it casts. */
  knot?: string
  /** 0 = no accent gas, 1 = all accent gas. */
  accentShare: number
  /** How far the bright knot lights the gas around it. */
  coreReach: number
  seed: [number, number, number]
}

/**
 * Gateway clouds, keyed by system then jump point id. Colours are read from in-game views
 * of each gateway. Add an entry to give another gate its own cloud.
 */
const NEBULAE: Partial<Record<SystemId, Record<string, NebulaStyle>>> = {
  stanton: {
    'jump-pyro': {
      main: '#1c7fa3',
      mainAlt: '#14807a',
      accent: '#c0601c',
      core: '#5fd8ff',
      accentShare: 0.34,
      coreReach: 0.012,
      seed: [0.13, 0.42, 0.71],
    },
    // Stanton's gate to Nyx. The id keeps the gate's old name.
    'jump-magnus': {
      main: '#5c7446',
      mainAlt: '#67603a',
      accent: '#3d6c8c',
      core: '#a9d2ea',
      accentShare: 0.32,
      coreReach: 0.01,
      seed: [0.81, 0.33, 0.52],
    },
  },
  pyro: {
    'jump-stanton': {
      main: '#c25a12',
      mainAlt: '#8f3a10',
      accent: '#5c7f52',
      core: '#b4d8ff',
      accentShare: 0.14,
      coreReach: 0.005,
      seed: [0.58, 0.09, 0.27],
    },
    'jump-nyx': {
      main: '#5f8f76',
      mainAlt: '#4b6a58',
      accent: '#3b4238',
      core: '#a4d8bc',
      knot: '#ff4a38',
      accentShare: 0.36,
      coreReach: 0.012,
      seed: [0.27, 0.64, 0.05],
    },
  },
  nyx: {
    'jump-pyro': {
      main: '#75654a',
      mainAlt: '#3f6a62',
      accent: '#a5672c',
      core: '#5fe0cc',
      accentShare: 0.24,
      coreReach: 0.009,
      seed: [0.44, 0.21, 0.88],
    },
    // Nyx's gate to Stanton. The id keeps the gate's old name.
    'jump-castra': {
      main: '#4a6f94',
      mainAlt: '#1f6480',
      accent: '#0f7cb8',
      core: '#5fe6dc',
      accentShare: 0.36,
      coreReach: 0.008,
      seed: [0.69, 0.87, 0.36],
    },
  },
}

/** Cloud half-width in Gm. */
const RADIUS = 0.2
/** Smallest half-width as a fraction of camera distance, so it stays findable. */
const MIN_APPARENT = 0.035
/** Proportions of the cloud. */
const AXES = new THREE.Vector3(1, 0.55, 0.8)

const NOISE_SIZE = 64
let noiseTexture: THREE.Data3DTexture | null = null

/** Tiling 3D fractal noise, built once and shared by every cloud. */
function getNoiseTexture() {
  if (noiseTexture) return noiseTexture
  const n = NOISE_SIZE
  const sum = new Float32Array(n * n * n)
  let seed = 90817
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  let weight = 0.5
  for (const period of [4, 8, 16, 32]) {
    const lattice = Float32Array.from({ length: period ** 3 }, random)
    const lo = new Int32Array(n)
    const hi = new Int32Array(n)
    const mix = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const f = (i * period) / n
      lo[i] = Math.floor(f)
      hi[i] = (lo[i] + 1) % period
      const t = f - lo[i]
      mix[i] = t * t * (3 - 2 * t)
    }
    const at = (x: number, y: number, z: number) => lattice[x + period * (y + period * z)]
    let i = 0
    for (let z = 0; z < n; z++) {
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const tx = mix[x]
          const row = (yy: number, zz: number) => {
            const a = at(lo[x], yy, zz)
            return a + (at(hi[x], yy, zz) - a) * tx
          }
          const near = row(lo[y], lo[z]) + (row(hi[y], lo[z]) - row(lo[y], lo[z])) * mix[y]
          const far = row(lo[y], hi[z]) + (row(hi[y], hi[z]) - row(lo[y], hi[z])) * mix[y]
          sum[i++] += weight * (near + (far - near) * mix[z])
        }
      }
    }
    weight *= 0.5
  }
  // Stretch to the full byte range so the shader thresholds are predictable.
  let min = Infinity
  let max = -Infinity
  for (const v of sum) {
    if (v < min) min = v
    if (v > max) max = v
  }
  const data = new Uint8Array(sum.length)
  for (let i = 0; i < sum.length; i++) data[i] = Math.round((255 * (sum[i] - min)) / (max - min))
  const texture = new THREE.Data3DTexture(data, n, n, n)
  texture.format = THREE.RedFormat
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping
  texture.unpackAlignment = 1
  texture.needsUpdate = true
  noiseTexture = texture
  return texture
}

// The mesh is a stretched unit sphere. Marching in its local space keeps the ray maths
// to one sphere intersection at every map scale.
const vertexShader = `
  varying vec3 vSurface;
  varying vec3 vEye;
  void main() {
    vSurface = position;
    vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const fragmentShader = `
  precision highp sampler3D;
  varying vec3 vSurface;
  varying vec3 vEye;
  uniform sampler3D noiseMap;
  uniform vec3 axes, seed, mainColor, mainAlt, accentColor, coreColor, knotColor;
  uniform float accentShare, coreReach, knotCover;

  const int STEPS = 40;

  float noise(vec3 p) { return texture(noiseMap, p + seed).r; }

  void main() {
    vec3 dir = normalize(vSurface - vEye);
    float b = dot(vEye, dir);
    float disc = b * b - dot(vEye, vEye) + 1.0;
    if (disc <= 0.0) discard;
    float root = sqrt(disc);
    float start = max(-b - root, 0.0);
    float stride = (-b + root - start) / float(STEPS);
    if (stride <= 0.0) discard;
    // Per-pixel offset hides the slices between steps.
    float t = start + stride * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

    vec3 light = vec3(0.0);
    float through = 1.0;
    for (int i = 0; i < STEPS; i++) {
      vec3 p = vEye + dir * t;
      t += stride;
      float r = length(p);
      vec3 q = p * axes;
      float coreDist = length(q);

      // Wind the gas around the gateway.
      float turn = 2.4 * exp(-2.2 * coreDist);
      float cs = cos(turn), sn = sin(turn);
      vec3 w = vec3(cs * q.x - sn * q.z, q.y, sn * q.x + cs * q.z);

      float broad = noise(w * vec3(0.42, 0.6, 0.42));
      float fine = noise(w * 1.15 + broad * 0.35);
      float wisp = noise(w * vec3(2.6, 3.4, 2.6) + fine * 0.5);
      float shape = broad * 0.55 + fine * 0.3 + wisp * 0.22 + 0.42 * (0.62 - r);
      float gas = smoothstep(0.45, 1.0, shape) * smoothstep(1.0, 0.7, r);

      // Dark dust arc hanging around the near side of the gateway.
      float ring = length(vec2(length(w.xz) - 0.36, (w.y + 0.05) * 1.5));
      float dust = smoothstep(0.2, 0.04, ring + (fine - 0.5) * 0.24 + (wisp - 0.5) * 0.16)
                 * smoothstep(-0.12, 0.2, q.z + 0.35 * q.x);
      if (gas + dust < 0.004) continue;

      float side = dot(p, vec3(-0.42, -0.35, 0.62)) + (broad - 0.5) * 0.9;
      float accent = smoothstep(0.62, 0.9, side + accentShare);
      vec3 hue = mix(mix(mainColor, mainAlt, smoothstep(0.35, 0.7, fine)), accentColor, accent);
      float lit = coreReach / (coreDist * coreDist + 0.02);
      vec3 glow = hue * (0.1 + 2.2 * wisp * fine * broad + lit * 3.0) + coreColor * lit;

      float density = gas * 4.0 + dust * 7.0;
      float fade = exp(-density * stride);
      vec3 source = glow * gas * 4.0 * (1.0 - 0.85 * dust) / max(density, 1e-4);
      light += through * (1.0 - fade) * source;
      through *= fade;
      if (through < 0.03) break;
    }

    // The gateway itself: a small bright knot, dimmed by any dust in front of it.
    vec3 toCore = -vEye * axes;
    vec3 ray = normalize(dir * axes);
    float miss = length(toCore - ray * max(dot(toCore, ray), 0.0));
    float knot = 0.0006 / (miss * miss + 0.0005) * smoothstep(0.35, 0.0, miss);
    vec3 star = knotColor * knot * (0.35 + 0.65 * through);

    vec3 color = light * (1.0 - knotCover * clamp(knot, 0.0, 1.0)) + star;
    // Soft shoulder keeps pins and labels readable over the brightest part.
    color = color / (1.0 + 0.45 * color);
    gl_FragColor = vec4(color, clamp(1.0 - through, max(max(star.r, star.g), star.b) * 0.5, 1.0));
    #include <colorspace_fragment>
  }
`

const _world = new THREE.Vector3()

function GatewayNebula({ gate, style }: { gate: MapPlace; style: NebulaStyle }) {
  // displayPos depends on the floating origin.
  const originVersion = useSyncExternalStore(subscribeSceneOrigin, getSceneOriginVersion)
  const position = useMemo(
    () => displayPos(gate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gate, originVersion],
  )
  const mesh = useRef<THREE.Mesh>(null)

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          noiseMap: { value: getNoiseTexture() },
          axes: { value: AXES },
          seed: { value: new THREE.Vector3(...style.seed) },
          mainColor: { value: new THREE.Color(style.main) },
          mainAlt: { value: new THREE.Color(style.mainAlt) },
          accentColor: { value: new THREE.Color(style.accent) },
          coreColor: { value: new THREE.Color(style.core) },
          knotColor: {
            value: style.knot
              ? new THREE.Color(style.knot)
              : new THREE.Color(style.core).lerp(new THREE.Color('#ffffff'), 0.45),
          },
          accentShare: { value: style.accentShare },
          coreReach: { value: style.coreReach },
          knotCover: { value: style.knot ? 1 : 0 },
        },
        // Back faces, so the cloud still draws with the camera inside it.
        side: THREE.BackSide,
        // Not flagged transparent: that keeps it in the opaque pass, after the sky and
        // before pins, orbit lines and planets, so gas never covers anything navigable.
        transparent: false,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        // Colour is already weighted by opacity in the shader.
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    [style],
  )
  useEffect(() => () => material.dispose(), [material])

  useFrame(({ camera }) => {
    if (!mesh.current) return
    const distance = camera.position.distanceTo(_world.set(...position))
    const radius = Math.max(RADIUS, distance * MIN_APPARENT)
    mesh.current.scale.copy(AXES).multiplyScalar(radius)
  })

  return (
    <mesh
      ref={mesh}
      position={position}
      rotation={[0.35, 0.5, 0.22]}
      material={material}
      renderOrder={-10}
      raycast={() => undefined}
    >
      <sphereGeometry args={[1.02, 40, 24]} />
    </mesh>
  )
}

/** Coloured gas clouds around the jump gateways that have one in game. */
export function GatewayNebulae() {
  const system = useSystemStore((s) => s.systemId)
  const styles = NEBULAE[system]
  if (!styles) return null
  return (
    <>
      {getJumpPoints()
        .filter((gate) => styles[gate.id])
        .map((gate) => (
          <GatewayNebula key={`${system}:${gate.id}`} gate={gate} style={styles[gate.id]} />
        ))}
    </>
  )
}
