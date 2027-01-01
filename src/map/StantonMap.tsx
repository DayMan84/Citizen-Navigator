import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Billboard, Html, Line, OrbitControls, Text } from '@react-three/drei'
import { Suspense, useLayoutEffect, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import {
  getBody,
  getBodyPois,
  getJumpPoints,
  getLagrangeBodies,
  getPois,
  getRenderableBodies,
  getSpacePois,
  type MapPlace,
} from '@/data/stanton'
import { classifyPoi, getSymbolTexture, type PoiIconType, type SymbolFrame } from '@/map/poiIcons'
import { hologramFor, LEVSKI_SCALE, StationHologram } from '@/map/stationHolograms'
import { SelectionRing } from '@/map/selectionRing'
import { hasClouds } from '@/map/lushWorld'
import { ReliefBall } from '@/map/surfaceRelief'
import { SurveyWatch } from '@/map/surveyWatch'
import { useMyFinds, useOreHeat, useOreSpots } from '@/components/OreFinder'
import { shareLabel } from '@/data/ores'
import { ENOUGH } from '@/nav/findHeat'
import { FoundOre, OreRing, OreTint } from '@/map/oreTint'
import { FogShell, Waiting, useFogMap } from '@/map/fog'
import { useShown } from '@/map/known'
import { DangerGround, DangerInSpace } from '@/map/dangerZones'
import { ExpeditionGround, ExpeditionMarks } from '@/map/expedition'
import { PassengerTraffic } from '@/map/passengerTraffic'
import { Friends, OperationGround, OperationMarks } from '@/map/operation'
import { groundUnder, RouteDraw, type Pick } from '@/map/routeDraw'
import { AsteroidBody, asteroidHit, CloudShell, StarHalo } from '@/map/worldBodies'
import { isLandmarkPoi, placePassesFilters } from '@/map/poiFilters'
import { SystemAsteroidFeatures } from '@/map/asteroidBelts'
import { UniverseBackdrop } from '@/map/milkyWay'
import { GatewayNebulae } from '@/map/gatewayNebula'
import { useBodyTexture } from '@/map/textures'
import { useLoadProgress } from '@/map/loadProgress'
import {
  displayPoiPos,
  displayPos,
  displayRadius,
  isOrbitalAroundContainer,
  planetDiveDistance,
  poiLocalKm,
  projectPlace,
  projectLocalKm,
  projectWorldPoint,
  trueScaleViewDistance,
  YELA_BELT_INNER,
  YELA_BELT_OUTER,
} from '@/map/localView'
import { toSceneRelative,
  getSceneOriginScene,
  getSceneOriginVersion,
  rebaseAfterOriginChange,
  setSceneOriginMeters,
  subscribeSceneOrigin,
} from '@/map/sceneOrigin'

function useSceneOriginVersion() {
  // Also catches an origin move between a marker's first render and its subscription.
  return useSyncExternalStore(subscribeSceneOrigin, getSceneOriginVersion)
}

const _nearBody = new THREE.Vector3()
const _bodyCenter = new THREE.Vector3()
const _camOut = new THREE.Vector3()

/**
 * How large a planet or moon must be, as a fraction of the view height, before its
 * places appear. Landmarks (cities, outposts, stations) arrive once the disc is
 * readable. Caves, wrecks, and bunkers wait until the body fills more of the view.
 * The off thresholds are lower so a pin doesn't flicker on the boundary.
 */
const LANDMARK_ON = 0.085
const LANDMARK_OFF = 0.065
const SURFACE_ON = 0.34
const SURFACE_OFF = 0.26
/** Close enough to tell apart the places around one settlement, typically 2.4 km from the next. Opening a settlement gives 18.7. */
const CLOSE_ON = 17
const CLOSE_OFF = 14

function locationHostCandidates(): MapPlace[] {
  const bodies = getRenderableBodies()
  return bodies.filter((b) => (b.kind === 'planet' || b.kind === 'moon') && (b.kind !== 'moon' || b.parentId))
}

/**
 * Which planets and moons are close enough to show locations.
 * Measured by on-screen diameter, so every world follows the same rule.
 */
function useLocationHosts() {
  const { camera } = useThree()
  const [hosts, setHosts] = useState<{ landmarks: string[]; surface: string[]; close: string[] }>({
    landmarks: [],
    surface: [],
    close: [],
  })
  const prev = useRef('')
  const landOn = useRef(new Set<string>())
  const surfOn = useRef(new Set<string>())
  const closeOn = useRef(new Set<string>())
  const localKey = `${''}:${''}`
  const localKeyRef = useRef(localKey)

  useFrame(({ controls }) => {
    const target = (controls as { target?: THREE.Vector3 } | null)?.target
    if (localKeyRef.current !== localKey) {
      localKeyRef.current = localKey
      landOn.current = new Set()
      surfOn.current = new Set()
      closeOn.current = new Set()
    }
    const fov = ((('fov' in camera ? camera.fov : 50) as number) * Math.PI) / 180
    const span = 2 * Math.tan(fov / 2)
    const landmarks: string[] = []
    const surface: string[] = []
    const close: string[] = []
    const nextLand = new Set<string>()
    const nextSurf = new Set<string>()
    for (const b of locationHostCandidates()) {
      const R = displayRadius(b)
      if (R < 1e-8) continue
      const [x, y, z] = displayPos(b)
      const d = Math.max(camera.position.distanceTo(_nearBody.set(x, y, z)), 1e-6)
      const bodyFrac = (R * 2) / (d * span)
      const showL = bodyFrac >= (landOn.current.has(b.id) ? LANDMARK_OFF : LANDMARK_ON)
      const showS = bodyFrac >= (surfOn.current.has(b.id) ? SURFACE_OFF : SURFACE_ON)
      if (showL) {
        nextLand.add(b.id)
        landmarks.push(b.id)
      }
      if (showS) {
        nextSurf.add(b.id)
        surface.push(b.id)
      }
      // From the ground being looked at, which is further off than the ground below in a slanted view.
      const onGround = target && target.distanceTo(_nearBody) > R * 0.9 && target.distanceTo(_nearBody) < R * 1.1
      const reach = Math.max(d - R, onGround ? camera.position.distanceTo(target) : 0, 1e-6)
      const groundFrac = (R * 2) / (reach * span)
      if (groundFrac >= (closeOn.current.has(b.id) ? CLOSE_OFF : CLOSE_ON)) close.push(b.id)
    }
    landOn.current = nextLand
    surfOn.current = nextSurf
    closeOn.current = new Set(close)
    landmarks.sort()
    surface.sort()
    close.sort()
    const key = `${landmarks.join('|')}#${surface.join('|')}#${close.join('|')}`
    if (key !== prev.current) {
      prev.current = key
      setHosts({ landmarks, surface, close })
    }
  })
  return hosts
}
import { estimateMotion, extrapolate, remainingTargets } from '@/nav/liveNav'
import { inDetailRange, overviewPlanetAt, showLocationName, thinPlaces } from './detailRange'
import { PersonalPins, surfacePick } from './PersonalPins'
import { GuidePins } from './GuidePins'
import { ApproachPath } from './ApproachPath'
import { useMarkerIcon } from '@/components/ShipMark'
import { drawIcon } from '@/map/shipIcons'
import { FramePace } from '@/map/framePace'
import { useLiveConditions, useTelemetry } from '@/hooks/useTelemetry'
import { groundStop } from '@/nav/spaceNav'
import { useNavStore } from '@/store/navStore'
import { usePlaces } from '@/store/placeStore'
import { useOverlayStore, type RenderStyle } from '@/store/overlayStore'
import { useTrail } from '@/store/trailStore'
import { sunPosition } from '@/nav/sun'
import type { TrackPoint } from '@/nav/liveNav'
import { useMapTools, type SurfacePick } from '@/store/mapToolsStore'
import { useBookmarkStore, useSystemBookmarks, visibleBookmarkColors } from '@/store/bookmarkStore'
import { bodySpinRad, containerForPoint, currentGlobalPosition, pointAhead, surfaceDistanceM } from '@/nav/frames'
import { distanceMeters, formatDistance, fromScene, toScene } from '@/data/stanton'
import { Sky, type Air } from '@/map/air'
import { NightScanShell } from '@/map/bodyShaders'

const AU_M = 149_597_870_700

/** Metric + AU readout for a true distance in meters. */
export function formatMeasure(m: number) {
  const au = m / AU_M
  return `${formatDistance(m)} · ${au >= 0.01 ? au.toFixed(3) : au.toExponential(2)} AU`
}

/** Line + readout between the two measured objects (true distance, current body rotation). */
function MeasureLine() {
  const a = useMapTools((s) => s.measureA)
  const b = useMapTools((s) => s.measureB)
  const data = useMemo(() => {
    const pa = a ? getBody(a) : undefined
    const pb = b ? getBody(b) : undefined
    if (!pa || !pb) return null
    const now = Date.now()
    const meters = distanceMeters(currentGlobalPosition(pa, now), currentGlobalPosition(pb, now))
    const A = projectPlace(pa)
    const B = projectPlace(pb)
    const mid: Vec3 = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2]
    const host = pa.containerId && pa.containerId === pb.containerId ? getBody(pa.containerId) : undefined
    const ground =
      host?.radiusKm && pa.localKm && pb.localKm && !isOrbitalAroundContainer(pa, host) && !isOrbitalAroundContainer(pb, host)
        ? `ground ${formatDistance(surfaceDistanceM(pa.localKm, pb.localKm, host.radiusKm))} · `
        : ''
    return { A, B, mid, label: formatMeasure(meters), names: `${ground}${pa.name} → ${pb.name}` }
  }, [a, b, getSceneOriginVersion()])
  if (!data) return null
  return (
    <>
      <Line points={[data.A, data.B]} color="#ffd84a" lineWidth={1.8} dashed dashSize={0.02} gapSize={0.015} depthTest={false} transparent opacity={0.95} />
      <Html position={data.mid} center zIndexRange={[5, 1]} style={{ pointerEvents: 'none' }}>
        <div className="measure-tag">
          <strong>{data.label}</strong>
          <span>{data.names}</span>
        </div>
      </Html>
    </>
  )
}

type Vec3 = [number, number, number]

/**
 * Orbit circle centred on `center` that passes exactly through `object`: the great circle in
 * the plane spanned by the radial direction and the horizontal tangent (east) at the object.
 */
function orbitThrough(center: Vec3, object: Vec3, segments = 192): THREE.Vector3[] | null {
  const u = new THREE.Vector3(object[0] - center[0], object[1] - center[1], object[2] - center[2])
  const radius = u.length()
  if (radius < 1e-6) return null
  u.divideScalar(radius)
  const east = new THREE.Vector3(0, 1, 0).cross(u)
  if (east.lengthSq() < 1e-8) east.set(1, 0, 0)
  east.normalize()
  const c = new THREE.Vector3(...center)
  const pts: THREE.Vector3[] = []
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2
    pts.push(
      c
        .clone()
        .addScaledVector(u, Math.cos(a) * radius)
        .addScaledVector(east, Math.sin(a) * radius),
    )
  }
  return pts
}

/** World size of one screen pixel at `world` for the current camera. */
function worldPerPixel(camera: THREE.Camera, viewHeight: number, world: THREE.Vector3) {
  const dist = Math.max(camera.position.distanceTo(world), 0.0005)
  const fov = (('fov' in camera ? (camera as THREE.PerspectiveCamera).fov : 50) as number) * (Math.PI / 180)
  return (2 * dist * Math.tan(fov / 2)) / Math.max(viewHeight, 1)
}

/** Sphere surface treatment for the chosen overlay presentation style. */
function BodySurface({
  radius,
  map,
  style,
  styleColor,
  bodyColor,
  kind = 'rocky',
  relief = false,
  bodyId,
  air,
  sun,
  fog,
  star = false,
  starColor = '#ffb347',
  starGlow = '#ff9a3c',
}: {
  radius: number
  map: THREE.Texture
  style: RenderStyle
  styleColor: string
  bodyColor: string
  kind?: string
  relief?: boolean
  bodyId?: string
  /** The air over it, and where its light comes from. */
  air?: Air
  sun?: THREE.Vector3
  fog?: THREE.Texture | null
  star?: boolean
  starColor?: string
  starGlow?: string
}) {
  if (style === 'wireframe') {
    return (
      <mesh raycast={() => undefined}>
        <sphereGeometry args={[radius, 28, 18]} />
        <meshBasicMaterial color={star ? starColor : styleColor} wireframe transparent opacity={0.55} />
      </mesh>
    )
  }
  if (style === 'outline') {
    return (
      <>
        {/* Depth-only core so orbits/markers behind the body stay hidden. */}
        {/* Core stays inside the billboard ring's inner edge so it never occludes the ring. */}
        <mesh raycast={() => undefined}>
          <sphereGeometry args={[radius * 0.9, 32, 24]} />
          <meshBasicMaterial colorWrite={false} />
        </mesh>
        <Billboard follow>
          <mesh raycast={() => undefined}>
            <ringGeometry args={[radius * 0.955, radius, 96]} />
            <meshBasicMaterial
              color={star ? starColor : styleColor}
              transparent
              opacity={0.95}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
        </Billboard>
      </>
    )
  }
  if (style === 'color') {
    return (
      <mesh raycast={() => undefined}>
        <sphereGeometry args={[radius, 48, 32]} />
        <meshStandardMaterial
          color={star ? starColor : bodyColor}
          emissive={star ? starGlow : bodyColor}
          emissiveIntensity={star ? 1.4 : 0.18}
          roughness={0.8}
          metalness={0}
        />
      </mesh>
    )
  }
  if (star) {
    return (
      <mesh raycast={() => undefined}>
        <sphereGeometry args={[radius, 64, 64]} />
        <meshStandardMaterial
          map={map}
          color="#ffffff"
          emissive={starGlow}
          emissiveMap={map}
          emissiveIntensity={1.8}
          roughness={0.45}
        />
      </mesh>
    )
  }
  return (
    <ReliefBall bodyId={bodyId} radius={radius} map={map} kind={kind} enabled={relief} air={air} star={sun} fog={fog} />
  )
}

