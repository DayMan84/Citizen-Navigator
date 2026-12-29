import { useEffect, useMemo, useState } from 'react'
import { Line } from '@react-three/drei'
import { TOUCHDOWN } from '@/nav/approach'
import { approachPlace, useApproaches } from '@/store/approachStore'
import { useSystemStore } from '@/store/systemStore'
import { projectPlace } from './localView'

/** The approach being looked at or flown, as a line through its gates. */
export function ApproachPath() {
  const system = useSystemStore((s) => s.systemId)
  const a = useApproaches((s) => s.preview ?? s.list.find((v) => v.id === s.active))
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!a) return
    const timer = window.setInterval(() => setTick((t) => t + 1), 500)
    return () => window.clearInterval(timer)
  }, [a])
  const points = useMemo(() => {
    if (!a || a.system !== system) return []
    return [...a.gates, TOUCHDOWN].flatMap((g) => { const place = approachPlace(a, g); return place ? [projectPlace(place)] : [] })
  }, [a, system, tick])
  if (points.length < 2) return null
  return <Line points={points} color="#7dffb2" lineWidth={2.5} transparent opacity={0.9} depthTest={false} />
}
