import { useState, type FormEvent, type ReactNode } from 'react'
import { getBody } from '@/data/stanton'
import { isSystemId, systemName } from '@/data/systems'
import { isDone, shownGoals, shownTitle, type Goal, type MissionNote } from '@/nav/missionNotes'
import { addGoal, addList, addMission, changeGoal, changeNote, removeGoal, removeMissionNote, useCurrentMissions, useMissionNotes } from '@/store/missionNoteStore'
import { useNotesStore, type NoteGroup, type PlaceNote } from '@/store/notesStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { PanelSection } from '@/components/PanelSection'
import './notes.css'

type Item = { at: number; group?: string } & ({ place: PlaceNote } | { mission: MissionNote })

export function NotesPanel() {
  const { notes, groups, addGroup } = useNotesStore()
  const missions = useMissionNotes((s) => s.notes)
  const [naming, setNaming] = useState<string | null>(null)
  const [fresh, setFresh] = useState('')
  const now = useCurrentMissions()
  const loose = now.filter((x) => !x.note).map((x) => x.mission)
  const playing = new Set(now.map((x) => x.note?.id))

  // Mission notes stay in their place while their counts go up.
  const all: Item[] = [
    ...missions.map((m) => ({ mission: m, at: m.createdAt, group: m.group })),
    ...notes.map((p) => ({ place: p, at: p.updatedAt, group: p.group })),
  ].sort((a, b) => b.at - a.at)
  const known = new Set(groups.map((g) => g.id))
  const list = (items: Item[]) => (
    <ul className="notes-list">
      {items.map((i) => 'place' in i
        ? <Place key={`${i.place.systemId}:${i.place.placeId}`} n={i.place} />
        : <Mission key={i.mission.id} n={i.mission} playing={playing.has(i.mission.id)} fresh={i.mission.id === fresh} />)}
    </ul>
  )
  const free = all.filter((i) => !i.group || !known.has(i.group))
  const create = (e: FormEvent) => { e.preventDefault(); addGroup(naming ?? ''); setNaming(null) }

  return (
    <div className="notes-panel">
      <PanelSection title="Your notes" hint="Notes on places, missions and lists of your own. Choose a group on a note to move it there.">
        <div className="ovl-chips">
          <button type="button" className="ovl-chip" onClick={() => setFresh(addList())}>New list</button>
          <button type="button" className="ovl-chip" aria-expanded={naming !== null} onClick={() => setNaming(naming === null ? '' : null)}>New group</button>
        </div>
        {naming !== null && (
          <form className="jr-form" onSubmit={create}>
            <input type="text" autoFocus value={naming} maxLength={60} placeholder="Name of the group" aria-label="Name of the group" onChange={(e) => setNaming(e.target.value)} />
            <button type="submit" className="ghost-btn" disabled={!naming.trim()}>Create</button>
          </form>
        )}
        {loose.length > 0 && (
          <div className="notes-loose">
            <small className="muted">Missions you have in the game, without a note:</small>
            {loose.map((c, i) => <div key={c.mission ?? c.title + i}><span>{shownTitle(c.title)}</span><button type="button" className="ovl-chip" onClick={() => addMission(c)}>Add note</button></div>)}
          </div>
        )}
        {!all.length && <p className="muted">No notes yet. For a note on a place, select it on the map and open Notes on its card.</p>}
        {free.length > 0 && list(free)}
      </PanelSection>
      {groups.map((g, i) => {
        const items = all.filter((x) => x.group === g.id)
        return <Group key={g.id} g={g} count={items.length} first={!i} last={i === groups.length - 1}>{items.length ? list(items) : <p className="muted">Empty. Choose this group on a note to move it here.</p>}</Group>
      })}
    </div>
  )
}

function Group({ g, count, first, last, children }: { g: NoteGroup; count: number; first: boolean; last: boolean; children: ReactNode }) {
  const { changeGroup, removeGroup, shiftGroup } = useNotesStore()
  const [name, setName] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const save = (e: FormEvent) => { e.preventDefault(); if (name?.trim()) changeGroup(g.id, { name: name.trim() }); setName(null); setSure(false) }
  return (
    <section className="panel-section notes-group">
      <header>
        <button type="button" className="notes-fold" aria-expanded={!g.closed} onClick={() => changeGroup(g.id, { closed: !g.closed })}>
          <Arrow open={!g.closed} /><span>{g.name}</span>
        </button>
        <small className="muted">{count === 1 ? '1 note' : `${count} notes`}</small>
        <button type="button" className="ovl-chip" aria-expanded={name !== null} aria-label={`Change group ${g.name}`} onClick={() => { setName(name === null ? g.name : null); setSure(false) }}>Change</button>
      </header>
      {name !== null && (
        <form className="jr-form" onSubmit={save}>
          <input type="text" value={name} maxLength={60} aria-label="Name of the group" onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="ghost-btn" disabled={!name.trim()}>Save</button>
          <button type="button" className="ghost-btn" disabled={first} onClick={() => shiftGroup(g.id, -1)}>Move up</button>
          <button type="button" className="ghost-btn" disabled={last} onClick={() => shiftGroup(g.id, 1)}>Move down</button>
          <button type="button" className="ghost-btn" onClick={() => (sure ? removeGroup(g.id) : setSure(true))}>{sure ? 'Confirm: delete group' : 'Delete group'}</button>
          {sure && <small className="muted">The notes in it are kept.</small>}
        </form>
      )}
      {!g.closed && children}
    </section>
  )
}

