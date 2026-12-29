import { useMemo, useRef } from 'react'
import { DISC } from '@/nav/globeView'
import { currentWorld } from '@/nav/telemetry'
import { Closing, brakeCue, shipId, type Cue, type Level } from '@/nav/shipProfile'
import { useTelemetry } from '@/hooks/useTelemetry'
import { CardSlot } from '@/components/CardSlot'
import { useOverlayStore } from '@/store/overlayStore'
import { useRoutes } from '@/store/routeStore'
import { useShips } from '@/store/shipStore'

const TITLES: Record<Cue['stage'], string> = { soon: 'SLOW DOWN SOON', now: 'BEGIN DECELERATION', late: 'MAY NOT STOP IN TIME' }
/** Beside an approach, which has its own advice. */
const SHORT: Record<Cue['stage'], string> = { soon: 'SLOW DOWN SOON', now: 'SLOW DOWN', late: 'MAY NOT STOP' }
const COLOURS: Record<Cue['stage'], string> = { soon: '#8aeaff', now: '#ffb02e', late: '#ff5a4f' }
export const LEVELS: Record<Level, string> = { good: 'Good estimate', fair: 'Fair estimate', rough: 'Rough estimate' }

/** Never more digits than the estimate deserves. */
export function about(m: number) {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(m, 1))) - 1)
  const n = Math.round(m / step) * step
  return n < 1000 ? `${n} m` : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} km`
}

/** Tells the player when to start slowing down for the destination or the ground, once this ship's braking is known. */
export function BrakeCue({ id, metres, now, small }: { id?: string; metres: number | null; now: number; /** While an approach is on the card. */ small?: boolean }) {
  const on = useOverlayStore((s) => s.brakeCue)
  const frame = useTelemetry((s) => s.frame)
  const confidence = useTelemetry((s) => s.confidence)
  const drift = useTelemetry((s) => s.drift)
  const profile = useShips((s) => (frame ? s.ships[shipId(frame)] : undefined))
  // The offer of a safer route takes the usual place.
  const low = useRoutes((s) => Boolean(s.offer))
  const closing = useRef(new Closing())
  const speed = useMemo(() => closing.current.update(now, id, metres), [now, id, metres])
  if (!on || !frame) return null
  const placed = confidence === 'FIXED' || confidence === 'TRACKING' || confidence === 'ESTIMATED'
  const cue = brakeCue(profile, frame, currentWorld(frame)?.id, placed && metres != null ? { metres, closing: speed, drift: drift ?? 0 } : null)
  return cue && <BrakeCueView cue={cue} low={low} small={small} />
}

export function BrakeCueView({ cue: { stage, stop, away, ground }, low = false, small }: { cue: Cue; /** Below the middle of the card instead of above it. */ low?: boolean; small?: boolean }) {
  const colour = COLOURS[stage]
  // A range, so that a thin profile can't pass for a calculation.
  const range = [about(stop.metres), about(stop.most)]
  if (small) return <CardSlot className="card-brake" at="top" colour={colour} title={`${SHORT[stage]} · ${range[0] === range[1] ? `≈ ${range[0]}` : range.join('–')}`} />
  return (
    <g className="card-brake" textAnchor="middle" transform={low ? 'translate(0 148)' : undefined}>
      <rect x={DISC.x - 128} y={DISC.y - 114} width={256} height={62} rx={6} fill="#0a0f15" fillOpacity={0.92} stroke={colour} strokeWidth={1.6} />
      <text x={DISC.x} y={DISC.y - 94} fontSize={16} fontWeight={700} letterSpacing={0.6} fill={colour}>{TITLES[stage]}</text>
      <text x={DISC.x} y={DISC.y - 76} fontSize={13.5} fontWeight={600} fill="#fff">
        {`Stop ${range[0] === range[1] ? `≈ ${range[0]}` : range.join('–')} · ${ground ? 'ground' : 'to go'} ${about(away)}`}
      </text>
      <text x={DISC.x} y={DISC.y - 60} fontSize={11.5} fontWeight={500} fill="#c3ced8">{`${LEVELS[stop.level]} · ${Math.round(stop.runs)} earlier brakings`}</text>
    </g>
  )
}
