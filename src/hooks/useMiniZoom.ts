import { useEffect, useRef, useState } from 'react'
import { heightScale, stepScale } from '@/nav/globeView'

/** A manual range lives only on this flight card and this world. */
export function useMiniZoom(bodyId: string | undefined, radiusKm: number, normal: number,
  radar: number | undefined, available: boolean, animate: boolean) {
  const [manual, setManual] = useState<number | null>(null)
  const height = available ? heightScale(radar, radiusKm) : null
  const automatic = height ?? normal
  const target = available ? manual ?? automatic : normal
  const mode = !available ? null : manual != null ? 'MAN' : height != null ? 'AGL' : null
  const current = useRef(automatic)
  useEffect(() => { current.current = automatic }, [automatic])
  useEffect(() => { setManual(null) }, [bodyId])
  useEffect(() => {
    if (!available) return
    return window.scNav?.onCommand(command => {
      if (command === 'mini-zoom-reset') setManual(null)
      if (command === 'mini-zoom-in' || command === 'mini-zoom-out') {
        setManual(last => stepScale(last ?? current.current, radiusKm, command === 'mini-zoom-in'))
      }
    })
  }, [available, radiusKm])

  // Ease in log space so each doubling takes the same fraction of the move.
  const [shown, setShown] = useState(target)
  const scale = useRef(target)
  const world = useRef(bodyId)
  const goal = useRef(target)
  const frame = useRef<number | null>(null)
  useEffect(() => {
    goal.current = target
    if (!animate || world.current !== bodyId) {
      world.current = bodyId
      if (frame.current != null) cancelAnimationFrame(frame.current)
      frame.current = null
      scale.current = target
      setShown(target)
      return
    }
    // A continuous stream of radar updates should steer the same animation.
    if (frame.current != null || target === scale.current) return
    let previous = performance.now()
    frame.current = requestAnimationFrame(function step(now) {
      const dt = Math.min(50, Math.max(0, now - previous))
      previous = now
      const gap = Math.log(goal.current / scale.current)
      if (Math.abs(gap) < 0.002) {
        frame.current = null
        scale.current = goal.current
      } else {
        scale.current *= Math.exp(gap * (1 - Math.exp(-dt / 115)))
        frame.current = requestAnimationFrame(step)
      }
      setShown(scale.current)
    })
  }, [bodyId, target, animate])
  useEffect(() => () => {
    if (frame.current != null) cancelAnimationFrame(frame.current)
    frame.current = null
  }, [])
  return { scale: animate && world.current === bodyId ? shown : target, mode }
}
