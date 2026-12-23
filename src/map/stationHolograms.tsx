import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { getBody, getBodyPois, type MapPlace } from '@/data/stanton'
import { classifyPoi } from '@/map/poiIcons'
import { BOLD_PX, selectionRingGeometry, selectionRingMaterial } from '@/map/selectionRing'

/**
 * See-through projections that replace a pin once the camera is close.
 * These are original shapes, one per kind of site. They are not game assets and do not
 * reproduce individual stations.
 */
export type HologramId =
  | 'ring'
  | 'gateway'
  | 'comm'
  | 'platform'
  | 'asteroid'
  | 'hideout'
  | 'mine'
  | 'shipyard'
  | 'crash'
  | 'city'
  | 'levski'
  | 'outpost'
  | 'facility'

/** The projection for a place, or null when it keeps its pin at every distance. */
export function hologramFor(place: MapPlace): HologramId | null {
  // The rest stop is the thing to see at a Lagrange point.
  if (place.kind === 'lagrange') {
    return getBodyPois(place.id).some((p) => p.poiType === 'RestStop') ? 'ring' : null
  }
  if (place.kind === 'jumppoint') return null
  const type = place.poiType ?? ''
  if (/spawn point/i.test(place.name)) return null
  if (/orbital laser platform/i.test(type)) return 'platform'
  if (/grim\s*hex/i.test(place.name)) return 'hideout'
  if (/^levski$/i.test(place.name)) return 'levski'
  if (/^mining (base|claim)/i.test(place.name)) return 'mine'
  if (/scrapyard/i.test(type) || /shipyard|shipping hub/i.test(place.name)) return 'shipyard'
  if (/asteroidbase/i.test(type) || /^moraine base/i.test(place.name)) return 'asteroid'
  switch (classifyPoi(place)) {
    case 'station': {
      const host = place.containerId ? getBody(place.containerId) : undefined
      return host?.kind === 'jumppoint' ? 'gateway' : 'ring'
    }
    case 'comm':
      return 'comm'
    case 'city':
      return 'city'
    case 'wreck':
      return /outpost|settlement/i.test(type) ? 'outpost' : 'crash'
    case 'outpost':
    case 'mining':
    case 'data':
      return 'outpost'
    case 'facility':
      return 'facility'
    case 'shelter':
      return /security/i.test(`${type} ${place.name}`) ? 'facility' : 'outpost'
    default:
      return null
  }
}

type Place3 = { at?: [number, number, number]; turn?: [number, number, number] }

class Kit {
  parts: THREE.BufferGeometry[] = []
  edges: THREE.BufferGeometry[] = []

  add(geometry: THREE.BufferGeometry, { at = [0, 0, 0], turn = [0, 0, 0] }: Place3 = {}, crease = 20) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry
    for (const name of Object.keys(flat.attributes)) {
      if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name)
    }
    flat.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...at),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)),
        new THREE.Vector3(1, 1, 1),
      ),
    )
    this.parts.push(flat)
    this.edges.push(new THREE.EdgesGeometry(flat, crease))
    if (flat !== geometry) geometry.dispose()
  }

  box(w: number, h: number, d: number, place?: Place3) {
    this.add(new THREE.BoxGeometry(w, h, d), place)
  }

  tube(r0: number, r1: number, h: number, sides: number, place?: Place3) {
    this.add(new THREE.CylinderGeometry(r0, r1, h, sides), place)
  }

  /** Flat ring lying in the XZ plane. */
  disc(outer: number, inner: number, height: number, y = 0, sides = 72) {
    const shape = new THREE.Shape()
    shape.absarc(0, 0, outer, 0, Math.PI * 2, false)
    const hole = new THREE.Path()
    hole.absarc(0, 0, inner, 0, Math.PI * 2, true)
    shape.holes.push(hole)
    const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: sides })
    this.add(g, { at: [0, y + height / 2, 0], turn: [Math.PI / 2, 0, 0] })
  }

  /** Solar wing built from separate panels, reaching out along +X or -X. */
  wing(side: 1 | -1, y: number, count: number, w: number, h: number) {
    const gap = 0.018
    const reach = count * (w + gap)
    this.box(reach + 0.05, 0.012, 0.012, { at: [side * (0.05 + reach / 2), y, 0] })
    for (let i = 0; i < count; i++) {
      const x = side * (0.09 + i * (w + gap) + w / 2)
      for (let row = 0; row < 4; row++) {
        this.box(w, h / 4, 0.004, { at: [x, y + (row - 1.5) * (h / 4), 0] })
      }
    }
  }

  /** Lumpy boulder. `seed` changes its shape. */
  rock(size: number, seed: number, stretch: [number, number, number], place?: Place3, detail = 2) {
    const rock = new THREE.IcosahedronGeometry(1, detail)
    const p = rock.attributes.position
    const v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize()
      const bump =
        Math.sin(v.x * 5.1 + 1.3 + seed) * 0.17 +
        Math.sin(v.y * 6.7 + v.z * 3.1 + seed * 2.3) * 0.15 +
        Math.sin(v.z * 8.3 - v.x * 4 + seed * 1.7) * 0.1
      v.multiplyScalar(size * (1 + bump))
      p.setXYZ(i, v.x * stretch[0], v.y * stretch[1], v.z * stretch[2])
    }
    rock.computeVertexNormals()
    this.add(rock, place, 9)
  }

  build() {
    const shell = mergeGeometries(this.parts, false)
    const lines = mergeGeometries(this.edges, false)
    for (const g of [...this.parts, ...this.edges]) g.dispose()
    if (!shell || !lines) throw new Error('Failed to build a hologram')
    return { shell, lines }
  }
}

