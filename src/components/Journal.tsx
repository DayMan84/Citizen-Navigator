import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { FieldGuide } from '@/components/FieldGuide'
import { NotesPanel } from '@/components/NotesPanel'
import { ConfirmOver } from '@/components/ConfirmOver'
import { Folding, PanelSection } from '@/components/PanelSection'
import { Tip } from '@/components/Tip'
import { getBodies, getBody } from '@/data/stanton'
import { systemName, type SystemId } from '@/data/systems'
import { WAITING } from '@/map/fog'
import { downloadJson } from '@/nav/download'
import { gained, label, progress, record, snapshot, type Expedition, type NewObjective, type Objective } from '@/nav/expedition'
import { DARK, MOST_RADIUS_KM, SHARED, areaKm2 } from '@/nav/ground'
import { firsts, legM, sums, type Leg } from '@/nav/journal'
import { formatEta } from '@/nav/liveNav'
import { SERVICE } from '@/store/dangerStore'
import { addExpedition, addObjective, choose, deleteAutoFlights, deleteJournal, dropExpedition, dropObjective, endExpedition, exportJournal, forgetPlace, importJournal, markDiscovered, markHere, startExpedition, tick, useJournal } from '@/store/journalStore'
import { turnTo, useJournalPage, type JournalPage } from '@/store/journalPage'
import { useMissionNotes } from '@/store/missionNoteStore'
import { useNavStore } from '@/store/navStore'
import { submitKept } from '@/store/placeStore'
import { openGuide } from '@/store/guideStore'
import { useSystemStore } from '@/store/systemStore'
import { PhotoLibrary } from '@/photo/PhotoLibrary'
import { ReplayLibrary } from '@/replay/ReplayLibrary'
import './journal.css'

export const COG = 'M18.5 12A6.5 6.5 0 1 1 5.5 12A6.5 6.5 0 1 1 18.5 12Z M14.4 12A2.4 2.4 0 1 1 9.6 12A2.4 2.4 0 1 1 14.4 12Z M12 5.5V2 M12 18.5V22 M5.5 12H2 M18.5 12H22 M7.4 7.4 4.9 4.9 M16.6 16.6 19.1 19.1 M7.4 16.6 4.9 19.1 M16.6 7.4 19.1 4.9'
/** Icons are our own drawings, on a grid of 24. */
const PAGES: [JournalPage, string, string][] = [
  ['log', 'Journal', 'M12 6.5C10 4.5 6.5 4 3 4.5V18.5C6.5 18 10 18.5 12 20.5C14 18.5 17.5 18 21 18.5V4.5C17.5 4 14 4.5 12 6.5V20.5'],
  ['guide', 'Field guide', 'M5 19C3 10 8 4 20 4C20.5 15 15 20.5 7.5 17.5 M4 21C6 16 9.5 12 14.5 9.5'],
  ['notes', 'Notes', 'M5 3H15L19 7V21H5Z M15 3V7H19 M8.5 11.5H15.5 M8.5 15.5H13.5'],
  ['goals', 'Goals', 'M4 5.5 6 7.5 9.5 3.5 M4 13 6 15 9.5 11 M4 20.5H9 M13 6H21 M13 13.5H21 M13 20.5H21'],
  ['replays', 'Replays', 'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12Z M10 8 16 12 10 16Z'],
  ['photos', 'Photos', 'M3 7H8L9.5 4.5H14.5L16 7H21V19.5H3Z M16 13A4 4 0 1 1 8 13A4 4 0 1 1 16 13Z'],
  ['settings', 'Settings', COG],
]
const day = (at: number) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const n = (v: number, digits = 0) => v.toLocaleString(undefined, { maximumFractionDigits: digits })
/** Flights are long and jumps are longer, so both need their own unit. */
const far = (m: number) => (m < 1e3 ? `${n(m)} m` : m < 1e9 ? `${n(m / 1e3)} km` : `${n(m / 1e9, 1)} million km`)
const height = (m: number) => `${n(m)} m`

