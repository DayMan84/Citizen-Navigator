import { requestInterval } from '@/nav/flightLab'
import { useTelemetry } from './useTelemetry'
import { useNavStore } from '@/store/navStore'
import { computeNavStatus, remainingTargets } from '@/nav/liveNav'
import { useEffect } from 'react'
import { useOverlayStore } from '@/store/overlayStore'
import { applyChatState, dueForFix } from '@/store/chatStore'
import { approachIsNear } from '@/store/approachStore'
import { useTrail } from '@/store/trailStore'
import { useWindowStore } from '@/store/windowStore'

/** Types /showlocation into SC chat at a set interval, on the map and in game mode, while the game is the active window. */
export function useFollowShowLocation() {
  const seconds = useOverlayStore((s) => s.followShowLocationSeconds)
  const placing = useWindowStore((s) => s.placing)
  const on = useOverlayStore((s) => s.autoShowLocation) && !placing

  // Telemetry has no coordinates, so this runs with or without it.
  useEffect(() => {
    if (!on || !window.scNav?.autoChat) return
    const off = window.scNav.onChatState((state) => applyChatState(state))
    window.scNav.autoChat(true)
    const everyMs = Math.max(10, seconds) * 1000
    let sentAt = 0
    let sending = false
    const timer = window.setInterval(async () => {
      const lastFix = useTrail.getState().fixes.at(-1)?.at ?? 0
      const now = Date.now()
      const anchor = Math.max(sentAt,lastFix)
      if (sending || !dueForFix(now, anchor, everyMs)) return
      if (useOverlayStore.getState().adaptiveFixes) {
        const {frame, confidence, drift} = useTelemetry.getState()
        const {track,waypoints,destination,qtPlan} = useNavStore.getState()
        const leg = computeNavStatus(track,remainingTargets(waypoints,destination,qtPlan),now)?.active
        const close = approachIsNear() || !!leg && leg.distanceM < Math.max(2500,(frame?.flight?.speed ?? 0)*30)
        if (now-anchor < requestInterval(everyMs,now,frame,confidence,drift,close)) return
      }
      sending = true
      try {
        // Anything but "sent" means the player was busy, so it tries again in a second.
        if ((await window.scNav.sendShowLocation()) === 'sent') sentAt = Date.now()
      } finally {
        sending = false
      }
    }, 1000)
    return () => {
      window.clearInterval(timer)
      window.scNav.autoChat(false)
      off()
      applyChatState({ running: false, active: false, paused: false, failed: false })
    }
  }, [on, seconds])
}