/** Nearest the camera may come to a world's centre, in radii. 5 km over Hurston, below its clouds. */
const CLOSEST = 1.005
const _labelWorld = new THREE.Vector3()
/** Base Text size; group scale keeps labels near-constant on screen. */
const LABEL_BASE = 0.4
/**
 * 1 when the camera is framed on the whole system, 0 once the view has come in
 * far enough that the boxed nameplates are no longer needed. Both scale modes.
 */
let nameplateFade = 1
const overview = { width: 0, height: 0, distance: 0 }

function systemOverviewDistance() {
  const bodies = getRenderableBodies()
  let extent = 0
  for (const b of bodies) {
      if (b.kind !== 'planet') continue
      const [x, , z] = toScene(b.position)
      extent = Math.max(extent, Math.hypot(x, z) + (b.radiusKm ?? 0) / 1e6 * 2)
    }
    return Math.max(extent * 1.15, 8)
}

function plateOpacityFor(dist: number) {
  const overview = systemOverviewDistance()
  return THREE.MathUtils.smoothstep(dist, overview * 0.34, overview * 0.98)
}

/** Keeps the shared fade in step with zoom. Local views drop the boxes immediately. */
function NameplateDriver({ active }: { active: boolean }) {
  if (!active) nameplateFade = 0
  const lastView = useRef(new THREE.Matrix4())
  useFrame(({ camera, controls, events, internal, size }) => {
    // React Three Fiber normally picks only on pointer movement. Recheck active
    // hover hits as the camera moves beneath a stationary cursor.
    if (!lastView.current.equals(camera.matrixWorld)) {
      lastView.current.copy(camera.matrixWorld)
      if (internal.hovered.size) events.update?.()
    }
    if (!active) {
      overview.distance = 0
      nameplateFade = 0
      return
    }
    const target = (controls as { target?: THREE.Vector3 } | null)?.target
    const dist = target ? camera.position.distanceTo(target) : camera.position.length()
    overview.distance = dist
    overview.width = size.width
    overview.height = size.height
    nameplateFade = plateOpacityFor(dist)
  })
  return null
}

/**
 * Detect double-tap via click timing instead of native dblclick.
 * Native dblclick on frameless Electron windows can maximize / bury the overlay on Windows.
 */
const DBL_MS = 520
const DRAG_PX = 16
let lastTapAt = 0
let lastTapId = ''
/** Hold camera-aim until a double-click can land on the same spot. */
let selectionAimAfter = 0
const pointerDowns = new Map<number, { x: number; y: number; t: number }>()

type BodyPointerEvent = {
  stopPropagation: () => void
  button?: number
  pointerId?: number
  delta?: number
  nativeEvent: { clientX: number; clientY: number }
}

function noteBodyPointerDown(e: BodyPointerEvent) {
  if (e.button != null && e.button !== 0) return
  pointerDowns.set(e.pointerId ?? 1, {
    x: e.nativeEvent.clientX,
    y: e.nativeEvent.clientY,
    t: performance.now(),
  })
}

/** Screen-space pick volumes for POI icons, so a body sphere cannot steal their clicks. */
const poiPickRegistry = new Map<string, { pos: THREE.Vector3; radius: number }>()
const _poiRay = new THREE.Vector3()

function registerPoiPick(id: string, worldPos: THREE.Vector3, radius: number) {
  let slot = poiPickRegistry.get(id)
  if (!slot) {
    slot = { pos: new THREE.Vector3(), radius: 0 }
    poiPickRegistry.set(id, slot)
  }
  slot.pos.copy(worldPos)
  slot.radius = radius
}

function rayPrefersPoi(raycaster: THREE.Raycaster, bodyHitDist: number) {
  // Zoomed-out system view: station glyphs sit on the planet disc. The body wins.
  if (nameplateFade > 0.4) return false
  const ray = raycaster.ray
  for (const { pos, radius } of poiPickRegistry.values()) {
    if (!(radius > 0)) continue
    _poiRay.copy(pos).sub(ray.origin)
    const along = _poiRay.dot(ray.direction)
    if (along <= 1e-6) continue
    const closestSq = _poiRay.lengthSq() - along * along
    if (closestSq > radius * radius) continue
    // Icon is in front of, or poking through, the body pick shell.
    if (along < bodyHitDist + radius * 2) return true
  }
  return false
}

const _discAt = new THREE.Vector3()

/**
 * With a planet and its moons in view, a click on the planet means the planet. Its stations and
 * outposts crowd the disc, so their icons only win when the click is right on one.
 */
function familyPlanetAt(pointer: THREE.Vector2, camera: THREE.Camera) {
  const focus = useNavStore.getState().focusRequest
  const planet = focus?.mode === 'subsystem' ? getBody(focus.id) : undefined
  if (planet?.kind !== 'planet' || !overview.height) return null
  const fromPointer = (at: THREE.Vector3) => {
    const p = at.project(camera)
    return p.z > 1 ? Infinity : Math.hypot((p.x - pointer.x) * overview.width / 2, (p.y - pointer.y) * overview.height / 2)
  }
  _discAt.set(...displayPos(planet))
  const away = camera.position.distanceTo(_discAt)
  const disc = displayRadius(planet) * camera.projectionMatrix.elements[5] * overview.height / (2 * away)
  if (fromPointer(_discAt) > Math.max(disc, 18)) return null
  if (disc > 40) {
    for (const { pos, radius } of poiPickRegistry.values()) {
      // Icons on the far side can't be what was clicked.
      if (radius > 0 && camera.position.distanceTo(pos) < away && fromPointer(_discAt.copy(pos)) < 9) return null
    }
  }
  return planet.id
}

function handleBodyPointer(
  e: BodyPointerEvent & { pointer: THREE.Vector2; camera: THREE.Camera },
  id: string,
  onSelect: () => void,
  onFocus?: () => void,
) {
  e.stopPropagation()
  const down = pointerDowns.get(e.pointerId ?? 1)
  pointerDowns.delete(e.pointerId ?? 1)
  const moved = down
    ? Math.hypot(e.nativeEvent.clientX - down.x, e.nativeEvent.clientY - down.y)
    : (e.delta ?? 0)
  // Orbit drags end on the object; a double-click stays nearly still.
  if (moved > DRAG_PX) return
  useMapTools.getState().closeContextMenu()
  if (useMapTools.getState().measuring) {
    useMapTools.getState().pickMeasure(id)
    return
  }
  const now = down?.t ?? performance.now()
  const gap = now - lastTapAt
  const planet = overviewPlanetAt(e.pointer, e.camera, overview, overview.distance) ?? familyPlanetAt(e.pointer, e.camera)
  const target = planet ?? id
  const zoom = Boolean(onFocus) && lastTapId === target && gap < DBL_MS && gap > 40
  if (zoom) {
    lastTapAt = 0
    lastTapId = ''
    selectionAimAfter = 0
  } else {
    lastTapAt = now
    lastTapId = target
    selectionAimAfter = now + DBL_MS
  }
  if (zoom && planet) {
    const nav = useNavStore.getState()
    nav.setSelectedBodyId(planet)
    if (useOverlayStore.getState().autoInfoPanel) nav.setInfoOpen(true)
    // Leave the view to the store: the first double-click shows the moons, the next goes to the planet.
    window.setTimeout(() => nav.requestFocus(planet), 0)
    return
  }
  if (planet && planet !== id && useNavStore.getState().focusRequest) useNavStore.getState().setSelectedBodyId(planet)
  else onSelect()
  if (zoom && onFocus) {
    // Defer so R3F/Html unmounts aren't mid pointer event (can blank the window).
    window.setTimeout(() => onFocus(), 0)
  }
}

/** Right-click on any map object opens the DOM context menu. */
const rightDown = { x: 0, y: 0 }

/**
 * `ground` is the body whose surface was under the click: the object itself for a planet or
 * moon, or the host of a place on the ground, so a nearby pin never swallows the exact spot.
 */
function contextMenuFor(id: string, ground?: MapPlace) {
  return (e: {
    stopPropagation: () => void
    nativeEvent: MouseEvent
    ray: THREE.Ray
    camera: THREE.Camera
    object: THREE.Object3D
  }) => {
    const at = Date.now()
    e.stopPropagation()
    e.nativeEvent.preventDefault()
    // Right-drag pans the camera; only a stationary right-click opens the menu.
    if (Math.hypot(e.nativeEvent.clientX - rightDown.x, e.nativeEvent.clientY - rightDown.y) > 6) return
    const height = (e.nativeEvent.target as HTMLElement | null)?.clientHeight || window.innerHeight
    const surface = ground && groundUnder(ground, e.ray, e.camera, height, at)
    useMapTools.getState().openContextMenu({ placeId: id, surface, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY })
  }
}

/**
 * Name to the right of an object, the way the in-game starmap places it.
 * Screen-right is the billboard's local +X, so the name stays beside the limb.
 */
function BodyLabel({
  text,
  /** World radius of the object. The name starts just outside this. */
  radius = 0,
  /** Live world radius (screen-sized markers). Wins over `radius` when set. */
  radiusRef,
  /** Relative weight vs other labels (planet > moon > poi). */
  weight = 1,
  /** Extra pixels between the limb and the first letter. */
  gapPx = 8,
  interactive = false,
  color,
}: {
  text: string
  radius?: number
  radiusRef?: { current: number }
  weight?: number
  gapPx?: number
  interactive?: boolean
  /** Replaces the chosen label colour. */
  color?: string
}) {
  const group = useRef<THREE.Group>(null)
  const { camera, size: view } = useThree()
  const showLabels = useOverlayStore((s) => s.showLabels)
  const labelColor = useOverlayStore((s) => s.labelColor)

  useFrame(({controls}) => {
    if (!group.current) return
    const origin = group.current.parent
      ? group.current.parent.getWorldPosition(_labelWorld)
      : group.current.getWorldPosition(_labelWorld)
    group.current.visible = interactive || inDetailRange(origin,camera,controls)
    const dist = Math.max(camera.position.distanceTo(origin), 1e-8)
    const fov = (('fov' in camera ? camera.fov : 50) as number) * (Math.PI / 180)
    const worldPerPx = (2 * dist * Math.tan(fov / 2)) / Math.max(view.height, 1)
    // Constant screen size. A world-unit floor made names swell as the camera closed in.
    const desiredPx = 13 * weight
    const edge = radiusRef ? radiusRef.current : radius
    group.current.position.set(Math.max(edge, 0) + worldPerPx * gapPx, 0, 0)
    group.current.scale.setScalar((worldPerPx * desiredPx) / LABEL_BASE)
  })

  if (!interactive && !showLabels) return null
  return (
    <Billboard follow>
      <group ref={group}>
        {/* The font comes from the internet. Without it only this name is missing, not the whole map. */}
        <Suspense fallback={null}>
          <Text
            fontSize={LABEL_BASE}
            color={color ?? labelColor}
            anchorX="left"
            anchorY="middle"
            outlineWidth={LABEL_BASE * 0.045}
            outlineColor="#000000"
            depthOffset={-2}
            raycast={() => undefined}
          >
            {text}
          </Text>
        </Suspense>
      </group>
    </Billboard>
  )
}

/**
 * System-view nameplate: icy name tight against the body, kind underneath.
 * The kind line fades as the camera comes in; the name stays.
 */
function OverviewChip({
  title,
  kind,
  live,
  radius = 0,
  compact = false,
  color,
}: {
  title: string
  kind?: string
  /** Live conditions. Unlike the kind line, this stays readable up close. */
  live?: string | null
  radius?: number
  compact?: boolean
  color?: string
}) {
  const anchor = useRef<THREE.Group>(null)
  const stackRef = useRef<HTMLDivElement>(null)
  const { camera, size: view } = useThree()
  const showLabels = useOverlayStore((s) => s.showLabels)

  useFrame(({controls}) => {
    if (!anchor.current) return
    const origin = anchor.current.parent
      ? anchor.current.parent.getWorldPosition(_labelWorld)
      : anchor.current.getWorldPosition(_labelWorld)
    const plate = stackRef.current?.parentElement
    if (plate) plate.style.visibility = inDetailRange(origin,camera,controls) ? 'visible' : 'hidden'
    const dist = Math.max(camera.position.distanceTo(origin), 1e-8)
    const fov = (('fov' in camera ? camera.fov : 50) as number) * (Math.PI / 180)
    const worldPerPx = (2 * dist * Math.tan(fov / 2)) / Math.max(view.height, 1)
    // Sit just off the limb, the way the starmap parks a label on the body.
    anchor.current.position.set(Math.max(radius, 0) + worldPerPx * (compact ? 4 : 6), 0, 0)
    if (stackRef.current) stackRef.current.style.opacity = String(nameplateFade)
  })

  if (!showLabels) return null
  return (
    <Billboard follow>
      <group ref={anchor}>
        <Html zIndexRange={[8, 0]} style={{ pointerEvents: 'none' }} center={false}>
          <div className={compact ? 'sys-plate sys-plate-compact' : 'sys-plate'}>
            <div className="sys-plate-name" style={color ? { color } : undefined}>{title}</div>
            <div ref={stackRef}>
              {kind && <div className="sys-plate-kind">{kind}</div>}
            </div>
            {live && <div className="sys-plate-kind">Live · {live}</div>}
          </div>
        </Html>
      </group>
    </Billboard>
  )
}

/** World-space unit vector from a body toward the star in the current view. */
function starDirection(body: MapPlace): THREE.Vector3 {
  const v = new THREE.Vector3(...toSceneRelative(sunPosition()))
  v.sub(new THREE.Vector3(...displayPos(body)))
  if (v.lengthSq() < 1e-12) v.set(1, 0.2, 0)
  return v.normalize()
}

/** Survey = even inspection light; Stellar = single directional sun with dark night sides. */
function LightingRig() {
  const lighting = useOverlayStore((s) => s.lighting)
  const originVersion = useSceneOriginVersion()
  const whiteStar = getRenderableBodies().some((b) => b.texture === 'white-star')
  const starlight = whiteStar ? '#f1f7ff' : null
  const starPos = useMemo(() => {
    void originVersion
    const star = getRenderableBodies().find((b) => b.kind === 'star')
    return star ? displayPos(star) : ([0, 0, 0] as Vec3)
  }, [originVersion])
  // Day and night on the map must match the local times, so light worlds from where the sunlight really comes from.
  const sunPos = useMemo(() => {
    void originVersion
    return toSceneRelative(sunPosition())
  }, [originVersion])

  if (lighting === 'survey') {
    return (
      <>
        <ambientLight intensity={0.5} />
        <hemisphereLight args={['#b8d4ff', '#1a1210', 0.55]} />
        <directionalLight position={[40, 30, 20]} intensity={0.8} color={starlight ?? '#fff2dd'} />
        {/* The map re-centres the scene on the focused place, so the light must follow the star. */}
        <pointLight position={starPos} color={starlight ?? '#ffc090'} intensity={28} distance={90} decay={2} />
      </>
    )
  }
  return (
    <>
      <ambientLight intensity={0.035} />
      <hemisphereLight args={['#6f8fb8', '#05070a', 0.05]} />
      <pointLight position={sunPos} color={starlight ?? '#ffe2c0'} intensity={3.2} distance={0} decay={0} />
    </>
  )
}

