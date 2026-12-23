import { useEffect } from 'react'
import { Arrivals, TITLE_MS } from '@/nav/arrival'
import { HubFold } from '@/nav/hub'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useWindowStore } from '@/store/windowStore'
import { useHub } from './useFold'
import { useTelemetry } from './useTelemetry'

/** Shows a large title over the game on reaching a new place, in game mode only. At a station or city the card folds up after it. */
export function useArrivalTitles() {
  useEffect(() => {
    const arrivals = new Arrivals()
    const hub = new HubFold()
    let titleEnds = 0
    return useTelemetry.subscribe((s, prev) => {
      if (s.frame === prev.frame) return
      if (!s.frame) return useHub.setState({ folded: false })
      const { locationTitles, titleExit, titleDelaySeconds } = useOverlayStore.getState()
      const delay = titleDelaySeconds * 1000
      const title = arrivals.update(s.frame, delay)
      if (title && locationTitles && !useNavStore.getState().interactive && !useWindowStore.getState().placing) {
        window.scNav?.showTitle?.({ ...title, exit: titleExit })
        titleEnds = s.frame.at + TITLE_MS
      }
      const folded = hub.update(s.frame, delay, titleEnds)
      if (folded !== useHub.getState().folded) useHub.setState({ folded })
    })
  }, [])
}