export function JournalPanel() {
  const page = useJournalPage((s) => s.page)
  const { state, on, unsaved } = useJournal()
  // The journal opens where it was left, but never at its settings.
  useEffect(() => () => { if (useJournalPage.getState().page === 'settings') turnTo('log') }, [])
  return (
    <div className="jr">
      <div className="jr-tabs">
        {PAGES.map(([id, name, shape]) => (
          <button key={id} type="button" className={page === id ? 'active' : ''} aria-pressed={page === id} onClick={() => turnTo(id)}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7"><path d={shape} /></svg>
            {name}
          </button>
        ))}
      </div>
      {state === 'failed' && <p className="jr-warn" role="alert">Your journal can’t be read, so nothing is being recorded. Restart the app to try again.</p>}
      {unsaved && <p className="jr-warn" role="alert">The journal could not be saved. The app keeps trying. Check the free space on this computer.</p>}
      {!on && state !== 'failed' && (page === 'log' || page === 'goals') && <p className="jr-warn">Recording is off. <button type="button" className="jr-link" onClick={() => turnTo('settings')}>Open the journal settings</button> to turn it on.</p>}
      {page === 'log' && <Log />}
      {page === 'notes' && <NotesPanel />}
      {page === 'guide' && <FieldGuide />}
      {page === 'goals' && <Expeditions />}
      {page === 'replays' && <ReplayLibrary />}
      {page === 'photos' && <PhotoLibrary />}
      {page === 'settings' && <Folding><Settings /></Folding>}
    </div>
  )
}

function Toggle({ text, tip, checked, onChange }: { text: string; tip?: string; checked: boolean; onChange: (v: boolean) => void }) {
  const row = (
    <label className="ovl-toggle">
      <input type="checkbox" className="ovl-switch-input" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="ovl-switch" aria-hidden />
      <span className="ovl-toggle-label">{text}</span>
    </label>
  )
  return tip ? <Tip about={text} tip={tip}>{row}</Tip> : row
}

const Stat = ({ name, value, note }: { name: string; value: string; note?: string }) => <div><dt>{name}</dt><dd>{value}{note && <small>{note}</small>}</dd></div>
const legNote = (l: Leg) => [[l.from, l.to].filter(Boolean).join(' to '), l.ship, day(l.at)].filter(Boolean).join(' · ')

function flyTo(system: SystemId, id: string) {
  if (useSystemStore.getState().systemId !== system) return useSystemStore.getState().setSystem(system)
  const nav = useNavStore.getState()
  nav.setSelectedBodyId(id)
  nav.requestFocus(id)
}

const SHOWN = 30