function ringBase(kit: Kit) {
  kit.disc(0.46, 0.31, 0.045)
  kit.disc(0.34, 0.315, 0.085)
  kit.disc(0.2, 0.17, 0.05)
  kit.tube(0.075, 0.095, 0.2, 10)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4
    kit.box(0.25, 0.024, 0.03, { at: [Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2], turn: [0, -a, 0] })
  }
}

const BUILD: Record<HologramId, (kit: Kit) => void> = {
  ring(kit) {
    ringBase(kit)
    // Habitat blocks in three uneven groups around the rim.
    for (const a of [0.2, 0.42, 1.9, 3.3, 3.52, 3.74, 5.2]) {
      kit.box(0.09, 0.09, 0.06, { at: [Math.cos(a) * 0.43, 0, Math.sin(a) * 0.43], turn: [0, -a, 0] })
    }
    // Docking booms.
    for (const [a, len] of [
      [2.45, 0.26],
      [2.8, 0.18],
    ]) {
      const r = 0.46 + len / 2
      kit.box(len, 0.02, 0.026, { at: [Math.cos(a) * r, 0, Math.sin(a) * r], turn: [0, -a, 0] })
      const tip = 0.46 + len
      kit.box(0.03, 0.05, 0.1, { at: [Math.cos(a) * tip, 0, Math.sin(a) * tip], turn: [0, -a, 0] })
    }
    kit.tube(0.018, 0.03, 0.3, 6, { at: [0, 0.24, 0] })
    kit.tube(0.05, 0.012, 0.14, 8, { at: [0, -0.17, 0] })
  },
  gateway(kit) {
    ringBase(kit)
    // Control tower above, long cargo spine below.
    kit.box(0.07, 0.42, 0.05, { at: [0, 0.3, 0] })
    kit.box(0.14, 0.05, 0.09, { at: [0, 0.4, 0] })
    kit.tube(0.008, 0.008, 0.16, 5, { at: [0, 0.58, 0] })
    kit.tube(0.035, 0.035, 0.36, 6, { at: [0, -0.27, 0] })
    for (const y of [-0.2, -0.3, -0.4]) kit.box(0.18, 0.05, 0.05, { at: [0, y, 0], turn: [0, y * 6, 0] })
    for (const a of [0.8, 0.8 + Math.PI]) {
      kit.box(0.24, 0.022, 0.05, { at: [Math.cos(a) * 0.57, 0, Math.sin(a) * 0.57], turn: [0, -a, 0] })
    }
  },
  comm(kit) {
    kit.tube(0.022, 0.022, 0.86, 6)
    kit.box(0.075, 0.2, 0.075, { at: [0, 0.02, 0] })
    kit.tube(0.05, 0.05, 0.07, 8, { at: [0, -0.2, 0] })
    kit.tube(0.05, 0.028, 0.06, 8, { at: [0, -0.31, 0] })
    // Relay dish on top, wide wings high and short wings low.
    kit.tube(0.1, 0.025, 0.055, 14, { at: [0, 0.4, 0] })
    kit.tube(0.005, 0.005, 0.12, 4, { at: [0, 0.5, 0] })
    for (const side of [1, -1] as const) {
      kit.wing(side, 0.2, 4, 0.085, 0.24)
      kit.wing(side, -0.12, 2, 0.085, 0.14)
    }
  },
  platform(kit) {
    kit.tube(0.42, 0.42, 0.04, 6)
    kit.tube(0.27, 0.36, 0.07, 6, { at: [0, -0.055, 0] })
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      kit.box(0.09, 0.07, 0.09, { at: [Math.cos(a) * 0.32, 0.055, Math.sin(a) * 0.32], turn: [0, -a, 0] })
    }
    kit.box(0.12, 0.2, 0.12, { at: [0, 0.12, 0] })
    kit.tube(0.01, 0.01, 0.2, 5, { at: [0.04, 0.31, 0.04] })
    // Emitter pointing at the ground.
    kit.tube(0.11, 0.085, 0.16, 12, { at: [0, -0.17, 0] })
    kit.tube(0.055, 0.045, 0.22, 12, { at: [0, -0.36, 0] })
    kit.disc(0.1, 0.07, 0.02, -0.4, 24)
  },
  asteroid(kit) {
    kit.rock(0.3, 0, [1.3, 0.82, 1])
    kit.box(0.2, 0.05, 0.14, { at: [0.04, 0.28, 0] })
    kit.box(0.07, 0.13, 0.07, { at: [-0.02, 0.34, 0.02] })
    kit.tube(0.007, 0.007, 0.16, 4, { at: [-0.02, 0.48, 0.02] })
    kit.box(0.24, 0.024, 0.03, { at: [0.46, 0.02, 0] })
    kit.box(0.03, 0.06, 0.14, { at: [0.58, 0.02, 0] })
  },
  /** Settlement grown through a hollowed rock: decks out of one face, towers on top. */
  hideout(kit) {
    kit.rock(0.3, 2.1, [1.15, 1, 0.95], { at: [-0.1, 0, 0] }, 1)
    for (const [y, w] of [
      [-0.14, 0.24],
      [-0.03, 0.34],
      [0.08, 0.28],
    ]) {
      kit.box(w, 0.018, 0.3, { at: [0.18 + w / 2, y, 0] })
      for (let i = 0; i < 3; i++) {
        const z = -0.1 + i * 0.1
        kit.box(0.07, 0.05 + ((i * 7) % 3) * 0.018, 0.07, { at: [0.2 + ((i * 5) % 3) * 0.07, y + 0.04, z] })
      }
    }
    for (const z of [-0.13, 0.13]) kit.tube(0.009, 0.009, 0.3, 5, { at: [0.36, -0.03, z] })
    for (const [x, h, z] of [
      [-0.16, 0.2, 0.04],
      [-0.06, 0.28, -0.05],
      [0.04, 0.16, 0.05],
    ]) {
      kit.box(0.06, h, 0.06, { at: [x, 0.26 + h / 2, z] })
    }
    kit.tube(0.005, 0.005, 0.14, 4, { at: [-0.06, 0.6, -0.05] })
    // Landing arms with round pads.
    for (const side of [1, -1]) {
      kit.box(0.03, 0.02, 0.2, { at: [0.02, -0.02, side * 0.37] })
      kit.tube(0.085, 0.085, 0.016, 12, { at: [0.02, -0.02, side * 0.52] })
    }
    kit.tube(0.05, 0.02, 0.16, 8, { at: [-0.08, -0.36, 0] })
  },
  /** Drill rig working a small group of rocks. */
  mine(kit) {
    kit.rock(0.2, 4.2, [1.25, 0.7, 1], { at: [0, -0.2, 0] })
    kit.rock(0.09, 1.1, [1, 0.9, 1.2], { at: [0.4, 0.02, 0.16] }, 1)
    kit.rock(0.07, 3.3, [1.2, 1, 0.8], { at: [-0.4, 0.1, -0.18] }, 1)
    kit.rock(0.045, 5.7, [1, 1.1, 1], { at: [0.26, 0.24, -0.28] }, 1)
    kit.tube(0.11, 0.13, 0.035, 8, { at: [0, 0.14, 0] })
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5
      kit.box(0.018, 0.26, 0.018, {
        at: [Math.cos(a) * 0.14, 0.03, Math.sin(a) * 0.14],
        turn: [-Math.sin(a) * 0.35, 0, Math.cos(a) * 0.35],
      })
    }
    kit.tube(0.024, 0.024, 0.22, 6, { at: [0, 0.03, 0] })
    kit.tube(0.05, 0.004, 0.1, 6, { at: [0, -0.1, 0] })
    kit.box(0.05, 0.2, 0.05, { at: [0, 0.25, 0] })
    // Conveyor out to a stack of ore containers.
    kit.box(0.3, 0.016, 0.035, { at: [-0.23, 0.19, 0.06], turn: [0, 0, -0.18] })
    for (const [y, z] of [
      [0.16, 0.02],
      [0.16, 0.1],
      [0.23, 0.06],
    ]) {
      kit.box(0.12, 0.06, 0.07, { at: [-0.44, y, z] })
    }
  },
  /** Row of gantry frames around an unfinished hull. */
  shipyard(kit) {
    for (const z of [-0.2, 0.2]) kit.box(1, 0.025, 0.05, { at: [0, 0.012, z] })
    for (let i = 0; i < 5; i++) {
      const x = -0.42 + i * 0.21
      for (const z of [-0.2, 0.2]) kit.box(0.025, 0.36, 0.025, { at: [x, 0.2, z] })
      kit.box(0.025, 0.03, 0.43, { at: [x, 0.39, 0] })
      kit.box(0.025, 0.015, 0.4, { at: [x, 0.05, 0] })
    }
    for (const z of [-0.2, 0.2]) kit.box(0.88, 0.016, 0.016, { at: [0, 0.4, z] })
    // Hull plated at the bow, bare ribs toward the stern.
    kit.tube(0.075, 0.02, 0.2, 6, { at: [-0.33, 0.19, 0], turn: [0, 0, -Math.PI / 2 + Math.PI] })
    kit.tube(0.085, 0.075, 0.24, 6, { at: [-0.11, 0.19, 0], turn: [0, 0, Math.PI / 2] })
    for (let i = 0; i < 5; i++) {
      const rib = new THREE.TorusGeometry(0.082 - i * 0.004, 0.006, 4, 6)
      kit.add(rib, { at: [0.06 + i * 0.065, 0.19, 0], turn: [0, Math.PI / 2, 0] })
    }
    kit.box(0.34, 0.014, 0.02, { at: [0.18, 0.12, 0] })
    // Travelling crane.
    kit.box(0.09, 0.05, 0.1, { at: [0.12, 0.44, 0.05] })
    kit.tube(0.003, 0.003, 0.13, 4, { at: [0.12, 0.33, 0.05] })
    kit.box(0.16, 0.09, 0.09, { at: [0.36, 0.045, 0.32] })
    kit.box(0.1, 0.14, 0.09, { at: [0.2, 0.07, 0.32] })
  },
  /** Ship broken in two with wreckage thrown forward. */
  crash(kit) {
    kit.tube(0.085, 0.022, 0.36, 6, { at: [0.26, 0.05, 0.05], turn: [0.1, -0.3, -Math.PI / 2 + 0.12 + Math.PI] })
    kit.box(0.1, 0.045, 0.08, { at: [0.2, 0.12, 0.03], turn: [0.1, -0.3, 0.12] })
    kit.tube(0.1, 0.09, 0.3, 6, { at: [-0.2, 0.08, -0.04], turn: [0.3, 0.25, Math.PI / 2 + 0.16] })
    for (const z of [-0.12, 0.05]) {
      kit.tube(0.035, 0.05, 0.13, 8, { at: [-0.4, 0.09, z], turn: [0, 0.25, Math.PI / 2 + 0.16] })
    }
    kit.box(0.2, 0.012, 0.26, { at: [-0.2, 0.1, -0.24], turn: [0.45, 0.35, 0.05] })
    kit.box(0.16, 0.01, 0.13, { at: [-0.02, 0.015, 0.27], turn: [0.06, 0.8, 0.1] })
    kit.box(0.012, 0.13, 0.1, { at: [-0.32, 0.22, -0.02], turn: [0.2, 0.25, 0.3] })
    // Exposed frames at the break.
    for (let i = 0; i < 3; i++) {
      kit.add(new THREE.TorusGeometry(0.085 - i * 0.008, 0.006, 4, 6, 4.2), {
        at: [-0.03 + i * 0.04, 0.06, -0.01 + i * 0.012],
        turn: [0.4 * i, Math.PI / 2 + 0.2, 0],
      })
    }
    for (let i = 0; i < 14; i++) {
      const a = i * 2.4
      const d = 0.2 + ((i * 37) % 17) / 55
      const s = 0.015 + ((i * 13) % 7) * 0.005
      kit.box(s * 2, s * 0.6, s, { at: [Math.cos(a) * d + 0.06, 0.012, Math.sin(a) * d * 0.8], turn: [i, i * 1.7, i * 0.6] })
    }
  },
  /** Dense core of towers inside a ring road, with a landing field on one side. */
  city(kit) {
    kit.disc(0.5, 0.46, 0.02, 0.01, 48)
    kit.tube(0.4, 0.42, 0.02, 24, { at: [0, 0.01, 0] })
    for (let gx = -3; gx <= 3; gx++) {
      for (let gz = -3; gz <= 3; gz++) {
        const d = Math.hypot(gx, gz)
        const k = Math.abs((gx * 73 + gz * 151 + 37) % 17) / 17
        if (d > 3.4 || k < 0.16 || (gx > 1 && Math.abs(gz) < 2)) continue
        const h = 0.05 + Math.max(0, 1 - d / 3.6) * 0.34 * (0.45 + k)
        const w = 0.05 + (k * 7 % 1) * 0.03
        const x = gx * 0.1 + (k - 0.5) * 0.02
        kit.box(w, h, w, { at: [x, 0.02 + h / 2, gz * 0.1] })
        if (h > 0.2) kit.box(w * 0.55, h * 0.3, w * 0.55, { at: [x, 0.02 + h * 1.15, gz * 0.1] })
      }
    }
    kit.tube(0.008, 0.02, 0.2, 5, { at: [0, 0.56, 0] })
    for (const [x, z] of [
      [0.24, 0.07],
      [0.33, -0.02],
      [0.23, -0.1],
    ]) {
      kit.tube(0.042, 0.042, 0.02, 8, { at: [x, 0.03, z] })
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.6
      kit.box(0.03, 0.08, 0.05, { at: [Math.cos(a) * 0.48, 0.05, Math.sin(a) * 0.48], turn: [0, -a, 0] })
    }
  },
  /**
   * Mining town around a shaft that runs right through its rock: terraces and a bridge at the
   * mouth, long hangar spines across the ground, ring decks down the bore, and a freight
   * works hanging out of the far side.
   */
  levski(kit) {
    kit.disc(0.46, 0.3, 0.016, 0.0, 40)
    kit.disc(0.33, 0.3, 0.045, 0.02, 40)
    // Bridge with a control block hung in the middle.
    kit.box(0.66, 0.018, 0.045, { at: [0, 0.05, 0] })
    for (const z of [-0.022, 0.022]) kit.box(0.66, 0.02, 0.004, { at: [0, 0.07, z] })
    kit.box(0.12, 0.05, 0.1, { at: [0.03, 0.085, 0] })
    kit.tube(0.035, 0.05, 0.12, 8, { at: [0.03, -0.02, 0] })
    // Stepped housing around the rim, leaving gaps where the spines leave.
    for (let i = 0; i < 24; i++) {
      const a = i * 0.262
      const k = ((i * 29) % 13) / 13
      const r = 0.365 + (i % 3) * 0.036
      const h = 0.035 + k * 0.08
      kit.box(0.045, h, 0.05, { at: [Math.cos(a) * r, 0.008 + h / 2, Math.sin(a) * r], turn: [0, -a, 0] })
    }
    // Hangar spines: a truss with bays on both sides.
    for (const [a, length, bays] of [
      [2.75, 1.15, 5],
      [-0.55, 0.7, 3],
      [1.25, 0.45, 2],
    ]) {
      const cos = Math.cos(a)
      const sin = Math.sin(a)
      const mid = 0.44 + length / 2
      kit.box(length, 0.035, 0.05, { at: [cos * mid, 0.03, sin * mid], turn: [0, -a, 0] })
      kit.box(length * 0.96, 0.012, 0.014, { at: [cos * mid, 0.065, sin * mid], turn: [0, -a, 0] })
      for (let i = 0; i < bays; i++) {
        const d = 0.54 + (i * (length - 0.16)) / Math.max(bays - 1, 1)
        for (const side of [-1, 1]) {
          const off = side * 0.085
          const x = cos * d - sin * off
          const z = sin * d + cos * off
          const h = 0.04 + ((i * 5 + (side > 0 ? 2 : 0)) % 4) * 0.014
          kit.box(0.12, h, 0.1, { at: [x, h / 2, z], turn: [0, -a, 0] })
        }
      }
      const end = 0.44 + length
      kit.box(0.02, 0.12, 0.02, { at: [cos * end, 0.07, sin * end] })
    }
    // Loading cranes leaning over the shaft.
    for (const a of [2, 4.6]) {
      const x = Math.cos(a)
      const z = Math.sin(a)
      kit.box(0.028, 0.22, 0.028, { at: [x * 0.33, 0.12, z * 0.33] })
      kit.box(0.24, 0.018, 0.02, { at: [x * 0.25, 0.23, z * 0.25], turn: [0, -a, 0] })
      kit.tube(0.003, 0.003, 0.2, 4, { at: [x * 0.16, 0.13, z * 0.16] })
    }
    // Bore: ring decks tied by rails, down to the far mouth.
    const decks = 10
    for (let i = 1; i < decks; i++) kit.disc(0.285, 0.245, 0.014, (-i * LEVSKI_THROUGH) / decks, 32)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.2
      kit.box(0.014, LEVSKI_THROUGH, 0.014, { at: [Math.cos(a) * 0.262, -LEVSKI_THROUGH / 2, Math.sin(a) * 0.262] })
    }
    kit.tube(0.02, 0.02, LEVSKI_THROUGH + 0.3, 6, { at: [0.03, -LEVSKI_THROUGH / 2 - 0.2, 0] })
    // Freight works outside the far mouth.
    kit.disc(0.4, 0.29, 0.03, -LEVSKI_THROUGH - 0.02, 32)
    // The bore carries on past the rock as an open frame.
    for (let i = 1; i <= 3; i++) kit.disc(0.285, 0.245, 0.014, -LEVSKI_THROUGH - i * 0.17, 32)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.2
      kit.box(0.016, 0.55, 0.016, { at: [Math.cos(a) * 0.262, -LEVSKI_THROUGH - 0.275, Math.sin(a) * 0.262] })
    }
    const out = -LEVSKI_THROUGH - 0.55
    kit.tube(0.27, 0.23, 0.2, 12, { at: [0, out - 0.13, 0] })
    kit.disc(0.33, 0.2, 0.02, out - 0.25, 24)
    kit.tube(0.18, 0.12, 0.16, 10, { at: [0, out - 0.34, 0] })
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.5
      kit.box(0.24, 0.03, 0.04, { at: [Math.cos(a) * 0.36, out - 0.25, Math.sin(a) * 0.36], turn: [0, -a, 0] })
      kit.box(0.09, 0.11, 0.09, { at: [Math.cos(a) * 0.46, out - 0.31, Math.sin(a) * 0.46], turn: [0, -a, 0] })
    }
    for (const [x, z, h] of [
      [0, 0, 1.15],
      [0.16, 0.1, 0.75],
      [-0.15, 0.12, 0.92],
      [-0.04, -0.19, 0.62],
    ]) {
      kit.tube(0.036, 0.007, h, 6, { at: [x, out - 0.36 - h / 2, z] })
    }
  },
  /** A few habitat modules, a pad, tanks and a mast. */
  outpost(kit) {
    const hab = (length: number, r: number, at: [number, number, number], yaw: number) => {
      kit.add(new THREE.CylinderGeometry(r, r, length, 12, 1, false, 0, Math.PI), { at, turn: [0, yaw, Math.PI / 2] }, 40)
      kit.box(length * 0.96, 0.01, r * 2, { at, turn: [0, yaw, 0] })
    }
    hab(0.34, 0.085, [-0.14, 0.01, -0.12], 0)
    hab(0.26, 0.075, [-0.2, 0.01, 0.12], 0)
    hab(0.2, 0.06, [0.1, 0.01, -0.12], Math.PI / 2)
    kit.box(0.05, 0.06, 0.16, { at: [-0.16, 0.03, 0] })
    // Pad with approach ramp.
    kit.tube(0.16, 0.175, 0.025, 8, { at: [0.3, 0.013, 0.16] })
    kit.disc(0.11, 0.1, 0.004, 0.0, 32)
    kit.box(0.12, 0.012, 0.06, { at: [0.12, 0.01, 0.16] })
    for (const x of [-0.42, -0.33]) kit.tube(0.035, 0.035, 0.13, 10, { at: [x, 0.065, -0.3] })
    kit.tube(0.006, 0.01, 0.36, 5, { at: [0.02, 0.18, 0.02] })
    kit.box(0.09, 0.006, 0.006, { at: [0.02, 0.3, 0.02] })
    kit.tube(0.05, 0.012, 0.03, 10, { at: [0.02, 0.37, 0.02], turn: [0.6, 0, 0.3] })
    for (let i = 0; i < 3; i++) kit.box(0.1, 0.006, 0.08, { at: [0.12 + i * 0.12, 0.06, -0.34], turn: [0.5, 0, 0] })
  },
  /** Walled compound around a heavy entrance block. */
  facility(kit) {
    kit.tube(0.46, 0.48, 0.018, 8, { at: [0, 0.009, 0], turn: [0, Math.PI / 8, 0] })
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      if (i !== 0) {
        kit.box(0.018, 0.07, 0.33, { at: [Math.cos(a) * 0.42, 0.05, Math.sin(a) * 0.42], turn: [0, -a, 0] })
      }
      const c = a + Math.PI / 8
      if (i % 2) kit.tube(0.03, 0.035, 0.16, 6, { at: [Math.cos(c) * 0.45, 0.09, Math.sin(c) * 0.45] })
    }
    // Sloped bunker with a stepped roof and a gate.
    kit.tube(0.2, 0.28, 0.12, 4, { at: [-0.03, 0.078, 0], turn: [0, Math.PI / 4, 0] })
    kit.box(0.2, 0.05, 0.2, { at: [-0.03, 0.16, 0] })
    kit.tube(0.06, 0.07, 0.07, 8, { at: [-0.03, 0.22, 0] })
    kit.box(0.09, 0.08, 0.12, { at: [0.19, 0.055, 0] })
    kit.box(0.16, 0.006, 0.1, { at: [0.31, 0.02, 0] })
    for (const z of [-0.27, 0.27]) {
      kit.box(0.16, 0.07, 0.08, { at: [-0.04, 0.053, z] })
      for (const x of [-0.08, 0, 0.08]) kit.tube(0.014, 0.014, 0.04, 6, { at: [x - 0.04, 0.105, z] })
    }
    kit.tube(0.005, 0.005, 0.2, 4, { at: [-0.1, 0.28, 0.06] })
  },
}

