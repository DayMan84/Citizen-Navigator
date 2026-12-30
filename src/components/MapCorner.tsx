import { useLayoutEffect, useRef } from 'react'
import { useOverlayStore } from '@/store/overlayStore'

const CONTROLS = ['Scroll to zoom', 'Double-click to fly to an object', 'Hold left mouse to rotate', 'Hold right mouse to pan', 'Left-click to select an object', 'Right-click for context menu']

/** The top left corner of the map: the button for the map controls, the object in focus, and how to move the map. */
export function MapCorner({ focus, help }: { focus?: string; /** With the button and the controls. */ help: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const shown = useOverlayStore((s) => s.showMapHelp)
  const set = useOverlayStore((s) => s.set)
  // The ore legend and the seatbelt switch stand below it, however tall it is.
  useLayoutEffect(() => {
    const el = root.current, map = el?.parentElement
    if (!el || !map) return
    const watch = new ResizeObserver(() => map.style.setProperty('--corner', `${el.getBoundingClientRect().height}px`))
    watch.observe(el)
    return () => { watch.disconnect(); map.style.removeProperty('--corner') }
  }, [])
  return (
    <div className="map-top" ref={root}>
      <div>
        {help && (
          <button type="button" className="map-help-btn" title={shown ? 'Hide map controls' : 'Show map controls'} aria-label="Map controls" aria-expanded={shown} aria-controls="map-help" onClick={() => set({ showMapHelp: !shown })}>
            <svg viewBox="0 0 20 20" aria-hidden><path d="M10 2.5a4.5 4.5 0 0 1 4.5 4.5v6a4.5 4.5 0 0 1-9 0V7A4.5 4.5 0 0 1 10 2.5z M10 5.5v3" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
          </button>
        )}
        {focus && <div className="map-focus-chip">{focus}</div>}
      </div>
      {help && shown && (
        <ul className="map-hint" id="map-help">{CONTROLS.map((line) => <li key={line}>{line}</li>)}</ul>
      )}
    </div>
  )
}
