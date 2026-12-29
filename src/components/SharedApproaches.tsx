import { useEffect, useState } from 'react'
import { PanelSection } from './PanelSection'
import { metresText } from './ApproachView'
import { getBody } from '@/data/stanton'
import { systemName, type SystemId } from '@/data/systems'
import { SIZES, type Size } from '@/nav/approach'
import { flyShared, ranked, reviewApproach, setShipSize, showShared, syncApproaches, useSharedApproaches, voteFor, withdrawApproach, type MyShared } from '@/store/sharedApproachStore'
import { useSystemStore } from '@/store/systemStore'
import { FEW_VOTES, NAME_MAX, NOTE_MAX, votedOff, type ApproachToReview, type LiveApproach, type SharedApproach, type Votes } from '../../server/approaches'
import './markers.css'

const SIZE_NAMES: Record<Size, string> = { small: 'Small', medium: 'Medium', large: 'Large', capital: 'Capital' }
const STATE: Record<MyShared['state'], string> = { unsent: 'Not sent yet', waiting: 'Waiting for approval', live: 'Shared with everyone', refused: 'Not added' }
const FROM = { fix: 'measured with /showlocation', map: 'from the map', typed: 'typed in' }
/** Shown at once. The search finds the rest. */
const MOST_SHOWN = 20

function Facts({ a }: { a: SharedApproach }) {
  const body = a.site.body ? getBody(a.site.body)?.name ?? a.site.body : 'In space'
  return <small>{a.placeName && a.placeName !== a.name ? `${a.placeName} · ` : ''}{body} · {a.kind === 'recorded' ? `${a.gates.length} measured gates` : 'Straight approach'} · heading {Math.round(a.plan.course)}° · slope {a.plan.slope}° · {metresText(a.plan.length)}{a.size ? ` · up to ${a.size} ships` : ''}</small>
}

export function VoteText({ votes }: { votes: Votes }) {
  const list = SIZES.flatMap((s) => (votes[s] ? [[s, ...votes[s]] as const] : []))
  if (!list.length) return <small>No votes yet</small>
  return <small>{list.map(([s, yes, all]) => `${SIZE_NAMES[s]}: ${all < FEW_VOTES ? `few votes (${yes} of ${all} yes)` : `${Math.round((100 * yes) / all)}% of ${all} say it works`}`).join(' · ')}</small>
}

function Item({ a, size, onLocate }: { a: LiveApproach; size: Size | null; onLocate?: () => void }) {
  const taken = useSharedApproaches((s) => s.taken.includes(a.id))
  const mine = useSharedApproaches((s) => s.mine.some((m) => m.id === a.id))
  const said = useSharedApproaches((s) => (size ? s.voted[a.id]?.[size] : undefined))
  const [busy, setBusy] = useState(false)
  const vote = async (good: boolean) => { setBusy(true); await voteFor(a.id, good); setBusy(false) }
  return (
    <article>
      <span className="pin-name">{a.name}</span>
      <Facts a={a} />
      <VoteText votes={a.votes} />
      {a.note && <p>{a.note}</p>}
      <div className="pin-actions">
        <button type="button" className="pin-primary" onClick={() => flyShared(a)}>Fly</button>
        <button type="button" onClick={() => { if (showShared(a)) onLocate?.() }}>Show on map</button>
      </div>
      {mine ? <small>You shared this one.</small> : taken && (size
        ? <div className="pin-actions" role="group" aria-label={`Did ${a.name} work?`}>
          <small>Did it work for a {size} ship?</small>
          <button type="button" disabled={busy} aria-pressed={said === true} onClick={() => void vote(true)}>Yes</button>
          <button type="button" disabled={busy} aria-pressed={said === false} onClick={() => void vote(false)}>No</button>
        </div>
        : <small>Choose your ship size above to say whether it worked.</small>)}
    </article>
  )
}

/** Approaches other players shared, the player's own ones on their way there, and the owner's list to decide on. */
export function SharedApproaches({ onLocate }: { onLocate?: () => void }) {
  const system = useSystemStore((s) => s.systemId)
  const { available, canReview, size, mine } = useSharedApproaches()
  const live = useSharedApproaches((s) => s.live[system])
  const [query, setQuery] = useState('')
  useEffect(() => void syncApproaches(), [system])
  // The service may be out of reach, or not have approaches yet.
  if (!available && !live?.length && !mine.length) return null
  const list = ranked(live ?? [], size, query)
  return (
    <>
      {canReview && available && <ReviewList onLocate={onLocate} />}
      <PanelSection title="Community approaches" hint="Shared by other players and approved before they appear here." actions={<span className="panel-count">{live?.length ?? 0}</span>}>
        <div className="pins">
          <label>Your ship size<select value={size ?? ''} onChange={(e) => setShipSize((e.target.value || null) as Size | null)}>
            <option value="">Any</option>{SIZES.map((s) => <option key={s} value={s}>{SIZE_NAMES[s]}</option>)}
          </select></label>
          {(live?.length ?? 0) > 5 && <input type="search" placeholder="Search by name, place or world" aria-label="Search community approaches" value={query} onChange={(e) => setQuery(e.target.value)} />}
          {!available && <small>Could not reach the service. This list may be out of date.</small>}
          {!list.length && <small>{live?.length ? 'None match.' : 'None in this star system yet.'}</small>}
          {list.length > 0 && <small>Approval does not mean the terrain was checked. Keep looking outside.</small>}
          {list.slice(0, MOST_SHOWN).map((a) => <Item key={a.id} a={a} size={size} onLocate={onLocate} />)}
          {list.length > MOST_SHOWN && <small>{list.length - MOST_SHOWN} more. Search to find them.</small>}
        </div>
      </PanelSection>
      {mine.length > 0 && (
        <PanelSection title="Approaches you shared">
          <div className="pins">
            {mine.map((a) => (
              <article key={a.id}>
                <strong>{a.name}</strong>
                <small>{systemName(a.system as SystemId)} · {STATE[a.state]}</small>
                {a.state !== 'live' && <div className="pin-actions"><button type="button" onClick={() => void withdrawApproach(a.id)}>{a.state === 'refused' ? 'Remove from list' : 'Take back'}</button></div>}
              </article>
            ))}
            {mine.some((a) => a.state === 'waiting' || a.state === 'unsent') && <button type="button" className="ghost-btn" onClick={() => void syncApproaches(true)}>Check for answers</button>}
          </div>
        </PanelSection>
      )}
    </>
  )
}