/**
 * Levski is built to fit its rock: one model unit is this share of Delamar's radius, and the
 * shaft is this many model units from mouth to mouth. The rock uses the same numbers.
 */
export const LEVSKI_SCALE = 0.2
export const LEVSKI_THROUGH = 1.8
export const LEVSKI_BORE = 0.3

const built = new Map<HologramId, ReturnType<Kit['build']>>()

function hologramGeometry(id: HologramId) {
  let g = built.get(id)
  if (!g) {
    const kit = new Kit()
    BUILD[id](kit)
    g = kit.build()
    built.set(id, g)
  }
  return g
}

const shellVertex = `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vNormalView;
  varying vec3 vToEye;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalMatrix * normal;
    vToEye = -view.xyz;
    gl_Position = projectionMatrix * view;
    #include <logdepthbuf_vertex>
  }
`

const shellFragment = `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vNormalView;
  varying vec3 vToEye;
  uniform vec3 color;
  uniform float opacity;
  void main() {
    #include <logdepthbuf_fragment>
    float facing = abs(dot(normalize(vNormalView), normalize(vToEye)));
    float rim = pow(1.0 - facing, 2.0);
    gl_FragColor = vec4(color, opacity * (0.1 + 0.38 * rim));
    #include <colorspace_fragment>
  }
`

