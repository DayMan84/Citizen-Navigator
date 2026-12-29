import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { OrbitControls } from 'three-stdlib'
import { fromScene, getBody, type MapPlace } from '@/data/stanton'
import { asteroidHit } from '@/map/worldBodies'
import { displayPos, displayRadius, projectPlace } from '@/map/localView'
import { surfacePick } from '@/map/PersonalPins'
import { getSceneOriginScene } from '@/map/sceneOrigin'
import { fromTelemetry } from '@/store/markerStore'
import { useMapTools, type SurfacePick } from '@/store/mapToolsStore'
import { useNavStore } from '@/store/navStore'
import { connect, markOf, openPlan, spotAt, useOps, type RouteEnd } from '@/store/opsStore'
import { useSystemStore } from '@/store/systemStore'
import type { Km, Spot } from '../../server/rules'

/** What a mesh on the map stands for: a place, and the world whose ground is under it. */
export type Pick = { id: string; ground?: MapPlace }

/** World units one screen pixel covers at a distance of 1. */
const pixelAt = (camera: THREE.Camera, height: number) => (2 * Math.tan(THREE.MathUtils.degToRad(('fov' in camera ? (camera as THREE.PerspectiveCamera).fov : 50) / 2))) / Math.max(height, 1)

const caster = new THREE.Raycaster()
/** The spot on a world's ground that a ray meets. */
export function groundUnder(ground: MapPlace, ray: THREE.Ray, camera: THREE.Camera, height: number, at: number): SurfacePick | undefined {
  const center = new THREE.Vector3(...displayPos(ground))
  const radius = displayRadius(ground)
  let hit: THREE.Vector3 | null | undefined
  if (ground.shape === 'asteroid') {
    caster.ray.copy(ray)
    hit = asteroidHit(ground.id, center, radius, caster)?.point ?? null
  }
  return surfacePick(ground, center, radius, ray, at, pixelAt(camera, height), hit)
}

/**
 * Where a ray through empty space ends up. The system is flat, so that is on the level of `anchor`.
 * Seen from the side, or close to a world, it is as far away as `anchor`.
 */
export function pointInSpace(ray: THREE.Ray, anchor: THREE.Vector3, facing: THREE.Vector3, level: boolean): THREE.Vector3 | null {
  if (level && Math.abs(ray.direction.y) > 0.15) {
    const p = ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), anchor), new THREE.Vector3())
    if (p && p.distanceTo(ray.origin) < 20 * anchor.distanceTo(ray.origin)) return p
  }
  return ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(facing, anchor), new THREE.Vector3())
}

/** A world smaller than this on screen is meant as a whole, so its name goes to the new point. */
const SMALL_PX = 40
/** Less than this is a click, not a drag. */
const MOVED_PX = 6
const SVG = 'http://www.w3.org/2000/svg'
type Found = RouteEnd & { label: string }
type Drag = { from: Found; x: number; y: number; startX: number; startY: number; id: number; dirty: boolean }

const worldOf = (spot: Spot) => {
  const mark = markOf({ id: '', kind: 'destination', name: '', note: '', ...spot })
  return mark && new THREE.Vector3(...projectPlace(mark))
}

