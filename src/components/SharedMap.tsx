import { useEffect, useMemo, useState } from 'react'
import { getBody } from '@/data/stanton'
import { SERVICE } from '@/store/dangerStore'
import { loadVersions, pinVersion, previewMap, reviewMap, setSharedOn, submitMap, syncMaps, unsentOf, useSharedMaps, withdrawMap, type SentMap } from '@/store/sharedMaps'
import { useSurvey } from '@/store/surveyStore'
import { useSystemStore } from '@/store/systemStore'
import { NOTE_MAX, type LayerToReview, type MapVersion } from '../../server/maps'

const edits = (n: number) => `${n} edit${n === 1 ? '' : 's'}`
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const what = (v: MapVersion) => (v.why === 'reverted' ? (v.about ? `Back to version ${v.about}` : 'Emptied') : `${v.why === 'added' ? 'Added' : 'Removed'}${v.note ? `: ${v.note}` : v.why === 'added' ? ' to the map' : ' a part'}`)

/** The map all players see, its older versions, and what waits for the owner. */
export function SharedMap({ bodyId }: { bodyId: string }) {
  const system = useSystemStore((s) => s.systemId)
  const { on, pinned, versions, live, loading, drawing, canReview, preview } = useSharedMaps()
  const now = live.find((m) => m.body === bodyId && m.system === system), pin = pinned[`${system}/${bodyId}`], list = versions[bodyId]
  const newer = useSurvey((s) => s.shared[bodyId]?.newer)
  const [sure, setSure] = useState('')
  useEffect(() => { if (now && (list?.[0]?.n ?? 0) < now.n) void loadVersions(bodyId) }, [bodyId, now, list])
  useEffect(() => setSure(''), [pin, now])
  if (!SERVICE) return null
  const seen = list?.find((v) => v.n === (pin?.n ?? now?.n))
  /** The first press asks, the second one does it. */
  const twice = (id: string, step: () => void) => () => { if (sure !== id) setSure(id); else { setSure(''); step() } }
  return (
    <section aria-label="Shared map">
      <strong>Shared map</strong>
      {!now && <small>Nobody’s map of this world has been added yet. Paint one and submit it.</small>}
      {now && (
        <>
          <label className="survey-check"><input type="checkbox" checked={on} onChange={(e) => setSharedOn(e.target.checked)} /> Show the players’ map</label>
          {on && (
            <label>Version
              <select value={pin?.n ?? 0} disabled={!list} onChange={(e) => pinVersion(bodyId, list?.find((v) => v.n === Number(e.target.value)) ?? null)}>
                <option value={0}>Newest ({now.n})</option>
                {pin && !list?.some((v) => v.n === pin.n) && <option value={pin.n}>{pin.n}</option>}
                {list?.map((v) => <option key={v.n} value={v.n}>{v.n} · {day(v.at)} · {what(v)}</option>)}
              </select>
            </label>
          )}
          {pin && on && <small>{pin.n === now.n ? 'This is the newest version. You stay on it when a newer one is added.' : `You are looking at an older version. The newest is version ${now.n}.`}</small>}
          {newer && <NewerMap />}
          {drawing[bodyId] !== undefined ? <small role="status">Drawing the map: {Math.round(drawing[bodyId] * 100)}%</small> : loading === bodyId && <small role="status">Loading the map…</small>}
          {canReview && pin && pin.n !== now.n && <button type="button" onClick={twice('revert', () => void reviewMap({ action: 'revert', system, body: bodyId, to: pin.n }).then((ok) => { if (ok) pinVersion(bodyId, null) }))}>{sure === 'revert' ? `Confirm: everyone gets version ${pin.n}` : `Go back to version ${pin.n} for everyone`}</button>}
          {canReview && !pin && seen?.why === 'added' && now.layers.includes(seen.about) && <button type="button" onClick={twice('remove', () => void reviewMap({ action: 'remove', system, body: bodyId, layer: seen.about }))}>{sure === 'remove' ? 'Confirm: take it off for everyone' : 'Take off the last addition'}</button>}
        </>
      )}
      {preview && <button type="button" onClick={() => void previewMap(null)}>Stop showing the waiting map</button>}
      {canReview && <Waiting bodyId={bodyId} system={system} />}
    </section>
  )
}

/** Pinned under the title bar while a large map is drawn, of other players or of this one. Small ones are done before anyone could read it. */
export function MapDrawingBar() {
  const shared = useSharedMaps((s) => s.drawing), own = useSurvey((s) => s.drawing)
  const [id, done] = Object.entries(own)[0] ?? Object.entries(shared)[0] ?? ['', 0], mine = id in own
  const [late, setLate] = useState(false)
  useEffect(() => {
    setLate(false)
    const timer = id ? setTimeout(() => setLate(true), 800) : undefined
    return () => clearTimeout(timer)
  }, [id])
  if (!id || !late) return null
  const width = `${Math.round(done * 100)}%`
  return (
    <div className="tex-job" role="status">
      <span className="tex-job-kicker">{mine ? 'Your map' : 'Shared map'}</span>
      <span className="tex-job-msg">Drawing {mine ? 'your' : 'the players’'} map of {getBody(id)?.name ?? id}. You can keep {mine ? 'painting' : 'using the app'}.</span>
      <span className="tex-job-track" aria-hidden><span className="tex-job-fill" style={{ width }} /></span>
      <span className="tex-job-pct">{width}</span>
    </div>
  )
}