function Log() {
  const { journal, rev, fog, auto } = useJournal()
  const [all, setAll] = useState(false)
  const [asking, setAsking] = useState('')
  const [only, setOnly] = useState<'all' | 'unmapped'>('all')
  // The journal is changed in place, and `rev` tells when.
  const { list, total, worlds } = useMemo(() => ({ list: firsts(journal), total: sums(journal), worlds: Object.values(journal.worlds).sort((a, b) => b.km2 - a.km2 || b.lastAt - a.lastAt) }), [journal, rev]) // eslint-disable-line react-hooks/exhaustive-deps
  const t = journal.totals
  const shown = only === 'all' ? list : list.filter((e) => e.kind === 'unmapped')
  return (
    <>
      <PanelSection title="So far" hint={`Since ${new Date(t.since).toLocaleDateString()}.`} tip="Kept on this computer, whatever happens to your progress in the game.">
        <dl className="jr-stats">
          <Stat name="Worlds visited" value={n(total.worlds)} note={`landed on ${total.landedOn}`} />
          <Stat name="Places found" value={n(total.places)} note={total.unmapped ? `and ${total.unmapped} not on the map` : undefined} />
          <Stat name="Ground explored" value={`${n(total.km2)} km²`} />
          <Stat name="Flown" value={far(t.flownM)} note={formatEta(t.flightMs / 1000)} />
          <Stat name="Quantum travel" value={far(t.quantumM)} note={`${t.jumps} ${t.jumps === 1 ? 'jump' : 'jumps'}`} />
          {t.drivenM > 0 && <Stat name="Driven" value={far(t.drivenM)} />}
          <Stat name="Landings" value={n(t.landings)} />
          <Stat name="Sunrises seen" value={n(t.sunrises)} />
          <Stat name="Sunsets seen" value={n(t.sunsets)} />
          {total.high && <Stat name="Highest ground" value={height(total.high.m)} note={total.high.world} />}
          {total.low && <Stat name="Lowest ground" value={height(total.low.m)} note={total.low.world} />}
          {t.farthest && <Stat name="Farthest flight" value={far(legM(t.farthest))} note={legNote(t.farthest)} />}
          {t.longest && <Stat name="Longest flight" value={formatEta(t.longest.ms / 1000)} note={legNote(t.longest)} />}
        </dl>
      </PanelSection>

      <PanelSection title="Worlds" actions={<span className="panel-count">{worlds.length}</span>}>
        {fog && !auto && <button type="button" className="ghost-btn" onClick={markHere}>Add the place where I am</button>}
        {!worlds.length && <p className="muted">Worlds appear here once you have been to them.</p>}
        <ul className="jr-list">
          {worlds.map((w) => {
            const r = getBody(w.id)?.radiusKm
            const share = w.system === useSystemStore.getState().systemId && r ? w.km2 / areaKm2(1, r) : null
            return (
              <li key={w.key}>
                <button type="button" className="jr-name" onClick={() => flyTo(w.system, w.id)}><strong>{w.name}</strong> <span className="muted">{systemName(w.system)}</span></button>
                <span>{w.unturned ? 'not recorded' : r && r > MOST_RADIUS_KM ? 'no ground' : share != null ? `${share > 0 && share < 0.001 ? '< 0.1' : n(share * 100, 1)}%` : `${n(w.km2)} km²`}</span>
                <small className="jr-wide"><button type="button" className="jr-link" onClick={() => openGuide({ page: 'world', key: w.key })}>Field guide</button> · {[`${w.visits} ${w.visits === 1 ? 'visit' : 'visits'}`, `${w.landings} ${w.landings === 1 ? 'landing' : 'landings'}`, w.high && `highest ${height(w.high.m)}`, w.low && `lowest ${height(w.low.m)}`, w.sunrises && `${w.sunrises} ${w.sunrises === 1 ? 'sunrise' : 'sunrises'}`, w.sunsets && `${w.sunsets} ${w.sunsets === 1 ? 'sunset' : 'sunsets'}`].filter(Boolean).join(' · ')}
                  {w.unturned && ' · explored ground can’t be recorded until it is known how this world turns'}
                </small>
              </li>
            )
          })}
        </ul>
      </PanelSection>

      <PanelSection title="Firsts" actions={<><button type="button" className={`ovl-chip ${only === 'all' ? 'active' : ''}`} onClick={() => setOnly('all')}>All</button><button type="button" className={`ovl-chip ${only === 'unmapped' ? 'active' : ''}`} onClick={() => setOnly('unmapped')}>Not on the map</button></>}>
        {!shown.length && <p className="muted">{only === 'all' ? 'Your first visits and landings appear here.' : 'When the game names a place that the map does not have, it appears here.'}</p>}
        <ul className="jr-list">
          {shown.slice(0, all ? undefined : SHOWN).map((e) => {
            const p = e.kind === 'place' || e.kind === 'unmapped' ? journal.places[e.key] : undefined
            const system = (p ?? journal.worlds[e.key]).system
            const id = p ? p.id : journal.worlds[e.key].id
            return (
              <li key={e.kind + e.key}>
                <button type="button" className="jr-name" disabled={!id} onClick={() => id && flyTo(system, id)}><strong>{e.title}</strong></button>
                <small>{day(e.at)}</small>
                <small>{e.detail} · {systemName(system)}</small>
                {p && (
                  <span className="jr-acts">
                    {fog && p.id && journal.marks[p.key] === false && <button type="button" className="ovl-chip" title="You were here, but it is not on your map yet" onClick={() => markDiscovered({ id: p.id!, name: p.name }, true, p.system)}>Add to map</button>}
                    {!p.id && SERVICE && p.fix && <button type="button" className="ovl-chip" title="Sends the /showlocation position for approval, so that it can be added to everyone’s map. You type the name yourself." onClick={() => submitKept(p.system, p.fix!)}>Submit</button>}
                    <button type="button" className="ovl-chip" onClick={() => { if (asking !== e.key) return setAsking(e.key); setAsking(''); forgetPlace(e.key) }}>{asking === e.key ? 'Confirm' : 'Remove'}</button>
                  </span>
                )}
                {p && !p.id && !p.fix && <small className="jr-wide">Use /showlocation there to be able to submit it.</small>}
              </li>
            )
          })}
        </ul>
        {!all && shown.length > SHOWN && <button type="button" className="ghost-btn" onClick={() => setAll(true)}>Show all {shown.length}</button>}
      </PanelSection>
    </>
  )
}