const _at = new THREE.Vector3()
/** Also drawn faintly through the ground, because much of the site is underneath it. */
const SEE_THROUGH: HologramId[] = ['levski']
const _up = new THREE.Vector3(0, 1, 0)

/** Fully drawn within this many viewing distances, gone by the second. */
const FULL = 3
const GONE = 6

export function StationHologram({
  id,
  viewDistance,
  radius,
  shown,
  highlight,
  up,
}: {
  id: HologramId
  /** Camera distance that frames the site. */
  viewDistance: number
  /** Half-width of the projection in scene units. */
  radius: number
  /** Set each frame to the current visibility, 0 to 1, so the pin can step aside. */
  shown: MutableRefObject<number>
  /** Selection ring strength, 0 for none. */
  highlight: number
  /** Set for sites on the ground: the local vertical the model stands along. */
  up?: MutableRefObject<THREE.Vector3>
}) {
  const root = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  const [near, setNear] = useState(false)

  const materials = useMemo(() => {
    const common = { transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }
    return {
      shell: new THREE.ShaderMaterial({
        ...common,
        vertexShader: shellVertex,
        fragmentShader: shellFragment,
        uniforms: { color: { value: new THREE.Color('#1f9fdc') }, opacity: { value: 0 } },
        side: THREE.DoubleSide,
      }),
      lines: new THREE.LineBasicMaterial({ ...common, color: '#35bdf0' }),
      ring: Object.assign(selectionRingMaterial(), { depthTest: !SEE_THROUGH.includes(id) }),
      buried: new THREE.LineBasicMaterial({ ...common, color: '#2a93c4', depthTest: false }),
    }
  }, [id])
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials])
  useEffect(() => () => void (shown.current = 0), [shown])

  // Levski's hangar spines reach well past its core, so its ring is wider.
  const ringScale = id === 'levski' ? 1.7 : 0.8
  useFrame(({ camera, size }, dt) => {
    if (!root.current) return
    const d = camera.position.distanceTo(root.current.getWorldPosition(_at)) / viewDistance
    const visible = 1 - THREE.MathUtils.smoothstep(d, FULL, GONE)
    shown.current = visible
    if (visible > 0 !== near) setNear(visible > 0)
    materials.shell.uniforms.opacity.value = visible
    materials.lines.opacity = visible * 0.5
    materials.buried.opacity = visible * 0.2
    materials.ring.opacity = visible * highlight
    if (ring.current) {
      ring.current.rotation.y += dt * 0.05
      const fov = THREE.MathUtils.degToRad('fov' in camera ? camera.fov : 50)
      const pixels = (radius * ringScale * size.height) / (2 * d * viewDistance * Math.tan(fov / 2))
      ring.current.geometry = selectionRingGeometry(pixels < BOLD_PX ? 'bold' : 'fine')
    }
    if (up) root.current.quaternion.setFromUnitVectors(_up, up.current)
  })

  const geometry = near ? hologramGeometry(id) : null
  return (
    <group ref={root} scale={radius} rotation={up ? undefined : [0.4, 0.5, -0.12]}>
      {geometry && (
        <>
          <mesh geometry={geometry.shell} material={materials.shell} renderOrder={1} raycast={() => undefined} />
          <lineSegments geometry={geometry.lines} material={materials.lines} renderOrder={1} raycast={() => undefined} />
          {SEE_THROUGH.includes(id) && (
            <lineSegments geometry={geometry.lines} material={materials.buried} renderOrder={1} raycast={() => undefined} />
          )}
          {highlight > 0 && (
            <mesh
              ref={ring}
              geometry={selectionRingGeometry('fine')}
              material={materials.ring}
              scale={ringScale}
              position={[0, up ? 0.03 : 0, 0]}
              renderOrder={1}
              raycast={() => undefined}
            />
          )}
        </>
      )}
    </group>
  )
}
