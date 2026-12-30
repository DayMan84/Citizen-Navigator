import { useLayoutEffect, useRef } from 'react'
import { useOverlayStore } from '@/store/overlayStore'

/** The top left corner of the map: the button for the map controls, the object in focus, and how to move the map. */
export function MapCorner({ focus, near, help }: { focus?: string; /** Close to a world, and not in the system view. */ near: boolean; /** With the button and the controls. */ help: boolean }) {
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
          <button type="button" className="map-help-btn" title={shown ? 'Hide map controls' : 'Show map controls'} aria-expanded={shown} aria-controls="map-help" onClick={() => set({ showMapHelp: !shown })}>
            <svg viewBox="0 0 20 20" aria-hidden><path d="M10 2.5a4.5 4.5 0 0 1 4.5 4.5v6a4.5 4.5 0 0 1-9 0V7A4.5 4.5 0 0 1 10 2.5z M10 5.5v3" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
            <span>{shown ? 'Hide map controls' : 'Show map controls'}</span>
          </button>
        )}
        {focus && <div className="map-focus-chip">{focus}</div>}
      </div>
      {help && shown && (
        <div className="map-hint" id="map-help">
          {near ? 'Scroll to zoom · drag to orbit · System view returns to the star' : 'Scroll to zoom · double-click to fly to an object'}
        </div>
      )}
    </div>
  )
}