const NewerMap = () => <small role="status">Parts of this map were made with a newer version of the app and are missing or look different here. Update the app to see all of it.</small>

function Waiting({ bodyId, system }: { bodyId: string; system: string }) {
  const waiting = useSharedMaps((s) => s.waiting)
  const here = waiting.filter((l) => l.body === bodyId && l.system === system), there = [...new Set(waiting.filter((l) => !here.includes(l)).map((l) => getBody(l.body)?.name ?? `${l.body} (${l.system})`))]
  return (
    <>
      <div className="survey-row"><strong>To approve: {waiting.length}</strong><button type="button" onClick={() => void reviewMap({ action: 'list' })}>Check for new ones</button></div>
      {there.length > 0 && <small>On other worlds: {there.join(', ')}.</small>}
      {here.map((l) => <Decision key={l.id} layer={l} others={waiting.filter((o) => o.by === l.by).length - 1} />)}
    </>
  )
}
function Decision({ layer, others }: { layer: LayerToReview; others: number }) {
  const [note, setNote] = useState(layer.note)
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const shown = useSharedMaps((s) => s.preview?.layer.id === layer.id)
  const newer = useSharedMaps((s) => s.preview?.layer.id === layer.id && s.preview.painted.newer)
  const act = async (step: Promise<unknown>) => { setBusy(true); await step; setBusy(false) }
  return (
    <article className="survey-decision">
      <label>What changed<input maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <small>{edits(layer.items)}, {Math.ceil(layer.size / 1000)} KB · sent {new Date(layer.saved).toLocaleString()}{others > 0 && ` · ${others} more from the same copy of the app`}</small>
      <div className="survey-row">
        <button type="button" disabled={busy || shown} onClick={() => void act(previewMap(layer))}>{shown ? 'On the map' : 'Show'}</button>
        {/* Nothing goes on everyone's map unseen. */}
        <button type="button" className="survey-main" disabled={busy || !shown || newer} title={newer ? 'Update the app first' : shown ? undefined : 'Look at it first'} onClick={() => void act(reviewMap({ action: 'approve', id: layer.id, note }))}>Approve</button>
        <button type="button" disabled={busy} onClick={() => void act(reviewMap({ action: 'refuse', id: layer.id }))}>Refuse</button>
      </div>
      {newer && <NewerMap />}
      {others > 0 && <button type="button" disabled={busy} onClick={() => (sure ? void act(reviewMap({ action: 'refuse-all', id: layer.id })) : setSure(true))}>{sure ? `Confirm: refuse all ${others + 1}` : `Refuse all ${others + 1} from this copy`}</button>}
    </article>
  )
}

const STATE: Record<SentMap['state'], string> = { unsent: 'Not sent yet', waiting: 'Waiting for approval', live: 'On everyone’s map', refused: 'Not added' }
/** Sending in this player's own edits, and what became of them. */
export function SendMap({ bodyId }: { bodyId: string }) {
  const system = useSystemStore((s) => s.systemId)
  const all = useSharedMaps((s) => s.mine)
  const strokes = useSurvey((s) => s.strokes[bodyId]), objects = useSurvey((s) => s.objects[bodyId])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fresh = useMemo(() => unsentOf(bodyId).length, [bodyId, all, strokes, objects])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  if (!SERVICE) return <small>These edits stay on this computer.</small>
  const mine = all.filter((m) => m.body === bodyId && m.system === system)
  return (
    <details>
      <summary>Share with all players</summary>
      <form onSubmit={(e) => { e.preventDefault(); setBusy(true); void submitMap(bodyId, note.trim()).then((ok) => { setBusy(false); if (ok) setNote('') }) }}>
        <small>{fresh ? `${edits(fresh)} not shared yet. They are checked before others see them, and no name is sent.` : 'You have no new edits to share here.'}</small>
        <label>What did you map?<input maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <button type="submit" disabled={busy || !fresh}>Submit for everyone’s map</button>
        {mine.map((m) => (
          <div className="survey-row" key={m.id}>
            <small>{m.note || edits(m.items)}<br />{STATE[m.state]}</small>
            {m.state !== 'live' && <button type="button" onClick={() => void withdrawMap(m.id)}>{m.state === 'refused' ? 'Remove' : 'Take back'}</button>}
          </div>
        ))}
        {mine.some((m) => m.state === 'waiting' || m.state === 'unsent') && <button type="button" onClick={() => void syncMaps(true)}>Check for answers</button>}
      </form>
    </details>
  )
}