function ReviewList({ onLocate }: { onLocate?: () => void }) {
  const all = useSharedApproaches((s) => s.toReview)
  const waiting = all.filter((a) => a.state === 'waiting')
  const live = all.filter((a) => a.state === 'live')
  const off = live.filter((a) => votedOff(a.votes))
  const [query, setQuery] = useState('')
  const words = query.trim().toLowerCase()
  const found = words ? live.filter((a) => !off.includes(a) && `${a.name} ${a.placeName}`.toLowerCase().includes(words)).slice(0, 20) : []
  return (
    <PanelSection title="Approaches to approve" hint="Only you see this list. Players see an approach once you approve it." actions={<span className="panel-count">{waiting.length + off.length}</span>}>
      <div className="pins">
        <button type="button" className="ghost-btn" onClick={() => void reviewApproach({ action: 'list' })}>Check for new ones</button>
        {!waiting.length && !off.length && <small>Nothing is waiting.</small>}
        {[...waiting, ...off].map((a) => <Decision key={a.id} a={a} others={a.state === 'waiting' ? waiting.filter((o) => o.by === a.by).length - 1 : 0} onLocate={onLocate} />)}
        {live.length > off.length && <input type="search" placeholder={`Search ${live.length - off.length} approved to change or remove`} aria-label="Search approved approaches" value={query} onChange={(e) => setQuery(e.target.value)} />}
        {found.map((a) => <Decision key={a.id} a={a} others={0} onLocate={onLocate} />)}
      </div>
    </PanelSection>
  )
}

function Decision({ a, others, onLocate }: { a: ApproachToReview; others: number; onLocate?: () => void }) {
  const here = useSystemStore((s) => s.systemId === a.system)
  const [words, setWords] = useState({ name: a.name, note: a.note, size: a.size })
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState<'remove' | 'all' | null>(null)
  const act = async (step: Parameters<typeof reviewApproach>[0]) => { setBusy(true); await reviewApproach(step); setBusy(false); setSure(null) }
  const live = a.state === 'live', off = votedOff(a.votes)
  return (
    <article>
      <input type="text" maxLength={NAME_MAX} aria-label="Name" value={words.name} onChange={(e) => setWords({ ...words, name: e.target.value })} />
      <textarea rows={2} maxLength={NOTE_MAX} aria-label="Notes" placeholder="Notes" value={words.note} onChange={(e) => setWords({ ...words, note: e.target.value })} />
      <label>Largest ship it suits<select value={words.size ?? ''} onChange={(e) => setWords({ ...words, size: (e.target.value || null) as Size | null })}>
        <option value="">Not set</option>{SIZES.map((s) => <option key={s} value={s}>{SIZE_NAMES[s]}</option>)}
      </select></label>
      <Facts a={a} />
      <small>{systemName(a.system as SystemId)} · touchdown {FROM[a.siteFrom]}{a.siteHeight ? '' : ', height not known'} · hover at {metresText(a.plan.hover)} · go around: climb {metresText(a.missed.climb)}, heading {Math.round(a.missed.heading)}°</small>
      <small>Sent {new Date(a.saved).toLocaleString()}{others > 0 && ` · ${others} more from the same copy of the app`}</small>
      {live && <VoteText votes={a.votes} />}
      {off && <b>Players voted this one off the list.</b>}
      <div className="pin-actions">
        <button type="button" disabled={!here} title={here ? undefined : 'Open its star system first'} onClick={() => { if (showShared(a)) onLocate?.() }}>Show on map</button>
        <button type="button" className="pin-primary" disabled={busy || !words.name.trim()} onClick={() => void act({ action: 'approve', id: a.id, ...words })}>{live ? 'Save changes' : 'Approve'}</button>
        {off && <button type="button" disabled={busy} onClick={() => void act({ action: 'keep', id: a.id })}>Clear votes and put back</button>}
        <button type="button" disabled={busy} onClick={() => (live && sure !== 'remove' ? setSure('remove') : void act({ action: live ? 'remove' : 'refuse', id: a.id }))}>{live ? (sure === 'remove' ? 'Confirm removal' : 'Remove for everyone') : 'Refuse'}</button>
        {others > 0 && <button type="button" disabled={busy} onClick={() => (sure === 'all' ? void act({ action: 'refuse-all', id: a.id }) : setSure('all'))}>{sure === 'all' ? `Confirm: refuse all ${others + 1}` : `Refuse all ${others + 1} from this copy`}</button>}
      </div>
    </article>
  )
}