// ---------------------------------------------------------------- expeditions

/** Every planet and moon of the system on the map. */
const grandTour = (system: SystemId): NewObjective[] => getBodies().filter((b) => b.kind === 'planet' || b.kind === 'moon').map((b) => ({ type: 'world', key: `${system}/${b.id}`, name: b.name }))

function Expeditions() {
  const { journal, expeditions, rev } = useJournal()
  const system = useSystemStore((s) => s.systemId)
  const ready = useNavStore((s) => s.ready)
  const [name, setName] = useState('')
  const now = useMemo(() => snapshot(journal), [journal, rev]) // eslint-disable-line react-hooks/exhaustive-deps
  const all = record(expeditions, now)
  const add = (e: FormEvent) => { e.preventDefault(); addExpedition(name); setName('') }
  return (
    <>
      <PanelSection title="New goal list" tip="For yourself: name it, add objectives, then start. The journal ticks them off as you play. To write an adventure for others, open the Expeditions tab.">
        <form className="jr-form" onSubmit={add}>
          <input type="text" value={name} maxLength={80} placeholder="Name of the list" aria-label="Name of the list" onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="ghost-btn" disabled={!name.trim()}>Create</button>
        </form>
        <button type="button" className="ghost-btn" disabled={!ready} onClick={() => addExpedition(`Grand tour of ${systemName(system)}`, grandTour(system))}>Grand tour of {systemName(system)}</button>
      </PanelSection>
      {all.objectives > 0 && (
        <PanelSection title="Statistics">
          <dl className="jr-stats">
            <Stat name="Completed" value={n(all.finished)} note={all.dropped ? `${all.dropped} ended early` : undefined} />
            <Stat name="Objectives done" value={`${all.done} of ${all.objectives}`} note={`${Math.round((all.done / all.objectives) * 100)}%`} />
            <Stat name="Travelled" value={far(all.metres)} note="without quantum" />
            <Stat name="New ground" value={`${n(all.km2)} km²`} />
            {all.quickestMs != null && <Stat name="Quickest" value={formatEta(all.quickestMs / 1000)} />}
          </dl>
        </PanelSection>
      )}
      {expeditions.map((e) => <Card key={e.id} e={e} />)}
    </>
  )
}

