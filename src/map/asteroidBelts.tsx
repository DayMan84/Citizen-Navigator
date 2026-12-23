import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { getBody, getDumpMeta, type MapPlace } from '@/data/stanton'
import { displayPos } from '@/map/localView'
import { getSceneOriginVersion, subscribeSceneOrigin } from '@/map/sceneOrigin'
import { useOverlayStore } from '@/store/overlayStore'

/**
 * System-scale asteroid belts drawn the same way as Yela's moon belt: a dusty
 * annulus plus a field of rocks. at real distances.
 * Aaron Halo sits in the gap between Crusader and ArcCorp.
 */

type Band = { t: number; w: number; weight: number }

type AnnulusSpec = {
  key: string
  name: string
  kind: string
  shape: 'annulus'
  center: [number, number, number]
  inner: number
  outer: number
  thickness: number
  colors: [string, string]
  dust: string
  bands: Band[]
  count: number
  seed: number
  dustOpacity: number
  pointOpacity: number
  pointSize: number
  label: boolean
  angle: number
}

type CloudSpec = {
  key: string
  name: string
  kind: string
  shape: 'cloud'
  center: [number, number, number]
  radius: number
  thickness: number
  colors: [string, string]
  count: number
  seed: number
  pointOpacity: number
  pointSize: number
  label: boolean
}

type BeltSpec = AnnulusSpec | CloudSpec

function useSceneOriginVersion() {
  const [v, setV] = useState(getSceneOriginVersion)
  useEffect(() => subscribeSceneOrigin(() => setV(getSceneOriginVersion())), [])
  return v
}

