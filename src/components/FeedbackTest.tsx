import { useMemo, useState } from 'react'
import { formatEta } from '@/nav/liveNav'
import { downloadJson } from '@/nav/download'
import type { Frame } from '../../electron/services/telemetry'
import { AXES, KINDS, discardFeedbackTest, exportFeedback, feedbackReadings, judgeFeedback, peaks, startFeedbackTest, stopFeedbackTest, useFeedbackTest, type Outcome, type Reading } from '@/nav/feedbackTest'

const COLOR = { resistance: '#3987e5', damping: '#d95926' }
const W = 300, H = 44, PARTS = 150
const SAID: Record<Outcome, string> = {
  empty: 'No frames from a ship were recorded. Connect telemetry and sit in the pilot seat.',
  absent: 'The game sent no force feedback at all, so there is nothing to work out pitch or roll from.',
  still: 'The game sent force feedback, but the values never changed. They say nothing about how the ship moves.',
  moves: 'The values change. Compare the graphs with what you flew, and export the test.',
}

/** What the test showed: one graph for each axis, all from 0 to 1 over the same time. */
export function FeedbackResult({ data }: { data: readonly Reading[] }) {
  const [at, setAt] = useState<number | null>(null)
  const { outcome, frames, sent, rows, yawMatch } = useMemo(() => judgeFeedback(data), [data])
  const lines = useMemo(() => AXES.map((_, i) => KINDS.map((kind) => peaks(data, i, kind, PARTS))), [data])
  const end = data.at(-1)?.t ?? 0
  const path = (v: (number | null)[]) => v.map((n, i) => (n == null ? '' : `${v[i - 1] == null ? 'M' : 'L'}${((i + 0.5) * W) / PARTS} ${2 + (1 - Math.min(1, n)) * (H - 4)}`)).join('')
  return <div className="sc-feedback">
    <b>{SAID[outcome]}</b>
    <small>{frames.toLocaleString()} frames in a ship, {sent.toLocaleString()} with force feedback.</small>
    {sent > 0 && <>
      <p className="sc-feedback-key">{KINDS.map((k) => <span key={k}><i style={{ background: COLOR[k] }} />{k}</span>)}<span>{at == null ? formatEta(Math.round(end / 1000)) + ' in all' : 'at ' + formatEta(Math.round((end * (at + 0.5)) / PARTS / 1000))}</span></p>
      {AXES.map((axis, i) => <div key={axis}>
        <small>{axis}{at != null && KINDS.map((k, j) => ` · ${k} ${lines[i][j][at]?.toFixed(2) ?? '—'}`)}</small>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${axis}, 0 to 1`}
          onPointerMove={(e) => { const box = e.currentTarget.getBoundingClientRect(); setAt(Math.min(PARTS - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * PARTS)))) }}
          onPointerLeave={() => setAt(null)}>
          <path d={`M0 2H${W}M0 ${H - 2}H${W}`} className="sc-feedback-grid" />
          {KINDS.map((k, j) => <path key={k} d={path(lines[i][j])} stroke={COLOR[k]} />)}
          {at != null && <path d={`M${((at + 0.5) * W) / PARTS} 0V${H}`} className="sc-feedback-grid" />}
        </svg>
      </div>)}
      <dl>{rows.map((r) => <div key={r.axis + r.kind}><dt>{r.axis} {r.kind}</dt><dd>{r.min.toFixed(2)} to {r.max.toFixed(2)}</dd></div>)}
        {KINDS.map((k) => <div key={k}><dt>Yaw {k} and turning speed</dt><dd>{yawMatch[k] == null ? 'can’t compare' : `match ${yawMatch[k]!.toFixed(2)}`}</dd></div>)}</dl>
      <small>A match near 1 means that the value follows how fast the ship turns, 0 that it doesn’t. Heading is the only turning the game reports itself, so yaw shows whether pitch and roll could be trusted. Values never say which way.</small>
    </>}
  </div>
}

export function FeedbackTest({ frame }: { frame?: Frame }) {
  const { recording, count } = useFeedbackTest()
  // The readings stay in one list, so a finished test is copied once to be drawn.
  const data = useMemo(() => (recording || !count ? [] : [...feedbackReadings()]), [recording, count])
  // Stays open after Stop, where the result is.
  return <details open={recording || count > 0 || undefined}>
    <summary>Force feedback test {recording && ' · REC'} {count || ''}</summary>
    <div className="sc-feed">
      <small>Finds out whether force feedback can tell pitch and roll. Kept in memory on this computer only.</small>
      <strong>{!frame ? 'Connect telemetry first.' : !frame.flight ? 'Sit in the pilot seat first.' : frame.feedback ? 'The game is sending force feedback.' : 'The game is not sending force feedback.'}</strong>
      <details><summary>What to fly</summary><ol>
        <li>Hover level near the ground of a moon, for a heading, but high enough to roll. Press Start and wait 10 seconds.</li>
        <li>Roll slowly to the right for 5 seconds, then wait 5 seconds. Do the same to the left.</li>
        <li>Roll fast to the right, wait, then fast to the left, and wait.</li>
        <li>Stay on your side for 10 seconds without touching the stick. Level out.</li>
        <li>Do steps 2 and 3 again with pitch, up and then down.</li>
        <li>Do them once more with yaw, right and then left, while level.</li>
        <li>Press Stop.</li>
      </ol></details>
      {recording ? <button onClick={stopFeedbackTest}>Stop</button> : <button disabled={!frame?.flight} onClick={startFeedbackTest}>{count ? 'Start again' : 'Start'}</button>}
      {!recording && count > 0 && <>
        <FeedbackResult data={data} />
        <button onClick={() => downloadJson(exportFeedback(), `feedback-test-${Date.now()}.json`)}>Export test</button>
        <button onClick={discardFeedbackTest}>Discard test</button>
      </>}
    </div>
  </details>
}