function Card({ e }: { e: Expedition }) {
  const { journal, rev } = useJournal()
  const [sure, setSure] = useState('')
  const now = useMemo(() => snapshot(journal), [journal, rev]) // eslint-disable-line react-hooks/exhaustive-deps
  const got = gained(e, now)
  const done = e.objectives.filter((o) => o.doneAt).length
  const twice = (what: string, act: () => void) => () => { if (sure !== what) return setSure(what); setSure(''); act() }
  const status = !e.startedAt ? 'Not started' : e.dropped ? `Ended early, ${day(e.endedAt!)}` : e.endedAt ? `Completed ${day(e.endedAt)}` : `Under way since ${day(e.startedAt)}`
  const open = !e.endedAt
  return (
    <PanelSection title={e.name} hint={status} actions={<span className="panel-count">{done} / {e.objectives.length}</span>}>
      <ul className="jr-list">
        {e.objectives.map((o) => <Goal key={o.id} o={o} e={e} />)}
      </ul>
      {open && <AddObjective id={e.id} />}
      {e.startedAt && (
        <dl className="jr-stats">
          <Stat name="Time" value={formatEta(((e.endedAt ?? Date.now()) - e.startedAt) / 1000)} />
          <Stat name="Travelled" value={far(got.metres)} note={got.quantumM ? `and ${far(got.quantumM)} in quantum` : undefined} />
          <Stat name="New worlds and places" value={`${got.worlds} and ${got.places}`} />
          <Stat name="New ground" value={`${n(got.km2)} km²`} />
          <Stat name="Landings" value={n(got.landings)} />
          <Stat name="Sunrises and sunsets" value={`${got.sunrises} and ${got.sunsets}`} />
        </dl>
      )}
      <div className="ovl-chips">
        {!e.startedAt && <button type="button" className="ovl-chip active" disabled={!e.objectives.length} onClick={() => startExpedition(e.id)}>Start</button>}
        {e.startedAt && open && <button type="button" className="ovl-chip" onClick={twice('end', () => endExpedition(e.id))}>{sure === 'end' ? 'Confirm: end it now' : 'End early'}</button>}
        <button type="button" className="ovl-chip" onClick={twice('drop', () => dropExpedition(e.id))}>{sure === 'drop' ? 'Confirm: delete' : 'Delete'}</button>
      </div>
    </PanelSection>
  )
}

function Goal({ o, e }: { o: Objective; e: Expedition }) {
  const journal = useJournal((s) => s.journal)
  const { have, want } = progress(o, e, journal)
  const target = 'key' in o ? o.key.split('/') : null
  return (
    <li>
      {target ? <button type="button" className="jr-name" title="Show on the map" onClick={() => flyTo(target[0] as SystemId, target[1])}>{label(o)}</button> : <span>{label(o)}</span>}
      <span className="jr-acts">
        {o.type === 'custom' && e.startedAt && !e.endedAt ? <button type="button" className={`ovl-chip ${o.doneAt ? 'active' : ''}`} onClick={() => tick(e.id, o.id)}>{o.doneAt ? 'Done' : 'Mark done'}</button>
          : o.doneAt ? <strong>Done</strong> : want > 1 && <span className="muted">{n(Math.min(have, want))} / {n(want)}</span>}
        {!e.endedAt && !o.doneAt && <button type="button" className="ovl-chip" aria-label={`Remove objective: ${label(o)}`} onClick={() => dropObjective(e.id, o.id)}>×</button>}
      </span>
      {want > 1 && !o.doneAt && <div className="jr-bar"><i style={{ width: `${Math.min(100, (have / want) * 100)}%` }} /></div>}
    </li>
  )
}

const KINDS: [NewObjective['type'], string][] = [
  ['world', 'Visit the selected world'], ['land', 'Land on the selected world'], ['ground', 'Explore km² of the selected world'], ['place', 'Reach the selected place'],
  ['distance', 'Travel km'], ['places', 'Find new places'], ['sunrise', 'See sunrises'], ['sunset', 'See sunsets'], ['custom', 'Something else'],
]
const AMOUNTS: Partial<Record<NewObjective['type'], number>> = { ground: 1000, distance: 1000, places: 5, sunrise: 1, sunset: 1 }

