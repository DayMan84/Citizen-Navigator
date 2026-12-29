import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { SCENE_KM_PER_UNIT, getBody } from '@/data/stanton'
import { displayPos, projectPlace, projectWorldPoint } from '@/map/localView'
import { toGlobe } from '@/nav/globeView'
import { useNavStore } from '@/store/navStore'
import { SECTOR_COLOR, markOf, markOfSector, useMe, useOpenPlan, type Mark } from '@/store/opsStore'
import { FRIEND_COLOR, markOfFriend, useLive, type Friend } from '@/store/liveStore'
import { useSystemStore } from '@/store/systemStore'
import { atDegrees, type Sector, type Zone } from '../../server/ops'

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

function Lines({ points, color, scale, opacity = 0.9 }: { points: number[]; color: string; scale: number; opacity?: number }) {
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
  const ring = useMemo(() => (zone && zone.body === bodyId && zone.system === system ? zoneEdge(zone, bodyKm) : []), [zone, bodyId, bodyKm, system])
  // The flight card only draws when asked.
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [mine, others, ring, invalidate])
  return (
    <>
      {others.length > 0 && <Lines points={others} color={SECTOR_COLOR} scale={radius * 1.004} opacity={own?.length ? 0.45 : 0.9} />}
      {mine.length > 0 && <Lines points={mine} color="#6ee7a0" scale={radius * 1.0045} />}
      {ring.length > 0 && <Lines points={ring} color={ZONE_COLOR} scale={radius * 1.0045} />}
    </>
  )
}

function Tag({ mark, mine, note }: { mark: Mark; mine: boolean; note?: string }) {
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
        <button ref={tag} type="button" className={`op-tag ${mark.icon}`} data-selected={selected} style={{ color: mine ? '#6ee7a0' : mark.color }} title={[mark.name, note].filter(Boolean).join('\n')}
          onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); useNavStore.getState().setSelectedBodyId(selected ? null : mark.id) }}>
          {mark.name}
        </button>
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
  return (
    <>
      {plan.points.filter((p) => p.system === system).map((p) => { const mark = markOf(p); return mark && <Tag key={p.id} mark={mark} mine={false} note={p.note} /> })}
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
