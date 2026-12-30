import { useState, type SyntheticEvent } from 'react'

/** The tabs at the right of the map, from top to bottom. Search, filters and settings stay in the footer. Icons are our own drawings. */
const SIDE_TABS = [
  ['bookmarks', 'Bookmarks', 'M5 8H14V21L9.5 17.5 5 21Z M9 4H18V17'],
  ['notes', 'Notes', 'M5 3H15L19 7V21H5Z M15 3V7H19 M8.5 11.5H15.5 M8.5 15.5H13.5'],
  ['routes', 'Routes', 'M7.5 19A2.5 2.5 0 1 1 2.5 19A2.5 2.5 0 1 1 7.5 19Z M21.5 5A2.5 2.5 0 1 1 16.5 5A2.5 2.5 0 1 1 21.5 5Z M7.5 19H16A3.5 3.5 0 0 0 16 12H8A3.5 3.5 0 0 1 8 5H16.5'],
  ['ops', 'Operations', 'M5 21V3 M5 4H19L15.5 8.5 19 13H5'],
  ['missions', 'Missions', 'M12 3 20 6V11C20 16 17 19.5 12 21.5C7 19.5 4 16 4 11V6Z M8.5 12 11 14.5 15.5 9.5'],
  ['expeditions', 'Expeditions', 'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12Z M16 8 13.7 13.7 8 16 10.3 10.3Z'],
  ['journal', 'Journal', 'M12 6.5C10 4.5 6.5 4 3 4.5V18.5C6.5 18 10 18.5 12 20.5C14 18.5 17.5 18 21 18.5V4.5C17.5 4 14 4.5 12 6.5V20.5'],
  ['guide', 'Field guide', 'M5 19C3 10 8 4 20 4C20.5 15 15 20.5 7.5 17.5 M4 21C6 16 9.5 12 14.5 9.5'],
  ['caves', 'Caves', 'M2 20 6 9 10 5 13 7 16 4 19 10 22 20H16V16A4 4 0 0 0 8 16V20Z'],
] as const

export type SideTab = (typeof SIDE_TABS)[number][0]

/** The counterpart of the map tools at the left. Panels leave room for it, see `--side`. */
export function MapSideBar({ open, beside, onPick }: { open: string; /** Next to the map and not over it. */ beside: boolean; onPick: (tab: SideTab) => void }) {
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
      <nav className={`map-tools map-side ${beside ? 'beside' : ''}`} aria-label="Map tabs" onScroll={hide}>
        {SIDE_TABS.map(([id, name, shape]) => (
          <button
            key={id}
            type="button"
            className={open === id ? 'active' : ''}
            aria-label={name}
            aria-expanded={open === id}
            onClick={() => onPick(id)}
            onMouseEnter={show(name)}
            onMouseLeave={hide}
            onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) show(name)(e) }}
            onBlur={hide}
          >
            {/* The same line width as the tools, whose icons are drawn on a grid of 20. */}
            <svg viewBox="0 0 24 24" aria-hidden><path d={shape} fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>
          </button>
        ))}
      </nav>
      {tip && <span className="map-side-tip" style={{ right: tip.right, top: tip.y }} aria-hidden>{tip.name}</span>}
    </>
  )
}