function StarCore({
  body,
  selected,
  onSelect,
  onFocus,
}: {
  body: MapPlace
  selected: boolean
  onSelect: () => void
  onFocus: () => void
}) {
  const glow = useRef<THREE.Mesh>(null)
  const white = body.texture === 'white-star'
  const tex = useBodyTexture(body.texture ?? 'star', body.id)
  const style = useOverlayStore((s) => s.renderStyle)
  const styleColor = useOverlayStore((s) => s.styleColor)
  useFrame(({ clock }) => {
    if (!glow.current) return
    glow.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 0.9) * 0.03)
  })
  const [hovered, setHovered] = useState(false)
  const [x, y, z] = displayPos(body)
  const r = displayRadius(body)

  return (
    <group position={[x, y, z]}>
      <BodySurface
        radius={r}
        map={tex}
        style={style}
        styleColor={styleColor}
        bodyColor={body.color}
        star
        starColor={white ? body.color : undefined}
        starGlow={white ? body.emissive : undefined}
      />
      <mesh
        onPointerOver={(e) => { e.stopPropagation(); setHovered(true) }}
        onPointerOut={() => setHovered(false)}
        onPointerDown={(e) => noteBodyPointerDown(e)}
        onClick={(e) => handleBodyPointer(e, body.id, onSelect, onFocus)}
        onContextMenu={contextMenuFor(body.id)}
        userData={{ pick: { id: body.id } satisfies Pick }}
      >
        <sphereGeometry args={[r, 16, 16]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {style === 'textured' && white && <StarHalo radius={r} />}
      {style === 'textured' && !white && (
        <mesh ref={glow} raycast={() => undefined}>
          <sphereGeometry args={[r * 1.35, 32, 32]} />
          <meshBasicMaterial color={body.emissive ?? '#ff8c1a'} transparent opacity={0.2} depthWrite={false} />
        </mesh>
      )}
      <OverviewChip title={body.name} kind="Star" radius={selected || hovered ? r * 1.7 : r} />
      {(selected || hovered) && <SelectionRing selected={selected} radius={r * 1.25} minPx={14} />}
    </group>
  )
}

// Moon names belong to the planet view. Keep the system overview uncluttered
// and use the same zoom boundary as the planet-first double-click rule.
function moonFamilyVisible(
  parentId: string | undefined, orbitDistance: number,
  cameraDistance: number, familyLimit: number,
) {
  if (!parentId) return false
  return orbitDistance > 0 && orbitDistance <= familyLimit &&
    cameraDistance <= familyLimit * 1.5
}

