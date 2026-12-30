import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ExpeditionCreator } from '@/components/ExpeditionCreator'
import { PanelSection } from '@/components/PanelSection'
import { getBody } from '@/data/stanton'
import { systemName, type SystemId } from '@/data/systems'
import { canCheck, choosing, counted, goalText, inTime, isWhole, leftMs, openSteps, problems, score, stillNeeded, type Adventure, type Photo, type Place, type Run, type Stage, type Step } from '@/nav/adventure'
import { latLonOf } from '@/nav/frames'
import { formatEta } from '@/nav/liveNav'
import {
  WHY, askClue, beginHere, chooseWay, confirmDone, createAdventure, deleteAdventure, doneByHand, giveAnswer, giveDegrees, importAdventure, marksOf, openAdventure, openExample, resetRun, routeToMark, runClock,
  settle, showMark, startRun, takeOver, useAdventures, useOpenOne, type Kept,
} from '@/store/adventureStore'
import { useJournal } from '@/store/journalStore'
import './markers.css'
import './expeditions.css'

export const whereIs = (p: Pick<Place, 'system' | 'body'>) => `${systemName(p.system as SystemId)}, ${p.body ? getBody(p.body)?.name ?? p.body : 'in space'}`
/** The same with coordinates, as the map writes them. */
export function pointOf(p: Place) {
  const { lat, lon } = latLonOf(p.km)
  return isWhole(p) ? `${whereIs(p)}, the whole world` : p.body ? `${whereIs(p)}, ${lat.toFixed(2)}° / ${lon.toFixed(2)}°` : whereIs(p)
}

/** Write expeditions for other players, and play the ones they wrote. */
export function ExpeditionsPanel() {
  const open = useOpenOne()
  const { state, editing, incoming, unsaved } = useAdventures()
  return (
    <div className="exp">
      {state === 'failed' && <p className="exp-warn" role="alert">Your expeditions can’t be read. Restart the app to try again.</p>}
      {unsaved && <p className="exp-warn" role="alert">Your expeditions could not be saved. The app keeps trying. Check the free space on this computer.</p>}
      {incoming && (
        <PanelSection title="You have this expedition already">
          <div className="pins">
            <small>The file holds another version of “{incoming.name}”, saved {new Date(incoming.savedAt).toLocaleString()}. If a stage you are in is gone from it, you start again.</small>
            <div className="pin-actions">
              <button type="button" className="pin-primary" onClick={() => settle('replace')}>Replace mine</button>
              <button type="button" onClick={() => settle('both')}>Keep both</button>
              <button type="button" onClick={() => settle('cancel')}>Cancel</button>
            </div>
          </div>
        </PanelSection>
      )}
      {!open ? state === 'ready' && <Library /> : editing && open.mine ? <ExpeditionCreator key={open.a.id} a={open.a} /> : <Play key={open.a.id} kept={open} />}
    </div>
  )
}

function Library() {
  const { list, runs } = useAdventures()
  const file = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const status = ({ a }: Kept) => { const r = runs[a.id]; return !r ? 'Not started' : r.endedAt ? `Completed ${new Date(r.endedAt).toLocaleDateString()}` : 'Under way' }
  return (
    <PanelSection title="Expeditions" hint="Write an adventure for other players, or play one of theirs. You hand them out as files.">
      <div className="pins">
        <div className="pin-actions">
          <button type="button" className="pin-primary" onClick={createAdventure}>Create an expedition</button>
          <button type="button" onClick={() => file.current?.click()}>Open a file</button>
          <button type="button" onClick={() => void openExample().then((e) => setError(e ?? ''))}>Try the example</button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={async (e) => {
            const chosen = e.target.files?.[0]
            // The same file can be chosen again.
            e.target.value = ''
            if (chosen) setError(await importAdventure(await chosen.text()) ?? '')
          }} />
        </div>
        {error && <b role="alert">{error}</b>}
        {list.map((k) => (
          <article key={k.a.id}>
            <button type="button" className="pin-name" onClick={() => openAdventure(k.a.id)}>{k.a.name || 'Unnamed'}</button>
            <small>{[k.mine ? 'Made by you' : k.a.by ? `By ${k.a.by}` : 'From another player', status(k)].join(' · ')}</small>
            {k.a.summary && <p>{k.a.summary}</p>}
            <div className="pin-actions">
              <button type="button" onClick={() => openAdventure(k.a.id)}>{k.mine ? 'Test it' : 'Open'}</button>
              {k.mine && <button type="button" onClick={() => openAdventure(k.a.id, true)}>Edit</button>}
            </div>
          </article>
        ))}
      </div>
    </PanelSection>
  )
}