function AddObjective({ id }: { id: string }) {
  const [type, setType] = useState<NewObjective['type']>('world')
  const [amount, setAmount] = useState(1)
  const [text, setText] = useState('')
  const system = useSystemStore((s) => s.systemId)
  const selected = useNavStore((s) => s.selectedBodyId)
  const place = selected && !selected.startsWith('pin:') ? getBody(selected) : undefined
  const world = place && (place.kind === 'planet' || place.kind === 'moon')
  const target = type === 'place' ? !world && place?.kind !== 'star' && place : ['world', 'land', 'ground'].includes(type) ? world && (type !== 'ground' || (place.radiusKm ?? 0) <= MOST_RADIUS_KM) && place : null
  const needsAmount = type in AMOUNTS
  const goal = (): NewObjective | null => {
    if (type === 'custom') return text.trim() ? { type, text: text.trim() } : null
    if (needsAmount && !(amount > 0)) return null
    if (type === 'distance' || type === 'places' || type === 'sunrise' || type === 'sunset') return { type, amount }
    if (!target) return null
    const at = { key: `${system}/${target.id}`, name: target.name }
    return type === 'ground' ? { type, ...at, amount } : { type, ...at }
  }
  const next = goal()
  return (
    <form className="jr-form" onSubmit={(e) => { e.preventDefault(); if (next) { addObjective(id, next); setText('') } }}>
      <select value={type} aria-label="Kind of objective" onChange={(e) => { const t = e.target.value as NewObjective['type']; setType(t); setAmount(AMOUNTS[t] ?? 1) }}>
        {KINDS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
      </select>
      {needsAmount && <input type="number" min={1} value={amount || ''} aria-label="How much" onChange={(e) => setAmount(Math.min(1e9, Math.floor(Number(e.target.value))))} />}
      {type === 'custom' && <input type="text" value={text} maxLength={200} placeholder="What to do. You tick it off yourself." aria-label="Objective" onChange={(e) => setText(e.target.value)} />}
      <button type="submit" className="ghost-btn" disabled={!next}>Add</button>
      {target !== null && <small className="muted">{target ? target.name : `Select a ${type === 'place' ? 'place' : 'planet or moon'} on the map first.`}</small>}
    </form>
  )
}

// ---------------------------------------------------------------- settings

/** Every switch of the journal, and the player's data. */
function Settings() {
  const { on, flights, state, fog, known, auto, notice } = useJournal()
  const [sure, setSure] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [note, setNote] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const act = async (work: () => Promise<unknown>, done: string) => {
    setSure('')
    try { await work(); setNote(done) } catch (err) { console.warn(err); setNote(err instanceof Error && /journal/i.test(err.message) ? err.message + '.' : 'That did not work. Check the free space on this computer.') }
  }
  const twice = (what: string, go: () => void) => () => (sure === what ? go() : setSure(what))
  return (
    <>
      <PanelSection title="Explorer mode">
        <Toggle text="Explorer mode" tip="Show the fog of exploration on the map." checked={fog} onChange={(v) => choose({ fog: v })} />
        {fog && <Toggle text="Show places I have not discovered" checked={known} onChange={(v) => choose({ known: v })} />}
        {fog && <Toggle text="Discover places automatically when I visit them" checked={auto} onChange={(v) => choose({ auto: v })} />}
        {fog && !auto && <p className="muted">Add places yourself: pick one in <b>Search</b> and choose <b>Mark as discovered</b>, or choose <b>Add the place where I am</b> on the journal’s first page. Explored ground still clears the fog.</p>}
        {fog && <Toggle text="Tell me at the start that explorer mode is on" checked={notice} onChange={(v) => choose({ notice: v })} />}
      </PanelSection>
      <PanelSection title="Recording" tip={<>
        <p>The journal keeps, on this computer only: worlds and places you were at and when, explored ground, distances, landings, records, and sunrises and sunsets. It does not keep your route.</p>
        <p>It is never sent anywhere. Only a place you submit yourself leaves this computer, with its /showlocation position and the name you type.</p>
        <p>Without game telemetry it records only from /showlocation: worlds, places near you, explored ground and light. Distances, landings, heights and flights need telemetry.</p>
      </>}>
        <Toggle text="Record my journal" checked={on} onChange={(v) => choose({ on: v })} />
      </PanelSection>
      <PanelSection title="Whole flights" tip="Off unless you turn it on. Each flight then keeps its full route, ship and instruments on this computer. The newest 20 are kept, plus the ones you save yourself.">
        <Toggle text="Keep whole flights for replay" checked={flights} onChange={(v) => choose({ flights: v })} />
        <button type="button" className="ghost-btn" onClick={twice('flights', () => void act(deleteAutoFlights, 'Automatically kept flights are deleted. Flights you saved are still there.'))}>{sure === 'flights' ? 'Confirm: delete them' : 'Delete automatically kept flights'}</button>
      </PanelSection>
      <MissionNoteSettings />
      <PanelSection title="Backup" tip="A backup file holds your whole journal and your goals. It contains game telemetry, so keep it for yourself.">
        <div className="ovl-chips">
          <button type="button" className="ghost-btn" disabled={state !== 'ready'} onClick={() => downloadJson(exportJournal(), `journal-${new Date().toISOString().slice(0, 10)}.json`)}>Save backup</button>
          <button type="button" className="ghost-btn" onClick={twice('import', () => file.current?.click())}>{sure === 'import' ? 'Confirm: replace this journal' : 'Restore backup'}</button>
        </div>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void act(async () => importJournal(await f.text()), 'Journal restored.') }} />
      </PanelSection>
      <PanelSection title="Delete" danger tip="Deletes the journal, explored ground and goals from this computer. This can’t be undone.">
        <button type="button" className="danger-btn" aria-haspopup="dialog" onClick={() => setDeleting(true)}>Delete my journal</button>
      </PanelSection>
      {deleting && (
        <ConfirmOver title="Delete your journal?" no="Keep my journal" yes="Delete my journal" onYes={() => void act(deleteJournal, 'Journal deleted.')} onClose={() => setDeleting(false)}>
          <p>This deletes the journal, explored ground and goals from this computer.</p>
          <p><strong>This can’t be undone.</strong></p>
        </ConfirmOver>
      )}
      {note && <p role="status">{note}</p>}
    </>
  )
}

