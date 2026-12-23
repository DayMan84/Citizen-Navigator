import { useEffect, useRef, useState } from 'react'
import type { Vector3 } from 'three'

type Pose = { body?: string; player: Vector3 | null; heading: number | null }

// The instrument values, route and arrival tests always use the latest data.
// Only the displayed marker and the globe under it share this interpolation.
export function useFlightPose(body: string | undefined, player: Vector3 | null,
  heading: number | null, radiusKm: number, enabled: boolean) {
  const [pose,setPose] = useState<Pose>({body,player,heading})
  const shown = useRef(pose)
  useEffect(() => {
    const from = shown.current
    const start = from.player
    const finish = () => setPose(shown.current = {body,player,heading})
    if (!enabled || !player || !start || body !== from.body ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish()
      return
    }
    const metres = start.distanceTo(player)*radiusKm*1000
    const delta = heading == null || from.heading == null ? 0 : (heading-from.heading+540)%360-180
    if (metres > 2000 || (metres < 0.01 && Math.abs(delta)<0.05)) {
      finish()
      return
    }
    const duration = metres > 250 ? 430 : 155
    const begin = performance.now()
    let last = -Infinity
    let id = requestAnimationFrame(function animate(now){
      const t = Math.max(0,(now-begin)/duration)
      if (t >= 1) return finish()
      id = requestAnimationFrame(animate)
      if (now-last < 13) return
      last = now
      const fraction = metres > 250 ? 1-(1-t)**3 : t
      const turn = from.heading == null || heading == null ? heading :
        (from.heading+delta*Math.min(1,(now-begin)/150)+360)%360
      setPose(shown.current = {body,player:start.clone().lerp(player,fraction).normalize(),heading:turn})
    })
    return () => cancelAnimationFrame(id)
  },[body,player,heading,radiusKm,enabled])
  return enabled && player && pose.player && body === pose.body ? pose : {body,player,heading}
}