/** Hold Shift and drag on the map to draw a route of the open operation. */
export function RouteDraw() {
  const { gl, camera, scene, controls } = useThree()
  const drag = useRef<Drag | null>(null)
  const redraw = useRef<() => void>()

  useEffect(() => {
    const root = gl.domElement.closest('.map-canvas') as HTMLElement | null
    if (!root) return
    const svg = document.createElementNS(SVG, 'svg'), line = document.createElementNS(SVG, 'line'), ring = document.createElementNS(SVG, 'circle'), text = document.createElementNS(SVG, 'text')
    svg.setAttribute('class', 'route-draw')
    ring.setAttribute('r', '8')
    svg.append(line, ring, text)

    /** What is at a place on the screen, or null when nothing can go there. A string says why not. */
    const find = (x: number, y: number, from: Found | null): Found | string | null => {
      const under = document.elementFromPoint(x, y)
      if (!under || !root.contains(under)) return null
      const rect = gl.domElement.getBoundingClientRect(), at = Date.now()
      const asPlace = (place: MapPlace): Found | string => (fromTelemetry(place) ? 'This marker is from telemetry, so it can’t go in an operation' : { spot: spotAt(place), name: place.name, label: place.name })
      const tag = under.closest<HTMLElement>('[data-place]')?.dataset.place, tagged = tag && getBody(tag)
      if (tagged) return asPlace(tagged)
      caster.setFromCamera(new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2), camera)
      const targets: THREE.Object3D[] = []
      scene.traverseVisible((o) => { if (o.userData.pick) targets.push(o) })
      const pick = caster.intersectObjects(targets, false)[0]?.object.userData.pick as Pick | undefined
      const place = pick && getBody(pick.id)
      if (place) {
        const surface = pick.ground?.id === place.id ? groundUnder(place, caster.ray, camera, rect.height, at) : undefined
        if (!surface) return asPlace(place)
        const px = displayRadius(place) / (pixelAt(camera, rect.height) * new THREE.Vector3(...displayPos(place)).distanceTo(camera.position))
        return { spot: spotAt(place, surface), name: px < SMALL_PX ? place.name : '', label: px < SMALL_PX ? place.name : `New destination on ${place.name}` }
      }
      const start = from && worldOf(from.spot), body = from?.spot.body ? getBody(from.spot.body) : undefined
      const near = Boolean(start && body && camera.position.distanceTo(start) < displayRadius(body) * 10)
      const anchor = start ?? (controls as unknown as OrbitControls | null)?.target ?? new THREE.Vector3()
      const point = pointInSpace(caster.ray, anchor, camera.getWorldDirection(new THREE.Vector3()), !near)
      if (!point) return null
      const o = getSceneOriginScene()
      const km = fromScene([point.x + o[0], point.y + o[1], point.z + o[2]]).map((v) => v / 1000) as Km
      return { spot: { system: useSystemStore.getState().systemId, body: null, km }, name: '', label: 'New destination' }
    }

    redraw.current = () => {
      const d = drag.current
      const start = d && worldOf(d.from.spot)
      if (!d || !start) return
      const rect = gl.domElement.getBoundingClientRect(), box = root.getBoundingClientRect()
      const s = start.project(camera)
      const set = (el: Element, v: Record<string, number>) => { for (const k in v) el.setAttribute(k, String(v[k])) }
      const x = d.x - box.left, y = d.y - box.top
      set(line, { x1: ((s.x + 1) / 2) * rect.width + rect.left - box.left, y1: ((1 - s.y) / 2) * rect.height + rect.top - box.top, x2: x, y2: y })
      if (!d.dirty) return
      d.dirty = false
      const to = find(d.x, d.y, d.from)
      set(ring, { cx: x, cy: y })
      set(text, { x: x + 14, y: y - 10 })
      text.textContent = typeof to === 'string' ? to : to?.label ?? ''
      svg.classList.toggle('bad', !to || typeof to === 'string')
    }

    const stop = () => {
      drag.current = null
      svg.remove()
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', stop, true)
      window.removeEventListener('blur', stop)
      window.removeEventListener('keydown', key, true)
    }
    const move = (e: PointerEvent) => {
      const d = drag.current
      if (d && e.pointerId === d.id) Object.assign(d, { x: e.clientX, y: e.clientY, dirty: true })
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      stop()
    }
    const up = (e: PointerEvent) => {
      const d = drag.current
      if (!d || e.pointerId !== d.id || e.button !== 0) return
      stop()
      // The click that follows would select what is under the pointer.
      const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault() }
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallow, true), 0)
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < MOVED_PX) return
      const to = find(e.clientX, e.clientY, d.from)
      if (typeof to === 'string') useNavStore.getState().setHint(to)
      else if (to) connect(d.from, to)
    }
    /** Stops a turn of the map that is still running out, so that things stay under the pointer. */
    const settle = () => {
      const orbit = controls as unknown as OrbitControls | null
      if (!orbit?.enableDamping) return
      const position = camera.position.clone(), target = orbit.target.clone()
      // Without damping, an update uses up all that is left. Then everything goes back.
      orbit.enableDamping = false
      orbit.update()
      camera.position.copy(position)
      orbit.target.copy(target)
      orbit.update()
      orbit.enableDamping = true
      camera.updateMatrixWorld()
    }
    const down = (e: PointerEvent) => {
      if (drag.current || e.button !== 0 || !e.shiftKey) return
      // Without a plan to draw in, Shift and drag moves the map as before.
      if (!openPlan() || useOps.getState().live || useMapTools.getState().measuring || !useNavStore.getState().interactive) return
      settle()
      const from = find(e.clientX, e.clientY, null)
      if (!from) return
      // Keeps the camera still, and text from being selected.
      e.stopPropagation()
      e.preventDefault()
      useMapTools.getState().closeContextMenu()
      if (typeof from === 'string') return useNavStore.getState().setHint(from)
      drag.current = { from, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, id: e.pointerId, dirty: true }
      root.append(svg)
      window.addEventListener('pointermove', move, true)
      window.addEventListener('pointerup', up, true)
      window.addEventListener('pointercancel', stop, true)
      window.addEventListener('blur', stop)
      window.addEventListener('keydown', key, true)
    }
    root.addEventListener('pointerdown', down, true)
    return () => { stop(); root.removeEventListener('pointerdown', down, true) }
  }, [gl, camera, scene, controls])

  useFrame(() => redraw.current?.())
  return null
}

