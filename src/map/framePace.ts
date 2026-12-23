import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'

/** Least time between frames, in ms: about 60 a second while the view moves, and 30 while it rests. */
export const MOVING_MS = 13
export const RESTING_MS = 30
/** Stays quick for this long after the last movement, so a drag never drops to the slow pace half way. */
const SETTLE_MS = 700

/** Whether to draw on this screen refresh. Whole refreshes are skipped, so motion stays even on fast screens. */
export class Pace {
  private drawn = -Infinity
  private moved = -Infinity
  /** Something is moving: the pointer, the wheel or the camera. */
  stir(now: number) { this.moved = now }
  get moving() { return this.drawn - this.moved < SETTLE_MS }
  due(now: number) {
    const gap = now - this.moved < SETTLE_MS ? MOVING_MS : RESTING_MS
    if (now - this.drawn < gap) return false
    this.drawn = now
    return true
  }
}

/** The pace of the map on screen. The clouds read it to know when they can rest too. */
export const pace = new Pace()

/** Draws the map at a sensible rate instead of as fast as the screen allows, and not at all while `paused`. Needs a canvas with frameloop "never". */
export function FramePace({ paused }: { paused: boolean }) {
  const advance = useThree((s) => s.advance)
  const get = useThree((s) => s.get)
  useEffect(() => {
    if (paused) return
    const canvas = get().gl.domElement
    const stir = () => pace.stir(performance.now())
    const events = ['pointerdown', 'pointermove', 'wheel'] as const
    for (const name of events) canvas.addEventListener(name, stir, { passive: true })
    const at = new THREE.Vector3()
    const facing = new THREE.Quaternion()
    // Carries on from the clock's own time, so nothing jumps after a pause.
    let time = get().clock.elapsedTime
    let last = performance.now()
    stir()
    let frame = requestAnimationFrame(function loop(now) {
      frame = requestAnimationFrame(loop)
      if (!pace.due(now)) return
      time += Math.max(now - last, 0) / 1000
      last = now
      advance(time)
      const { camera, controls } = get()
      const target = (controls as { target?: THREE.Vector3 } | null)?.target
      const reach = target ? Math.max(camera.position.distanceTo(target), 1e-9) : 1
      // Flights and follow mode move the camera without the mouse.
      if (at.distanceTo(camera.position) / reach > 5e-4 || facing.angleTo(camera.quaternion) > 5e-4) pace.stir(now)
      at.copy(camera.position)
      facing.copy(camera.quaternion)
    })
    return () => {
      cancelAnimationFrame(frame)
      for (const name of events) canvas.removeEventListener(name, stir)
    }
  }, [paused, advance, get])
  return null
}