function PlanetBody({
  body,
  selected,
  onSelect,
  onFocus,
}: {
  body: MapPlace
  selected: boolean
  onSelect: () => void
  onFocus: () => void
}) {
  const mesh = useRef<THREE.Group>(null)
  const texKind = body.texture ?? 'rocky'
  const style = useOverlayStore((s) => s.renderStyle)
  const styleColor = useOverlayStore((s) => s.styleColor)
  const lighting = useOverlayStore((s) => s.lighting)
  const nightScan = useOverlayStore((s) => s.nightScan)
  const showAtmosphere = useOverlayStore((s) => s.showAtmosphere)
  const showClouds = useOverlayStore((s) => s.showClouds)
  const showRelief = useOverlayStore((s) => s.showRelief)
  const live = useLiveConditions(body.id)
  const heat = useOreHeat(body.id)
  const mine = useMyFinds(body.id)
  const finds = useOreSpots(body.id)
  const fog = useFogMap(body)
  const nameColor = heat === undefined ? undefined : heat?.color ?? '#8a949d'
  const name = heat ? `${body.name}  ·  ${shareLabel(heat)}` : body.name
  const liveName = live ? `${name}  ·  LIVE ${live}` : name
  const lightDir = useMemo(() => starDirection(body), [body])
  const { atmosphere, haze, glow } = body
  const air = useMemo(() => (atmosphere && style === 'textured' && showAtmosphere ? { color: atmosphere, haze, glow } : undefined), [atmosphere, haze, glow, style, showAtmosphere])

  const [hovered, setHovered] = useState(false)
  const [familyLabel, setFamilyLabel] = useState(false)
  const familyLimit = useMemo(() => body.kind === 'moon' && body.parentId
    ? planetDiveDistance(body.parentId) : 0, [body])

  const [x, y, z] = displayPos(body)
  const r = displayRadius(body)
  const pickMesh = useRef<THREE.Mesh>(null)
  const hiResTextures = useOverlayStore((s) => s.hiResTextures)
  const [detail, setDetail] = useState<'standard' | '8k'>('standard')
  const tex = useBodyTexture(texKind, body.id, detail)
  // The pick volume grows to ~16px on screen each frame (a fixed 0.75 Gm sphere
  // is hundreds of times a real planet once you fly in).
  // Clicks on an asteroid count on its core only, or it would cover the places on it.
  const solid = body.shape === 'asteroid' ? 0.32 : 1

  useFrame((state) => {
    const center = pickMesh.current
      ? pickMesh.current.getWorldPosition(_labelWorld)
      : _labelWorld.set(x, y, z)
    const dist = Math.max(state.camera.position.distanceTo(center), 1e-8)
    if (body.kind === 'moon') {
      const visible = moonFamilyVisible(body.parentId, overview.distance, dist, familyLimit)
      if (visible !== familyLabel) setFamilyLabel(visible)
    }
    if (pickMesh.current) {
      const fov = (('fov' in state.camera ? state.camera.fov : 50) as number) * (Math.PI / 180)
      const worldPerPx = (2 * dist * Math.tan(fov / 2)) / Math.max(state.size.height, 1)
      // Far away the disc is a few pixels, so the pick volume grows. Up close it must
      // stay inside the surface pins or every POI click hits the planet instead.
      const screenPick = worldPerPx * 16
      const close = dist < r * 40
      const pr = close ? r * solid * 1.002 : Math.max(r * 1.15, screenPick)
      pickMesh.current.scale.setScalar(pr / Math.max(r, 1e-9))
    }
    // Optional 8K only while inspecting a body. Overview keeps the small map.
    const nextDetail = hiResTextures && dist < Math.max(r, 1e-8) * 8 ? '8k' : 'standard'
    if (nextDetail !== detail) setDetail(nextDetail)
    if (!mesh.current) return
    // True day length (rotationSpeedHours), same yaw surface pins use.
    mesh.current.rotation.y = bodySpinRad(body)
  })

  return (
    <group position={[x, y, z]}>
      <group ref={mesh}>
        {body.shape === 'asteroid' ? (
          <AsteroidBody body={body} radius={Math.max(r, 0.00005)} style={style} styleColor={styleColor} bright={false} />
        ) : (
          <BodySurface
            radius={Math.max(r, 0.00005)}
            map={tex}
            style={style}
            styleColor={styleColor}
            bodyColor={body.color}
            kind={texKind}
            relief={showRelief}
            bodyId={body.id}
            air={air}
            sun={lightDir}
            fog={fog}
          />
        )}
        {heat?.zones && (
          <OreTint bodyId={body.id} radius={Math.max(r, 0.00005)} color={heat.color} fog={fog} />
        )}
        {fog && style !== 'textured' && <FogShell map={fog} radius={Math.max(r, 0.00005)} />}
        {fog && <Waiting bodyId={body.id} radius={Math.max(r, 0.00005)} />}
        {finds.length > 0 && body.shape !== 'asteroid' && <FoundOre finds={finds} radius={Math.max(r, 0.00005)} dots />}
        {body.shape !== 'asteroid' && <DangerGround bodyId={body.id} bodyKm={body.radiusKm ?? 1000} radius={Math.max(r, 0.00005)} dots />}
        {body.shape !== 'asteroid' && <OperationGround bodyId={body.id} bodyKm={body.radiusKm ?? 1000} radius={Math.max(r, 0.00005)} />}
        {body.shape !== 'asteroid' && <ExpeditionGround bodyId={body.id} bodyKm={body.radiusKm ?? 1000} radius={Math.max(r, 0.00005)} />}
        {/* Clouds would only float over the dark. */}
        {showClouds && !fog && !heat?.zones && !finds.length && style === 'textured' && hasClouds(body.id) && (
          <CloudShell bodyId={body.id} radius={Math.max(r, 0.00005)} starDirection={lightDir} />
        )}
      </group>
      {heat && !heat.zones && mine.length < ENOUGH && body.shape !== 'asteroid' && <OreRing radius={Math.max(r, 0.00005)} color={heat.color} />}
      {air && (
        <Sky radius={Math.max(r, 0.00005)} air={air} star={lightDir} even={lighting === 'survey'} />
      )}
      {lighting === 'stellar' && nightScan && style === 'textured' && body.shape !== 'asteroid' && (
        <NightScanShell radius={Math.max(r, 0.00005)} lightDir={lightDir} />
      )}
      {/* Visible to raycaster (opacity 0); visible={false} meshes are not pickable in three.js */}
      <mesh
        ref={pickMesh}
        onPointerOver={e => { e.stopPropagation(); setHovered(true) }}
        onPointerOut={() => setHovered(false)}
        raycast={(raycaster, intersects) => {
          const mesh = pickMesh.current
          if (!mesh) return
          const before = intersects.length
          if (body.shape === 'asteroid') {
            // Clicks land on the drawn rock. Far out it is tiny, so the round target still helps.
            const rock = asteroidHit(body.id, mesh.getWorldPosition(new THREE.Vector3()), r, raycaster)
            if (rock) intersects.push({ ...rock, object: mesh })
            else THREE.Mesh.prototype.raycast.call(mesh, raycaster, intersects)
          } else THREE.Mesh.prototype.raycast.call(mesh, raycaster, intersects)
          if (intersects.length === before) return
          const hitDist = intersects[intersects.length - 1]?.distance ?? Infinity
          if (rayPrefersPoi(raycaster, hitDist)) intersects.length = before
        }}
        onPointerDown={(e) => noteBodyPointerDown(e)}
        onClick={(e) => handleBodyPointer(e, body.id, onSelect, onFocus)}
        onContextMenu={contextMenuFor(body.id, body)}
        userData={{ pick: { id: body.id, ground: body } satisfies Pick }}
      >
        <sphereGeometry args={[Math.max(r, 1e-9), 12, 12]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {(selected || hovered) && (
        <SelectionRing selected={selected} radius={body.shape === 'asteroid' ? r * 0.7 : r} minPx={14} />
      )}
      {body.kind === 'planet' && (
        <OverviewChip title={name} color={nameColor} kind={body.shape === 'asteroid' ? 'Asteroid' : 'Planet'} live={live} radius={selected || hovered ? r * 1.35 : r} />
      )}
      {body.kind === 'moon' && (familyLabel || showLocationName(selected, hovered)) && (
        <BodyLabel
          text={liveName}
          color={nameColor}
          radius={r}
          weight={0.95}
          interactive={showLocationName(selected, hovered)}
        />
      )}
    </group>
  )
}

function AxisCross() {
  const originVersion = useSceneOriginVersion()
  // A short cross at the star. A fixed multi-Gm line through the
  // floating origin runs through whatever planet you just flew to.
  const star = getRenderableBodies().find((b) => b.kind === 'star')
  const [sx, sy, sz] = star ? displayPos(star) : ([0, 0, 0] as Vec3)
  void originVersion
  const len = star ? Math.max(displayRadius(star) * 2.2, 0.05) : 0.4
  return (
    <Line
      points={[new THREE.Vector3(sx, sy - len, sz), new THREE.Vector3(sx, sy + len, sz)]}
      color="#9eb8d0"
      transparent
      opacity={0.22}
      lineWidth={1}
    />
  )
}

function JumpGateMarker({
  place,
  selected,
  onSelect,
  onFocus,
}: {
  place: MapPlace
  selected: boolean
  onSelect: () => void
  onFocus: () => void
}) {
  const originVersion = useSceneOriginVersion()
  const position = useMemo(() => displayPos(place), [place, originVersion])
  const group = useRef<THREE.Group>(null)
  const [hovered, setHovered] = useState(false)
  const edge = useRef(0.85)
  const { camera, size: view } = useThree()

  useFrame(({controls}) => {
    if (!group.current) return
    group.current.getWorldPosition(_poiWorld)
    group.current.visible = selected || inDetailRange(_poiWorld,camera,controls)
    if (!group.current.visible && hovered) setHovered(false)
    const dist = Math.max(camera.position.distanceTo(_poiWorld), 0.0005)
    const fov = (('fov' in camera ? camera.fov : 50) as number) * (Math.PI / 180)
    const worldPerPx = (2 * dist * Math.tan(fov / 2)) / Math.max(view.height, 1)
    const px = selected ? PIN_PX_ACTIVE : PIN_PX
    const s = (worldPerPx * px) / SYMBOL_SPAN
    group.current.scale.setScalar(s)
    edge.current = worldPerPx * px * RING_SPAN
  })

  return (
    <group position={position}>
      <group ref={group}>
        <Billboard follow>
          <PinSymbol type="jump" frame="orbit" />
        </Billboard>
        <mesh raycast={visiblePinRaycast}
          onPointerOver={e => { e.stopPropagation(); setHovered(true) }}
          onPointerOut={() => setHovered(false)}
          onPointerDown={(e) => noteBodyPointerDown(e)}
          onClick={(e) => handleBodyPointer(e, place.id, onSelect, onFocus)}
          onContextMenu={contextMenuFor(place.id)}
          userData={{ pick: { id: place.id } satisfies Pick }}
        >
          <sphereGeometry args={[1.4, 8, 8]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>
      {(selected || hovered) && <SelectionRing selected={selected} minPx={PIN_PX_ACTIVE * RING_SPAN} />}
      {showLocationName(selected,hovered) && <BodyLabel interactive text={place.name} radiusRef={edge} weight={0.95} />}
    </group>
  )
}

const _poiWorld = new THREE.Vector3()
const _poiNormal = new THREE.Vector3()
const _poiToCam = new THREE.Vector3()
/** On-screen symbol height. Stays put while the map zooms. */
const PIN_PX = 18
const PIN_PX_ACTIVE = 23
/** Smallest a station symbol gets when its planet is a speck. */
const PIN_PX_MIN = 12
/** Selection ring radius as a multiple of symbol height. */
const RING_SPAN = 0.78
/** Size of the symbol plane in its own units. */
const SYMBOL_SPAN = 1.44

/** Flat symbol for one kind of place. The caller turns it to the camera and sizes it. */
function PinSymbol({ type, frame }: { type: PoiIconType; frame: SymbolFrame }) {
  return (
    <mesh raycast={() => undefined} renderOrder={2}>
      <planeGeometry args={[SYMBOL_SPAN, SYMBOL_SPAN]} />
      <meshBasicMaterial
        map={getSymbolTexture(type, frame)}
        transparent
        side={THREE.DoubleSide}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  )
}

/** Bookmark ring + flag drawn in the icon's unit plane. */
function BookmarkHalo({ color }: { color: string }) {
  return (
    <group raycast={() => undefined}>
      <mesh raycast={() => undefined} renderOrder={3}>
        <ringGeometry args={[0.6, 0.7, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0.42, 0.48, 0]} raycast={() => undefined} renderOrder={3}>
        <circleGeometry args={[0.13, 12]} />
        <meshBasicMaterial color={color} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

function visiblePinRaycast(this: THREE.Mesh, ray: THREE.Raycaster, hits: THREE.Intersection[]) {
  if (this.parent?.visible) THREE.Mesh.prototype.raycast.call(this,ray,hits)
}

function SurfaceMarker({
  place,
  selected,
  onSelect,
  onFocus,
  bookmarkColor,
}: {
  place: MapPlace
  selected: boolean
  onSelect: () => void
  onFocus: () => void
  bookmarkColor?: string
}) {
  const group = useRef<THREE.Group>(null)
  const iconRef = useRef<THREE.Group>(null)
  const iconSlide = useRef<THREE.Group>(null)
  const pickRef = useRef<THREE.Mesh>(null)
  const labelRef = useRef<HTMLDivElement>(null)
  const [facing, setFacing] = useState(true)
  const [hovered, setHovered] = useState(false)
  const originVersion = useSceneOriginVersion()
  const pos = useMemo(() => displayPoiPos(place), [place, originVersion])
  const { camera, size: view } = useThree()
  const orbital = useMemo(() => {
    const container = place.containerId ? getBody(place.containerId) : undefined
    if (!container) return true
    if (container.kind !== 'planet' && container.kind !== 'moon') return true
    return isOrbitalAroundContainer(place, container)
  }, [place])
  const hologramShown = useRef(0)
  const vertical = useRef(new THREE.Vector3(0, 1, 0))
  const focused = useNavStore((s) => s.focusRequest?.id === place.id)
  const picked = selected || focused
  const hologram = useMemo(() => {
    const kind = hologramFor(place)
    const host = place.containerId ? getBody(place.containerId) : undefined
    // Levski is built into its rock: always there up close, and always to the rock's scale.
    if (kind === 'levski' && host) {
      const r = displayRadius(host)
      return { id: kind, viewDistance: r * 1.6, radius: r * LEVSKI_SCALE, fixed: true }
    }
    // Other ground sites crowd together, so only the picked one stands up.
    const id = orbital || picked ? kind : null
    if (!id) return null
    const atPoint = host?.kind === 'jumppoint' || host?.kind === 'lagrange'
    // A station at a gateway or Lagrange point is drawn beside it, so it stays small.
    if (atPoint) return { id, viewDistance: 0.2, radius: 0.018 }
    const viewDistance = trueScaleViewDistance(place)
    return { id, viewDistance, radius: viewDistance * (orbital ? 0.32 : 0.26) }
  }, [place, orbital, picked])
  useFrame(({controls}) => {
    if (!group.current) return
    // Surface sites and orbital markers track the body's true spin; stations stay on their fixed offset.
    if (!orbital || place.kind === 'orbital-marker') {
      const p = displayPoiPos(place)
      group.current.position.set(p[0], p[1], p[2])
      const container = !orbital && place.containerId ? getBody(place.containerId) : undefined
      if (container) {
        const [cx, cy, cz] = displayPos(container)
        _poiNormal.set(p[0] - cx, p[1] - cy, p[2] - cz)
        if (_poiNormal.lengthSq() > 1e-12) _poiNormal.normalize()
        vertical.current.copy(_poiNormal)
      }
    }
    group.current.getWorldPosition(_poiWorld)
    const nearby =
      selected ||
      hologram?.fixed ||
      inDetailRange(_poiWorld, camera, controls)
    group.current.visible = nearby && facing
    if (!nearby) {
      poiPickRegistry.delete(place.id)
      if (hovered) { setHovered(false) }
      return
    }
    const dist = Math.max(camera.position.distanceTo(_poiWorld), 1e-8)
    const fov = (('fov' in camera ? camera.fov : 50) as number) * (Math.PI / 180)
    const worldPerPx = (2 * dist * Math.tan(fov / 2)) / Math.max(view.height, 1)

    // Same pixel size at every zoom. Only the system overview shrinks a pin when its planet is a speck.
    const siteFocus = false
    const active = selected || hovered || siteFocus
    let px = active ? PIN_PX_ACTIVE : PIN_PX
    if (!active && !place.containerId && place.kind !== 'lagrange') px = PIN_PX_MIN
      const host = place.containerId ? getBody(place.containerId) : undefined
      const hostR =
        host && (host.kind === 'planet' || host.kind === 'moon') ? displayRadius(host) : 0
      if (hostR > 0) {
        const bodyPx = (hostR * 2) / worldPerPx
        px = Math.min(px, Math.max(PIN_PX_MIN, bodyPx * 0.2))
      }
    const iconWorld = (worldPerPx * px) / SYMBOL_SPAN
    if (labelRef.current) {
      const s = labelRef.current.style
      const fontPx = Math.max(11, Math.round(px * 0.62))
      s.fontSize = `${fontPx}px`
      // Clear the projection as well as the symbol.
      const clear = hologram ? (hologramShown.current * hologram.radius * 0.85) / worldPerPx : 0
      const nudge = Math.round(Math.max(px * RING_SPAN, clear) + 4)
      s.transform = `translate(${nudge}px, calc(-50% - ${Math.round(px * 0.28)}px))`
    }

    if (iconRef.current) {
      iconRef.current.scale.set(iconWorld, iconWorld, iconWorld)
      // Slide the flat symbol toward the camera so the curve of the ground can't cut into it.
      // It moves along the line of sight, so it stays over the same spot on screen.
      _poiToCam.copy(camera.position).sub(_poiWorld).normalize()
      iconSlide.current?.position.copy(_poiToCam).multiplyScalar(orbital ? 0 : Math.min(iconWorld * 1.6, dist * 0.2))
      // Up close the projection stands in for the symbol.
      iconRef.current.visible = hologramShown.current < 0.5
    }
    const symbolPick = iconWorld * 0.72 * 1.35
    // A model is a bigger target than the symbol it replaces.
    const pickRadius =
      hologram && hologramShown.current > 0.5 ? Math.max(symbolPick, hologram.radius * 0.45) : symbolPick
    if (pickRef.current) pickRef.current.scale.setScalar(Math.max(pickRadius, 1e-8))
    registerPoiPick(place.id, _poiWorld, pickRadius)

    // Orbital stations always face. Surface pins hide on the far side so they
    // stay anchored to the visible hemisphere.
    if (orbital || hologram?.fixed) {
      if (!facing) setFacing(true)
      return
    }
    _poiToCam.copy(camera.position).sub(_poiWorld).normalize()
    const next = _poiNormal.dot(_poiToCam) > 0.03
    if (next !== facing) setFacing(next)
    if (!next && hovered) { setHovered(false) }
  })

  useEffect(() => {
    if (!hovered) return
    document.body.style.cursor = 'pointer'
    return () => { document.body.style.cursor = 'default' }
  }, [hovered])

  useEffect(() => {
    const id = place.id
    return () => {
      poiPickRegistry.delete(id)
    }
  }, [place.id])

  const siteFocus = false
  const showName = showLocationName(selected, hovered)

  return (
    <group ref={group} position={pos} visible={true}>
      <mesh
        raycast={visiblePinRaycast}
        ref={pickRef}
        onPointerDown={(e) => noteBodyPointerDown(e)}
        onClick={(e) => handleBodyPointer(e, place.id, onSelect, onFocus)}
        onContextMenu={contextMenuFor(
          place.id,
          !orbital && place.containerId ? getBody(place.containerId) : undefined,
        )}
        userData={{ pick: { id: place.id } satisfies Pick }}
        onPointerOver={(e) => {
          e.stopPropagation()
          setHovered(true)
        }}
        onPointerOut={() => {
          setHovered(false)
        }}
      >
        <sphereGeometry args={[1, 10, 10]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {hologram && (
        <StationHologram
          id={hologram.id}
          viewDistance={hologram.viewDistance}
          radius={hologram.radius}
          shown={hologramShown}
          highlight={selected ? 1 : hovered || siteFocus ? 0.6 : 0}
          up={orbital ? undefined : vertical}
        />
      )}

      <group ref={iconSlide}>
      <Billboard follow>
        <group ref={iconRef}>
          {/* Surface pins hide on the far side themselves; skipping depth keeps camera-facing
              models from being half-buried in the sphere at grazing angles. */}
          <PinSymbol
            type={classifyPoi(place)}
            frame={orbital ? 'orbit' : 'ground'}
          />
          {bookmarkColor && <BookmarkHalo color={bookmarkColor} />}
        </group>
      </Billboard>
      </group>

      {facing && (selected || hovered || siteFocus) && (
        <SelectionRing selected={selected} minPx={PIN_PX_ACTIVE * RING_SPAN} hiddenBy={hologramShown} />
      )}

      {facing && showName && (
        <Html
          center={false}
          sprite
          zIndexRange={selected ? [14, 12] : [11, 10]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            ref={labelRef}
            style={{
            transform: 'translate(9px, calc(-50% - 3px))',
            fontFamily: 'Rajdhani, Segoe UI, sans-serif',
            fontSize: '11px',
            fontWeight: 600,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: selected ? '#ffffff' : '#d3ebff',
            textShadow: '0 0 2px #000, 0 1px 2px #000, 0 0 6px rgba(0,0,0,0.9)',
            whiteSpace: 'nowrap',
            maxWidth: '220px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            background: 'rgba(2, 12, 24, 0.9)',
            padding: '3px 6px',
            zIndex: 1,
            }}
          >
            {place.name}
          </div>
        </Html>
      )}
    </group>
  )
}

function OrbitRing({
  body,
  parent,
}: {
  body: MapPlace
  parent: MapPlace
}) {
  const originVersion = useSceneOriginVersion()
  const points = useMemo(() => {
    void originVersion
    const center = displayPos(parent)
    const pos = displayPos(body)
    const radius = Math.hypot(pos[0] - center[0], pos[1] - center[1], pos[2] - center[2])
    if (radius < displayRadius(parent) * 1.02) return null
    return orbitThrough(center, pos, 192)
  }, [body, parent, originVersion])
  if (!points) return null
  return (
    <Line
      points={points}
      color={body.kind === 'moon' ? '#4f7898' : '#5a8ab0'}
      transparent
      opacity={body.kind === 'moon' ? 0.42 : 0.5}
      lineWidth={body.kind === 'moon' ? 0.9 : 1.25}
      dashed={false}
      dashSize={0}
      gapSize={0}
    />
  )
}

/**
 * Orbit ring for a POI around *its own container* (never the focused planet by default).
 * Fixes Grim HEX / moon comms drawing Crusader-centered rings.
 */
function SiteOrbitRing({
  place,
  color = '#7ad7c7',
}: {
  place: MapPlace
  color?: string
}) {
  const originVersion = useSceneOriginVersion()
  const points = useMemo(() => {
    void originVersion
    const container = place.containerId ? getBody(place.containerId) : undefined
    if (!container || !isOrbitalAroundContainer(place, container)) return null

    const center = displayPos(container)
    const pos = displayPoiPos(place)
    const radius = Math.hypot(pos[0] - center[0], pos[1] - center[1], pos[2] - center[2])
    if (radius < displayRadius(container) * 1.04) return null
    return { pts: orbitThrough(center, pos, 192), radius }
  }, [place, originVersion])

  if (!points?.pts) return null
  const dash = Math.max(points.radius * 0.04, 1e-6)
  return (
    <Line
      points={points.pts}
      color={color}
      transparent
      opacity={0.78}
      lineWidth={1.6}
      dashed
      dashSize={dash}
      gapSize={dash * 0.6}
    />
  )
}

type RingSystem = {
  bodyId: string
  /** Inner / outer edge in body radii. */
  inner: number
  outer: number
  /** Dense sub-bands (body radii, gaussian width) — the rest is sparse scatter. */
  bands: { r: number; w: number; weight: number }[]
  colors: [string, string]
}

/** Equatorial ring systems (body-local Z = 0 plane). Data: Grim HEX / belt POIs in Yela's frame. */
const RING_SYSTEMS: RingSystem[] = [
  {
    bodyId: 'yela',
    inner: YELA_BELT_INNER,
    outer: YELA_BELT_OUTER,
    bands: [
      { r: 1.8, w: 0.05, weight: 1 },
      { r: 2.02, w: 0.07, weight: 1.4 },
      { r: 2.26, w: 0.06, weight: 0.9 },
    ],
    colors: ['#7f7466', '#d9d2c6'],
  },
]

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

let ringDotTexture: THREE.Texture | null = null
function getRingDotTexture() {
  if (ringDotTexture) return ringDotTexture
  const c = document.createElement('canvas')
  c.width = c.height = 32
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.45, 'rgba(255,255,255,0.75)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 32, 32)
  ringDotTexture = new THREE.CanvasTexture(c)
  return ringDotTexture
}

/** Radial dust texture: u = 0 at inner edge → 1 at outer edge. */
function ringDustTexture(ring: RingSystem) {
  const w = 512
  const c = document.createElement('canvas')
  c.width = w
  c.height = 4
  const g = c.getContext('2d')!
  const rand = seededRandom(ring.bodyId.length * 977)
  for (let x = 0; x < w; x++) {
    const r = ring.inner + (x / (w - 1)) * (ring.outer - ring.inner)
    let a = 0.12
    for (const b of ring.bands) a += b.weight * 0.35 * Math.exp(-((r - b.r) ** 2) / (2 * b.w * b.w))
    const edge = Math.min(x / (w * 0.06), (w - 1 - x) / (w * 0.06), 1)
    a *= edge * (0.82 + rand() * 0.36)
    g.fillStyle = `rgba(255,255,255,${Math.min(a, 0.9).toFixed(3)})`
    g.fillRect(x, 0, 1, 4)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Planetary ring: instanced asteroid particles (density bands + thickness scatter) over a
 * faint radial dust disc, both in the body's equatorial plane.
 */
function PlanetRingSystem({ ring }: { ring: RingSystem; }) {
  const body = getBody(ring.bodyId)
  const style = useOverlayStore((s) => s.renderStyle)
  const styleColor = useOverlayStore((s) => s.styleColor)
  const belt = useRef<THREE.Group>(null)
  const dots = useRef<THREE.PointsMaterial>(null)
  const rocks = useRef<THREE.InstancedMesh>(null)

  const center = body ? displayPos(body) : null
  const R = body ? displayRadius(body) : 0

  const particles = useMemo(() => {
    if (R <= 0) return null
    const rand = seededRandom(ring.bodyId.charCodeAt(0) * 7919)
    const count = 9000
    const pos = new Float32Array(count * 3)
    const col = new Float32Array(count * 3)
    const c0 = new THREE.Color(ring.colors[0])
    const c1 = new THREE.Color(ring.colors[1])
    const tmp = new THREE.Color()
    const totalW = ring.bands.reduce((s, b) => s + b.weight, 0) + 0.6
    for (let i = 0; i < count; i++) {
      // Mixture: sparse uniform scatter + gaussian bands (Box–Muller).
      let pick = rand() * totalW
      let r = ring.inner + rand() * (ring.outer - ring.inner)
      for (const b of ring.bands) {
        if (pick < b.weight) {
          const g = Math.sqrt(-2 * Math.log(Math.max(rand(), 1e-6))) * Math.cos(2 * Math.PI * rand())
          r = b.r + g * b.w
          break
        }
        pick -= b.weight
      }
      r = THREE.MathUtils.clamp(r, ring.inner, ring.outer)
      const a = rand() * Math.PI * 2
      const g2 = Math.sqrt(-2 * Math.log(Math.max(rand(), 1e-6))) * Math.cos(2 * Math.PI * rand())
      pos[i * 3] = Math.cos(a) * r * R
      pos[i * 3 + 1] = g2 * R * 0.012
      pos[i * 3 + 2] = Math.sin(a) * r * R
      tmp.copy(c0).lerp(c1, rand() ** 1.6)
      col[i * 3] = tmp.r
      col[i * 3 + 1] = tmp.g
      col[i * 3 + 2] = tmp.b
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    return geo
  }, [R, ring])

  const dust = useMemo(() => {
    if (R <= 0) return null
    const geo = new THREE.RingGeometry(ring.inner * R, ring.outer * R, 192, 1)
    const p = geo.attributes.position
    const uv = geo.attributes.uv
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getY(i)) / R
      uv.setXY(i, (r - ring.inner) / (ring.outer - ring.inner), 0.5)
    }
    return { geo, tex: ringDustTexture(ring) }
  }, [R, ring])

  useEffect(() => () => particles?.dispose(), [particles])
  useEffect(
    () => () => {
      dust?.geo.dispose()
      dust?.tex.dispose()
    },
    [dust],
  )

  // Reuse the seeded distribution for solid rocks. Fixed offsets prevent the belt
  // from sweeping past stationary orbital locations when the map sits idle.
  const rockCount = 1800
  useLayoutEffect(() => {
    const mesh = rocks.current
    if (!mesh || !particles) return
    const random = seededRandom(2942)
    const rock = new THREE.Object3D()
    const positions = particles.getAttribute('position')
    const color = new THREE.Color()
    for (let i = 0; i < rockCount; i++) {
      rock.position.fromBufferAttribute(positions, i)
      rock.rotation.set(random()*6, random()*6, random()*6)
      const size = R * (0.0006 + 0.004 * random() ** 3)
      rock.scale.set(size, size * (0.45 + random()*0.45), size * (0.7 + random()*0.6))
      rock.updateMatrix()
      mesh.setMatrixAt(i,rock.matrix)
      mesh.setColorAt(i,color.setScalar(0.27 + random()*0.65))
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [particles, R])

  useFrame(({ camera, size }) => {
    if (!belt.current || !dots.current) return
    const px = R / Math.max(worldPerPixel(camera,size.height,belt.current.position),1e-15)
    belt.current.visible = px > 3
    if (rocks.current) rocks.current.visible = px > 85
    dots.current.size = THREE.MathUtils.clamp(px * 0.013, 1, 4)
    dots.current.opacity = THREE.MathUtils.smoothstep(px,3,60) * 0.85
  })

  if (!center || !particles || !dust) return null
  const tinted = style !== 'textured'
  return (
    <group ref={belt} position={center}>
      <mesh geometry={dust.geo} rotation={[-Math.PI / 2, 0, 0]} raycast={() => undefined}>
        <meshBasicMaterial
          map={dust.tex}
          color={tinted ? styleColor : '#b9ad9c'}
          transparent
          opacity={tinted ? 0.18 : 0.42}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      <instancedMesh ref={rocks} args={[undefined,undefined,rockCount]} raycast={() => undefined}>
        <icosahedronGeometry args={[1,0]} />
        <meshStandardMaterial color={tinted ? styleColor : '#b6ada0'} roughness={1} flatShading />
      </instancedMesh>
      <group>
        <points geometry={particles} raycast={() => undefined}>
          <pointsMaterial
            map={getRingDotTexture()}
            vertexColors={!tinted}
            color={tinted ? styleColor : '#ffffff'}
            ref={dots}
            sizeAttenuation={false}
            transparent
            opacity={0.9}
            alphaTest={0.05}
            depthWrite={false}
          />
        </points>
      </group>
    </group>
  )
}

/** Live (dead-reckoned) player position in display space; null without a fix. */
function livePlayerDisplay(now: number): { pos: Vec3; ahead: Vec3 | null } | null {
  const { track } = useNavStore.getState()
  const last = track[track.length - 1]
  if (!last) return null
  const motion = estimateMotion(track)
  const global = extrapolate(last, motion, now)
  const pos = projectWorldPoint(global, now)
  // The game's own heading also holds while hovering or parked, when there is no movement to go by.
  const heading = useTelemetry.getState().frame?.flight?.heading
  const world = heading == null ? null : containerForPoint(global)
  const facing = world && heading != null ? pointAhead(global, world, heading, now) : null
  if (facing) return { pos, ahead: projectWorldPoint(facing, now) }
  if (!motion || motion.speedMps < 1) return { pos, ahead: null }
  // Project a point a few seconds ahead to get the on-screen heading.
  const later = now + 30_000
  const ahead = projectWorldPoint(extrapolate(last, motion, later, 1e9), later)
  return { pos, ahead }
}

const _hdgDir = new THREE.Vector3()
const _hdgUp = new THREE.Vector3(0, 1, 0)
const _hdgZ = new THREE.Vector3(0, 0, 1)
const _hdgTurn = new THREE.Quaternion()
const _hdgParent = new THREE.Quaternion()
const _markerWorld = new THREE.Vector3()

let dotImage: THREE.CanvasTexture | null = null
function dotTexture() {
  if (dotImage) return dotImage
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const g = canvas.getContext('2d')!
  g.beginPath()
  g.arc(32, 32, 26, 0, Math.PI * 2)
  g.fillStyle = '#fff'
  g.fill()
  dotImage = new THREE.CanvasTexture(canvas)
  return dotImage
}

/** Points between two distant trail points on a world, so the line follows the ground instead of cutting through it. */
function overGround(a: TrackPoint, b: TrackPoint) {
  const body = a.localKm && b.localKm && a.containerId === b.containerId ? getBody(b.containerId ?? '') : undefined
  if (!body) return []
  const from = new THREE.Vector3(...a.localKm!)
  const to = new THREE.Vector3(...b.localKm!)
  const [low, high] = [from.length(), to.length()]
  const steps = Math.min(Math.ceil(from.angleTo(to) / 0.01), 320)
  const turn = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize())
  return Array.from({ length: Math.max(steps - 1, 0) }, (_, i) => {
    const k = (i + 1) / steps
    const p = from.clone().applyQuaternion(new THREE.Quaternion().slerp(turn, k)).setLength(low + (high - low) * k)
    return new THREE.Vector3(...projectLocalKm([p.x, p.y, p.z], body, b.at))
  })
}

/** Where the player has been, with a dot for every /showlocation. */
function PlayerTrail() {
  const line = useTrail((s) => s.line)
  const fixes = useTrail((s) => s.fixes)
  const showTrail = useOverlayStore((s) => s.showTrail)
  const showFixMarkers = useOverlayStore((s) => s.showFixMarkers)
  const color = useOverlayStore((s) => s.trailColor)
  // Positions are relative to the scene origin, so work them out again when it moves.
  const [origin, setOrigin] = useState(getSceneOriginVersion())
  useFrame(() => {
    if (getSceneOriginVersion() !== origin) setOrigin(getSceneOriginVersion())
  })
  const runs = useMemo(() => {
    const out: THREE.Vector3[][] = []
    const points = showTrail ? line : []
    for (const [i, p] of points.entries()) {
      if (p.start || !out.length) out.push([])
      else out.at(-1)!.push(...overGround(points[i - 1], p))
      out.at(-1)!.push(new THREE.Vector3(...projectWorldPoint(p.global, p.at)))
    }
    return out.filter((run) => run.length > 1)
  }, [line, showTrail, origin])
  const dots = useMemo(
    () => new Float32Array((showFixMarkers ? fixes : []).flatMap((p) => projectWorldPoint(p.global, p.at))),
    [fixes, showFixMarkers, origin],
  )
  return (
    <>
      {runs.map((run, i) => (
        <Line key={i} points={run} color={color} lineWidth={2} transparent opacity={0.85} raycast={() => undefined} />
      ))}
      {dots.length > 0 && (
        <points key={dots.length} raycast={() => undefined} frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[dots, 3]} />
          </bufferGeometry>
          <pointsMaterial color={color} map={dotTexture()} size={10} sizeAttenuation={false} transparent alphaTest={0.4} />
        </points>
      )}
    </>
  )
}

function PlayerMarker() {
  const estimate = useNavStore(s => s.player?.source === 'telemetry' ? s.player.label : null)
  const uncertainty = useRef<THREE.Mesh>(null)
  const markerColor = estimate === 'QUANTUM' ? '#bc9bff' : estimate === 'TRACKING' ? '#6cdaff' : estimate ? '#ffc370' : '#39ff9c'
  const track = useNavStore((s) => s.track)
  const group = useRef<THREE.Group>(null)
  const chevron = useRef<THREE.Mesh>(null)
  const ship = useRef<THREE.Mesh>(null)
  const dot = useRef<THREE.Mesh>(null)
  const icon = useMarkerIcon()
  const iconColor = useOverlayStore((s) => s.markerColor)
  const texture = useMemo(() => {
    if (!icon) return null
    const t = new THREE.CanvasTexture(drawIcon(icon, iconColor))
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [icon, iconColor])
  useEffect(() => () => texture?.dispose(), [texture])
  const pulse = useRef<THREE.Mesh>(null)
  const { camera, size: view } = useThree()

  useFrame(({ clock }) => {
    if (!group.current) return
    const live = livePlayerDisplay(Date.now())
    group.current.visible = Boolean(live)
    if (!live) return
    group.current.position.set(...live.pos)

    group.current.getWorldPosition(_markerWorld)
    const dist = Math.max(camera.position.distanceTo(_markerWorld), 1e-8)
    const fov = (('fov' in camera ? camera.fov : 50) as number) * (Math.PI / 180)
    const worldPerPx = (2 * dist * Math.tan(fov / 2)) / Math.max(view.height, 1)
    group.current.scale.setScalar(worldPerPx * 18)
    if (uncertainty.current) {
      const drift = useTelemetry.getState().drift
      const last = track.at(-1)
      uncertainty.current.visible = false
      if (drift && last?.estimated && worldPerPx > 0) {
        const [x,y,z] = last.global
        const a = projectWorldPoint([x,y,z],last.at)
        const b = projectWorldPoint([x+drift,y,z],last.at)
        const radius = Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])/(worldPerPx*18)
        uncertainty.current.visible = radius > 0.35
        uncertainty.current.scale.setScalar(radius)
      }
    }

    if (chevron.current) {
      if (live.ahead) {
        _hdgDir.set(live.ahead[0] - live.pos[0], live.ahead[1] - live.pos[1], live.ahead[2] - live.pos[2])
        if (_hdgDir.lengthSq() > 1e-12) {
          chevron.current.visible = true
          chevron.current.quaternion.setFromUnitVectors(_hdgUp, _hdgDir.normalize())
        }
      } else {
        chevron.current.visible = false
      }
    }
    if (ship.current) {
      // Flat to the screen, with the nose along the heading as it looks from here.
      ship.current.visible = Boolean(live.ahead)
      if (live.ahead) {
        group.current.getWorldQuaternion(_hdgParent)
        _hdgDir.set(live.ahead[0] - live.pos[0], live.ahead[1] - live.pos[1], live.ahead[2] - live.pos[2])
          .applyQuaternion(_hdgParent).applyQuaternion(_hdgTurn.copy(camera.quaternion).invert())
        _hdgTurn.setFromAxisAngle(_hdgZ, Math.atan2(-_hdgDir.x, _hdgDir.y))
        ship.current.quaternion.copy(_hdgParent.invert()).multiply(camera.quaternion).multiply(_hdgTurn)
      }
    }
    if (dot.current) dot.current.visible = !ship.current?.visible
    if (pulse.current) {
      const t = (clock.elapsedTime % 1.6) / 1.6
      pulse.current.scale.setScalar(1 + t * 1.6)
      ;(pulse.current.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - t)
    }
  })

  if (!track.length) return null

  return (
    <>
      <group ref={group}>
        <mesh ref={dot} raycast={() => undefined}>
          <sphereGeometry args={[0.32, 16, 16]} />
          <meshBasicMaterial color={markerColor} depthTest={false} transparent />
        </mesh>
        <mesh ref={uncertainty} raycast={() => undefined}>
          <sphereGeometry args={[1,24,16]} />
          <meshBasicMaterial color={markerColor} transparent opacity={0.14} depthWrite={false} />
        </mesh>
        <Billboard follow>
          <mesh ref={pulse} raycast={() => undefined}>
            <ringGeometry args={[0.55, 0.7, 40]} />
            <meshBasicMaterial color={markerColor} transparent opacity={0.6} depthTest={false} side={THREE.DoubleSide} />
          </mesh>
        </Billboard>
        {texture ? (
          <mesh ref={ship} raycast={() => undefined} renderOrder={2}>
            <planeGeometry args={[2.6, 2.6]} />
            <meshBasicMaterial key={texture.uuid} map={texture} depthTest={false} depthWrite={false} transparent toneMapped={false} />
          </mesh>
        ) : (
          <mesh ref={chevron} raycast={() => undefined}>
            <coneGeometry args={[0.32, 1.1, 3]} />
            <meshBasicMaterial color="#d9ffe9" depthTest={false} transparent opacity={0.95} />
          </mesh>
        )}
        <Html center={false} zIndexRange={[4, 1]} style={{ pointerEvents: 'none' }}>
          <div className={`player-tag ${icon ? 'wide' : ''}`} style={{ color: markerColor }}>{estimate || "YOU"}</div>
        </Html>
      </group>
    </>
  )
}

const _ringWorld = new THREE.Vector3()

function RouteLine() {
  const track = useNavStore((s) => s.track)
  const destination = useNavStore((s) => s.destination)
  const waypoints = useNavStore((s) => s.waypoints)
  const qtPlan = useNavStore((s) => s.qtPlan)
  const routeColor = useOverlayStore((s) => s.routeColor)
  const routeWidth = useOverlayStore((s) => s.routeWidth)
  const hasTrack = useNavStore((s) => s.track.length > 0)
  const targetRing = useRef<THREE.Group>(null)
  const activeRef = useRef<{ geometry: { setPositions: (p: number[]) => void } } | null>(null)
  const lastActiveUpdate = useRef(0)
  const reveal = useRef(1)
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  const [pinTick, setPinTick] = useState(0)
  const personalRoute = destination?.id.startsWith('pin:') || waypoints.some(w => w.id.startsWith('pin:'))
  useEffect(() => {
    if (!personalRoute) return
    const timer = window.setInterval(() => setPinTick(t => t + 1), 500)
    return () => window.clearInterval(timer)
  }, [personalRoute])
  const { camera, size: view } = useThree()

  const legs = useMemo(() => {
    if (!destination) return null
    const now = Date.now()
    const targets = remainingTargets(waypoints, destination, qtPlan)
    const pts = targets.map((t) =>
      t.place ? projectPlace(t.place) : projectWorldPoint(t.position, now),
    )
    const firstPlace = targets[0]?.place
    const firstBody =
      firstPlace?.kind === 'planet' || firstPlace?.kind === 'moon' || firstPlace?.kind === 'star'
    return { pts, firstBody, legId: targets[0]?.id }
    // track: re-anchor when a new fix lands (cheap, ~once per fix)
  }, [destination, waypoints, qtPlan, track, pinTick, getSceneOriginVersion()])

  // Restart only on a new leg, never on a telemetry tick or a moving pin.
  useLayoutEffect(() => {
    reveal.current = reduced.matches ? 1 : 0
    lastActiveUpdate.current = -Infinity
  }, [legs?.legId, hasTrack, reduced])

  useFrame(({ clock }, dt) => {
    if (!legs?.pts.length) return
    const first = legs.pts[0]
    if (targetRing.current) {
      const g = targetRing.current
      g.getWorldPosition(_ringWorld)
      const wpp = worldPerPixel(camera, view.height, _ringWorld)
      const r = wpp * 18
      g.scale.setScalar(reduced.matches ? r : r * (1 + 0.10 * Math.sin(clock.elapsedTime * 3)))
    }
    const now = Date.now()
    if (activeRef.current && (reveal.current < 1 || now - lastActiveUpdate.current > 120)) {
      lastActiveUpdate.current = now
      const live = livePlayerDisplay(now)
      if (live) {
        reveal.current = reduced.matches ? 1 : Math.min(1,reveal.current + dt/0.36)
        const amount = 1 - (1-reveal.current)**3
        const end = first.map((v,k) => live.pos[k]+(v-live.pos[k])*amount)
        activeRef.current.geometry.setPositions([...live.pos, ...end])
      }
    }
  })

  if (!legs || !legs.pts.length) return null
  const first = legs.pts[0]
  const startPos = hasTrack ? livePlayerDisplay(Date.now())?.pos : undefined
  const later = legs.pts.length > 1 ? legs.pts.map((p) => new THREE.Vector3(...p)) : null

  return (
    <>
      {startPos && (
        <Line
          ref={activeRef as never}
          points={[startPos, first]}
          color={routeColor}
          lineWidth={routeWidth}
          transparent
          opacity={0.95}
          depthTest={false}
        />
      )}
      {later && (
        <Line
          points={later}
          color={routeColor}
          lineWidth={Math.max(routeWidth * 0.6, 1)}
          transparent
          opacity={0.55}
          dashed
          dashSize={0.002}
          gapSize={0.0012}
          depthTest={false}
        />
      )}
      <Billboard position={first} follow visible={!legs.firstBody}>
        <group ref={targetRing}>
          <mesh raycast={() => undefined}>
            <ringGeometry args={[1, 1.18, 48]} />
            <meshBasicMaterial color={routeColor} transparent opacity={0.9} depthTest={false} side={THREE.DoubleSide} />
          </mesh>
        </group>
      </Billboard>
    </>
  )
}

const _followDelta = new THREE.Vector3()
const _followOffset = new THREE.Vector3()
const _followDesired = new THREE.Vector3()
const _followFlat = new THREE.Vector3()
const _followWp = new THREE.Vector3()
const _worldUp = new THREE.Vector3(0, 1, 0)

/**
 * Direction from a ground site to a camera that sees it in three-quarter view with its vertical
 * pointing up the screen. Asteroids keep north up, so there the view steepens far south.
 */
function groundViewDirection(vertical: THREE.Vector3, maxLean = 1) {
  const north = _worldUp.clone().addScaledVector(vertical, -vertical.dot(_worldUp))
  if (north.lengthSq() < 1e-6) north.set(0, 0, -1)
  north.normalize()
  const latitude = Math.asin(THREE.MathUtils.clamp(vertical.y, -1, 1))
  const lean = maxLean > 1 ? THREE.MathUtils.clamp(latitude + 1.35, 0.2, maxLean) : maxLean
  return vertical.clone().multiplyScalar(Math.cos(lean)).addScaledVector(north, -Math.sin(lean)).normalize()
}

/** Tells the loading splash the scene has actually rendered (after a couple of frames). */
function FirstFrameSignal() {
  const frames = useRef(0)
  const markFirstFrame = useLoadProgress((s) => s.markFirstFrame)
  useFrame(() => {
    if (frames.current > 2) return
    frames.current++
    if (frames.current === 2) markFirstFrame()
  })
  return null
}

/**
 * Opaque space fill when showBackground is on; true transparency when off.
 * R3F's <color attach="background"> does not reliably clear back to alpha 0 on unmount.
 */
function SceneBackdrop({ enabled }: { enabled: boolean; }) {
  const { gl, scene } = useThree()
  useEffect(() => {
    if (enabled) {
      scene.background = new THREE.Color('#03060c')
      gl.setClearColor('#03060c', 1)
    } else {
      scene.background = null
      gl.setClearColor('#000000', 0)
    }
    return () => {
      scene.background = null
      gl.setClearColor('#000000', 0)
    }
  }, [enabled, gl, scene])

  return null
}

// Pan both ends of the view vector together so tracking never turns the camera.
function trackOrbit(position: THREE.Vector3, target: THREE.Vector3, aim: THREE.Vector3, blend: number) {
  const delta = aim.sub(target).multiplyScalar(Math.min(1, blend))
  position.add(delta)
  target.add(delta)
}

type GroundSpot = { center: THREE.Vector3; radius: number; normal: THREE.Vector3; at: THREE.Vector3 }
const _spot: GroundSpot = { center: new THREE.Vector3(), radius: 1, normal: new THREE.Vector3(), at: new THREE.Vector3() }

/** The place on a planet's or moon's ground that the camera is orbiting, if any. */
function groundSpot(place: MapPlace | undefined): GroundSpot | null {
  if (!place?.containerId || place.kind === 'planet' || place.kind === 'moon') return null
  const host = getBody(place.containerId)
  // Asteroids are tumbled rocks with stations through them, so they stay free to orbit.
  if (!host || (host.kind !== 'planet' && host.kind !== 'moon') || host.shape === 'asteroid') return null
  if (isOrbitalAroundContainer(place, host)) return null
  _spot.center.set(...displayPos(host))
  _spot.at.set(...displayPoiPos(place))
  _spot.radius = displayRadius(host)
  _spot.normal.copy(_spot.at).sub(_spot.center)
  if (!(_spot.normal.lengthSq() > 0) || !(_spot.radius > 0)) return null
  _spot.normal.normalize()
  return _spot
}

/** The planet or moon the player is at, with the direction that is up for them. */
function playerGround(pos: Vec3, containerId: string | null | undefined) {
  const host = containerId ? getBody(containerId) : undefined
  if (!host || (host.kind !== 'planet' && host.kind !== 'moon')) return null
  const up = _playerUp.set(...pos).sub(_bodyCenter.set(...displayPos(host)))
  const radius = displayRadius(host)
  const height = up.length() / radius - 1
  return height > -1 ? { up: up.normalize(), radius, height } : null
}
const _playerUp = new THREE.Vector3()
const _playerTurn = new THREE.Quaternion()
const _playerTurnBack = new THREE.Quaternion()

/** Lowest a camera may swing around a ground location: just above side-on. */
const SIDE_ON = THREE.MathUtils.degToRad(88)
const _tilt = new THREE.Quaternion()
const _groundTurn = new THREE.Quaternion()
const _wantUp = new THREE.Vector3()

function CameraController({
  bodies,
}: {
  bodies: MapPlace[]
}) {
  const { camera } = useThree()
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  const focusRequest = useNavStore((s) => s.focusRequest)
  const selectedBodyId = useNavStore((s) => s.selectedBodyId)
  const resetNonce = useMapTools((s) => s.resetNonce)
  /** Body list the system view was last framed for (a new system re-frames). */
  const fitted = useRef<MapPlace[] | null>(null)
  const surfaceFeel = useRef(1)
  const lowestSwing = useRef(Math.PI)
  const onGround = useRef(false)
  /** After the initial follow zoom, keep the user's scroll distance. */
  const followDist = useRef(8)
  const followKey = useRef<string | null>(null)
  const followWasOn = useRef(false)
  const orbitAim = useRef(new THREE.Vector3())
  const anim = useRef<{
    active: boolean
    t: number
    fromPos: THREE.Vector3
    toPos: THREE.Vector3
    fromTarget: THREE.Vector3
    toTarget: THREE.Vector3
  } | null>(null)

  // A manual wheel or drag must win over an in-progress camera flight.
  useEffect(() => {
    const canvas = controls?.domElement
    if (!canvas) return
    const interrupt = () => {
      if (!anim.current?.active) return
      anim.current.active = false
    }
    const drag = (event: PointerEvent) => {
      if (event.buttons && (event.movementX || event.movementY)) interrupt()
    }
    canvas.addEventListener('wheel', interrupt, { passive: true, capture: true })
    canvas.addEventListener('pointermove', drag, true)
    return () => {
      canvas.removeEventListener('wheel', interrupt, true)
      canvas.removeEventListener('pointermove', drag, true)
    }
  }, [controls])

  const lastTrueFocus = useRef<string | null>(null)

  const systemExtent = () => {
    let extent = 0
    for (const b of bodies) {
      if (b.kind !== 'planet') continue
      const [x, , z] = displayPos(b)
      extent = Math.max(extent, Math.hypot(x, z) + displayRadius(b) * 2)
    }
    return extent
  }

  const frameSystem = () => {
    if (!controls || bodies.length === 0) return
    const star = bodies.find((b) => b.kind === 'star')
    const { prevOriginScene, nextOriginScene } = setSceneOriginMeters(star ? star.position : null)
    rebaseAfterOriginChange(camera.position, prevOriginScene, nextOriginScene)
    rebaseAfterOriginChange(controls.target, prevOriginScene, nextOriginScene)
    const extent = systemExtent()
    const center = new THREE.Vector3(0, 0, 0)
    const radius = Math.max(extent * 1.15, 8)
    const offset = new THREE.Vector3(radius * 0.12, radius * 0.95, radius * 0.38)
    camera.position.copy(center).add(offset)
    controls.target.copy(center)
    controls.minDistance = 0.00005
    controls.maxDistance = Math.max(extent * 8, 200)
    controls.update()
  }

  // System overview framing (skip while following — follow zooms to the player instead).
  useEffect(() => {
    if (bodies.length === 0 || !controls) return
    // A fly-to owns the camera while a focus id is set.
    if (focusRequest) return
    if (useOverlayStore.getState().followPlayer) return
    frameSystem()
    fitted.current = bodies
    lastTrueFocus.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodies, camera, controls, focusRequest])

  // Fly to the focused place through one continuous scene.
  useEffect(() => {
    if (!controls) return
    if (useOverlayStore.getState().followPlayer) return

    if (!focusRequest) {
      if (lastTrueFocus.current) {
        lastTrueFocus.current = null
        frameSystem()
      }
      return
    }

    const key = `${focusRequest.id}:${focusRequest.nonce}:${resetNonce}`
    if (lastTrueFocus.current === key) return
    lastTrueFocus.current = key

    const place = getBody(focusRequest.id)
    if (!place) return

    // Anchor the floating origin on the drawn pin (surface spin included), not the host center.
    const site = place.containerId && place.kind !== 'planet' && place.kind !== 'moon'
    const relNow = site ? displayPoiPos(place) : displayPos(place)
    const originNow = getSceneOriginScene()
    const anchorMeters = fromScene([
      relNow[0] + originNow[0],
      relNow[1] + originNow[1],
      relNow[2] + originNow[2],
    ])
    const { prevOriginScene, nextOriginScene } = setSceneOriginMeters(anchorMeters)
    rebaseAfterOriginChange(camera.position, prevOriginScene, nextOriginScene)
    rebaseAfterOriginChange(controls.target, prevOriginScene, nextOriginScene)

    const [tx, ty, tz] =
      place.containerId && place.kind !== 'planet' && place.kind !== 'moon'
        ? displayPoiPos(place)
        : displayPos(place)
    const target = new THREE.Vector3(tx, ty, tz)
    if (![target.x, target.y, target.z].every(Number.isFinite)) return

    const dist = place.kind === 'planet' && focusRequest.mode === 'surface'
      ? displayRadius(place) * 3.2
      : trueScaleViewDistance(place, 'fov' in camera ? camera.fov : 48, 'aspect' in camera ? camera.aspect : 1)
    const camRel = camera.position.clone().sub(controls.target)
    let dir =
      camRel.lengthSq() > 1e-12
        ? camRel.normalize()
        : new THREE.Vector3(0.3, 0.55, 0.75).normalize()
    // Surface sites: look from outside the host body.
    const host =
      place.containerId && place.kind !== 'planet' && place.kind !== 'moon'
        ? getBody(place.containerId)
        : null
    if (host && (host.kind === 'planet' || host.kind === 'moon') && !isOrbitalAroundContainer(place, host)) {
      const [hx, hy, hz] = displayPos(host)
      dir = target.clone().sub(new THREE.Vector3(hx, hy, hz))
      if (dir.lengthSq() < 1e-12) dir.set(0.4, 0.7, 0.5)
      dir = groundViewDirection(dir.normalize(), host.shape === 'asteroid' ? 1.45 : 1)
    }

    const toPos = target.clone().addScaledVector(dir, dist)
    const extent = systemExtent()
    const hostBody =
      place.containerId && place.kind !== 'planet' && place.kind !== 'moon'
        ? getBody(place.containerId)
        : null
    const hostR =
      hostBody && (hostBody.kind === 'planet' || hostBody.kind === 'moon')
        ? displayRadius(hostBody)
        : 0
    const phys =
      place.kind === 'planet' || place.kind === 'moon' ? displayRadius(place) : Math.max(hostR * 0.04, 1e-6)

    anim.current = {
      active: true,
      t: 0,
      fromPos: camera.position.clone(),
      toPos,
      fromTarget: controls.target.clone(),
      toTarget: target,
    }
    controls.minDistance = Math.max(phys * CLOSEST, 1e-6)
    controls.maxDistance = Math.max(extent * 8, dist * 40, 200)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest, camera, controls, resetNonce, bodies])

  useEffect(() => {
    if (!resetNonce) return
    if (focusRequest) return
    if (useOverlayStore.getState().followPlayer) return
    frameSystem()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetNonce])

  useFrame((_, dt) => {
    if (!controls) return

    // Scale orbit feel with zoom so close-ups aren't twitchy.
    const dist = camera.position.distanceTo(controls.target)
    const overlayNow = useOverlayStore.getState()
    const bodyR = Math.max(dist * 0.22, 1e-8)
    // 1.0 at ~4 body radii out; falls off toward the surface.
    const norm = dist / Math.max(bodyR * 4, 1e-8)
    const feel = THREE.MathUtils.smoothstep(norm, 0.15, 1.35)

    // Orbit a ground location like a turntable: its own vertical is up, all the way round, from
    // straight above down to side-on. Eases in on approach so distant views keep north up.
    const chosen = overlayNow.followPlayer
      ? undefined
      : getBody(selectedBodyId ?? '') ?? (focusRequest ? getBody(focusRequest.id) : undefined)
    const spot = groundSpot(chosen)
    const settled = spot ? 1 - THREE.MathUtils.smoothstep(dist / spot.radius, 0.6, 1.3) : 0
    onGround.current = Boolean(spot) && settled > 0.5
    _wantUp.copy(_worldUp)
    if (overlayNow.followPlayer) {
      const track = useNavStore.getState().track
      const live = livePlayerDisplay(Date.now())
      const ground = live && playerGround(live.pos, track[track.length - 1]?.containerId)
      if (ground) _wantUp.copy(ground.up)
    }
    if (spot && settled > 0) _wantUp.applyQuaternion(_tilt.identity().slerp(_groundTurn.setFromUnitVectors(_worldUp, spot.normal), settled))
    if (camera.up.distanceToSquared(_wantUp) > 1e-12) {
      camera.up.lerp(_wantUp, Math.min(1, dt * 7)).normalize()
    }
    if (!onGround.current || anim.current?.active) lowestSwing.current = Math.PI
    else {
      // Ease down from wherever the camera is, so arriving from the far side never snaps.
      const from = Math.min(lowestSwing.current, Math.max(controls.getPolarAngle(), SIDE_ON))
      lowestSwing.current = Math.max(SIDE_ON, from - dt * 2)
    }
    controls.maxPolarAngle = lowestSwing.current

    // Around a whole world, match the drag to the ground: it moves about as far as the pointer does.
    // Scrolling covers a steady share of the height left.
    const height = surfaceFeel.current
    const drag = onGround.current ? 0.42 : height * 0.15 * (1 + height * 1.5)
    const step = onGround.current ? 1 : height * (2 + 2 * THREE.MathUtils.smoothstep(height, 0.02, 0.3))
    controls.rotateSpeed = THREE.MathUtils.lerp(0.12, 0.95, feel)
    controls.rotateSpeed = Math.min(controls.rotateSpeed, drag)
    controls.panSpeed = THREE.MathUtils.lerp(0.2, 0.9, feel)
    controls.zoomSpeed = Math.min(THREE.MathUtils.lerp(0.45, 1.05, feel), step)
    controls.dampingFactor = THREE.MathUtils.lerp(0.12, 0.07, feel)

    const overlay = overlayNow

    // Keep the orbit point on the selected place. A site stays on
    // the site — do not slide the target out to the host planet's center.
    const holdAim = performance.now() < selectionAimAfter
    if (!overlay.followPlayer && !anim.current?.active && !holdAim) {
      const selected = selectedBodyId ? getBody(selectedBodyId) : undefined
      const aim = selected ?? (focusRequest ? getBody(focusRequest.id) : undefined)
      if (aim) {
        const site = aim.containerId && aim.kind !== 'planet' && aim.kind !== 'moon'
        const [ax, ay, az] = site ? displayPoiPos(aim) : displayPos(aim)
        orbitAim.current.set(ax, ay, az)
        trackOrbit(camera.position, controls.target, orbitAim.current, dt * 3)
      }
    }

    if (!anim.current?.active) {
      if (overlay.followPlayer) {
        const now = Date.now()
        const nav = useNavStore.getState()
        const last = nav.track[nav.track.length - 1]
        const key = last?.containerId ?? 'space'
        const arriving = !followWasOn.current || followKey.current !== key
        if (arriving && last) {
          // Centre the scene on the player, or positions this small turn to noise.
          const { prevOriginScene, nextOriginScene } = setSceneOriginMeters(last.global)
          rebaseAfterOriginChange(camera.position, prevOriginScene, nextOriginScene)
          rebaseAfterOriginChange(controls.target, prevOriginScene, nextOriginScene)
        }
        const live = livePlayerDisplay(now)
        if (live) {
          followWasOn.current = true
          const ground = playerGround(live.pos, last?.containerId)
          // Work with the player's own "up" as the vertical, so top-down looks down at the ground.
          _playerTurn.identity()
          if (ground) _playerTurn.setFromUnitVectors(_worldUp, ground.up)
          _playerTurnBack.copy(_playerTurn).invert()

          // First look (or a new world): frame the player. After that the scroll wheel owns the height.
          if (arriving) {
            followKey.current = key
            const targetDist = !ground ? 0.4 : ground.radius * (ground.height < 0.08 ? 0.3 : Math.max(ground.height * 1.4, 0.6))
            const topDown = overlay.followTopDown
            _followDesired
              .set(
                topDown ? targetDist * 0.02 : targetDist * 0.18,
                topDown ? targetDist : targetDist * 0.55,
                topDown ? targetDist * 0.08 : targetDist * 0.8,
              )
              .applyQuaternion(_playerTurn)
            anim.current = {
              active: true,
              t: 0,
              fromPos: camera.position.clone(),
              toPos: new THREE.Vector3(...live.pos).add(_followDesired),
              fromTarget: controls.target.clone(),
              toTarget: new THREE.Vector3(...live.pos),
            }
            controls.maxDistance = Math.max(systemExtent() * 8, 200)
            return
          }

          const blend = Math.min(1, dt * 3.2)
          _followDelta.set(...live.pos).sub(controls.target)
          if (_followDelta.lengthSq() > 0) {
            _followDelta.multiplyScalar(blend)
            controls.target.add(_followDelta)
            camera.position.add(_followDelta)
          }

          // Honour orbit-control zoom (scroll) as the follow height.
          followDist.current = camera.position.distanceTo(controls.target)
          _followOffset.copy(camera.position).sub(controls.target).applyQuaternion(_playerTurnBack)

          _followFlat.set(0, 0, 0)
          if (overlay.followHeading === 'waypoint') {
            const targets = remainingTargets(nav.waypoints, nav.destination, nav.qtPlan)
            const next = (nav.qtPlan?.chosen || useTelemetry.getState().frame?.qt?.state === 4 ? null : groundStop(targets, nav.track.at(-1)?.global)) ?? targets[0]
            if (next) {
              const place = getBody(next.id)
              const wpPos = place
                ? projectPlace(place)
                : projectWorldPoint(next.position, now)
              _followFlat.set(wpPos[0] - live.pos[0], wpPos[1] - live.pos[1], wpPos[2] - live.pos[2])
            }
          } else if (overlay.followHeading === 'player' && live.ahead) {
            _followFlat.set(live.ahead[0] - live.pos[0], live.ahead[1] - live.pos[1], live.ahead[2] - live.pos[2])
          } else if (overlay.followHeading === 'north') {
            // On a world, north is toward its pole. In open space it is up the map.
            if (ground) _followFlat.copy(_worldUp)
            else _followFlat.set(0, 0, -1)
          }
          _followFlat.applyQuaternion(_playerTurnBack).setY(0)

          if (overlay.followTopDown || overlay.followHeading !== 'free') {
            const d = followDist.current
            if (_followFlat.lengthSq() > 1e-24) {
              _followFlat.normalize()
              _followDesired
                .set(-_followFlat.x, 0, -_followFlat.z)
                .multiplyScalar(overlay.followTopDown ? d * 0.04 : d * 0.55)
              _followDesired.y = overlay.followTopDown ? d : Math.max(d * 0.42, _followOffset.y)
            } else if (overlay.followTopDown) {
              _followDesired.set(_followOffset.x, 0, _followOffset.z)
              if (_followDesired.lengthSq() < d * d * 1e-6) _followDesired.set(0, 0, d * 0.04)
              _followDesired.setLength(d * 0.04)
              _followDesired.y = d
            } else {
              _followDesired.copy(_followOffset)
            }
            // Preserve the user-chosen distance while re-orienting.
            if (_followDesired.lengthSq() > 0) _followDesired.setLength(d).applyQuaternion(_playerTurn)
            camera.position.lerp(_followWp.copy(controls.target).add(_followDesired), blend)
          }
          controls.update()
        }
      } else {
        followWasOn.current = false
        followKey.current = null
      }
      return
    }
    controls.minDistance = 1e-6
    anim.current.t = Math.min(1, anim.current.t + dt * 1.5)
    const e = 1 - Math.pow(1 - anim.current.t, 3)
    camera.position.lerpVectors(anim.current.fromPos, anim.current.toPos, e)
    controls.target.lerpVectors(anim.current.fromTarget, anim.current.toTarget, e)
    if (![camera.position.x, camera.position.y, camera.position.z].every(Number.isFinite)) {
      anim.current.active = false
      return
    }
    controls.update()
    if (anim.current.t >= 1) anim.current.active = false
  })

  // After OrbitControls: stop at the surface instead of flying through the body.
  useFrame(() => {
    if (!controls) return
    let minD = 1e-6
    let gap = Infinity
    let feel = Infinity
    for (const b of getRenderableBodies()) {
      if (b.kind !== 'planet' && b.kind !== 'moon' && b.kind !== 'star') continue
      const R = displayRadius(b)
      if (!(R > 1e-8)) continue
      // An asteroid's radius spans its whole cluster, so let the camera in among the rocks.
      // At a ground location the swing limit keeps the camera above ground, so let it come in close.
      const landed = onGround.current && controls.target.distanceTo(_bodyCenter.set(...displayPos(b))) < R * 1.06
      const skin = R * (landed ? 1.0008 : b.kind === 'star' ? 1.2 : b.shape === 'asteroid' ? 0.3 : CLOSEST)
      const [x, y, z] = displayPos(b)
      const center = _bodyCenter.set(x, y, z)
      const camD = camera.position.distanceTo(center)
      const tgtD = controls.target.distanceTo(center)
      // Only the body being orbited limits the zoom. A big star must not hold the camera off its planets.
      if (tgtD < skin * 2) {
        minD = Math.max(minD, landed ? R * 0.003 : Math.max(skin - tgtD, R * (CLOSEST - 1)))
      }
      if (b.shape !== 'asteroid') gap = Math.min(gap, Math.max(camD, skin) - R)
      if (tgtD < R * 0.5) feel = Math.max((camD - R) / R, 0.002)
      if (camD < skin && camD > 1e-10 && landed) {
        // Lift straight up. Backing away along the view would zoom out.
        camera.position.sub(center).setLength(skin).add(center)
      } else if (camD < skin && camD > 1e-10) {
        // Back out along the current viewing axis to the sphere's near surface.
        const axis = _camOut.copy(camera.position).sub(controls.target).normalize()
        const along = center.sub(camera.position).dot(axis)
        const retreat = along + Math.sqrt(Math.max(0, along * along + skin * skin - camD * camD))
        camera.position.addScaledVector(axis, retreat)
      }
    }
    // Mid-flight the limit belongs to whatever is being left behind. After a slow frame it would
    // throw the camera back out, so flights ignore it.
    controls.minDistance = anim.current?.active ? 1e-6 : minD
    surfaceFeel.current = feel
    // Measured from the ground, or low flights would clip it away.
    const alt = Math.min(Math.max(camera.position.distanceTo(controls.target), minD) * 0.012, gap * 0.3)
    const near = THREE.MathUtils.clamp(alt, 2e-8, 0.2)
    if (Math.abs(camera.near - near) > near * 0.25) {
      camera.near = near
      camera.updateProjectionMatrix()
    }
  }, -1)

  return null
}

function SceneContent() {
  const ready = useNavStore((s) => s.ready)
  const selectedBodyId = useNavStore((s) => s.selectedBodyId)
  const focusRequest = useNavStore((s) => s.focusRequest)
  const poiFilters = useNavStore((s) => s.poiFilters)
  const setSelectedBodyId = useNavStore((s) => s.setSelectedBodyId)
  const requestFocus = useNavStore((s) => s.requestFocus)
  const setInfoOpen = useNavStore((s) => s.setInfoOpen)
  const autoInfoPanel = useOverlayStore((s) => s.autoInfoPanel)
  const clearFocus = useNavStore((s) => s.clearFocus)
  const playerContainerId = useNavStore((s) => s.track[s.track.length - 1]?.containerId)
  const hasFix = useNavStore((s) => s.track.length > 0)
  const showBackground = useOverlayStore((s) => s.showBackground)
  const backdrop = useOverlayStore((s) => s.backdrop)
  const skyBrightness = useOverlayStore((s) => s.skyBrightness)
  const showOrbits = useOverlayStore((s) => s.showOrbits)
  const followPlayer = useOverlayStore((s) => s.followPlayer)

  // Follow mode: open the body the player is in (prefer surface when near the ground).
  useEffect(() => {
    if (!followPlayer || !hasFix) return
    const current = useNavStore.getState().focusRequest
    if (playerContainerId) {
      const host = getBody(playerContainerId)
      if (!host) return
      const focusId = host.kind === 'moon' || host.kind === 'planet' ? host.id : host.id
      const track = useNavStore.getState().track
      const last = track[track.length - 1]
      let mode: 'surface' | 'subsystem' = 'subsystem'
      if ((host.kind === 'planet' || host.kind === 'moon') && last?.localKm && host.radiusKm) {
        const r = Math.hypot(...last.localKm)
        if ((r - host.radiusKm) / host.radiusKm < 0.12) mode = 'surface'
      }
      const already =
        current &&
        current.id === focusId &&
        (current.mode === mode || (mode === 'surface' && current.mode === 'site'))
      if (!already) requestFocus(focusId, { mode })
    } else if (current) {
      let guard = 0
      while (useNavStore.getState().focusRequest && guard++ < 4) clearFocus()
    }
  }, [followPlayer, hasFix, playerContainerId, requestFocus, clearFocus])

  const originVersion = useSceneOriginVersion()

  const bodies = useMemo(() => (ready ? getRenderableBodies() : []), [ready])
  const lagrange = useMemo(() => (ready ? getLagrangeBodies() : []), [ready])
  // Re-render positioned content when the floating origin moves there.
  void originVersion
  const byId = useMemo(() => new Map(bodies.map((b) => [b.id, b])), [bodies])
  const star = bodies.find((b) => b.kind === 'star')

  const jumpPoints = useMemo(() => (ready ? getJumpPoints() : []), [ready])

  const placesRev = usePlaces((s) => s.rev)
  const shown = useShown()
  // System overview: landing-zone stations around planets/moons + deep-space stations.
  const systemMarkers = useMemo(() => {
    if (!ready) return []
    const stations = getPois().filter((p) => {
      if (!p.containerId || classifyPoi(p) !== 'station') return false
      const c = getBody(p.containerId)
      if (!c || (c.kind !== 'planet' && c.kind !== 'moon') || !isOrbitalAroundContainer(p, c)) return false
      return Math.hypot(...poiLocalKm(p, c)) < (c.radiusKm ?? 1) * 3
    })
    return [...stations, ...getSpacePois().filter((p) => p.qtMarker || p.fromPlayers)].filter((p) =>
      placePassesFilters(p, poiFilters) && shown(p),
    )
  }, [ready, poiFilters, placesRev, shown])

  // Places appear as their planet or moon grows on screen, then caves once it fills the view.
  const locationHosts = useLocationHosts()
  const rangedPois = useMemo(() => {
    if (!ready) return []
    const surface = new Set(locationHosts.surface)
    const out: MapPlace[] = []
    const seen = new Set<string>()
    const take = (id: string) => {
      const full = surface.has(id)
      const all = getBodyPois(id)
      const wanted = all.filter((p) => p.kind !== 'orbital-marker' && placePassesFilters(p, poiFilters) && shown(p))
      for (const p of thinPlaces(wanted, all.length, locationHosts.close.includes(id))) {
        if (seen.has(p.id)) continue
        if (!full && !isLandmarkPoi(p)) continue
        if (
          full &&
          !isLandmarkPoi(p) &&
          /orbital shipgraveyard/i.test(p.name) &&
          !/[123]-[123]$/i.test(p.name)
        ) {
          continue
        }
        seen.add(p.id)
        out.push(p)
      }
    }
    for (const id of locationHosts.landmarks) take(id)
    for (const id of locationHosts.surface) take(id)
    return out
  }, [ready, locationHosts, poiFilters, placesRev, shown])

  const bmGroups = useBookmarkStore((s) => s.groups)
  const bmList = useSystemBookmarks()
  const bookmarkColors = useMemo(
    () => visibleBookmarkColors({ groups: bmGroups, bookmarks: bmList }),
    [bmGroups, bmList],
  )

  const markers = useMemo(() => {
    const ids = new Set<string>()
    const base: MapPlace[] = []
    const push = (p: MapPlace | undefined) => {
      if (!p || p.id.startsWith('pin:') || ids.has(p.id)) return
      ids.add(p.id)
      base.push(p)
    }
    // Orbital stations and deep-space points stay on the system map at any distance.
    for (const p of systemMarkers) push(p)
    for (const p of rangedPois) push(p)
    // Gateway stations belong to the gate, so they appear with it.
    const gate = focusRequest ? getBody(focusRequest.id) : undefined
    if (gate?.kind === 'jumppoint') {
      for (const p of getBodyPois(gate.id)) {
        if (classifyPoi(p) === 'station' && placePassesFilters(p, poiFilters) && shown(p)) push(p)
      }
    }
    if (selectedBodyId) {
      const sel = getBody(selectedBodyId)
      if (sel?.containerId && placePassesFilters(sel, poiFilters)) push(sel)
    }
    for (const id of bookmarkColors.keys()) {
      const p = getBody(id)
      if (!p?.containerId) continue
      push(p)
    }
    return base
  }, [focusRequest, systemMarkers, rangedPois, bookmarkColors, selectedBodyId, poiFilters, shown])

  /** Orbital stations / comms — each ring uses that POI's own container. */
  const siteOrbits = useMemo(() => {
    return markers.filter((m) => {
      const container = m.containerId ? getBody(m.containerId) : undefined
      if (!container || !isOrbitalAroundContainer(m, container)) return false
      const kind = classifyPoi(m)
      return (
        kind === 'comm' ||
        kind === 'station' ||
        /grim\s*hex|port olisar|everus|baijini|tressler|bennyhenge/i.test(m.name)
      )
    })
  }, [markers])

  if (!ready) return null

  return (
    <>
      <FirstFrameSignal />
      <NameplateDriver active={true} />
      <SceneBackdrop enabled={showBackground} />
      <LightingRig />
      {showBackground && backdrop !== 'off' && (
        <UniverseBackdrop galaxy={backdrop === 'universe'} brightness={skyBrightness} />
      )}
      <GatewayNebulae />
      {showOrbits && (
        <SystemAsteroidFeatures
          bodies={bodies}
          renderLabel={(title, kind) => <OverviewChip title={title} kind={kind} compact />}
        />
      )}
      {RING_SYSTEMS.map((ring) => (
        <PlanetRingSystem key={ring.bodyId} ring={ring} />
      ))}
      {showOrbits && <AxisCross />}
      <CameraController bodies={bodies} />
      <SurveyWatch />

      {showOrbits &&
        star &&
        bodies
          // An asteroid's orbit is the ring it sits in.
          .filter((b) => b.kind === 'planet' && b.shape !== 'asteroid')
          .map((planet) => (
            <OrbitRing key={`porbit-${planet.id}`} body={planet} parent={star} />
          ))}

      {showOrbits &&
        bodies
          .filter((b) => b.kind === 'moon' && b.parentId)
          .map((moon) => {
            const parent = byId.get(moon.parentId!)
            if (!parent) return null
            return <OrbitRing key={`smorbit-${moon.id}`} body={moon} parent={parent} />
          })}

      {showOrbits &&
        siteOrbits.map((s) => (
          <SiteOrbitRing
            key={`site-orbit-${s.id}`}
            place={s}
            color={/grim\s*hex/i.test(s.name) ? '#c4a574' : classifyPoi(s) === 'comm' ? '#7ad7c7' : '#6ec8ff'}
          />
        ))}

      {bodies.map((body) => {
        const selected = selectedBodyId === body.id
        const select = () => {
          setSelectedBodyId(body.id)
          if (autoInfoPanel) setInfoOpen(true)
        }
        const focus = () => {
          setSelectedBodyId(body.id)
          requestFocus(body.id)
          if (autoInfoPanel) setInfoOpen(true)
        }
        if (body.kind === 'star') {
          return (
            <StarCore
              key={body.id}
              body={body}
              selected={selected}
              onSelect={select}
              onFocus={focus}
            />
          )
        }
        return (
          <PlanetBody
            key={body.id}
            body={body}
            selected={selected}
            onSelect={select}
            onFocus={focus}
          />
        )
      })}

      {lagrange
          .filter((lp) => placePassesFilters(lp, poiFilters) && shown(lp))
          .map((lp) => (
            <SurfaceMarker
              key={lp.id}
              place={lp}
              selected={selectedBodyId === lp.id}
              onSelect={() => {
                setSelectedBodyId(lp.id)
                if (autoInfoPanel) setInfoOpen(true)
              }}
              onFocus={() => {
                setSelectedBodyId(lp.id)
                requestFocus(lp.id, { mode: 'site' })
                if (autoInfoPanel) setInfoOpen(true)
              }}
            />
          ))}

      {poiFilters.lagrange &&
        jumpPoints.filter(shown).map((g) => (
          <JumpGateMarker
            key={g.id}
            place={g}
            selected={selectedBodyId === g.id}
            onSelect={() => {
              setSelectedBodyId(g.id)
              if (autoInfoPanel) setInfoOpen(true)
            }}
            onFocus={() => {
              setSelectedBodyId(g.id)
              requestFocus(g.id, { mode: 'site' })
              if (autoInfoPanel) setInfoOpen(true)
            }}
          />
        ))}

      {markers.map((m) => (
        <SurfaceMarker
          key={m.id}
          place={m}
          selected={selectedBodyId === m.id}
          bookmarkColor={bookmarkColors.get(m.id)}
          onSelect={() => {
            setSelectedBodyId(m.id)
            if (autoInfoPanel) setInfoOpen(true)
          }}
          onFocus={() => {
            setSelectedBodyId(m.id)
            requestFocus(m.id, { mode: 'site' })
            if (autoInfoPanel) setInfoOpen(true)
          }}
        />
      ))}

      <PlayerTrail />
      <PlayerMarker />
      {ready && <PersonalPins />}
      {ready && <GuidePins />}
      {ready && <ApproachPath />}
      {ready && <DangerInSpace />}
      {ready && <PassengerTraffic />}
      {ready && <OperationMarks />}
      {ready && <ExpeditionMarks />}
      {ready && <RouteDraw />}
      {ready && <Friends />}
      <RouteLine />
      <MeasureLine />
      <OrbitControls
        makeDefault
        enablePan
        zoomToCursor={!selectedBodyId && !focusRequest && !followPlayer}
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.85}
        zoomSpeed={0.9}
        panSpeed={0.8}
      />
    </>
  )
}

export function StantonMap({ paused = false }: { paused?: boolean }) {
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  return (
    <div
      className="map-canvas"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDownCapture={(e) => {
        press.current = e.button === 0 ? { x: e.clientX, y: e.clientY, moved: false } : null
        if (e.button === 2) {
          rightDown.x = e.clientX
          rightDown.y = e.clientY
        }
      }}
      onPointerMoveCapture={(e) => {
        const down = press.current
        if (down && e.buttons && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 2) down.moved = true
      }}
      onPointerCancelCapture={() => { press.current = null }}
      onWheelCapture={() => { press.current = null }}
      onDoubleClick={(e) => {
        // Block native dblclick so Windows/Electron cannot maximize the frameless window.
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <Canvas
        // FramePace draws every frame. Any other value here comes back whenever this renders, undoing a pause.
        frameloop="never"
        camera={{ position: [12, 78, 36], fov: 48, near: 0.00001, far: 1e7 }}
        dpr={[1, 1.75]}
        gl={{
          antialias: true,
          alpha: true,
          logarithmicDepthBuffer: true,
          powerPreference: 'high-performance',
        }}
        onPointerMissed={(event) => {
          // Fiber filters drags, but also reports missed context menus and double-clicks.
          if (event.type !== 'click' || event.button !== 0 || !press.current || press.current.moved) return
          press.current = null
          lastTapAt = 0
          lastTapId = ''
          selectionAimAfter = 0
          const tools = useMapTools.getState()
          if (tools.contextMenu) tools.closeContextMenu()
          if (!useNavStore.getState().selectedBodyId) return
          // Keep the current view and route. The info panel unmounts with the selection.
          useNavStore.getState().setSelectedBodyId(null)
        }}
      >
        <FramePace paused={paused} />
        <Suspense fallback={null}>
          <SceneContent />
        </Suspense>
      </Canvas>
    </div>
  )
}
