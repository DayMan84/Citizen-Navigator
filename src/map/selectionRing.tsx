import { useEffect, useMemo, useRef, type MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

/** The one highlight colour for anything hovered or selected on the map. */
export const SELECTION_COLOR = '#3dffa6'

const geometries = new Map<'fine' | 'bold', THREE.BufferGeometry>()

/** Broken ring of radius 1 in the XZ plane. Bold dashes are for rings only a few pixels wide. */
export function selectionRingGeometry(kind: 'fine' | 'bold') {
  const hit = geometries.get(kind)
  if (hit) return hit
  const bold = kind === 'bold'
  let seed = bold ? 77 : 4021
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const position: number[] = []
  const dash = (from: number, to: number, inner: number, outer: number) => {
    const steps = Math.max(1, Math.ceil((to - from) / 0.08))
    for (let i = 0; i < steps; i++) {
      const a = from + ((to - from) * i) / steps
      const b = from + ((to - from) * (i + 1)) / steps
      const p = [
        [Math.cos(a) * inner, Math.sin(a) * inner],
        [Math.cos(a) * outer, Math.sin(a) * outer],
        [Math.cos(b) * outer, Math.sin(b) * outer],
        [Math.cos(b) * inner, Math.sin(b) * inner],
      ]
      for (const k of [0, 1, 2, 0, 2, 3]) position.push(p[k][0], 0, p[k][1])
    }
  }
  const end = Math.PI * 2 - 0.02
  let a = 0
  while (a < end) {
    const burst = bold ? 1 : 2 + Math.floor(random() * 6)
    for (let i = 0; i < burst && a < end; i++) {
      const length = bold ? 0.16 + random() * 0.34 : 0.014 + random() * random() * 0.09
      const width = bold ? 0.15 + random() * 0.12 : 0.02 + random() * 0.05
      const inner = 1 - width / 2 + (random() - 0.5) * 0.02
      dash(a, Math.min(a + length, end), inner, inner + width)
      a += length + (bold ? 0 : 0.014 + random() * 0.02)
    }
    a += bold ? 0.14 + random() * 0.12 : 0.03 + random() * 0.2
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometries.set(kind, geometry)
  return geometry
}

export function selectionRingMaterial() {
  return new THREE.MeshBasicMaterial({
    color: SELECTION_COLOR,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  })
}

const _center = new THREE.Vector3()
const _parent = new THREE.Quaternion()
const _flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)

/** Below this on-screen radius the ring switches to bold dashes. */
export const BOLD_PX = 44

/**
 * Highlight ring facing the camera around its parent. Give a world radius for a globe, or only
 * a pixel radius for a pin.
 */
export function SelectionRing({
  selected,
  radius = 0,
  minPx,
  hiddenBy,
}: {
  /** Selected draws at full strength, hover is dimmer. */
  selected: boolean
  radius?: number
  minPx: number
  /** Optional 0 to 1 value: the ring steps aside when it passes one half. */
  hiddenBy?: MutableRefObject<number>
}) {
  const root = useRef<THREE.Group>(null)
  const spin = useRef<THREE.Group>(null)
  const fine = useRef<THREE.Mesh>(null)
  const bold = useRef<THREE.Mesh>(null)
  const material = useMemo(selectionRingMaterial, [])
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  const enter = useRef(0)
  const emphasis = useRef(selected ? 1 : 0.6)
  useEffect(() => () => material.dispose(), [material])

  useFrame(({ camera, size }, dt) => {
    if (!root.current || !spin.current || !fine.current || !bold.current) return
    root.current.getWorldPosition(_center)
    const distance = Math.max(camera.position.distanceTo(_center), 1e-9)
    const fov = THREE.MathUtils.degToRad('fov' in camera ? camera.fov : 50)
    const worldPerPx = (2 * distance * Math.tan(fov / 2)) / Math.max(size.height, 1)
    let world = minPx * worldPerPx
    enter.current = reduced.matches ? 1 : Math.min(1,enter.current+dt/0.16)
    const open = 1 - (1-enter.current)**3
    const goal = selected ? 1 : 0.6
    emphasis.current = reduced.matches ? goal : THREE.MathUtils.damp(emphasis.current,goal,20,dt)
    let strength = emphasis.current * open
    if (radius > 0) {
      // A globe's outline looks wider than its radius up close.
      const ratio = Math.min(radius / distance, 0.95)
      world = Math.max(world, (radius * 1.22) / Math.sqrt(1 - ratio * ratio))
      // Once the globe fills the view a ring around it only clutters the edges.
      strength *= THREE.MathUtils.smoothstep(distance / radius, 3, 4.5)
    }
    root.current.visible = strength > 0.01 && !(hiddenBy && hiddenBy.current >= 0.5)
    root.current.scale.setScalar(world*(1.10-0.10*open))
    root.current.parent?.getWorldQuaternion(_parent)
    root.current.quaternion.copy(_parent.invert()).multiply(camera.quaternion).multiply(_flat)
    if (!reduced.matches) spin.current.rotation.y += dt * 0.15
    material.opacity = strength
    const useBold = world / worldPerPx < BOLD_PX
    bold.current.visible = useBold
    fine.current.visible = !useBold
  })

  return (
    <group ref={root}>
      <group ref={spin}>
        <mesh ref={fine} geometry={selectionRingGeometry('fine')} material={material} renderOrder={3} raycast={() => undefined} />
        <mesh ref={bold} geometry={selectionRingGeometry('bold')} material={material} renderOrder={3} raycast={() => undefined} />
      </group>
    </group>
  )
}