/** A button that asks once more before it does something that can't be undone. */
export function Twice({ children, sure, onClick, className }: { children: ReactNode; sure: string; onClick: () => void; className?: string }) {
  const [asked, setAsked] = useState(false)
  return <button type="button" className={className} onBlur={() => setAsked(false)} onClick={() => { if (asked) { setAsked(false); onClick() } else setAsked(true) }}>{asked ? sure : children}</button>
}

export function Photos({ a, ids }: { a: Adventure; ids: string[] }) {
  const [big, setBig] = useState<Photo | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (big) dialog.current?.showModal() }, [big])
  const shown = ids.flatMap((id) => a.photos.find((p) => p.id === id) ?? [])
  if (!shown.length) return null
  return (
    <div className="exp-photos">
      {shown.map((p) => (
        <figure key={p.id}>
          <button type="button" title="Show larger" onClick={() => setBig(p)}><img src={p.data} alt={p.caption || 'Photo of the expedition'} /></button>
          {p.caption && <figcaption>{p.caption}</figcaption>}
        </figure>
      ))}
      {big && (
        <dialog ref={dialog} className="exp-big" aria-label={big.caption || 'Photo'} onClose={() => setBig(null)} onClick={() => dialog.current?.close()}>
          <img src={big.data} alt={big.caption || 'Photo of the expedition'} />
          <p>{big.caption} <button type="button">Close</button></p>
        </dialog>
      )}
    </div>
  )
}
const Story = ({ children }: { children: string }) => (children ? <p className="exp-story">{children}</p> : null)

// ---------------------------------------------------------------- playing

function Play({ kept }: { kept: Kept }) {
  const { a, mine } = kept
  const run = useAdventures((s) => s.runs[a.id])
  const stops = problems(a).some((p) => p.stop)
  return (
    <>
      <PanelSection title={a.name || 'Unnamed'} hint={a.by ? `By ${a.by}` : undefined} actions={<button type="button" className="ghost-btn" onClick={() => openAdventure(null)}>All expeditions</button>}>
        <div className="pins">
          {!run && <Story>{a.summary}</Story>}
          {!run && (
            <>
              <small>{a.starts.length > 0 && `Starts ${a.starts.length > 1 ? 'at one of these' : 'here'}: ${a.starts.map((p) => `${p.name} (${whereIs(p)})`).join('; ')}. `}The stages stay hidden until you get to them.</small>
              <div className="pin-actions"><button type="button" className="pin-primary" disabled={stops} onClick={startRun}>{mine ? 'Start a test' : 'Start the expedition'}</button></div>
              {stops && <b>This expedition is not finished. Press Edit and look under “Check”.</b>}
            </>
          )}
          {run && <details key={String(run.steps.some((s) => s.doneAt))} open={!run.steps.some((s) => s.doneAt)}><summary>Introduction</summary><Story>{a.intro}</Story><Photos a={a} ids={a.introPhotos} /></details>}
          <div className="pin-actions">
            {mine && <button type="button" onClick={() => openAdventure(a.id, true)}>Edit</button>}
            {run && <Twice sure="Confirm: lose my progress" onClick={() => resetRun(a.id)}>Start again</Twice>}
            {!mine && <Twice sure="Confirm: show me all its secrets" onClick={() => takeOver(a.id)}>Make my own version</Twice>}
            <Twice className="op-delete" sure="Confirm delete" onClick={() => deleteAdventure(a.id)}>Delete</Twice>
          </div>
        </div>
      </PanelSection>
      {run && <Running a={a} run={run} />}
    </>
  )
}

