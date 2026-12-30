import { useEffect, useRef, useState } from 'react'
import { PanelSection } from '@/components/PanelSection'
import { formatDistance, getBody } from '@/data/stanton'
import { systemName, type SystemId } from '@/data/systems'
import { latLonOf } from '@/nav/frames'
import { SERVICE } from '@/store/dangerStore'
import { alreadyMapped, closeDraft, previewPlace, review, submit, submitHere, syncPlaces, toMap, usePlaces, withdraw, type MyPlace } from '@/store/placeStore'
import { NAME_MAX, NOTE_MAX, PLACE_TYPES, type PlaceReport, type PlaceToReview, type PlaceType } from '../../server/places'
import './markers.css'

const SOURCE = { measured: 'Measured with /showlocation', estimated: 'Estimated from the flight', map: 'Picked on the map' }
const STATE: Record<MyPlace['state'], string> = { unsent: 'Not sent yet', waiting: 'Waiting for approval', live: 'On the map', refused: 'Not added', kept: 'Not sent: worked out from telemetry. Go there, use /showlocation and submit it again.' }

function where(p: Pick<PlaceReport, 'system' | 'body' | 'frame' | 'km'>) {
  const body = p.body ? getBody(p.body)?.name ?? p.body : null
  if (p.frame !== 'ground') return `${systemName(p.system as SystemId)} · ${body ? `on ${body}` : 'in space'} · XYZ ${p.km.map((v) => v.toFixed(1)).join(' / ')} km`
  const { lat, lon } = latLonOf(p.km)
  return `${systemName(p.system as SystemId)} · ${body} · ${lat.toFixed(4)}° / ${lon.toFixed(4)}°`
}

function Words({ value, onChange }: { value: { name: string; type: PlaceType; note: string }; onChange: (v: { name: string; type: PlaceType; note: string }) => void }) {
  return (
    <>
      <input type="text" maxLength={NAME_MAX} placeholder="Name, as the game shows it" aria-label="Name of the place" value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
      <label>
        What is it?{' '}
        <select value={value.type} onChange={(e) => onChange({ ...value, type: e.target.value as PlaceType })}>
          {Object.keys(PLACE_TYPES).map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>
      <textarea rows={3} maxLength={NOTE_MAX} placeholder="Notes for other players (optional)" aria-label="Notes" value={value.note} onChange={(e) => onChange({ ...value, note: e.target.value })} />
    </>
  )
}

/** Same place as something mapped, or a world the app can't place it on. */
function Doubts({ place }: { place: PlaceReport }) {
  const same = alreadyMapped(place)
  return (
    <>
      {same && <b>{same.name} is already on the map, {formatDistance(same.km * 1000)} from here.</b>}
      {place.frame === 'unturned' && !toMap(place) && <b>The app doesn’t know yet how {getBody(place.body!)?.name ?? 'this world'} turns, so this can’t be shown on the map until it does.</b>}
    </>
  )
}

/** Form for a missing place. It opens from the panel below and the map's right-click menu. */
export function PlaceEditor() {
  const draft = usePlaces((s) => s.draft)
  return draft && <Editor key={draft.id} draft={draft} />
}

function Editor({ draft }: { draft: NonNullable<ReturnType<typeof usePlaces.getState>['draft']> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [words, setWords] = useState<{ name: string; type: PlaceType; note: string }>({ name: '', type: 'Cave', note: draft.how ?? '' })
  const [error, setError] = useState('')
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog ref={dialog} className="pin-editor" onCancel={closeDraft} aria-label="Submit a missing location">
      <form className="pins" onSubmit={(e) => { e.preventDefault(); setError(submit(words) ?? '') }}>
        <header><strong>Submit a missing location</strong></header>
        <small>{where(draft)}<br />{SOURCE[draft.source]} · {new Date(draft.at).toLocaleString()}</small>
        <Doubts place={{ ...draft, ...words }} />
        {draft.source !== 'map' && !draft.kept && Date.now() - draft.at > 30_000 && <b>This position is not fresh. If you have moved, cancel and use /showlocation again.</b>}
        <Words value={words} onChange={setWords} />
        <small>The name, notes and position are sent for approval. Your player name is not. If it is approved, everyone sees the place on their map.</small>
        {error && <b role="alert">{error}</b>}
        <div className="pin-actions"><button type="submit" className="pin-primary">Send for approval</button><button type="button" onClick={closeDraft}>Cancel</button></div>
      </form>
    </dialog>
  )
}

/** Sending in places, what became of them, and the owner's list to decide on. */
export function MissingPlaces({ onLocate }: { onLocate?: () => void }) {
  const mine = usePlaces((s) => s.mine)
  const canReview = usePlaces((s) => s.canReview)
  if (!SERVICE) return null
  return (
    <>
      {canReview && <ReviewList onLocate={onLocate} />}
      <PanelSection title="Missing locations" tip={<>
        <p>Found a place that is not on the map? Send it in. It is added for everyone once it is approved.</p>
        <p>You can also right-click the ground on the map, but standing there and using /showlocation is more exact.</p>
      </>}>
        <div className="pins">
          <button type="button" className="ghost-btn" onClick={submitHere}>+ Submit my position</button>
          {mine.map((p) => (
            <article key={p.id}>
              <strong>{p.name}</strong>
              <small>{p.type} · {where(p)}</small>
              <small>{STATE[p.state]}</small>
              <div className="pin-actions">
                {p.state === 'live' ? null : <button type="button" onClick={() => void withdraw(p.id)}>{p.state === 'refused' || p.state === 'kept' ? 'Remove from list' : 'Take back'}</button>}
              </div>
            </article>
          ))}
          {mine.some((p) => p.state === 'waiting' || p.state === 'unsent') && <button type="button" className="ghost-btn" onClick={() => void syncPlaces(true)}>Check for answers</button>}
        </div>
      </PanelSection>
    </>
  )
}

function ReviewList({ onLocate }: { onLocate?: () => void }) {
  const all = usePlaces((s) => s.toReview)
  const waiting = all.filter((p) => p.state === 'waiting')
  const live = all.filter((p) => p.state === 'live')
  const [query, setQuery] = useState('')
  const found = query.trim() ? live.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 20) : []
  return (
    <PanelSection title="Locations to approve" tip="Only you see this list. Players see a place once you approve it." actions={<span className="panel-count">{waiting.length}</span>}>
      <div className="pins">
        <button type="button" className="ghost-btn" onClick={() => void review({ action: 'list' })}>Check for new ones</button>
        {!waiting.length && <small>Nothing is waiting.</small>}
        {waiting.map((p) => <Decision key={p.id} place={p} others={waiting.filter((o) => o.by === p.by).length - 1} onLocate={onLocate} />)}
        {live.length > 0 && <input type="search" placeholder={`Search ${live.length} approved to change or remove`} aria-label="Search approved locations" value={query} onChange={(e) => setQuery(e.target.value)} />}
        {found.map((p) => <Decision key={p.id} place={p} others={0} onLocate={onLocate} />)}
      </div>
    </PanelSection>
  )
}

