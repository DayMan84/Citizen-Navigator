import { create } from 'zustand'
import { trackPointFor, type TrackPoint } from '@/nav/liveNav'
import { useNavStore, type PlayerFix } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'

/** `start` begins a new stretch, so the line never jumps between worlds or across a long break. */
export type TrailPoint = TrackPoint & { start: boolean }

const LINE_LIMIT = 1000
const FIX_LIMIT = 200
/** Closer points than this add nothing you could see. */
const SPACING_M = 150
const BREAK_MS = 15 * 60_000

type TrailState = {
  line: TrailPoint[]
  /** One point for every /showlocation. */
  fixes: TrackPoint[]
  clear: () => void
}

/** Where you have been this session. Kept apart from the short motion track, which only covers seconds. */
export const useTrail = create<TrailState>()((set) => ({
  line: [],
  fixes: [],
  clear: () => set({ line: [], fixes: [] }),
}))

function apartM(a: TrackPoint, b: TrackPoint) {
  const [p, q, unit] = a.localKm && b.localKm ? [a.localKm, b.localKm, 1000] : [a.global, b.global, 1]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * unit
}

export function recordTrail(fix: PlayerFix) {
  // Place names give a rough spot, not somewhere you have been.
  if (fix.source === 'log' || fix.label === 'APPROXIMATE' || fix.label === 'LAST KNOWN') return
  const point = trackPointFor([fix.x, fix.y, fix.z], fix.at)
  const measured = fix.source === 'clipboard'
  const { line, fixes } = useTrail.getState()
  const last = line.at(-1)
  const start = !last || last.containerId !== point.containerId || !last.localKm !== !point.localKm || point.at - last.at > BREAK_MS
  const add = start || measured || apartM(last, point) >= SPACING_M
  if (!add) return
  useTrail.setState({
    line: [...line, { ...point, start }].slice(-LINE_LIMIT),
    ...(measured ? { fixes: [...fixes, point].slice(-FIX_LIMIT) } : {}),
  })
}

/** Records every new position until the returned function is called. A new star system starts a new trail. */
export function startTrail() {
  const offNav = useNavStore.subscribe((s, prev) => {
    if (s.player && s.player !== prev.player) recordTrail(s.player)
  })
  const offSystem = useSystemStore.subscribe((s, prev) => {
    if (s.systemId !== prev.systemId) useTrail.getState().clear()
  })
  return () => { offNav(); offSystem() }
}
