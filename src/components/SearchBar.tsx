import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { findPlace } from '@/data/stanton'
import { isSiteZoomable } from '@/map/poiFilters'
import { useNavStore } from '@/store/navStore'
import { usePlaces } from '@/store/placeStore'
import { useBookmarkStore, useSystemBookmarks } from '@/store/bookmarkStore'

type Props = {
  compact?: boolean
  /** When true, results render as a centered floating ARK panel over the map. */
  floatingResults?: boolean
}

export function SearchBar({ compact = false, floatingResults = true }: Props) {
  const [query, setQuery] = useState('')
  const [host, setHost] = useState<HTMLElement | null>(null)
  const ready = useNavStore((s) => s.ready)
  const appendPlaceAsWaypoint = useNavStore((s) => s.appendPlaceAsWaypoint)
  const setSelectedBodyId = useNavStore((s) => s.setSelectedBodyId)
  const setInfoOpen = useNavStore((s) => s.setInfoOpen)
  const requestFocus = useNavStore((s) => s.requestFocus)
  const placesRev = usePlaces((s) => s.rev)
  const results = useMemo(() => (ready ? findPlace(query) : []), [query, ready, placesRev])
  const bookmarks = useSystemBookmarks()
  const addBookmark = useBookmarkStore((s) => s.add)
  const removeBookmark = useBookmarkStore((s) => s.removePlace)
  const bookmarked = useMemo(() => new Set(bookmarks.map((b) => b.placeId)), [bookmarks])

  useEffect(() => {
    setHost(document.getElementById('ark-float-root'))
  }, [])

  const goTo = (place: (typeof results)[number]) => {
    setSelectedBodyId(place.id)
    setInfoOpen(true)
    if (place.kind === 'planet' || place.kind === 'moon') {
      requestFocus(place.id)
    } else if (isSiteZoomable(place) || place.containerId) {
      requestFocus(place.id, { mode: 'site' })
    }
    setQuery('')
  }

  const resultsPanel =
    floatingResults && query.trim().length > 0 ? (
      <div className="ark-float-panel ark-results">
        <div className="ark-results-head">
          <span>NAME</span>
          <span>TYPE</span>
          <span>{results.length} ITEMS FOUND</span>
        </div>
        {results.length === 0 ? (
          <div className="ark-empty-title ark-results-empty">NO MATCHES</div>
        ) : (
          <ul>
            {results.map((place) => (
              <li key={place.id}>
                <div className="search-row">
                  <button type="button" className="search-pick" onClick={() => goTo(place)}>
                    <span className="search-name">
                      {place.name.toUpperCase()}
                      {place.containerName ? (
                        <span className="search-sub"> IN {place.containerName.toUpperCase()}</span>
                      ) : null}
                      {place.qtMarker ? <span className="qt-badge">QT</span> : null}
                    </span>
                    <span className="search-kind">{String(place.poiType ?? place.shape ?? place.kind).toUpperCase()}</span>
                  </button>
                  <button
                    type="button"
                    className={`search-add ${bookmarked.has(place.id) ? 'on' : ''}`}
                    title={bookmarked.has(place.id) ? 'Remove bookmark' : 'Bookmark'}
                    onClick={() =>
                      bookmarked.has(place.id) ? removeBookmark(place.id) : addBookmark(place)
                    }
                  >
                    {bookmarked.has(place.id) ? '★' : '☆'}
                  </button>
                  <button
                    type="button"
                    className="search-add"
                    title="Add as waypoint leg"
                    onClick={() => {
                      appendPlaceAsWaypoint(place)
                      setQuery('')
                    }}
                  >
                    + WP
                  </button>
                  <button type="button" className="search-go" title="Go" onClick={() => goTo(place)}>
                    ▸
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    ) : null

  return (
    <div className={`search ark-search ${compact ? 'compact' : ''}`}>
      <div className="ark-search-row">
        <input
          className="search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={ready ? 'SEARCH OBJECTS…' : 'LOADING…'}
          spellCheck={false}
          disabled={!ready}
        />
        <span className="ark-search-icon" aria-hidden>
          ⌕
        </span>
      </div>
      {resultsPanel && host ? createPortal(resultsPanel, host) : null}
    </div>
  )
}