function Decision({ place: p, others, onLocate }: { place: PlaceToReview; others: number; onLocate?: () => void }) {
  const [words, setWords] = useState({ name: p.name, type: p.type, note: p.note })
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const act = async (step: Parameters<typeof review>[0]) => {
    setBusy(true)
    await review(step)
    setBusy(false)
  }
  const spot = toMap(p)
  const live = p.state === 'live'
  return (
    <article>
      <Words value={words} onChange={setWords} />
      <small>{where(p)}</small>
      <small>{SOURCE[p.source]} · sent {new Date(p.saved).toLocaleString()}{others > 0 && ` · ${others} more from the same copy of the app`}</small>
      <Doubts place={p} />
      <div className="pin-actions">
        <button type="button" disabled={!spot} title={spot ? undefined : 'Open its star system first'} onClick={() => { previewPlace(p); onLocate?.() }}>Show on map</button>
        <button type="button" className="pin-primary" disabled={busy || p.frame === 'unturned' && !spot} onClick={() => void act({ action: 'approve', id: p.id, ...words })}>{live ? 'Save changes' : 'Approve'}</button>
        <button type="button" disabled={busy} onClick={() => (live && !sure ? setSure(true) : void act({ action: live ? 'remove' : 'refuse', id: p.id }))}>{live ? (sure ? 'Confirm removal' : 'Remove from map') : 'Refuse'}</button>
        {others > 0 && <button type="button" disabled={busy} onClick={() => (sure ? void act({ action: 'refuse-all', id: p.id }) : setSure(true))}>{sure ? `Confirm: refuse all ${others + 1}` : `Refuse all ${others + 1} from this copy`}</button>}
      </div>
    </article>
  )
}