function MissionNoteSettings() {
  const { on, ask } = useMissionNotes()
  return (
    <PanelSection title="Mission notes" tip="Mission notes stay on this computer. Notes you already have are kept when you turn this off.">
      <Toggle text="Follow my missions" tip="Follow my missions in the game and keep their notes up to date." checked={on} onChange={(v) => useMissionNotes.setState({ on: v })} />
      {on && <Toggle text="Ask me" tip="Ask me about adding a note when I have a new mission." checked={ask} onChange={(v) => useMissionNotes.setState({ ask: v })} />}
    </PanelSection>
  )
}

/** Key for the fog, over the map. */
export function FogLegend() {
  const fog = useJournal((s) => s.fog)
  const known = useJournal((s) => s.known)
  if (!fog) return null
  return (
    <div className="jr-legend">
      <span><i className="jr-key" style={{ background: 'rgb(214, 196, 170)' }} />Explored by you</span>
      <span><i className="jr-key" style={{ background: `rgb(${SHARED.slice(0, 3)})` }} />On a shared map</span>
      <span><i className="jr-key" style={{ background: `rgb(${DARK.slice(0, 3)})` }} />Unexplored</span>
      <span><i className="jr-key dot" style={{ background: WAITING }} />Waiting for approval</span>
      <button type="button" className={`ovl-chip ${known ? 'active' : ''}`} aria-pressed={known} title="Show places you have not discovered yet" onClick={() => choose({ known: !known })}>Known places</button>
      <button type="button" className="ovl-chip" onClick={() => choose({ fog: false })}>Hide fog</button>
    </div>
  )
}
