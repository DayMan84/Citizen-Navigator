import { Html, Line } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { SCENE_KM_PER_UNIT, getBody } from '@/data/stanton'
import { getSceneOriginVersion } from '@/map/sceneOrigin'
import { displayPos, projectPlace, projectWorldPoint } from '@/map/localView'
import { toGlobe } from '@/nav/globeView'
import { useNavStore } from '@/store/navStore'
import { SECTOR_COLOR, markOf, callsign, markOfSector, useMe, useOpenPlan, type Mark } from '@/store/opsStore'
import { FRIEND_COLOR, markOfFriend, useLive, type Friend } from '@/store/liveStore'
import { useSystemStore } from '@/store/systemStore'
import { atDegrees, type Plan, type Point, type Route, type Sector, type Zone } from '../../server/ops'

const ZONE_COLOR = '#ffd166'
const STEP = 3
type Km = [number, number, number]
const none = () => undefined

/** The edges of sectors as pairs of points on a globe of radius 1. */
export function sectorEdges(sectors: Pick<Sector, 'south' | 'north' | 'west' | 'east'>[]) {
  const out: number[] = []
  const run = (from: number, to: number, at: (v: number) => Km) => {
    const n = Math.max(1, Math.ceil((to - from) / STEP))
    for (let i = 0; i < n; i++) for (const k of [i, i + 1]) out.push(...toGlobe(at(from + ((to - from) * k) / n)).toArray())
  }
  for (const s of sectors) {
    for (const lat of [s.south, s.north]) if (Math.abs(lat) < 90) run(s.west, s.east, (lon) => atDegrees(lat, lon, 1))
    // A band all the way round has no sides.
    if (s.east - s.west < 360) for (const lon of [s.west, s.east]) run(s.south, s.north, (lat) => atDegrees(lat, lon, 1))
  }
  return out
}
/** The shortest way over the ground between two places, as directions from the middle of the world. */
export function groundWay(a: Km, b: Km): Km[] {
  const from = new THREE.Vector3(...a).normalize(), to = new THREE.Vector3(...b).normalize()
  const axis = from.clone().cross(to)
  // Opposite sides of a world: every way is as short.
  if (axis.lengthSq() < 1e-12) axis.set(0, 0, 1).cross(from)
  if (axis.lengthSq() < 1e-12) axis.set(1, 0, 0)
  axis.normalize()
  const angle = from.angleTo(to), n = Math.max(2, Math.ceil(THREE.MathUtils.radToDeg(angle) / STEP))
  return Array.from({ length: n + 1 }, (_, i) => from.clone().applyAxisAngle(axis, (angle * i) / n).toArray())
}
const ROUTE_COLORS = ['#ffb454', '#ff8ad1', '#7cc7ff', '#e6e36a', '#c3a1ff', '#ff9c8a']
const MINE = '#6ee7a0'
/** Routes of others have a colour each. The player's own are green, like their sectors. */
export const routeColor = (plan: Plan, route: Route, me?: string) => (me && route.members.includes(me) ? MINE : ROUTE_COLORS[plan.routes.indexOf(route) % ROUTE_COLORS.length])
type Leg = [Point, Point]
/** The parts of a route on this map. */
function legsOf(plan: Plan, route: Route, system: string): Leg[] {
  const stops = route.stops.flatMap((id) => plan.points.find((p) => p.id === id) ?? [])
  return stops.slice(1).map((p, i): Leg => [stops[i], p]).filter(([a, b]) => a.system === system && b.system === system)
}
const overGround = ([a, b]: Leg) => Boolean(a.body && a.body === b.body && getBody(a.body)?.shape !== 'asteroid')

/** A circle on the ground, as pairs of points on a globe of radius 1. */
export function zoneEdge(zone: Pick<Zone, 'km' | 'radiusKm'>, bodyKm: number) {
  // A distance straight through the world, like the one the alert measures.
  const reach = 2 * Math.asin(Math.min(1, zone.radiusKm / (2 * bodyKm)))
  const centre = toGlobe(zone.km)
  const side = new THREE.Vector3(0, 1, 0).cross(centre)
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0)
  side.normalize()
  const up = centre.clone().cross(side)
  const at = (i: number) => centre.clone().multiplyScalar(Math.cos(reach))
    .addScaledVector(side, Math.sin(reach) * Math.cos((i / 96) * 2 * Math.PI)).addScaledVector(up, Math.sin(reach) * Math.sin((i / 96) * 2 * Math.PI)).toArray()
  return Array.from({ length: 96 }, (_, i) => [...at(i), ...at(i + 1)]).flat()
}