function Running({ a, run }: { a: Adventure; run: Run }) {
  const open = openSteps(a, run), choice = choosing(a, run), ending = a.endings.find((e) => e.id === run.ending), needed = stillNeeded(a, run)
  const done = run.steps.filter((s) => s.doneAt).flatMap((step) => { const stage = a.stages.find((s) => s.id === step.stage); return stage ? [{ stage, step }] : [] }).sort((x, y) => x.step.doneAt! - y.step.doneAt!)
  // The words that end the last stage lead over to the next.
  const last = done.filter((d) => !d.stage.optional).at(-1)
  return (
    <>
      {!run.begunAt && <Beginning a={a} />}
      {last?.stage.after && !run.endedAt && <PanelSection title={`After “${last.stage.name}”`}><div className="pins"><Story>{last.stage.after}</Story></div></PanelSection>}
      {choice && (
        <PanelSection title="What do you do?" hint="Your choice decides how the expedition goes on.">
          <div className="pins">{choice.ways.map((w) => <button key={w.id} type="button" onClick={() => chooseWay(w.id)}>{w.label}</button>)}</div>
        </PanelSection>
      )}
      {open.map(({ stage, step }) => <OpenStage key={stage.id} a={a} run={run} stage={stage} step={step} />)}
      {run.ending && !run.endedAt && <PanelSection title="Almost there"><div className="pins"><small>Complete {needed} more optional {needed === 1 ? 'stage' : 'stages'} to reach the end.</small></div></PanelSection>}
      {run.begunAt && !run.ending && <p className="exp-more">What comes next stays hidden until you get there.</p>}
      {run.endedAt && ending && <Finished a={a} run={run} name={ending.name} text={ending.text} photos={ending.photos} />}
      {done.length > 0 && (
        <PanelSection title="Completed" actions={<span className="panel-count">{done.length}</span>}>
          <div className="pins">
            {done.map(({ stage, step }) => (
              <details key={stage.id}>
                <summary>{stage.name}{stage.optional && ' (optional)'}</summary>
                <Story>{stage.text}</Story>
                <Photos a={a} ids={stage.photos} />
                <Story>{stage.after}</Story>
                {(stage.goal.type === 'reach' || stage.goal.type === 'locate') && stage.goal.place && <small>{stage.goal.place.name} · {pointOf(stage.goal.place)}</small>}
                {step.way && <small>You chose: {stage.ways.find((w) => w.id === step.way)?.label}</small>}
                <small>{new Date(step.doneAt!).toLocaleString()}{step.byHand && ' · marked done by hand'}</small>
              </details>
            ))}
          </div>
        </PanelSection>
      )}
    </>
  )
}

/** Buttons for a place the player can see on the map. */
function MarkActions({ of }: { of: string }) {
  const state = useAdventures()
  const mark = marksOf(state).find((m) => m.key === of || m.key === `area-${of}`)
  if (!mark) return null
  return (
    <>
      <button type="button" onClick={() => showMark(mark)}>Show on map</button>
      <button type="button" onClick={() => routeToMark(mark)}>Route to</button>
    </>
  )
}

function Beginning({ a }: { a: Adventure }) {
  return (
    <PanelSection title={a.starts.length > 1 ? 'Go to a starting location' : 'Go to the starting location'} hint="The first stage opens when you arrive. Without game telemetry, use /showlocation there.">
      <div className="pins">
        {a.starts.map((p, i) => (
          <article key={i}><strong>{p.name}</strong><small>{whereIs(p)}</small><div className="pin-actions"><MarkActions of={`start-${i}`} /></div></article>
        ))}
        <div className="pin-actions"><Twice sure="Confirm: begin without being there" onClick={beginHere}>Begin anyway</Twice></div>
      </div>
    </PanelSection>
  )
}