const Arrow = ({ open }: { open: boolean }) => <svg className={open ? 'open' : ''} viewBox="0 0 12 12" width="11" height="11" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 2 8 6 4 10" /></svg>

function InGroup({ group, onMove }: { group?: string; onMove: (group: string | undefined) => void }) {
  const groups = useNotesStore((s) => s.groups)
  if (!groups.length) return null
  return (
    <select className="notes-select" aria-label="Group" value={groups.some((g) => g.id === group) ? group : ''} onChange={(e) => onMove(e.target.value || undefined)}>
      <option value="">No group</option>
      {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
    </select>
  )
}

/** Goes there, also in another star system, once its map has loaded. */
function show(n: PlaceNote) {
  const go = () => {
    const nav = useNavStore.getState()
    nav.setSelectedBodyId(n.placeId)
    nav.requestFocus(n.placeId)
    nav.setInfoOpen(true)
  }
  if (useSystemStore.getState().systemId === n.systemId || !isSystemId(n.systemId)) return go()
  useSystemStore.getState().setSystem(n.systemId)
  const stop = useNavStore.subscribe((s) => {
    if (useSystemStore.getState().systemId !== n.systemId) return stop()
    if (s.ready && getBody(n.placeId)) { stop(); go() }
  })
}

function Place({ n }: { n: PlaceNote }) {
  const { removeNote, moveNote } = useNotesStore()
  const here = useSystemStore((s) => s.systemId) === n.systemId
  const [sure, setSure] = useState(false)
  const place = here ? getBody(n.placeId) : undefined
  return (
    <li className="note">
      <div className="note-head">
        <button type="button" className="notes-name" title="Show on the map" onClick={() => show(n)}>{n.placeName}</button>
        <small className="muted">{[place?.containerName ?? place?.kind, place?.poiType, systemName(n.systemId)].filter(Boolean).join(' · ')}</small>
      </div>
      <p className="notes-text">{n.text}</p>
      <div className="note-acts">
        <button type="button" className="ovl-chip" onClick={() => show(n)}>Show on map</button>
        {place && <button type="button" className="ovl-chip" onClick={() => useNavStore.getState().setDestinationFromPlace(place)}>Route</button>}
        <InGroup group={n.group} onMove={(g) => moveNote(n, g)} />
        <button type="button" className="ovl-chip" onClick={() => (sure ? removeNote(n.placeId, n.systemId) : setSure(true))} onBlur={() => setSure(false)}>{sure ? 'Confirm: delete' : 'Delete'}</button>
      </div>
    </li>
  )
}

const num = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 2 })