export function Lines({ points, color, scale, opacity = 0.9 }: { points: number[]; color: string; scale: number; opacity?: number }) {
  const geometry = useMemo(() => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)), [points])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <lineSegments geometry={geometry} scale={scale} raycast={none} renderOrder={6.6}>
      <lineBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </lineSegments>
  )
}

/** The plan's sectors and area on one world's ground. Goes inside the group that turns with it. */
export function OperationGround({ bodyId, bodyKm, radius }: { bodyId: string; bodyKm: number; radius: number }) {
  const plan = useOpenPlan()
  const me = useMe()
  const system = useSystemStore((s) => s.systemId)
  const sectors = plan?.sectors, zone = plan?.zone, own = me?.sectors
  const { mine, others } = useMemo(() => {
    const here = (sectors ?? []).filter((s) => s.body === bodyId && s.system === system)
    return { mine: sectorEdges(here.filter((s) => own?.includes(s.id))), others: sectorEdges(here.filter((s) => !own?.includes(s.id))) }
  }, [sectors, own, bodyId, system])
  const routes = useMemo(() => (plan?.routes ?? []).map((r) => ({
    id: r.id, color: routeColor(plan!, r, me?.id),
    points: legsOf(plan!, r, system).filter((l) => l[0].body === bodyId && overGround(l)).flatMap(([a, b]) => {
      const way = groundWay(a.km, b.km).map((v) => toGlobe(v).toArray())
      return way.slice(1).flatMap((v, i) => [way[i], v])
    }),
  })).filter((r) => r.points.length), [plan, me?.id, bodyId, system])
  const ring = useMemo(() => (zone && zone.body === bodyId && zone.system === system ? zoneEdge(zone, bodyKm) : []), [zone, bodyId, bodyKm, system])
  // The flight card only draws when asked.
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [mine, others, ring, routes, invalidate])
  return (
    <>
      {others.length > 0 && <Lines points={others} color={SECTOR_COLOR} scale={radius * 1.004} opacity={own?.length ? 0.45 : 0.9} />}
      {mine.length > 0 && <Lines points={mine} color="#6ee7a0" scale={radius * 1.0045} />}
      {ring.length > 0 && <Lines points={ring} color={ZONE_COLOR} scale={radius * 1.0045} />}
      {routes.map((r) => <Line key={r.id} segments points={r.points} color={r.color} lineWidth={2.5} scale={radius * 1.005} transparent opacity={0.95} depthWrite={false} raycast={none} renderOrder={6.7} />)}
    </>
  )
}

export function Tag({ mark, mine, note }: { mark: Mark; mine: boolean; note?: string }) {
  const selected = useNavStore((s) => s.selectedBodyId === mark.id)
  const group = useRef<THREE.Group>(null)
  const tag = useRef<HTMLButtonElement>(null)
  useFrame(({ camera }) => {
    if (!group.current || !tag.current) return
    const pos = projectPlace(mark)
    group.current.position.set(...pos)
    const body = mark.containerId ? getBody(mark.containerId) : undefined
    let hidden = false
    if (body) {
      const centre = new THREE.Vector3(...displayPos(body))
      const out = new THREE.Vector3(...pos).sub(centre)
      const eye = camera.position.clone().sub(centre)
      // Behind the globe, or so far off that every label would sit on one dot.
      hidden = out.dot(eye) < out.lengthSq() || eye.length() > out.length() * (mark.icon === 'sector' ? 8 : 40)
    }
    tag.current.style.visibility = hidden && !selected ? 'hidden' : 'visible'
  })
  return (
    <group ref={group} position={projectPlace(mark)}>
      <Html zIndexRange={[8, 2]} style={{ pointerEvents: 'none' }}>
        <button ref={tag} type="button" className={`op-tag ${mark.icon}`} data-place={mark.id} data-selected={selected} style={{ color: mine ? MINE : mark.color }} title={[mark.name, note].filter(Boolean).join('\n')}
          onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); useNavStore.getState().setSelectedBodyId(selected ? null : mark.id) }}>
          {mark.name}
        </button>
      </Html>
    </group>
  )
}

