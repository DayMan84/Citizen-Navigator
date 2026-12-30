import { useLayoutEffect, useRef } from 'react'
import { NameButton } from '@/components/NameButton'
import { SERVICE, reportHere, undoReport, useDanger } from '@/store/dangerStore'
import { useOverlayStore } from '@/store/overlayStore'

const CONTROLS = ['Scroll to zoom', 'Double-click to fly to an object', 'Hold left mouse to rotate', 'Hold right mouse to pan', 'Left-click to select an object', 'Right-click for context menu']

/** Reports of an attack where the player is. Each waits a few seconds on the map, where it can be cancelled. */
function Reports() {
  const own = useDanger((s) => s.own)
  return (
    <div className="map-reports" role="group" aria-label="Reports">
      <button type="button" className="ovl-chip" onClick={() => reportHere('pvp')}>Report PvP here</button>
      <button type="button" className="ovl-chip" onClick={() => reportHere('griefing')}>Report griefing here</button>
      {(own.length > 0 || SERVICE) && <button type="button" className="ovl-chip" onClick={() => void undoReport()}>Undo last report</button>}
    </div>
  )
}

/** The top left corner of the map: the button for the map controls, the object in focus, and how to move the map. */
export function MapCorner({ focus, help }: { focus?: string; /** With the button and the controls. */ help: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const shown = useOverlayStore((s) => s.showMapHelp)
  const set = useOverlayStore((s) => s.set)
  // The ore legend and the seatbelt switch stand below it, however tall it is, and the position block keeps to the right of it.
  useLayoutEffect(() => {
    const el = root.current, map = el?.parentElement
    if (!el || !map) return
    // It is as wide as the map, so what stands in it tells how far it reaches.
    const parts = [...el.querySelectorAll('.map-help-btn, .map-focus-chip, .map-hint')]
    const watch = new ResizeObserver(() => {
      map.style.setProperty('--corner', `${el.getBoundingClientRect().height}px`)
      map.style.setProperty('--corner-right', `${Math.max(0, ...parts.map((p) => p.getBoundingClientRect().right)) - map.getBoundingClientRect().left}px`)
    })
    for (const e of [el, map, ...parts]) watch.observe(e)
    return () => { watch.disconnect(); map.style.removeProperty('--corner'); map.style.removeProperty('--corner-right') }
  }, [focus, help, shown])
  return (
    <div className="map-top" ref={root}>
      <div>
        {help && (
          <NameButton side="right" name="Map controls" note={shown ? 'Click to hide' : 'Click to show'} className="map-help-btn" aria-expanded={shown} aria-controls="map-help" onClick={() => set({ showMapHelp: !shown })}>
            <svg viewBox="0 0 20 20" aria-hidden><path d="M10 2.5a4.5 4.5 0 0 1 4.5 4.5v6a4.5 4.5 0 0 1-9 0V7A4.5 4.5 0 0 1 10 2.5z M10 5.5v3" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
          </NameButton>
        )}
        {focus && <div className="map-focus-chip">{focus}</div>}
      </div>
      {help && shown && (
        <div className="map-hint" id="map-help">
          <ul>{CONTROLS.map((line) => <li key={line}>{line}</li>)}</ul>
          <Reports />
        </div>
      )}
    </div>
  )
}