function Mission({ n, playing, fresh }: { n: MissionNote; playing: boolean; fresh: boolean }) {
  const [edit, setEdit] = useState(fresh)
  const [sure, setSure] = useState(false)
  const following = useMissionNotes((s) => s.on)
  const goals = shownGoals(n), done = goals.filter(isDone).length
  const ready = goals.length > 0 && done === goals.length
  const fromGame = Boolean(n.contract || n.mission || n.giver || n.goals.some((g) => g.key))
  const state = n.doneAt ? `Completed ${new Date(n.doneAt).toLocaleDateString()}` : playing ? 'You have this mission now' : fromGame && following ? 'Not active in the game right now' : ''
  const unnamed = !n.doneAt && n.total ? n.total - n.goals.filter((g) => g.key && !g.gone).length : 0
  return (
    <li className={`note ${n.doneAt ? 'finished' : ''}`}>
      <div className="note-head">
        <button type="button" className="notes-fold" aria-expanded={!n.closed} onClick={() => changeNote(n.id, { closed: !n.closed })}><Arrow open={!n.closed} /><span>{n.title}</span></button>
        {goals.length > 0 && <small className="note-sum">{done} of {goals.length} done</small>}
        {(state || n.giver) && <small className={`note-state ${playing ? 'playing' : 'muted'}`}>{[n.giver, state].filter(Boolean).join(' · ')}</small>}
      </div>
      {goals.length > 0 && <div className="jr-bar"><i style={{ width: `${goals.reduce((sum, g) => sum + (isDone(g) ? 1 : g.have / g.want), 0) / goals.length * 100}%` }} /></div>}
      {!n.closed && (
        <>
          {edit && <input className="note-title" value={n.title} maxLength={200} autoFocus={fresh} aria-label="Title" onFocus={(e) => fresh && e.target.select()} onChange={(e) => changeNote(n.id, { title: e.target.value })} />}
          {ready && !n.doneAt && !playing && fromGame && following && <p className="note-ready">You have everything. Pick the mission up again to hand it in.</p>}
          <ul className="goals">{goals.map((g) => <Row key={g.id} n={n} g={g} edit={edit} />)}</ul>
          {unnamed > 0 && <p className="muted">The game counts {n.total} objectives but has not named {unnamed} of them. Look them up in the mission and add them under Edit.</p>}
          {(edit || !goals.length) && <Add id={n.id} />}
          {edit ? <textarea rows={2} value={n.text} maxLength={4000} placeholder="Your own text" aria-label="Your own text" onChange={(e) => changeNote(n.id, { text: e.target.value })} /> : n.text && <p className="notes-text">{n.text}</p>}
          <div className="note-acts">
            <button type="button" className={`ovl-chip ${edit ? 'active' : ''}`} onClick={() => setEdit(!edit)}>{edit ? 'Done editing' : 'Edit'}</button>
            <button type="button" className="ovl-chip" onClick={() => changeNote(n.id, { doneAt: n.doneAt ? undefined : Date.now() })}>{n.doneAt ? 'Open again' : 'Mark complete'}</button>
            <InGroup group={n.group} onMove={(group) => changeNote(n.id, { group })} />
            <button type="button" className="ovl-chip" onClick={() => (sure ? removeMissionNote(n) : setSure(true))} onBlur={() => setSure(false)}>{sure ? 'Confirm: delete' : 'Delete'}</button>
          </div>
        </>
      )}
    </li>
  )
}

function Row({ n, g, edit }: { n: MissionNote; g: Goal; edit: boolean }) {
  const set = (to: Partial<Goal>) => changeGoal(n.id, g.id, to)
  const count = (v: number) => set({ have: Math.min(Math.max(v || 0, 0), g.want), done: false })
  const done = isDone(g)
  if (edit) {
    return (
      <li className="goal editing">
        <input value={g.text} maxLength={200} aria-label="What you need" onChange={(e) => set({ text: e.target.value, own: true })} />
        <input type="number" min={1} value={g.want} aria-label={`Amount: ${g.text}`} onChange={(e) => { const want = Math.max(1, Number(e.target.value) || 1); set({ want, have: Math.min(g.have, want), own: true }) }} />
        <button type="button" className="ovl-chip" aria-label={`Remove ${g.text}`} onClick={() => removeGoal(n.id, g)}>×</button>
      </li>
    )
  }
  return (
    <li className={`goal ${done ? 'done' : ''}`}>
      <label>
        <input type="checkbox" checked={done} onChange={() => set(done ? { done: false, have: g.want > 1 && g.have < g.want ? g.have : 0 } : g.want > 1 ? { done: true } : { have: 1 })} />
        <span>{g.text}{g.gone && !done && <small className="muted"> The game no longer lists this.</small>}</span>
      </label>
      {g.want > 1 && (
        <span className="goal-count">
          <button type="button" className="ovl-chip" aria-label={`One less: ${g.text}`} disabled={!g.have} onClick={() => count(g.have - 1)}>−</button>
          <input type="number" min={0} max={g.want} value={g.have} aria-label={`You have: ${g.text}`} onChange={(e) => count(Number(e.target.value))} />
          <span>/ {num(g.want)}</span>
          <button type="button" className="ovl-chip" aria-label={`One more: ${g.text}`} disabled={g.have >= g.want} onClick={() => count(g.have + 1)}>+</button>
        </span>
      )}
    </li>
  )
}

function Add({ id }: { id: string }) {
  const [text, setText] = useState('')
  const [want, setWant] = useState('1')
  const add = (e: FormEvent) => { e.preventDefault(); addGoal(id, text, Number(want)); setText(''); setWant('1') }
  return (
    <form className="jr-form" onSubmit={add}>
      <input type="text" value={text} maxLength={200} placeholder="What you need" aria-label="What you need" onChange={(e) => setText(e.target.value)} />
      <input type="number" min={1} value={want} aria-label="Amount" onChange={(e) => setWant(e.target.value)} />
      <button type="submit" className="ghost-btn" disabled={!text.trim()}>Add</button>
    </form>
  )
}
