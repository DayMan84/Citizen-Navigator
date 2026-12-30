import { useState, type SyntheticEvent } from 'react'
import { FUNNEL } from '@/components/MapToolbar'
import { toggleWindow, useWindows } from '@/store/mapWindows'
import { useOverlayStore } from '@/store/overlayStore'
import { usePassengers } from '@/store/passengerStore'

/** The windows that open from the right of the map, from top to bottom. Search, filters and settings stay in the footer. Icons are our own drawings. */
const SIDE_TABS = [
  ['bookmarks', 'Bookmarks', 'M5 8H14V21L9.5 17.5 5 21Z M9 4H18V17'],
  ['routes', 'Routes', 'M7.5 19A2.5 2.5 0 1 1 2.5 19A2.5 2.5 0 1 1 7.5 19Z M21.5 5A2.5 2.5 0 1 1 16.5 5A2.5 2.5 0 1 1 21.5 5Z M7.5 19H16A3.5 3.5 0 0 0 16 12H8A3.5 3.5 0 0 1 8 5H16.5'],
  ['ops', 'Operations', 'M5 21V3 M5 4H19L15.5 8.5 19 13H5'],
  ['missions', 'Missions', 'M12 3 20 6V11C20 16 17 19.5 12 21.5C7 19.5 4 16 4 11V6Z M8.5 12 11 14.5 15.5 9.5'],
  ['expeditions', 'Expeditions', 'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12Z M16 8 13.7 13.7 8 16 10.3 10.3Z'],
  ['journal', 'Journal', 'M12 6.5C10 4.5 6.5 4 3 4.5V18.5C6.5 18 10 18.5 12 20.5C14 18.5 17.5 18 21 18.5V4.5C17.5 4 14 4.5 12 6.5V20.5'],
  ['caves', 'Caves', 'M2 20 6 9 10 5 13 7 16 4 19 10 22 20H16V16A4 4 0 0 0 8 16V20Z'],
  ['passengers', 'Passenger flights', 'M12 6.5A2.5 2.5 0 1 1 7 6.5A2.5 2.5 0 1 1 12 6.5Z M5 21V15A4.5 4.5 0 0 1 14 15V21 M17.5 16V4 M13.5 8 17.5 4 21.5 8'],
] as const

/** The counterpart of the map tools at the left. Each icon switches its window on or off, and is lit while it is open. Panels leave room for it, see `--side`. */
export function MapSideBar({ beside }: { /** Next to the map and not over it. */ beside: boolean }) {
  const open = useWindows((s) => s.open)
  const passengers = useOverlayStore((s) => s.passengers)
  const note = usePassengers((s) => s.note)
  const tabs = passengers ? SIDE_TABS : SIDE_TABS.filter(([id]) => id !== 'passengers')
  // Outside the rail, which would cut it off, and above the open panels.
  const [tip, setTip] = useState<{ name: string; right: number; y: number } | null>(null)
  const hide = () => setTip(null)
  const show = (name: string) => (e: SyntheticEvent<HTMLButtonElement>) => {
    const row = e.currentTarget.closest('.map-row')?.getBoundingClientRect()
    const rail = e.currentTarget.parentElement?.getBoundingClientRect()
    const b = e.currentTarget.getBoundingClientRect()
    if (row && rail) setTip({ name, right: row.right - rail.left + 8, y: b.top + b.height / 2 - row.top })
  }
  return (
    <>
      <nav className={`map-tools map-side ${beside ? 'beside' : ''}`} aria-label="Windows" onScroll={hide}>
        {tabs.map(([id, name, shape]) => (
          <button
            key={id}
            type="button"
            className={`${open.includes(id) ? 'active' : ''} ${id === 'passengers' && note?.ready ? 'ready' : ''}`}
            aria-label={name}
            aria-description={id === 'passengers' ? note?.text : undefined}
            aria-expanded={open.includes(id)}
            onClick={() => toggleWindow(id)}
            onMouseEnter={show(name)}
            onMouseLeave={hide}
            onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) show(name)(e) }}
            onBlur={hide}
          >
            {/* The same line width as the tools, whose icons are drawn on a grid of 20. */}
            <svg viewBox="0 0 24 24" aria-hidden><path d={shape} fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>
          </button>
        ))}
        {/* The map tools, which have it otherwise, make way for the survey and caves. */}
        {beside && (
          <button type="button" className={open.includes('filters') ? 'active' : ''} aria-label="Filters" aria-expanded={open.includes('filters')} onClick={() => toggleWindow('filters')} onMouseEnter={show('Filters')} onMouseLeave={hide} onBlur={hide}>
            <svg viewBox="0 0 20 20" aria-hidden><path d={FUNNEL} fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
          </button>
        )}
      </nav>
      {tip && <span className="map-side-tip" style={{ right: tip.right, top: tip.y }} aria-hidden>{tip.name}{tip.name === 'Passenger flights' && note && <small>{note.text}</small>}</span>}
    </>
  )
}
