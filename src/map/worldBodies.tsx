import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Billboard } from '@react-three/drei'
import * as THREE from 'three'
import { getBodyPois, type MapPlace } from '@/data/stanton'
import { NOISE_GLSL } from './surfaceRelief'
import { cloudLook, fbm3, type CloudLook } from '@/map/lushWorld'
import { classifyPoi } from '@/map/poiIcons'
import { LEVSKI_BORE, LEVSKI_SCALE, LEVSKI_THROUGH } from '@/map/stationHolograms'
import { useOverlayStore, type RenderStyle } from '@/store/overlayStore'
import { VOLUME_FAR, VOLUME_NEAR, VolumetricClouds } from '@/map/volumetricClouds'

const _shellAt = new THREE.Vector3()

/** Height of the cloud deck, in radii: 12 km over Hurston. The closest view goes below it. */
const DECK = 1.012

/**
 * Cloud material that can be flown through. The map holds only a few kilometres per pixel, so up
 * close its edges are broken up with finer noise, and whatever is about to hit the camera melts away.
 */
function cloudMaterial(look: CloudLook, radius: number) {
  const material = new THREE.MeshStandardMaterial({
    map: look.map, color: look.color, transparent: true, depthWrite: false, roughness: 1, metalness: 0,
    side: THREE.DoubleSide, forceSinglePass: true,
  })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRadius = { value: radius }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSky;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSky = normalize(position);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRadius;\nvarying vec3 vSky;\n' + NOISE_GLSL)
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
        vec3 sky = normalize(vSky);
        float footprint = length(fwidth(sky)) + 1e-9;
        float cells = 260.0;
        float weight = 0.5;
        float wisps = 0.0;
        for (int i = 0; i < 6; i++) {
          float shown = 1.0 - smoothstep(0.16, 0.45, footprint * cells);
          if (shown <= 0.0) break;
          wisps += (noiseSlope(sky * cells + float(i) * 9.7).x - 0.5) * weight * shown;
          cells *= 2.3;
          weight *= 0.62;
        }
        float thick = diffuseColor.a / max(opacity, 1e-3);
        thick = clamp(thick + wisps * 1.5 * smoothstep(0.0, 0.25, thick) * (1.15 - thick), 0.0, 1.0);
        diffuseColor.a = thick * opacity * smoothstep(0.0, 0.012, length(vViewPosition) / uRadius);
        diffuseColor.rgb *= 1.0 + wisps * 0.35;`)
      // Light the underside like the top, or the deck turns black once you are below it.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;')
  }
  material.customProgramCacheKey = () => 'cloud-deck-1'
  return material
}

/** Slowly drifting, illustrative cloud layer. */
export function CloudShell({ bodyId, radius, starDirection }: { bodyId: string; radius: number; starDirection: THREE.Vector3 }) {
  const volumetric = useOverlayStore((s) => s.volumetricClouds)
  const drift = useRef<THREE.Group>(null)
  const shade = useRef<THREE.MeshBasicMaterial>(null)
  const [look, setLook] = useState<CloudLook | null>(null)
  const [close, setClose] = useState(false)
  const deck = useMemo(() => (look ? cloudMaterial(look, radius) : null), [look, radius])
  useEffect(() => () => deck?.dispose(), [deck])
  useFrame(({ camera }, dt) => {
    if (!drift.current) return
    const distance = camera.position.distanceTo(drift.current.getWorldPosition(_shellAt)) / radius
    // Painting takes a moment, so wait until the world is more than a dot.
    if (!look && distance < 200) setLook(cloudLook(bodyId))
    if (close ? distance > 3.8 : distance < 3.5) setClose(!close)
    // Up close the drift would race past, so it slows with height.
    drift.current.rotation.y += dt * 0.004 * THREE.MathUtils.clamp((distance - 1) * 0.7, 0.01, 1)
    if (!look || !deck) return
    // Just above the deck it would hide the place you are looking at, so it thins a little there.
    // Below the deck it is overhead and stays full.
    const above = THREE.MathUtils.smoothstep(distance, DECK, DECK + 0.01)
    const low = 1 - THREE.MathUtils.smoothstep(distance, 1.15, 1.6)
    const strength = look.strength * (1 - 0.45 * above * low)
    // The flat layer stands in from afar, then hands over to the volumetric one.
    deck.opacity = volumetric ? look.strength * THREE.MathUtils.smoothstep(distance, VOLUME_NEAR, VOLUME_FAR) : strength
    deck.visible = deck.opacity > 0
    if (shade.current) shade.current.opacity = strength * 0.45
  })
  const mesh: [number, number] = close ? [256, 128] : [64, 48]
  return (
    <group ref={drift}>
      {look && deck && (
        <group rotation={[0, look.turn, 0]}>
          {/* The shadow lies on the ground, so it stays in view from below the deck. */}
          <mesh rotation={[0.006, 0.012, 0]} renderOrder={0} raycast={() => undefined}>
            <sphereGeometry args={[radius * (close ? 1.0007 : 1.003), close ? 384 : 64, close ? 192 : 48]} />
            <meshBasicMaterial ref={shade} map={look.map} color="#000000" transparent depthWrite={false} />
          </mesh>
          <mesh renderOrder={0.4} material={deck} raycast={() => undefined}>
            <sphereGeometry args={[radius * DECK, ...mesh]} />
          </mesh>
          {volumetric && close && <VolumetricClouds look={look} radius={radius} starDirection={starDirection} />}
        </group>
      )}
    </group>
  )
}

let haloTexture: THREE.CanvasTexture | null = null
function getHaloTexture() {
  if (haloTexture) return haloTexture
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.24, 'rgba(205,242,248,0.95)')
  g.addColorStop(0.34, 'rgba(165,212,218,0.42)')
  g.addColorStop(0.55, 'rgba(140,175,178,0.16)')
  g.addColorStop(1, 'rgba(120,150,150,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  haloTexture = new THREE.CanvasTexture(canvas)
  haloTexture.colorSpace = THREE.SRGBColorSpace
  return haloTexture
}

/** Soft glare around a white star. */
export function StarHalo({ radius }: { radius: number }) {
  return (
    <Billboard>
      <mesh raycast={() => undefined} renderOrder={-1}>
        <planeGeometry args={[radius * 8.6, radius * 8.6]} />
        <meshBasicMaterial
          map={getHaloTexture()}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          fog={false}
        />
      </mesh>
    </Billboard>
  )
}

const POLAR = 150
const AROUND = 132
const SHAFT = 10

/**
 * Thick slab of rock with a mined shaft running through it along `axis`, in units of the body's
 * radius. The body's radius covers the whole cluster, so the slab itself is well inside it.
 * `top` is how far the settlement sits from the centre; the far mouth follows from the length
 * of the shaft.
 */
function buildAsteroid(axis: THREE.Vector3, top: number, tint: string) {
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis)
  const light = new THREE.Color(tint)
  const bore = LEVSKI_BORE * LEVSKI_SCALE
  const bottom = LEVSKI_THROUGH * LEVSKI_SCALE - top
  const positions: number[] = []
  const colors: number[] = []
  const index: number[] = []
  const v = new THREE.Vector3()
  const at = new THREE.Vector3()
  const c = new THREE.Color()
  const smooth = THREE.MathUtils.smoothstep

  const first = Math.atan(bore / top)
  const last = Math.PI - Math.atan(bore / bottom)
  for (let i = 0; i <= POLAR; i++) {
    const theta = first + ((last - first) * i) / POLAR
    for (let j = 0; j < AROUND; j++) {
      const phi = (j / AROUND) * Math.PI * 2
      const flat = Math.sin(theta)
      const sy = Math.cos(theta)
      const sx = flat * Math.cos(phi)
      const sz = flat * Math.sin(phi)
      // Uneven outline, seen from above.
      const reach = 0.43 + 0.3 * fbm3(Math.cos(phi) * 1.4 + 9, Math.sin(phi) * 1.4, 2, 3)
      const across = flat / reach
      const along = Math.abs(sy) / (sy > 0 ? top : bottom)
      // Square shoulders on the settled side, tapering away underneath.
      const block = sy > 0 ? 3.4 : 2.1
      const r = Math.pow(across ** block + along ** block, -1 / block)
      const away = smooth(r * flat, 0.11, 0.3)
      const x = sx * r
      const y = sy * r
      const z = sz * r
      const lumps = fbm3(x * 4 + 3, y * 4, z * 4 + 8, 3) - 0.5
      const crags = 1 - Math.abs(fbm3(x * 9 + 20, y * 9, z * 9, 4) * 2 - 1)
      const grit = fbm3(x * 34, y * 34 + 5, z * 34, 2)
      // Push the surface along its own slope. Pushing from the centre would shear it into fins.
      const out = across ** (block - 1) / reach
      const lift = (along ** (block - 1) / (sy > 0 ? top : bottom)) * Math.sign(sy)
      const slope = Math.hypot(out, lift)
      const push = (sy > 0 ? 1 : 0.45) * away * (lumps * 0.2 + (crags - 0.75) * 0.13) + (0.15 + 0.85 * away) * (grit - 0.5) * 0.03
      v.set(x, y, z)
      if (i === 0 || i === POLAR) v.multiplyScalar(bore / (flat * r))
      else v.add(at.set((out * Math.cos(phi)) / slope, lift / slope, (out * Math.sin(phi)) / slope).multiplyScalar(push))
      v.applyQuaternion(turn)
      positions.push(v.x, v.y, v.z)
      c.copy(light).multiplyScalar(0.5 + crags * 0.45 + grit * 0.35)
      colors.push(c.r, c.g, c.b)
    }
  }
  // Shaft wall, from the far mouth back up to the near one. It joins the two open edges.
  for (let i = 1; i < SHAFT; i++) {
    const y = -bottom + ((top + bottom) * i) / SHAFT
    const depth = Math.min(i, SHAFT - i) / SHAFT
    for (let j = 0; j < AROUND; j++) {
      const phi = (j / AROUND) * Math.PI * 2
      v.set(Math.cos(phi) * bore, y, Math.sin(phi) * bore).applyQuaternion(turn)
      positions.push(v.x, v.y, v.z)
      c.copy(light).multiplyScalar(0.3 * (1 - depth * 1.6))
      colors.push(c.r, c.g, c.b)
    }
  }
  const rings = POLAR + SHAFT
  for (let i = 0; i < rings; i++) {
    const next = (i + 1) % rings
    for (let j = 0; j < AROUND; j++) {
      const k = (j + 1) % AROUND
      index.push(i * AROUND + j, i * AROUND + k, next * AROUND + j)
      index.push(i * AROUND + k, next * AROUND + k, next * AROUND + j)
    }
  }

  // Broken rock around it: a few big pieces resting close by, then loose drifts further out.
  let seed = 733
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const chunk = new THREE.IcosahedronGeometry(1, 1)
  const p = chunk.attributes.position
  const stretch = new THREE.Vector3()
  const addChunk = (x: number, y: number, z: number, size: number) => {
    // Keep both mouths and the works below them clear.
    if (Math.hypot(x, z) < (y < 0.02 ? 0.62 : 0.24) + size) return
    at.set(x, y, z)
    stretch.set(0.7 + random() * 0.8, 0.5 + random() * 0.6, 0.7 + random() * 0.6)
    const salt = random() * 50
    const shade = 0.55 + random() * 0.35
    const base = positions.length / 3
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k)
      const wobble = 0.55 + fbm3(v.x * 1.6 + salt, v.y * 1.6, v.z * 1.6, 2) * 0.9
      v.multiply(stretch).multiplyScalar(size * wobble).add(at).applyQuaternion(turn)
      positions.push(v.x, v.y, v.z)
      colors.push(light.r * shade, light.g * shade, light.b * shade)
      index.push(base + k)
    }
  }
  for (const [a, d, y, size] of [
    [0.5, 0.74, 0.12, 0.17],
    [1.15, 0.8, 0.2, 0.13],
    [0.85, 0.98, 0.05, 0.1],
    [2.3, 0.72, 0.02, 0.11],
    [3.5, 0.78, -0.08, 0.09],
    [5.3, 0.74, 0.1, 0.12],
  ]) {
    addChunk(Math.cos(a) * d, y, Math.sin(a) * d, size)
  }
  for (let n = 0; n < 22; n++) {
    const a = random() * Math.PI * 2
    const d = 0.62 + random() * 1.05
    const y = (random() - 0.5) * 0.55
    const spread = 0.06 + random() * 0.12
    const count = 5 + Math.floor(random() * 9)
    for (let k = 0; k < count; k++) {
      addChunk(
        Math.cos(a) * d + (random() - 0.5) * spread * 3,
        y + (random() - 0.5) * spread,
        Math.sin(a) * d + (random() - 0.5) * spread * 2,
        0.007 + random() ** 4 * 0.06,
      )
    }
  }
  chunk.dispose()

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

const asteroids = new Map<string, THREE.BufferGeometry>()

const rockProbe = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))

/** First point where a ray meets the drawn rock, or null when it misses. */
export function asteroidHit(id: string, center: THREE.Vector3, radius: number, raycaster: THREE.Raycaster) {
  const geometry = asteroids.get(id)
  if (!geometry) return null
  if (!geometry.boundingSphere) geometry.computeBoundingSphere()
  rockProbe.geometry = geometry
  rockProbe.position.copy(center)
  rockProbe.scale.setScalar(radius)
  rockProbe.updateMatrixWorld(true)
  const hits: THREE.Intersection[] = []
  THREE.Mesh.prototype.raycast.call(rockProbe, raycaster, hits)
  hits.sort((a, b) => a.distance - b.distance)
  return hits[0] ?? null
}

/** Body drawn as a rock instead of a globe. Its shaft opens at the body's city, if it has one. */
export function AsteroidBody({
  body,
  radius,
  style,
  styleColor,
  bright,
}: {
  body: MapPlace
  radius: number
  style: RenderStyle
  styleColor: string
  /** Lifts it out of the ring it sits in, for the system overview. */
  bright: boolean
}) {
  const geometry = useMemo(() => {
    let g = asteroids.get(body.id)
    if (!g) {
      const city = getBodyPois(body.id).find((p) => classifyPoi(p) === 'city')?.localKm
      const axis = city ? new THREE.Vector3(city[0], city[2], -city[1]).normalize() : new THREE.Vector3(0, 1, 0)
      // The settlement's own coordinates say how thick the rock is under it.
      const top = city && body.radiusKm ? Math.hypot(...city) / body.radiusKm : 0.28
      g = buildAsteroid(axis, THREE.MathUtils.clamp(top, 0.15, 0.35), body.color)
      asteroids.set(body.id, g)
    }
    return g
  }, [body])
  const lines = style === 'wireframe' || style === 'outline'
  return (
    <mesh geometry={geometry} scale={radius} raycast={() => undefined}>
      {lines ? (
        <meshBasicMaterial color={styleColor} wireframe transparent opacity={style === 'outline' ? 0.16 : 0.32} />
      ) : (
        <meshStandardMaterial
          vertexColors
          flatShading
          roughness={0.95}
          metalness={0.02}
          emissive="#9fc0de"
          emissiveIntensity={bright ? 0.28 : 0}
        />
      )}
    </mesh>
  )
}