const at = (p: Point) => { const mark = markOf(p); return mark && projectPlace(mark) }
/** The parts of a route through space. Both ends can move, because worlds turn. */
function SpaceLegs({ legs, color }: { legs: Leg[]; color: string }) {
  const line = useRef<{ geometry: { setPositions: (p: number[]) => void } } | null>(null)
  const drawn = useRef({ at: 0, origin: -1 })
  const points = () => legs.flatMap(([a, b]) => { const from = at(a), to = at(b); return from && to ? [from, to] : [] })
  useFrame(() => {
    const now = Date.now(), origin = getSceneOriginVersion()
    if (!line.current || (origin === drawn.current.origin && now - drawn.current.at < 200)) return
    drawn.current = { at: now, origin }
    const next = points()
    if (next.length) line.current.geometry.setPositions(next.flat())
  })
  const first = points()
  return first.length ? <Line ref={line as never} segments points={first} color={color} lineWidth={2} transparent opacity={0.8} depthTest={false} depthWrite={false} raycast={none} /> : null
}
/** The name of a route and who flies it, halfway its first part, with an arrow the way it goes. */
function RouteTag({ leg, color, name }: { leg: Leg; color: string; name: string }) {
  const group = useRef<THREE.Group>(null), tag = useRef<HTMLSpanElement>(null), arrow = useRef<HTMLSpanElement>(null)
  const [a, b] = leg
  const ground = overGround(leg) ? getBody(a.body!) : undefined
  const way = useMemo(() => {
    if (!ground?.radiusKm) return null
    const all = groundWay(a.km, b.km), i = Math.floor(all.length / 2)
    return [i - 1, i, i + 1].map((k) => ({ ...a, km: all[Math.min(k, all.length - 1)].map((v) => v * ground.radiusKm!) as Km }))
  }, [a, b, ground])
  useFrame(({ camera, size }) => {
    if (!group.current || !tag.current || !arrow.current) return
    const from = at(a), to = at(b)
    if (!from || !to) { tag.current.style.visibility = 'hidden'; return }
    const [before, middle, after] = way ? way.map((p) => new THREE.Vector3(...at(p)!)) : [new THREE.Vector3(...from), new THREE.Vector3(...from).lerp(new THREE.Vector3(...to), 0.5), new THREE.Vector3(...to)]
    group.current.position.copy(middle)
    let hidden = false
    if (ground) {
      const centre = new THREE.Vector3(...displayPos(ground)), out = middle.clone().sub(centre)
      hidden = out.dot(camera.position.clone().sub(centre)) < out.lengthSq()
    }
    const across = (p: THREE.Vector3, q: THREE.Vector3) => { const s = p.clone().project(camera), e = q.clone().project(camera); return [(e.x - s.x) * size.width / 2, (s.y - e.y) * size.height / 2] }
    // A short line leaves no room between the names of its ends.
    if (Math.hypot(...across(new THREE.Vector3(...from), new THREE.Vector3(...to))) < 90) hidden = true
    const [dx, dy] = across(before, after)
    arrow.current.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`
    tag.current.style.visibility = hidden ? 'hidden' : 'visible'
  })
  return (
    <group ref={group}>
      <Html zIndexRange={[7, 1]} style={{ pointerEvents: 'none' }}>
        <span ref={tag} className="op-tag route" style={{ color, visibility: 'hidden' }}><span ref={arrow} aria-hidden>➤</span>{name}</span>
      </Html>
    </group>
  )
}

export const agoText = (at: number) => { const m = Math.floor((Date.now() - at) / 60_000); return m < 1 ? 'just now' : `${m} min ago` }

/** Where a member said they were, with an arrow along the way between their last two positions. */
function FriendTag({ friend: f }: { friend: Friend }) {
  const group = useRef<THREE.Group>(null)
  const arrow = useRef<HTMLSpanElement>(null)
  const id = markOfFriend(f)?.id
  const selected = useNavStore((s) => s.selectedBodyId === id)
  useFrame(({ camera, size }) => {
    const now = markOfFriend(f)
    if (group.current) group.current.visible = Boolean(now)
    if (!now || !group.current) return
    const here = new THREE.Vector3(...projectPlace(now))
    group.current.position.copy(here)
    if (!arrow.current) return
    const was = markOfFriend(f, 'before')
    const from = was && new THREE.Vector3(...projectPlace(was)).project(camera), to = here.project(camera)
    const dx = from ? (to.x - from.x) * size.width : 0, dy = from ? (from.y - to.y) * size.height : 0
    // Too close together on the screen to tell a direction.
    arrow.current.style.display = Math.hypot(dx, dy) < 4 ? 'none' : 'inline-block'
    arrow.current.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`
  })
  const mark = markOfFriend(f)
  if (!mark || !f.fix) return null
  return (
    <group ref={group} position={projectPlace(mark)}>
      <Html zIndexRange={[9, 3]} style={{ pointerEvents: 'none' }}>
        <button type="button" className="op-tag friend" data-selected={selected} style={{ color: f.status === 'Need help' ? '#ff8f5a' : FRIEND_COLOR }}
          title={`${f.callsign}: ${f.status}\nSent with /showlocation, ${agoText(f.fix.at)}${f.before ? '\nThe arrow is an estimate from their last two positions' : ''}`}
          onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); useNavStore.getState().setSelectedBodyId(selected ? null : mark.id) }}>
          {f.before && <span ref={arrow} aria-hidden>➤</span>}{f.callsign} · {agoText(f.fix.at)}
        </button>
      </Html>
    </group>
  )
}
export function Friends() {
  const crew = useLive((s) => s.crew), you = useLive((s) => s.you)
  const [, tick] = useState(0)
  // Ages go up, and old positions go away.
  useEffect(() => { if (!crew.some((f) => f.fix)) return; const t = setInterval(() => tick((n) => n + 1), 15_000); return () => clearInterval(t) }, [crew])
  return <>{crew.filter((f) => f.id !== you && f.fix).map((f) => <FriendTag key={f.id} friend={f} />)}</>
}

