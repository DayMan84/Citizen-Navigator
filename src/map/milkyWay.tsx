import { Suspense, useMemo } from 'react'
import { useLoader, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { SystemId } from '@/data/systems'
import { useOverlayStore } from '@/store/overlayStore'
import { useSystemStore } from '@/store/systemStore'

// Artistic rotations and colour grades, not astronomical coordinates.
// The panorama and star catalogue share the same fixed celestial frame.
const skies = {
  stanton: { seed: 2942, roll: 0.32, lift: 0.22, longitude: 0.42, tint: [0.58, 0.83, 1.22] },
  pyro: { seed: 2493, roll: -0.53, lift: 0.16, longitude: -0.96, tint: [1.32, 0.63, 0.37] },
  nyx: { seed: 2582, roll: 0.72, lift: -0.19, longitude: 1.38, tint: [0.78, 0.60, 1.34] },
} satisfies Record<SystemId, object>

function skyOrientation(system: SystemId) {
  const { roll, lift, longitude } = skies[system]
  const forward = new THREE.Vector3(-0.12, -0.95, -0.38).normalize()
  const right = new THREE.Vector3().crossVectors(forward, THREE.Object3D.DEFAULT_UP).normalize()
  const up = new THREE.Vector3().crossVectors(right, forward)
  const basis = new THREE.Matrix4().makeBasis(forward, up, right)
  return new THREE.Quaternion().setFromRotationMatrix(basis)
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(roll, longitude, lift, 'XZY')))
}

// Project directions only. Dropping translation makes panning, dollying and
// floating-origin changes invisible, even many Gm from the system origin.
// xyww puts the sky at the far plane regardless of the current near clip.
const directionVertex = `
  vec4 projectSky(vec3 direction) {
    vec3 eye = mat3(viewMatrix) * mat3(modelMatrix) * direction;
    return (projectionMatrix * vec4(eye, 1.0)).xyww;
  }
`

const skyVertex = directionVertex + `
  varying vec3 ray;
  void main() {
    ray = position;
    gl_Position = projectSky(position);
  }
`

const skyFragment = `
  varying vec3 ray;
  uniform sampler2D panorama;
  uniform vec3 tint;
  uniform float brightness;
  void main() {
    vec3 d = normalize(ray);
    vec2 uv = vec2(atan(d.z, d.x) * 0.159154943 + 0.5,
                   asin(clamp(d.y, -1.0, 1.0)) * 0.318309886 + 0.5);
    // Wrap derivatives too, so the longitude seam never selects a blurry mip.
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    dx.x -= round(dx.x);
    dy.x -= round(dy.x);
    vec3 cloud = textureGrad(panorama, uv, dx, dy).rgb;
    float light = dot(cloud, vec3(0.299, 0.587, 0.114));
    vec3 dust = mix(cloud, light * tint, 0.68);
    // Compress the infrared core so location labels remain legible.
    vec3 sky = vec3(0.0009, 0.0016, 0.004) + dust * 0.65 / (1.0 + 4.0 * light);
    gl_FragColor = vec4(sky * brightness, 1.0);
    #include <colorspace_fragment>
  }
`

// NASA/JPL-Caltech SPHEREx, see public/textures/sky/CREDITS.txt.
function Galaxy({ system, brightness }: { system: SystemId; brightness: number }) {
  const style = useOverlayStore(s => s.universeMap)
  const url = style === 'night' ? '/textures/sky/spherex-night.jpg' : '/textures/sky/spherex-allsky.jpg'
  const map = useLoader(THREE.TextureLoader, url)
  const uniforms = useMemo(() => {
    if (map.colorSpace !== THREE.SRGBColorSpace || map.wrapS !== THREE.RepeatWrapping) {
      map.colorSpace = THREE.SRGBColorSpace
      map.wrapS = THREE.RepeatWrapping
      map.needsUpdate = true
    }
    return { panorama: { value: map }, tint: { value: new THREE.Vector3(...skies[system].tint) },
      brightness: { value: brightness } }
  }, [map, system, brightness])
  return (
    <mesh renderOrder={-1000} frustumCulled={false} raycast={() => undefined}>
      <boxGeometry args={[2, 2, 2]} />
      <shaderMaterial
        side={THREE.BackSide}
        vertexShader={skyVertex}
        fragmentShader={skyFragment}
        uniforms={uniforms}
        depthTest={false} depthWrite={false} toneMapped={false}
      />
    </mesh>
  )
}

// Extra stars are generated once per system. Store directions, not positions
// in map units, and draw soft cores in physical pixels without texture magnification.
function starCatalogue(system: SystemId) {
  let seed = skies[system].seed
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const count = 56000
  const position = new Float32Array(count * 3)
  const detail = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2
    const y = i < 40000 ? random() * 2 - 1 : (random() + random() + random() - 1.5) * 0.21
    const radius = Math.sqrt(1 - y * y)
    position[3 * i] = Math.cos(angle) * radius
    position[3 * i + 1] = y
    position[3 * i + 2] = Math.sin(angle) * radius
    detail[2 * i] = Math.pow(random(), 9)
    detail[2 * i + 1] = random()
  }
  return { position, detail }
}

const starVertex = directionVertex + `
  attribute vec2 detail;
  uniform float pixelRatio;
  varying vec2 star;
  void main() {
    star = detail;
    gl_Position = projectSky(position);
    gl_PointSize = (3.0 + 5.0 * star.x) * pixelRatio;
  }
`

const starFragment = `
  varying vec2 star;
  uniform float brightness;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r2 = dot(p, p);
    float core = exp(-r2 * (26.0 + 44.0 * star.x));
    float glow = exp(-r2 * 18.0) * star.x * 0.14;
    vec3 hue = mix(vec3(0.58, 0.76, 1.0), vec3(1.0, 0.84, 0.65), star.y);
    gl_FragColor = vec4(hue * brightness * (0.045 + star.x) * (core + glow), 1.0);
    #include <colorspace_fragment>
  }
`

export function UniverseBackdrop({ galaxy, brightness }: { galaxy: boolean; brightness: number }) {
  const system = useSystemStore(s => s.systemId)
  const pixelRatio = useThree(s => s.viewport.dpr)
  const orientation = useMemo(() => skyOrientation(system), [system])
  const stars = useMemo(() => starCatalogue(system), [system])
  const uniforms = useMemo(() => ({ brightness: { value: brightness }, pixelRatio: { value: pixelRatio } }),
    [brightness, pixelRatio])
  return (
    <group quaternion={orientation} renderOrder={-1000}>
      {galaxy && <Suspense fallback={null}><Galaxy system={system} brightness={brightness} /></Suspense>}
      <points key={system} renderOrder={-999} frustumCulled={false} raycast={() => undefined}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[stars.position, 3]} />
          <bufferAttribute attach="attributes-detail" args={[stars.detail, 2]} />
        </bufferGeometry>
        <shaderMaterial
          vertexShader={starVertex}
          fragmentShader={starFragment}
          uniforms={uniforms}
          blending={THREE.AdditiveBlending}
          depthTest={false} depthWrite={false} toneMapped={false}
        />
      </points>
    </group>
  )
}
