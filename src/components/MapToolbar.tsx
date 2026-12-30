import { markHere } from '@/store/markerStore'
import { PinIcon } from './PersonalMarkers'
import { getBody } from '@/data/stanton'
import { useBookmarkStore, useSystemBookmarks } from '@/store/bookmarkStore'
import { useMapTools } from '@/store/mapToolsStore'
import { toggleWindow, useWindows } from '@/store/mapWindows'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'

export const FUNNEL = 'M3 4h14l-5.4 6.6V16.5l-3.2-1.8v-4.1z'

/** Vertical tool rail on the map: measure, lighting, labels, bookmark, reset camera, filters. */
export function MapToolbar() {
  const filtering = useWindows((s) => s.open.includes('filters'))
  const measuring = useMapTools((s) => s.measuring)
  const measureA = useMapTools((s) => s.measureA)
  const measureB = useMapTools((s) => s.measureB)
  const startMeasure = useMapTools((s) => s.startMeasure)
  const stopMeasure = useMapTools((s) => s.stopMeasure)
  const resetView = useMapTools((s) => s.resetView)
  const lighting = useOverlayStore((s) => s.lighting)
  const showLabels = useOverlayStore((s) => s.showLabels)
  const passengers = useOverlayStore((s) => s.passengers)
  const showTraffic = useOverlayStore((s) => s.showTraffic)
  const set = useOverlayStore((s) => s.set)
  const selectedId = useNavStore((s) => s.selectedBodyId)
  const bookmarks = useSystemBookmarks()
  const addBookmark = useBookmarkStore((s) => s.add)
  const removePlace = useBookmarkStore((s) => s.removePlace)
  const selected = selectedId ? getBody(selectedId) : undefined
  const marked = Boolean(selected && bookmarks.some((b) => b.placeId === selected.id))

  return (
    <>
      <div className="map-tools" role="toolbar" aria-label="Map tools">
        <button type="button" title="Mark my position · manage in Bookmarks" aria-label="Mark my position" onClick={markHere}>
          <PinIcon icon="Pin"/>
        </button>
        {window.scNav?.promptShowLocation && (
          <button type="button" title="Send /showlocation to the game once, to update my position" aria-label="Send /showlocation" onClick={() => void window.scNav.promptShowLocation()}>
            <svg viewBox="0 0 20 20" aria-hidden>
              <circle cx="10" cy="10" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <circle cx="10" cy="10" r="1.4" fill="currentColor" />
              <path d="M10 2v3.4M10 14.6V18M2 10h3.4M14.6 10H18" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>
        )}
        <button
          type="button"
          className={measuring ? 'active' : ''}
          title="Measure distance — click two objects (metric + AU)"
          onClick={() => (measuring ? stopMeasure() : startMeasure(selectedId ?? undefined))}
        >
          <svg viewBox="0 0 20 20" aria-hidden>
            <path d="M3 14 14 3l3 3L6 17z" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M6 11l1.5 1.5M8.5 8.5 10 10M11 6l1.5 1.5" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
        <button
          type="button"
          className={lighting === 'stellar' ? 'active' : ''}
          title={lighting === 'stellar' ? 'Stellar lighting (day / night) — switch to survey' : 'Survey lighting — switch to stellar day / night'}
          onClick={() => set({ lighting: lighting === 'stellar' ? 'survey' : 'stellar' })}
        >
          <svg viewBox="0 0 20 20" aria-hidden>
            <circle cx="10" cy="10" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M10 4.8a5.2 5.2 0 0 1 0 10.4z" fill="currentColor" />
          </svg>
        </button>
        <button
          type="button"
          className={showLabels ? 'active' : ''}
          title="Toggle overview labels. Hover or select a location to see its name."
          onClick={() => set({ showLabels: !showLabels })}
        >
          <svg viewBox="0 0 20 20" aria-hidden>
            <path d="M4 5h12M10 5v11" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
        {passengers && (
          <button
            type="button"
            className={showTraffic ? 'active' : ''}
            aria-pressed={showTraffic}
            aria-label="Passenger traffic"
            title={showTraffic ? 'Passenger traffic · hide the green glow' : 'Passenger traffic · show the green glow'}
            onClick={() => set({ showTraffic: !showTraffic })}
          >
            <svg viewBox="0 0 20 20" aria-hidden>
              <path d="M4.5 14.5C5 8 9 4.8 15.5 5M4.5 14.5C9 15.5 13 14.8 15.5 12.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <g fill="currentColor"><circle cx="4.5" cy="14.5" r="2.5" /><circle cx="15.5" cy="5" r="1.9" /><circle cx="15.5" cy="12.5" r="1.9" /></g>
            </svg>
          </button>
        )}
        <button
          type="button"
          className={marked ? 'active' : ''}
          disabled={!selected || selected.id.startsWith('pin:')}
          title={marked ? 'Remove bookmark' : 'Bookmark selected object'}
          onClick={() => selected && (marked ? removePlace(selected.id) : addBookmark(selected))}
        >
          <svg viewBox="0 0 20 20" aria-hidden>
            <path d="M6 3h8v14l-4-3-4 3z" fill={marked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </button>
        <button type="button" title="Reset camera" onClick={() => resetView()}>
          <svg viewBox="0 0 20 20" aria-hidden>
            <path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M14.5 3v3.5H11" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        </button>
        <button type="button" className={filtering ? 'active' : ''} title="Filters · choose what the map shows" aria-label="Filters" aria-expanded={filtering} onClick={() => toggleWindow('filters')}>
          <svg viewBox="0 0 20 20" aria-hidden><path d={FUNNEL} fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
        </button>
      </div>
      {measuring && (
        <div className="measure-banner">
          {!measureA
            ? 'MEASURE · click the first object'
            : !measureB
              ? `MEASURE · from ${getBody(measureA)?.name ?? '?'} — click the second object`
              : 'MEASURE · click another object to measure again'}
          <button type="button" onClick={() => stopMeasure()}>
            Done
          </button>
        </div>
      )}
    </>
  )
}
