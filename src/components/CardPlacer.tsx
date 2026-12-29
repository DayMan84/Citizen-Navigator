import { useRef, type PointerEvent } from 'react'
import { changeSetup, currentShip, useCockpit } from '@/store/cockpitStore'
import type { Grip } from '../../electron/services/cardPlacement'

const CORNERS = ['tl', 'tr', 'bl', 'br'] as const

/** Whether the place being chosen is for the ship on screen, or for every ship without its own. */
export function ScopeButton({ onOnly }: { onOnly: (only: boolean) => void }) {
  const ship = useCockpit((s) => s.editing ?? s.flown)
  const only = useCockpit((s) => s.only)
  if (!ship) return <small>For every ship. Fly one with telemetry on to place it for that ship.</small>
  const pick = (next: boolean) => { useCockpit.setState({ only: next }); onOnly(next) }
  return (
    <span className="scope-pick" role="group" aria-label="Place for">
      <button type="button" aria-pressed={only} onClick={() => pick(true)}>{ship.key === 'foot' ? 'On foot only' : `${ship.name} only`}</button>
      <button type="button" aria-pressed={!only} onClick={() => pick(false)}>Every ship</button>
    </span>
  )
}

/** Notes that the card has its own place in this ship, so the settings can list it. */
function noteMoved(only: boolean) {
  const ship = currentShip()
  if (ship) changeSetup(ship, { moved: only || undefined })
}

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
    if (phase === 'end') {
      drag.current = null
      noteMoved(useCockpit.getState().only)
    }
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
        <ScopeButton onOnly={(only) => { window.scNav.setCardOnly?.(only); noteMoved(only) }} />
        <button type="button" onClick={() => void window.scNav.setCardPlacing(false)}>Done</button>
        <button type="button" onClick={() => void window.scNav.setInteractive(true)}>Map</button>
      </div>
    </div>
  )
}
