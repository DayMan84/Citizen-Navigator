import { create } from 'zustand'
import type { Frame } from '../../electron/services/telemetry'

/**
 * A test of whether force feedback says anything about pitch and roll. It only shows what the game sent, and
 * never works out an angle: the values have no sign, and the SDK does not say what movement they stand for.
 */
export type Reading = {
  /** Milliseconds since the start. */
  t: number
  feedback?: Frame['feedback']
  heading?: number; speed: number; climb: number; radar: number; g?: number; coupled?: boolean
}
export const AXES = ['pitch', 'roll', 'yaw'] as const
export const KINDS = ['resistance', 'damping'] as const
export type Kind = (typeof KINDS)[number]

/** Twenty minutes at the game's usual 20 frames a second. */
const MOST = 24_000
const readings: Reading[] = []
let startedAt = 0, sequence = -1, ship: string | undefined

export const useFeedbackTest = create<{ recording: boolean; count: number }>(() => ({ recording: false, count: 0 }))

export function startFeedbackTest() {
  readings.length = 0
  startedAt = 0
  sequence = -1
  ship = undefined
  useFeedbackTest.setState({ recording: true, count: 0 })
}
export const stopFeedbackTest = () => useFeedbackTest.setState({ recording: false, count: readings.length })
export function discardFeedbackTest() {
  readings.length = 0
  useFeedbackTest.setState({ recording: false, count: 0 })
}
export const feedbackReadings = (): readonly Reading[] => readings

/** Takes every frame flown in a ship. Nothing is left out or averaged, because short movements matter here. */
export function recordFeedback(f: Frame) {
  if (!useFeedbackTest.getState().recording || !f.flight || f.sequence === sequence) return
  sequence = f.sequence
  startedAt ||= f.at
  ship ??= f.ship
  const { heading, speed, climb, radar, g, coupled, altitude } = f.flight
  // Away from any world the game sends 0 for a heading it doesn't have.
  readings.push({ t: f.at - startedAt, feedback: f.feedback, heading: altitude == null ? undefined : heading, speed, climb, radar, g, coupled })
  if (readings.length >= MOST) stopFeedbackTest()
  else if (readings.length % 20 === 0) useFeedbackTest.setState({ count: readings.length })
}

export const exportFeedback = () => JSON.stringify({ format: 'citizen-navigator-feedback-test', version: 1, ship, startedAt, readings })

/** How alike two lists rise and fall, from -1 to 1. */
function alike(a: number[], b: number[]) {
  const mean = (v: number[]) => v.reduce((s, n) => s + n, 0) / v.length
  const [ma, mb] = [mean(a), mean(b)]
  let ab = 0, aa = 0, bb = 0
  a.forEach((n, i) => { ab += (n - ma) * (b[i] - mb); aa += (n - ma) ** 2; bb += (b[i] - mb) ** 2 })
  return aa < 1e-9 || bb < 1e-9 ? undefined : ab / Math.sqrt(aa * bb)
}

/** `empty`: no frames in a ship. `absent`: the game left force feedback out. `still`: it is there, but never changes. */
export type Outcome = 'empty' | 'absent' | 'still' | 'moves'

export function judgeFeedback(data: readonly Reading[] = readings) {
  const sent = data.filter((r) => r.feedback)
  const rows = AXES.flatMap((axis, i) => KINDS.map((kind) => {
    let min = Infinity, max = -Infinity
    for (const r of sent) { const n = r.feedback!.angular[i][kind]; min = Math.min(min, n); max = Math.max(max, n) }
    return { axis, kind, min, max }
  }))
  const outcome: Outcome = !data.length ? 'empty' : !sent.length ? 'absent' : rows.some((r) => r.max - r.min > 0.005) ? 'moves' : 'still'
  // Yaw is the one rotation the game also reports, through the heading. Half a second hides the steps between frames.
  const turn: number[] = [], yaw = { resistance: [] as number[], damping: [] as number[] }
  let from = 0
  for (let i = 1; i < data.length; i++) {
    const a = data[from], b = data[i]
    if (b.t - a.t < 500) continue
    const start = from
    from = i
    if (b.t - a.t > 1500 || a.heading == null || b.heading == null) continue
    const part = data.slice(start, i + 1).filter((r) => r.feedback)
    if (!part.length) continue
    turn.push(Math.abs(((b.heading - a.heading + 540) % 360) - 180) / ((b.t - a.t) / 1000))
    for (const kind of KINDS) yaw[kind].push(part.reduce((s, r) => s + r.feedback!.angular[2][kind], 0) / part.length)
  }
  const enough = turn.length >= 20
  return { outcome, frames: data.length, sent: sent.length, rows: sent.length ? rows : [],
    yawMatch: { resistance: enough ? alike(turn, yaw.resistance) : undefined, damping: enough ? alike(turn, yaw.damping) : undefined } }
}

/** The highest value in each of `n` equal parts of the time, so that short peaks stay visible. Null where nothing was sent. */
export function peaks(data: readonly Reading[], axis: number, kind: Kind, n: number) {
  const out: (number | null)[] = Array(n).fill(null)
  const end = data.at(-1)?.t || 1
  for (const r of data) {
    if (!r.feedback) continue
    const i = Math.min(n - 1, Math.floor((r.t / end) * n))
    out[i] = Math.max(out[i] ?? 0, r.feedback.angular[axis][kind])
  }
  return out
}
