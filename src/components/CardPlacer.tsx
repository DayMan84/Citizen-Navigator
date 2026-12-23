import { useRef, type PointerEvent } from 'react'
import type { Grip } from '../../electron/services/cardPlacement'

const CORNERS = ['tl', 'tr', 'bl', 'br'] as const

/** Handles over the flight card while it is being placed. The window itself moves, so drags use screen coordinates. */
export function CardPlacer() {
  const drag = useRef<{ grip: Grip; x: number; y: number } | null>(null)
  const grab = (grip: Grip) => (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { grip, x: e.screenX, y: e.screenY }
    window.scNav.dragCard({ phase: 'start', grip, dx: 0, dy: 0 })
  }
  const send = (phase: 'move' | 'end') => (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    e.stopPropagation()
    if (phase === 'end') drag.current = null
    window.scNav.dragCard({ phase, grip: d.grip, dx: e.screenX - d.x, dy: e.screenY - d.y })
  }
  const handlers = (grip: Grip) => ({
    onPointerDown: grab(grip),
    onPointerMove: send('move'),
    onPointerUp: send('end'),
    onPointerCancel: send('end'),
  })
  return (
    <div className="card-placer" {...handlers('move')}>
      {CORNERS.map((c) => <div key={c} className={`card-grip ${c}`} {...handlers(c)} />)}
      <div className="card-placer-bar" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" onClick={() => void window.scNav.setCardPlacing(false)}>Done</button>
        <button type="button" onClick={() => void window.scNav.setInteractive(true)}>Map</button>
      </div>
    </div>
  )
}