const TRAVEL = { foot: 'on foot', ground: 'in a ground vehicle', ship: 'in a ship' }
/** What the app checks, and what it can't. */
function Conditions({ stage }: { stage: Stage }) {
  const g = stage.goal
  if (g.type !== 'reach' && !stage.warning) return null
  return (
    <>
      {stage.warning && <p className="exp-warning">{stage.warning}</p>}
      {g.type === 'reach' && g.light && <small>Counts only {g.light === 'night' ? 'at night' : 'in daylight'} there.</small>}
      {g.type === 'reach' && g.travel && <small>Arrive {TRAVEL[g.travel]}. The app can only see that with game telemetry, so otherwise it is up to you.</small>}
      {g.type === 'reach' && g.place && !canCheck(g.place) && <small>The app can’t compare positions on this world, because it is not known how it turns. Mark the stage done yourself.</small>}
    </>
  )
}

function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (!on) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [on])
  return now
}
const clock = (ms: number) => { const s = Math.ceil(ms / 1000), two = (v: number) => String(v).padStart(2, '0'); return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}` }

function OpenStage({ a, run, stage, step }: { a: Adventure; run: Run; stage: Stage; step: Step }) {
  const note = useAdventures((s) => s.notes[stage.id])
  const now = useNow(Boolean(stage.limitMin && step.clockAt))
  const g = stage.goal, left = leftMs(stage, step, now), ready = inTime(stage, step, now)
  return (
    <PanelSection title={stage.name} hint={stage.optional ? 'Optional' : `Stage ${run.steps.filter((s) => !a.stages.find((v) => v.id === s.stage)?.optional).length}`}>
      <div className="pins">
        <Story>{stage.text}</Story>
        <Photos a={a} ids={stage.photos} />
        <strong className="exp-goal">{goalText(g)}</strong>
        <Conditions stage={stage} />
        {stage.limitMin && (
          <div className="pin-actions exp-clock">
            {left != null && left > 0 ? <strong role="timer">{clock(left)} left</strong> : <span>{step.clockAt ? 'Time is up.' : `You have ${stage.limitMin} min once you start the clock.`}</span>}
            {!ready && <button type="button" className="pin-primary" onClick={() => runClock(stage.id)}>{step.clockAt ? 'Try again' : 'Start the clock'}</button>}
          </div>
        )}
        {g.type === 'reach' && <div className="pin-actions"><MarkActions of={stage.id} /></div>}
        {g.type === 'reach' && <small>{note ? WHY[note] : 'Counts by itself when you are there. Without game telemetry, use /showlocation.'}</small>}
        {g.type === 'answer' && <Answer id={stage.id} disabled={!ready} />}
        {g.type === 'locate' && <Locate id={stage.id} place={g.place!} disabled={!ready} />}
        {g.type === 'journal' && <Counting stage={stage} step={step} />}
        {g.type === 'confirm' && <div className="pin-actions"><button type="button" className="pin-primary" disabled={!ready} onClick={() => confirmDone(stage.id)}>Done</button></div>}
        {step.clues > 0 && <ol className="exp-clues">{stage.clues.slice(0, step.clues).map((c, i) => <li key={i}>{c}</li>)}</ol>}
        <div className="pin-actions">
          {step.clues < stage.clues.length && <button type="button" onClick={() => askClue(stage.id)}>{step.clues ? 'Another clue' : 'Give me a clue'} ({stage.clues.length - step.clues} left)</button>}
          {g.type !== 'confirm' && <Twice className="op-delete" sure="Confirm: mark it done" onClick={() => doneByHand(stage.id)}>It doesn’t register</Twice>}
        </div>
      </div>
    </PanelSection>
  )
}

function Answer({ id, disabled }: { id: string; disabled: boolean }) {
  const [text, setText] = useState('')
  const [wrong, setWrong] = useState(false)
  return (
    <form className="pin-actions" onSubmit={(e) => { e.preventDefault(); if (text.trim()) setWrong(!giveAnswer(id, text)) }}>
      <input type="text" className="exp-answer" maxLength={80} placeholder="Your answer" aria-label="Your answer" value={text} onChange={(e) => { setText(e.target.value); setWrong(false) }} />
      <button type="submit" className="pin-primary" disabled={disabled || !text.trim()}>Answer</button>
      {wrong && <span role="status">That is not it.</span>}
    </form>
  )
}
function Locate({ id, place, disabled }: { id: string; place: Place; disabled: boolean }) {
  const [lat, setLat] = useState('')
  const [lon, setLon] = useState('')
  const misses = useAdventures((s) => s.runs[s.openId ?? '']?.steps.find((v) => v.stage === id)?.misses ?? 0)
  const ok = [lat, lon].every((v) => v.trim() && Number.isFinite(Number(v))) && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180
  return (
    <>
      <form className="pin-actions" onSubmit={(e) => { e.preventDefault(); if (ok) giveDegrees(id, Number(lat), Number(lon)) }}>
        <input type="text" className="exp-degrees" inputMode="decimal" placeholder="Latitude" aria-label="Latitude" value={lat} onChange={(e) => setLat(e.target.value)} />
        <input type="text" className="exp-degrees" inputMode="decimal" placeholder="Longitude" aria-label="Longitude" value={lon} onChange={(e) => setLon(e.target.value)} />
        <button type="submit" className="pin-primary" disabled={disabled || !ok}>Check</button>
        {misses > 0 && <span role="status">Not there. Wrong guesses: {misses}</span>}
      </form>
      <small>On {getBody(place.body ?? '')?.name ?? place.body}, in degrees as the map shows them for a place. Or right-click the ground there and choose “This is the place”.</small>
    </>
  )
}
function Counting({ stage, step }: { stage: Stage; step: Step }) {
  const { journal, on } = useJournal()
  useJournal((s) => s.rev)
  const what = stage.goal.type === 'journal' ? stage.goal.what : null
  if (!what) return null
  const { have, want } = counted(step, what, journal)
  return (
    <>
      {want > 1 && <><div className="exp-bar"><i style={{ width: `${Math.min(100, (have / want) * 100)}%` }} /></div><small>{Math.min(have, want).toLocaleString(undefined, { maximumFractionDigits: 0 })} of {want.toLocaleString()}</small></>}
      <small>{on ? 'Your discovery journal counts this from the moment the stage opened.' : 'Your discovery journal is off, so nothing counts. Turn it on in the Journal, under the settings cog.'}</small>
    </>
  )
}

function Finished({ a, run, name, text, photos }: { a: Adventure; run: Run; name: string; text: string; photos: string[] }) {
  const s = score(a, run)
  const facts = [
    `${s.stages} ${s.stages === 1 ? 'stage' : 'stages'}${s.optional ? ` and ${s.optional} optional` : ''}`, formatEta(s.ms / 1000), `${s.clues} ${s.clues === 1 ? 'clue' : 'clues'} used`,
    s.misses && `${s.misses} wrong ${s.misses === 1 ? 'guess' : 'guesses'}`, s.clocks && `${s.clocks} extra ${s.clocks === 1 ? 'try' : 'tries'} against the clock`, s.byHand && `${s.byHand} marked done by hand`,
  ].filter(Boolean)
  return (
    <PanelSection title={name || 'The end'} hint="Expedition complete">
      <div className="pins"><Story>{text}</Story><Photos a={a} ids={photos} /><small>{facts.join(' · ')}</small></div>
    </PanelSection>
  )
}
