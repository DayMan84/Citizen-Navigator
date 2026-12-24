import { useEffect, useRef, useState } from 'react'
import { advanceFold } from '@/nav/cardFold'
import { create } from 'zustand'
import type { Frame } from '../../electron/services/telemetry'

/** Whether the player has settled in at a station or city. Set with the arrival titles, which it waits for. */
export const useHub = create<{
  folded: boolean
  /** The last good readings, shown while the folded card waits out a gap in them. */
  held?: Frame
}>(() => ({ folded: false }))

/** Runs 0 to 1 as the card folds, and back as it opens. Jumps straight there with motion off. */
export function useFold(folded: boolean, motion: boolean, slower = 1) {
  const [t, setT] = useState(folded ? 1 : 0)
  const at = useRef(t)
  useEffect(() => {
    const goal = folded ? 1 : 0
    const go = (value: number) => setT((at.current = value))
    if (at.current === goal) return
    if (!motion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return go(goal)
    let previous = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      go(advanceFold(at.current, folded, now - previous, slower))
      previous = now
      if (at.current !== goal) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [folded, motion, slower])
  return t
}