/** Names of the plan's points and sectors, and its area when that is out in space. */
export function OperationMarks() {
  const plan = useOpenPlan()
  const me = useMe()
  const system = useSystemStore((s) => s.systemId)
  if (!plan) return null
  const { zone } = plan
  const onMine = new Set(plan.routes.filter((r) => me && r.members.includes(me.id)).flatMap((r) => r.stops))
  return (
    <>
      {plan.routes.map((r) => {
        const legs = legsOf(plan, r, system), color = routeColor(plan, r, me?.id), space = legs.filter((l) => !overGround(l))
        const who = plan.members.filter((m) => r.members.includes(m.id)).map(callsign).join(', ')
        return legs.length > 0 && (
          <Fragment key={r.id}>
            {space.length > 0 && <SpaceLegs key={space.length} legs={space} color={color} />}
            <RouteTag leg={legs[0]} color={color} name={who ? `${r.name} · ${who}` : r.name} />
          </Fragment>
        )
      })}
      {plan.points.filter((p) => p.system === system).map((p) => { const mark = markOf(p); return mark && <Tag key={p.id} mark={mark} mine={onMine.has(p.id)} note={p.note} /> })}
      {plan.sectors.filter((s) => s.system === system).map((s) => {
        const mark = markOfSector(s), who = plan.members.filter((m) => m.sectors.includes(s.id)).map((m) => m.callsign).filter(Boolean).join(', ')
        return mark && <Tag key={s.id} mark={mark} mine={Boolean(me?.sectors.includes(s.id))} note={who} />
      })}
      {zone && !zone.body && zone.system === system && (
        <mesh position={projectWorldPoint(zone.km.map((v) => v * 1000) as Km)} raycast={none} renderOrder={6.5}>
          <sphereGeometry args={[zone.radiusKm / SCENE_KM_PER_UNIT, 32, 20]} />
          <meshBasicMaterial color={ZONE_COLOR} wireframe transparent opacity={0.25} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
    </>
  )
}
