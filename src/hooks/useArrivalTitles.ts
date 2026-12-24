import { useEffect } from 'react'
import { Arrivals, TITLE_MS } from '@/nav/arrival'
import { GAP_MS, HubFold, placed } from '@/nav/hub'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useWindowStore } from '@/store/windowStore'
import { useHub } from './useFold'
import { useTrip } from './useTrip'
import { useTelemetry } from './useTelemetry'

/** Shows a large title over the game on reaching a new place, in game mode only. At a station or city the card folds up after it. */
export function useArrivalTitles() {
  useEffect(() => {
    const arrivals = new Arrivals()
    const hub = new HubFold()
    let titleEnds = 0
    let gap: number | undefined
    function open() {
      window.clearTimeout(gap)
      gap = undefined
      hub.open()
      useHub.setState({ folded: false, held: undefined })
    }
    const stop = useTelemetry.subscribe((s, prev) => {
      if (!s.active && prev.active) return open()
      if (s.frame === prev.frame) return
      if (!s.frame) {
        if (!useHub.getState().folded) return
        if (placed(prev.frame)) useHub.setState({ held: prev.frame })
        gap ??= window.setTimeout(open, GAP_MS)
        return
      }
      window.clearTimeout(gap)
      gap = undefined
      const { locationTitles, titleExit, titleDelaySeconds } = useOverlayStore.getState()
      const delay = titleDelaySeconds * 1000
      const title = arrivals.update(s.frame, delay, Boolean(useTrip.getState().trip?.wormhole))
      if (title && locationTitles && !useNavStore.getState().interactive && !useWindowStore.getState().placing) {
        window.scNav?.showTitle?.({ ...title, exit: titleExit })
        titleEnds = s.frame.at + TITLE_MS
      }
      const folded = hub.update(s.frame, delay, titleEnds)
      const now = useHub.getState()
      const held = !folded || placed(s.frame) ? undefined : now.held ?? (placed(prev.frame) ? prev.frame : undefined)
      if (folded !== now.folded || held !== now.held) useHub.setState({ folded, held })
    })
    return () => {
      window.clearTimeout(gap)
      stop()
    }
  }, [])
}
