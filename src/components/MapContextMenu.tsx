import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { OrePicker, ReportItems } from '@/components/ReportItems'
import { markPlace, markSurface } from '@/store/markerStore'
import { formatDistance, getBody } from '@/data/stanton'
import { currentGlobalPosition } from '@/nav/frames'
import { ExpeditionItems } from '@/components/ExpeditionItems'
import { OperationItems } from '@/components/OperationItems'
import { canMapInside, mapInside } from '@/store/caveStore'
import { submitSurface } from '@/store/placeStore'
import { SERVICE } from '@/store/dangerStore'
import { useBookmarkStore, useSystemBookmarks } from '@/store/bookmarkStore'
import { useMapTools } from '@/store/mapToolsStore'
import { useNavStore } from '@/store/navStore'
import { useDiscovered } from '@/map/known'
import { markDiscovered } from '@/store/journalStore'
import { useSystemStore } from '@/store/systemStore'
import { spotOfPlace, spotOfSurface, useGuide, writeAbout } from '@/store/guideStore'
import { hostOf, planHere } from '@/photo/photoStore'
import { isSystemId, systemName, type SystemId } from '@/data/systems'

/** Right-click menu for any map object: route start/destination, bookmarks, measuring, focus. */
export function MapContextMenu() {
  const menu = useMapTools((s) => s.contextMenu)
  const close = useMapTools((s) => s.closeContextMenu)
  const startMeasure = useMapTools((s) => s.startMeasure)
  const bookmarks = useSystemBookmarks()
  const addBookmark = useBookmarkStore((s) => s.add)
  const removePlace = useBookmarkStore((s) => s.removePlace)

  const [picking, setPicking] = useState(false)
  // Kept here, so that the menu finds room again when it grows.
  const [adding, setAdding] = useState(false)
  useEffect(() => { setPicking(false); setAdding(false) }, [menu])
  // Kept inside the window, however many entries there are.
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!menu || !box.current) return
    const { offsetWidth, offsetHeight, style } = box.current
    style.left = `${Math.max(4, Math.min(menu.x, window.innerWidth - offsetWidth - 4))}px`
    style.top = `${Math.max(4, Math.min(menu.y, window.innerHeight - offsetHeight - 4))}px`
  })

  useEffect(() => {
    if (!menu) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.map-ctx')) close()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown, true)
    }
  }, [menu, close])

  const place = menu ? getBody(menu.placeId) : undefined
  const found = useDiscovered(place)
  const wanted = useGuide((s) => s.picking)
  if (!menu || !place) return null
  const nav = useNavStore.getState()
  const spot = wanted && (menu.surface ? spotOfSurface(menu.surface) : spotOfPlace(place))
  const marked = bookmarks.some((b) => b.placeId === place.id)

  const run = (fn: () => void) => () => {
    fn()
    close()
  }

  if (picking && menu.surface) return (
    <div ref={box} className="map-ctx" onContextMenu={(e) => e.preventDefault()}>
      <div className="map-ctx-title">{getBody(menu.surface.bodyId)?.name}</div>
      <OrePicker surface={menu.surface} onBack={() => setPicking(false)} onCancel={close} run={run} />
    </div>
  )

  return (
    <div ref={box} className="map-ctx" onContextMenu={(e) => e.preventDefault()}>
      <div className="map-ctx-title">{place.name}</div>
      {wanted && spot && (
        <button type="button" className="map-ctx-jump" onClick={run(() => { wanted(spot); useGuide.setState({ picking: null }) })}>
          Use this spot
          <small className="map-ctx-note">for the entry in your field guide</small>
        </button>
      )}
      <ExpeditionItems place={place} surface={menu.surface} run={run} />
      {menu.surface && (
        <button
          type="button"
          title="Marks the ground exactly where you right-clicked. Zoom in first for a finer position."
          onClick={run(() => markSurface(menu.surface!))}
        >
          Mark this surface point
          <small className="map-ctx-note">within {formatDistance(menu.surface.accuracyM)} at this zoom</small>
        </button>
      )}
      {menu.surface && (
        <button
          type="button"
          title="Notes the weather you saw here. It fades after the time you choose."
          onClick={run(() => markSurface(menu.surface!, true))}
        >
          Mark weather here
        </button>
      )}
      <ReportItems place={place} surface={menu.surface} onPickOre={() => setPicking(true)} run={run} />
      {!['planet','moon','star'].includes(place.kind) && (
        <button type="button" onClick={run(() => markPlace(place))}>
          Add marker at {place.name}
        </button>
      )}
      {place.kind !== 'star' && !wanted && !place.id.startsWith('pin:') && (
        <button type="button" title="Writes down what you found, with photos if you like. It stays on this computer." onClick={run(() => writeAbout(place, menu.surface))}>
          Describe in my field guide
        </button>
      )}
      {(menu.surface || hostOf(place)) && (
        <button type="button" title="Golden hour, sunsets and worlds in the sky, seen from here" onClick={() => planHere(place, menu.surface)}>
          Plan a photo here
        </button>
      )}
      <OperationItems place={place} surface={menu.surface} open={adding} onOpen={setAdding} run={run} />
      {menu.surface && SERVICE && (
        <button type="button" title="Sends this spot in for approval, so that it can be added to everyone's map." onClick={run(() => submitSurface(menu.surface!))}>
          Submit a missing location here
        </button>
      )}
      {canMapInside(place) && (
        <button type="button" title="Opens your own map of the inside, or starts one." onClick={run(() => mapInside(place))}>
          Map the inside
        </button>
      )}
      {isSystemId(place.linkSystem) && (
        <button
          type="button"
          className="map-ctx-jump"
          onClick={run(() => useSystemStore.getState().setSystem(place.linkSystem as SystemId, { viaJump: true }))}
        >
          Jump to {systemName(place.linkSystem)} ›
        </button>
      )}
      <button type="button" onClick={run(() => nav.setDestinationFromPlace(place))}>
        Route to
      </button>
      <button type="button" onClick={run(() => nav.appendPlaceAsWaypoint(place))}>
        Add stop
      </button>
      {(nav.destination || nav.waypoints.length > 0) && (
        <button type="button" onClick={run(() => nav.clearRoute())}>
          Clear route
        </button>
      )}
      <button
        type="button"
        title="Use this object as your current position (no /showlocation needed)"
        onClick={run(() => {
          const [x, y, z] = currentGlobalPosition(place)
          nav.setPlayer({ x, y, z, source: 'manual', at: Date.now(), label: place.name })
        })}
      >
        Set as start (my position)
      </button>
      <div className="map-ctx-sep" />
      <button type="button" onClick={run(() => (marked ? removePlace(place.id) : addBookmark(place)))}>
        {marked ? 'Remove bookmark' : 'Bookmark'}
      </button>
      {found !== null && (
        <button type="button" onClick={run(() => markDiscovered(place, !found))}>
          {found ? 'Hide until discovered' : 'Mark as discovered'}
        </button>
      )}
      <button type="button" onClick={run(() => startMeasure(place.id))}>
        Measure from here
      </button>
      <div className="map-ctx-sep" />
      <button
        type="button"
        onClick={run(() => {
          nav.setSelectedBodyId(place.id)
          nav.requestFocus(place.id)
        })}
      >
        Zoom to
      </button>
      <button
        type="button"
        onClick={run(() => {
          nav.setSelectedBodyId(place.id)
          nav.setInfoOpen(true)
        })}
      >
        Details
      </button>
    </div>
  )
}