function seededRandom(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

let dotTexture: THREE.Texture | null = null
function getDotTexture() {
  if (dotTexture) return dotTexture
  const c = document.createElement('canvas')
  c.width = c.height = 32
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.45, 'rgba(255,255,255,0.75)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 32, 32)
  dotTexture = new THREE.CanvasTexture(c)
  return dotTexture
}

function makeDustTexture(bands: Band[], seed: number) {
  const w = 512
  const c = document.createElement('canvas')
  c.width = w
  c.height = 4
  const g = c.getContext('2d')!
  const rand = seededRandom(seed)
  for (let x = 0; x < w; x++) {
    const t = x / (w - 1)
    let a = 0.1
    for (const b of bands) {
      const bw = Math.max(b.w, 0.02)
      a += b.weight * 0.34 * Math.exp(-((t - b.t) ** 2) / (2 * bw * bw))
    }
    const edge = Math.min(x / (w * 0.07), (w - 1 - x) / (w * 0.07), 1)
    a *= edge * (0.78 + rand() * 0.4)
    g.fillStyle = `rgba(255,255,255,${Math.min(a, 0.92).toFixed(3)})`
    g.fillRect(x, 0, 1, 4)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function pointSizeFor(inner: number, outer: number) {
  const width = Math.max(outer - inner, 0.2)
  return THREE.MathUtils.clamp(width * 0.045, 0.015, 0.16)
}

/** Aaron Halo sits just outside Crusader's orbit. */
function aaronRadii() {
  return { inner: 19.7, outer: 22.2 }
}

function palette(name: string): { colors: [string, string]; dust: string } {
  if (/glaciem/i.test(name)) return { colors: ['#8eacbf', '#e7f3fb'], dust: '#c5dcec' }
  if (/keeger/i.test(name)) return { colors: ['#6a6158', '#c4b6a6'], dust: '#8d8276' }
  if (/aaron/i.test(name)) return { colors: ['#6e5844', '#d4c4aa'], dust: '#a88868' }
  if (/akiro/i.test(name)) return { colors: ['#3c322c', '#8a6852'], dust: '#5c4638' }
  return { colors: ['#5a4032', '#b08060'], dust: '#7a5844' }
}

function halfWidthGm(name: string, radiusGm: number) {
  if (/glaciem/i.test(name)) return 0.9
  if (/keeger/i.test(name)) return 1.15
  return Math.max(radiusGm * 0.045, 0.45)
}

function starCenter(bodies: MapPlace[]): [number, number, number] {
  const star = bodies.find((b) => b.kind === 'star')
  if (!star) return [0, 0, 0]
  return displayPos(star)
}

function buildLayout(bodies: MapPlace[]): BeltSpec[] {
  const systemId = getDumpMeta()?.systemId
  const center = starCenter(bodies)
  const out: BeltSpec[] = []

  if (systemId === 'stanton' && getBody('crusader') && getBody('arccorp')) {
    const { inner, outer } = aaronRadii()
    const colors = palette('Aaron Halo')
    out.push({
      key: 'aaron-halo',
      name: 'Aaron Halo',
      kind: 'Asteroid belt',
      shape: 'annulus',
      center,
      inner,
      outer,
      thickness: (outer - inner) * 0.07,
      colors: colors.colors,
      dust: colors.dust,
      bands: [
        { t: 0.28, w: 0.08, weight: 1.1 },
        { t: 0.55, w: 0.1, weight: 1.5 },
        { t: 0.78, w: 0.07, weight: 0.9 },
      ],
      count: 9000,
      seed: 0x51a7,
      dustOpacity: 0.5,
      pointOpacity: 0.92,
      pointSize: pointSizeFor(inner, outer),
      label: true,
      angle: Math.PI / 2,
    })
  }

  for (const belt of getDumpMeta()?.belts ?? []) {
    const half = halfWidthGm(belt.name, belt.radiusGm)
    const inner = belt.radiusGm - half
    const outer = belt.radiusGm + half
    const span = Math.max(outer - inner, 0.15)
    const colors = palette(belt.name)
    out.push({
      key: belt.name,
      name: belt.name,
      kind: /ring/i.test(belt.name) ? 'Asteroid ring' : 'Asteroid belt',
      shape: 'annulus',
      center,
      inner,
      outer: inner + span,
      thickness: span * 0.08,
      colors: colors.colors,
      dust: colors.dust,
      bands: [
        { t: 0.34, w: 0.11, weight: 1.2 },
        { t: 0.62, w: 0.09, weight: 1 },
      ],
      count: 8400,
      seed: belt.name.length * 9176,
      dustOpacity: 0.36,
      pointOpacity: 0.9,
      pointSize: pointSizeFor(inner, inner + span),
      label: true,
      angle: /keeger/i.test(belt.name) ? Math.PI / 2 : -Math.PI / 2,
    })
  }

  if (systemId === 'pyro') {
    const inner = 6.4
    const outer = 74
    const span = Math.max(outer - inner, 1)
    const colors = palette('Pyro field')
    out.push({
      key: 'pyro-field',
      name: 'Asteroid field',
      kind: 'Asteroid field',
      shape: 'annulus',
      center,
      inner,
      outer: inner + span,
      thickness: span * 0.012,
      colors: colors.colors,
      dust: colors.dust,
      bands: [
        { t: 0.18, w: 0.08, weight: 0.7 },
        { t: 0.46, w: 0.12, weight: 0.5 },
        { t: 0.74, w: 0.1, weight: 0.65 },
      ],
      count: 7000,
      seed: 0x2b11,
      dustOpacity: 0.07,
      pointOpacity: 0.55,
      pointSize: 0.07,
      label: false,
      angle: 1.2,
    })

    const l3 = getBody('pyr1-l3')
    if (l3) {
      const radius = 0.75
      const colors = palette('Akiro')
      out.push({
        key: 'akiro',
        name: 'Akiro Cluster',
        kind: 'Asteroid cluster',
        shape: 'cloud',
        center: displayPos(l3),
        radius,
        thickness: radius * 0.28,
        colors: colors.colors,
        count: 2200,
        seed: 0xa11c,
        pointOpacity: 0.92,
        pointSize: 0.045,
        label: true,
      })
    }
  }

  return out
}

/** Dots have a size in map units, so without a cap the nearest ones swell into glowing balls. */
function capPointSize(shader: { vertexShader: string }) {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <fog_vertex>',
    'gl_PointSize = min(gl_PointSize, 9.0);\n#include <fog_vertex>',
  )
}

function AsteroidAnnulus({
  spec,
  tinted,
  tint,
  renderLabel,
}: {
  spec: AnnulusSpec
  tinted: boolean
  tint: string
  renderLabel?: (title: string, kind: string) => ReactNode
}) {
  const spin = useRef<THREE.Group>(null)
  const particles = useMemo(() => {
    const rand = seededRandom(spec.seed)
    const pos = new Float32Array(spec.count * 3)
    const col = new Float32Array(spec.count * 3)
    const c0 = new THREE.Color(spec.colors[0])
    const c1 = new THREE.Color(spec.colors[1])
    const tmp = new THREE.Color()
    const totalW = spec.bands.reduce((s, b) => s + b.weight, 0) + 0.7
    const span = spec.outer - spec.inner
    for (let i = 0; i < spec.count; i++) {
      let pick = rand() * totalW
      let t = rand()
      for (const b of spec.bands) {
        if (pick < b.weight) {
          const g = Math.sqrt(-2 * Math.log(Math.max(rand(), 1e-6))) * Math.cos(2 * Math.PI * rand())
          t = b.t + g * b.w
          break
        }
        pick -= b.weight
      }
      t = THREE.MathUtils.clamp(t, 0, 1)
      const r = spec.inner + t * span
      const a = rand() * Math.PI * 2
      const g2 = Math.sqrt(-2 * Math.log(Math.max(rand(), 1e-6))) * Math.cos(2 * Math.PI * rand())
      pos[i * 3] = Math.cos(a) * r
      pos[i * 3 + 1] = g2 * spec.thickness
      pos[i * 3 + 2] = Math.sin(a) * r
      tmp.copy(c0).lerp(c1, rand() ** 1.5)
      col[i * 3] = tmp.r
      col[i * 3 + 1] = tmp.g
      col[i * 3 + 2] = tmp.b
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    return geo
  }, [spec])

  const dust = useMemo(() => {
    const geo = new THREE.RingGeometry(spec.inner, spec.outer, 192, 1)
    const p = geo.attributes.position
    const uv = geo.attributes.uv
    const span = spec.outer - spec.inner
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getY(i))
      uv.setXY(i, (r - spec.inner) / span, 0.5)
    }
    uv.needsUpdate = true
    return { geo, tex: makeDustTexture(spec.bands, spec.seed + 17) }
  }, [spec])

  useEffect(() => () => particles.dispose(), [particles])
  useEffect(
    () => () => {
      dust.geo.dispose()
      dust.tex.dispose()
    },
    [dust],
  )

  useFrame((_, dt) => {
    if (spin.current) spin.current.rotation.y += dt * 0.012
  })

  const labelAt: [number, number, number] = [
    Math.cos(spec.angle) * spec.outer,
    0,
    Math.sin(spec.angle) * spec.outer,
  ]

  return (
    <group position={spec.center}>
      <mesh geometry={dust.geo} rotation={[-Math.PI / 2, 0, 0]} raycast={() => undefined}>
        <meshBasicMaterial
          map={dust.tex}
          color={tinted ? tint : spec.dust}
          transparent
          opacity={tinted ? spec.dustOpacity * 0.45 : spec.dustOpacity}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      <group ref={spin}>
        <points geometry={particles} raycast={() => undefined}>
          <pointsMaterial
            onBeforeCompile={capPointSize}
            map={getDotTexture()}
            vertexColors={!tinted}
            color={tinted ? tint : '#ffffff'}
            size={spec.pointSize}
            sizeAttenuation
            transparent
            opacity={spec.pointOpacity}
            alphaTest={0.05}
            depthWrite={false}
          />
        </points>
      </group>
      {spec.label && renderLabel && <group position={labelAt}>{renderLabel(spec.name, spec.kind)}</group>}
    </group>
  )
}

function AsteroidCloud({
  spec,
  tinted,
  tint,
  renderLabel,
}: {
  spec: CloudSpec
  tinted: boolean
  tint: string
  renderLabel?: (title: string, kind: string) => ReactNode
}) {
  const spin = useRef<THREE.Group>(null)
  const particles = useMemo(() => {
    const rand = seededRandom(spec.seed)
    const pos = new Float32Array(spec.count * 3)
    const col = new Float32Array(spec.count * 3)
    const c0 = new THREE.Color(spec.colors[0])
    const c1 = new THREE.Color(spec.colors[1])
    const tmp = new THREE.Color()
    for (let i = 0; i < spec.count; i++) {
      const a = rand() * Math.PI * 2
      const rad = spec.radius * Math.sqrt(rand())
      const g = Math.sqrt(-2 * Math.log(Math.max(rand(), 1e-6))) * Math.cos(2 * Math.PI * rand())
      pos[i * 3] = Math.cos(a) * rad
      pos[i * 3 + 1] = g * spec.thickness
      pos[i * 3 + 2] = Math.sin(a) * rad
      tmp.copy(c0).lerp(c1, rand() ** 1.4)
      col[i * 3] = tmp.r
      col[i * 3 + 1] = tmp.g
      col[i * 3 + 2] = tmp.b
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    return geo
  }, [spec])

  useEffect(() => () => particles.dispose(), [particles])
  useFrame((_, dt) => {
    if (spin.current) spin.current.rotation.y += dt * 0.02
  })

  return (
    <group position={spec.center}>
      <group ref={spin}>
        <points geometry={particles} raycast={() => undefined}>
          <pointsMaterial
            onBeforeCompile={capPointSize}
            map={getDotTexture()}
            vertexColors={!tinted}
            color={tinted ? tint : '#ffffff'}
            size={spec.pointSize}
            sizeAttenuation
            transparent
            opacity={spec.pointOpacity}
            alphaTest={0.05}
            depthWrite={false}
          />
        </points>
      </group>
      {spec.label && renderLabel && (
        <group position={[spec.radius, 0, 0]}>{renderLabel(spec.name, spec.kind)}</group>
      )}
    </group>
  )
}

export function SystemAsteroidFeatures({
  bodies,
  renderLabel,
}: {
  bodies: MapPlace[]
  renderLabel?: (title: string, kind: string) => ReactNode
}) {
  const renderStyle = useOverlayStore((s) => s.renderStyle)
  const styleColor = useOverlayStore((s) => s.styleColor)
  const originVersion = useSceneOriginVersion()
  const layout = useMemo(() => {
    void originVersion
    return buildLayout(bodies)
  }, [bodies, originVersion])

  if (layout.length === 0) return null
  const tinted = renderStyle !== 'textured'
  return (
    <>
      {layout.map((spec) =>
        spec.shape === 'annulus' ? (
          <AsteroidAnnulus
            key={spec.key}
            spec={spec}
            tinted={tinted}
            tint={styleColor}
            renderLabel={renderLabel}
          />
        ) : (
          <AsteroidCloud
            key={spec.key}
            spec={spec}
            tinted={tinted}
            tint={styleColor}
            renderLabel={renderLabel}
          />
        ),
      )}
    </>
  )
}
