import { useEffect, useMemo, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { useShallow } from 'zustand/react/shallow'
import { SCENE_KM_PER_UNIT } from '@/data/stanton'
import { projectWorldPoint } from '@/map/localView'
import { Lines, Tag, zoneEdge } from '@/map/operation'
import { isWhole } from '@/nav/adventure'
import { mapPlaceOf, marksOf, useAdventures } from '@/store/adventureStore'
import { useSystemStore } from '@/store/systemStore'

const none = () => undefined
/** What the open expedition shows on this map. Hidden destinations are never among it. */
function useMarks() {
  const state = useAdventures(useShallow(({ list, openId, editing, runs }) => ({ list, openId, editing, runs })))
  const system = useSystemStore((s) => s.systemId)
  return useMemo(() => marksOf(state).filter((m) => m.place.system === system), [state, system])
}

/** Search areas on one world's ground. Goes inside the group that turns with it. */
export function ExpeditionGround({ bodyId, bodyKm, radius }: { bodyId: string; bodyKm: number; radius: number }) {
  const marks = useMarks()
  const rings = useMemo(() => marks.filter((m) => m.radiusKm && m.place.body === bodyId && !isWhole(m.place)).map((m) => ({ key: m.key, color: m.color, points: zoneEdge({ km: m.place.km, radiusKm: m.radiusKm! }, bodyKm) })), [marks, bodyId, bodyKm])
  // The flight card only draws when asked.
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [rings, invalidate])
  return <>{rings.map((r) => <Lines key={r.key} points={r.points} color={r.color} scale={radius * 1.0048} />)}</>
}

export function ExpeditionMarks() {
  const marks = useMarks()
  // Worlds turn on, and labels look their place up when they are drawn.
  const [, tick] = useState(0)
  useEffect(() => { if (!marks.length) return; const t = setInterval(() => tick((n) => n + 1), 15_000); return () => clearInterval(t) }, [marks])
  return (
    <>
      {marks.map((m) => {
        const place = mapPlaceOf(m)
        return place && <Tag key={m.key} mark={{ ...place, icon: 'destination' }} mine={false} />
      })}
      {marks.filter((m) => m.radiusKm && !m.place.body).map((m) => (
        <mesh key={m.key} position={projectWorldPoint(m.place.km.map((v) => v * 1000) as [number, number, number])} raycast={none} renderOrder={6.5}>
          <sphereGeometry args={[m.radiusKm! / SCENE_KM_PER_UNIT, 24, 16]} />
          <meshBasicMaterial color={m.color} wireframe transparent opacity={0.25} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </>
  )
}
