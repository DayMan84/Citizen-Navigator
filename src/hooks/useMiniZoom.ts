import { useEffect, useRef, useState } from 'react'
import { heightScale, stepScale } from '@/nav/globeView'
import { Glide, SteadyHeight, settledGoal } from '@/nav/miniZoom'

/** How quickly the zoom moves by itself, and after a hotkey. */
const EASY = 2.5
const QUICK = 12
const QUICK_MS = 700

/**
 * A manual range lives only on this flight card and this world.
 * `radar` is null with zoom by height turned off, and undefined for a missed reading.
 */
export function useMiniZoom(bodyId: string | undefined, radiusKm: number, normal: number,
  radar: number | undefined | null, available: boolean, animate: boolean) {
  const [manual, setManual] = useState<number | null>(null)
  const steady = useRef(new SteadyHeight())
  const over = useRef(bodyId)
  if (over.current !== bodyId || !available || radar === null) {
    over.current = bodyId
    steady.current.clear()
  }
  const height = available && radar !== null
    ? heightScale(steady.current.update(radar, performance.now()) ?? undefined, radiusKm) : null
  const automatic = height ?? normal
  const goal = useRef(automatic)
  const wanted = available ? manual ?? automatic : normal
  // Only height is noisy. Everything else is followed exactly.
  const target = manual == null && height != null ? settledGoal(goal.current, wanted) : wanted
  const mode = !available ? null : manual != null ? 'MAN' : height != null ? 'AGL' : null
  const current = useRef(automatic)
  const quickUntil = useRef(0)
  useEffect(() => { current.current = automatic }, [automatic])
  useEffect(() => { setManual(null) }, [bodyId])
  useEffect(() => {
    if (!available) return
    return window.scNav?.onCommand(command => {
      if (!command.startsWith('mini-zoom-')) return
      quickUntil.current = performance.now() + QUICK_MS
      if (command === 'mini-zoom-reset') setManual(null)
      if (command === 'mini-zoom-in' || command === 'mini-zoom-out') {
        setManual(last => stepScale(last ?? current.current, radiusKm, command === 'mini-zoom-in'))
      }
    })
  }, [available, radiusKm])

  const [shown, setShown] = useState(target)
  const glide = useRef(new Glide(target))
  const world = useRef(bodyId)
  const frame = useRef<number | null>(null)
  useEffect(() => {
    goal.current = target
    if (!animate || world.current !== bodyId) {
      world.current = bodyId
      if (frame.current != null) cancelAnimationFrame(frame.current)
      frame.current = null
      glide.current.jump(target)
      setShown(target)
      return
    }
    // A continuous stream of radar updates should steer the same animation.
    if (frame.current != null || target === glide.current.scale) return
    let previous = performance.now()
    frame.current = requestAnimationFrame(function step(now) {
      const there = glide.current.step(goal.current, Math.max(0, now - previous), now < quickUntil.current ? QUICK : EASY)
      previous = now
      frame.current = there ? null : requestAnimationFrame(step)
      setShown(glide.current.scale)
    })
  }, [bodyId, target, animate])
  useEffect(() => () => {
    if (frame.current != null) cancelAnimationFrame(frame.current)
    frame.current = null
  }, [])
  return { scale: animate && world.current === bodyId ? shown : target, mode }
}
