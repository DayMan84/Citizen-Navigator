import { useRef, useState, type ReactNode } from 'react'
import { PanelSection } from '@/components/PanelSection'
import { Twice, pointOf } from '@/components/ExpeditionsPanel'
import { getBody } from '@/data/stanton'
import { MOST, canCheck, hideIn, isWhole, leadsOn, newGoal, problems, type Adventure, type Ending, type Goal, type Place, type Stage } from '@/nav/adventure'
import { label, type NewObjective } from '@/nav/expedition'
import { shrink } from '@/nav/shrinkPhoto'
import {
  addEnding, addPhoto, addStage, change, changeEnding, changePhoto, changeStage, deleteAdventure, exportAdventure, moveStage, openAdventure, pick, placeFrom, placeFromFix, putPlace, removeEnding, removeStage, useAdventures,
} from '@/store/adventureStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'

/** Write an expedition: its introduction, stages and endings. */
export function ExpeditionCreator({ a }: { a: Adventure }) {
  const [openStage, setOpenStage] = useState<string | null>(a.stages[0]?.id ?? null)
  const found = problems(a), stop = found.some((p) => p.stop), optional = a.stages.filter((s) => s.optional).length
  return (
    <>
      <PanelSection title="Expedition" actions={<button type="button" className="ghost-btn" onClick={() => openAdventure(null)}>All expeditions</button>}>
        <div className="pins">
          <label>Name<input type="text" maxLength={MOST.name} value={a.name} onChange={(e) => change({ name: e.target.value })} /></label>
          <label>Made by, as players will see it<input type="text" maxLength={MOST.by} placeholder="Leave empty to stay unnamed" value={a.by} onChange={(e) => change({ by: e.target.value })} /></label>
          <label>What it is about, shown before the start<textarea rows={2} maxLength={MOST.summary} value={a.summary} onChange={(e) => change({ summary: e.target.value })} /></label>
          <label>Introduction<textarea rows={5} maxLength={MOST.text} placeholder="Opens the story once the player starts." value={a.intro} onChange={(e) => change({ intro: e.target.value })} /></label>
          <PhotoPicker a={a} ids={a.introPhotos} put={(introPhotos) => ({ introPhotos })} />
        </div>
      </PanelSection>

      <PanelSection title="Starting locations" hint="The first stage opens when the player gets within 2 km of one of these. Without any it opens at once." actions={<span className="panel-count">{a.starts.length}</span>}>
        <div className="pins">
          {a.starts.map((p, i) => (
            <article key={i}>
              <input type="text" maxLength={MOST.name} aria-label="Name of the starting location" value={p.name} onChange={(e) => change({ starts: a.starts.map((v, k) => (k === i ? { ...v, name: e.target.value } : v)) })} />
              <small>{pointOf(p)}{!canCheck(p) && ' · the app can’t check positions there, so players have to begin by hand'}</small>
              <div className="pin-actions"><button type="button" onClick={() => change({ starts: a.starts.filter((_, k) => k !== i) })}>Remove</button></div>
            </article>
          ))}
          {a.starts.length < MOST.starts && <PlaceButtons title="Starting location" put={(p) => change({ starts: [...a.starts, p].slice(0, MOST.starts) })} />}
        </div>
      </PanelSection>

      <PanelSection title="Stages" hint="Players see a stage only once they completed the one before it." actions={<span className="panel-count">{a.stages.length}</span>}>
        <div className="pins">
          {a.stages.map((s, i) => <StageRow key={s.id} a={a} stage={s} n={i} open={openStage === s.id} onOpen={() => setOpenStage(openStage === s.id ? null : s.id)} />)}
          <div className="pin-actions">
            <button type="button" className="pin-primary" onClick={() => setOpenStage(addStage() ?? null)}>+ Add a stage</button>
            <button type="button" title="Opens together with the stage above it, and nothing waits for it." onClick={() => setOpenStage(addStage(true) ?? null)}>+ Optional stage</button>
          </div>
          {optional > 0 && (
            <label>Optional stages needed for the ending
              <input type="number" min={0} max={optional} value={a.needs} onChange={(e) => change({ needs: Math.max(0, Math.min(optional, Math.floor(Number(e.target.value) || 0))) })} />
            </label>
          )}
        </div>
      </PanelSection>

      <PanelSection title="Endings" hint="After the last stage the first ending follows. Stages can lead to the others." actions={<span className="panel-count">{a.endings.length}</span>}>
        <div className="pins">
          {a.endings.map((e) => <EndingRow key={e.id} a={a} ending={e} />)}
          {a.endings.length < MOST.endings && <button type="button" onClick={addEnding}>+ Add an ending</button>}
        </div>
      </PanelSection>

      <PanelSection title="Check" hint={found.length ? undefined : 'Everything is in place.'}>
        <div className="pins">
          {found.length > 0 && <ul className="exp-check">{found.map((p, i) => <li key={i} data-stop={p.stop}>{p.stage ? <button type="button" onClick={() => setOpenStage(p.stage!)}>{p.text}</button> : p.text}</li>)}</ul>}
          <div className="pin-actions">
            <button type="button" className="pin-primary" disabled={stop} onClick={() => void exportAdventure()}>Export file</button>
            <button type="button" disabled={stop} onClick={() => openAdventure(a.id)}>Test it</button>
            <Twice className="op-delete" sure="Confirm delete" onClick={() => deleteAdventure(a.id)}>Delete</Twice>
          </div>
          <small>Send the file to other players. They open it here under Expeditions. It holds your story, photos and the places you chose, and never telemetry or your progress.</small>
          <small>The story in the file is packed, so nobody spoils it by accident. Someone who really wants to can still unpack it.</small>
        </div>
      </PanelSection>
    </>
  )
}

/** Three ways to choose a place, none of which can bring telemetry in. */
function PlaceButtons({ title, put }: { title: string; put: (place: Place) => void }) {
  const selectedId = useNavStore((s) => s.selectedBodyId)
  const picking = useAdventures((s) => s.picking?.title === title)
  const selected = selectedId && !selectedId.startsWith('pin:exp:') ? getBody(selectedId) : undefined
  const place = selected?.kind === 'star' ? undefined : selected
  const take = (p: Place | null) => { if (p) put(p) }
  return (
    <>
      <div className="pin-actions">
        <button type="button" aria-pressed={picking} onClick={() => pick(picking ? null : { title, put })}>{picking ? 'Right-click the map…' : 'Pick on the map'}</button>
        <button type="button" disabled={!place} onClick={() => place && take(placeFrom(place))}>{place ? `Use ${place.name}` : 'Use the selected place'}</button>
        <button type="button" title="Uses your last /showlocation of the last ten minutes" onClick={() => take(placeFromFix())}>Use my /showlocation</button>
      </div>
      {picking && <small>Right-click a place or the ground and choose “Use for the expedition”. Zoom in first for a finer position.</small>}
    </>
  )
}

function PhotoPicker({ a, ids, put }: { a: Adventure; ids: string[]; put: (ids: string[]) => Partial<Adventure> }) {
  const file = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const add = async (chosen: File) => {
    try {
      const data = await shrink(chosen, MOST.photo)
      setError('')
      addPhoto(data, (id) => put([...ids, id]))
    } catch (err) { console.warn(err); setError('This file is not a picture the app can read.') }
  }
  return (
    <div className="exp-photo-edit">
      {ids.map((id) => {
        const p = a.photos.find((v) => v.id === id)
        return p && (
          <div key={id}>
            <img src={p.data} alt="" />
            <input type="text" maxLength={MOST.name} placeholder="Caption (optional)" aria-label="Caption" value={p.caption} onChange={(e) => changePhoto(id, e.target.value)} />
            <button type="button" aria-label="Remove photo" onClick={() => change(put(ids.filter((v) => v !== id)))}>✕</button>
          </div>
        )
      })}
      {ids.length < MOST.each && <button type="button" title="Use your own screenshots. They are made smaller, and details such as the date are left out." onClick={() => file.current?.click()}>+ Photo</button>}
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) void add(chosen) }} />
      {error && <b role="alert">{error}</b>}
    </div>
  )
}

const KINDS: [Goal['type'], string][] = [['reach', 'Reach a place'], ['locate', 'Work out coordinates'], ['answer', 'Answer a question'], ['journal', 'Do something the journal counts'], ['confirm', 'Player marks it done']]

function StageRow({ a, stage: s, n, open, onOpen }: { a: Adventure; stage: Stage; n: number; open: boolean; onOpen: () => void }) {
  const set = (patch: Partial<Stage>) => changeStage(s.id, patch)
  const photosOf = (photos: string[]): Partial<Adventure> => ({ stages: a.stages.map((v) => (v.id === s.id ? { ...v, photos } : v)) })
  return (
    <article className="exp-stage" data-optional={s.optional}>
      <header>
        <button type="button" className="pin-name" aria-expanded={open} onClick={onOpen}>{open ? '▾' : '▸'} {n + 1}. {s.name || 'Unnamed'}{s.optional && <small>optional</small>}</button>
        <span>
          <button type="button" aria-label="Move up" disabled={n === 0} onClick={() => moveStage(s.id, -1)}>↑</button>
          <button type="button" aria-label="Move down" disabled={n === a.stages.length - 1} onClick={() => moveStage(s.id, 1)}>↓</button>
        </span>
      </header>
      {open && (
        <div className="pins">
          <label>Name, seen once the stage opens<input type="text" maxLength={MOST.name} value={s.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <label><input type="checkbox" checked={s.optional} onChange={(e) => set({ optional: e.target.checked })} />Optional: opens together with the stage above it</label>
          <label>Story<textarea rows={4} maxLength={MOST.text} value={s.text} onChange={(e) => set({ text: e.target.value })} /></label>
          <PhotoPicker a={a} ids={s.photos} put={photosOf} />
          <label>To complete it{' '}
            <select value={s.goal.type} onChange={(e) => set({ goal: newGoal(e.target.value as Goal['type']) })}>{KINDS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>
          </label>
          <GoalFields stage={s} n={n} set={set} />
          <Clues clues={s.clues} set={(clues) => set({ clues })} />
          <label>Hazards and rules, in your words<textarea rows={2} maxLength={MOST.clue} placeholder="Freezing at night. Land at least 2 km away and walk." value={s.warning} onChange={(e) => set({ warning: e.target.value })} /></label>
          <label>Time limit in minutes<input type="number" min={1} max={1440} placeholder="None" value={s.limitMin ?? ''} onChange={(e) => { const v = Number(e.target.value); set({ limitMin: v >= 1 ? Math.min(1440, v) : null }) }} /></label>
          <label>Shown when it is done<textarea rows={3} maxLength={MOST.text} value={s.after} onChange={(e) => set({ after: e.target.value })} /></label>
          {!s.optional && <Ways a={a} stage={s} set={set} />}
          <div className="pin-actions"><Twice className="op-delete" sure="Confirm: remove stage" onClick={() => removeStage(s.id)}>Remove stage</Twice></div>
        </div>
      )}
    </article>
  )
}

const RADII = [0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100, 500, 1000, 5000]
const AREAS = [5, 10, 25, 50, 100, 250, 500, 1000, 10_000]
const kmText = (km: number) => (km < 1 ? `${km * 1000} m` : `${km.toLocaleString()} km`)
function Radius({ text, value, all, onChange }: { text: string; value: number; all: number[]; onChange: (km: number) => void }) {
  const list = all.includes(value) ? all : [...all, value].sort((x, y) => x - y)
  return <label>{text}{' '}<select value={value} onChange={(e) => onChange(Number(e.target.value))}>{list.map((r) => <option key={r} value={r}>{kmText(r)}</option>)}</select></label>
}

function GoalFields({ stage: s, n, set }: { stage: Stage; n: number; set: (patch: Partial<Stage>) => void }) {
  const g = s.goal
  if (g.type === 'answer') return (
    <>
      <label>Question<input type="text" maxLength={MOST.text} value={g.question} onChange={(e) => set({ goal: { ...g, question: e.target.value } })} /></label>
      <label>Right answers, one on each line<textarea rows={3} value={g.answers.join('\n')} onChange={(e) => set({ goal: { ...g, answers: e.target.value.split('\n').slice(0, MOST.answers).map((v) => v.slice(0, MOST.answer)) } })} /></label>
      <small>Capitals, spaces and punctuation don’t matter.</small>
    </>
  )
  if (g.type === 'journal') return <JournalGoal what={g.what} set={(what) => set({ goal: { type: 'journal', what } })} />
  if (g.type === 'confirm') return <small>For things the app can’t see, such as a cave entrance or a rock. The player presses Done.</small>
  const { place } = g, whole = Boolean(place && isWhole(place))
  const wide = (km: number) => (place ? hideIn(place, km) : null)
  return (
    <>
      {place && (
        <>
          <label>Name of the place<input type="text" maxLength={MOST.name} value={place.name} onChange={(e) => set({ goal: { ...g, place: { ...place, name: e.target.value } } })} /></label>
          <small>{pointOf(place)}</small>
          {g.type === 'reach' && !canCheck(place) && <b>It is not known how this world turns, so the app can’t tell when someone is there. Players have to mark it done by hand.</b>}
        </>
      )}
      <PlaceButtons title={`Stage ${n + 1}`} put={(p) => putPlace(s.id, p)} />
      <Radius text={g.type === 'reach' ? (whole ? 'Counts from this far above the ground' : 'Counts within') : 'Right within'} value={g.radiusKm} all={RADII} onChange={(radiusKm) => set({ goal: { ...g, radiusKm } })} />
      {g.type === 'reach' && (
        <>
          <small>Worlds turn, so a /showlocation can be off by some hundred metres. One kilometre is a good start.</small>
          <label>The player sees{' '}
            <select value={g.shown} onChange={(e) => { const shown = e.target.value as typeof g.shown; set({ goal: { ...g, shown, area: shown === 'area' ? wide(Math.max(25, g.radiusKm * 5)) : null } }) }}>
              <option value="marker">the place on the map</option><option value="area" disabled={whole}>a search area around it</option><option value="hidden">nothing, only your story and clues</option>
            </select>
          </label>
          {g.shown === 'area' && place && <Radius text="Size of the search area" value={g.area?.radiusKm ?? 25} all={AREAS} onChange={(km) => set({ goal: { ...g, area: wide(km) } })} />}
          {!whole && <label>Time of day there{' '}
            <select value={g.light ?? ''} onChange={(e) => set({ goal: { ...g, light: (e.target.value || null) as typeof g.light } })}><option value="">Any</option><option value="day">Only in daylight</option><option value="night">Only at night</option></select>
          </label>}
          <label>Arrive{' '}
            <select value={g.travel ?? ''} onChange={(e) => set({ goal: { ...g, travel: (e.target.value || null) as typeof g.travel } })}><option value="">Any way</option><option value="foot">On foot</option><option value="ground">In a ground vehicle</option><option value="ship">In a ship</option></select>
          </label>
          {g.travel && <small>The app can only check this for players who use game telemetry.</small>}
        </>
      )}
    </>
  )
}

const COUNTED: [NewObjective['type'], string, number?][] = [
  ['world', 'Visit the selected world'], ['land', 'Land on the selected world'], ['ground', 'Explore new km² of the selected world', 500], ['place', 'Visit the selected place'],
  ['distance', 'Travel km without quantum', 100], ['places', 'Find new places', 3], ['sunrise', 'See sunrises', 1], ['sunset', 'See sunsets', 1],
]
function JournalGoal({ what, set }: { what: NewObjective | null; set: (what: NewObjective | null) => void }) {
  const [type, setType] = useState<NewObjective['type']>(what?.type ?? 'land')
  const system = useSystemStore((s) => s.systemId), selectedId = useNavStore((s) => s.selectedBodyId)
  const selected = selectedId && !selectedId.startsWith('pin:') ? getBody(selectedId) : undefined
  const world = selected?.kind === 'planet' || selected?.kind === 'moon', start = COUNTED.find(([k]) => k === type)?.[2]
  const [amount, setAmount] = useState(what && 'amount' in what ? what.amount : 1)
  const needs = type === 'place' ? 'place' : ['world', 'land', 'ground'].includes(type) ? 'world' : null
  const target = needs && selected && selected.kind !== 'star' && (needs === 'world') === world ? { key: `${system}/${selected.id}`, name: selected.name } : null
  const next = (needs && !target) || (start && !(amount > 0)) ? null : ({ type, ...(target ?? {}), ...(start ? { amount } : {}) } as NewObjective)
  return (
    <>
      {what && <strong>{label(what)}</strong>}
      <div className="pin-actions">
        <select aria-label="What the journal counts" value={type} onChange={(e) => { const t = e.target.value as NewObjective['type']; setType(t); setAmount(COUNTED.find(([k]) => k === t)?.[2] ?? 1) }}>{COUNTED.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>
        {start && <input type="number" min={1} aria-label="How much" value={amount || ''} onChange={(e) => setAmount(Math.min(1e9, Math.floor(Number(e.target.value))))} />}
        <button type="button" disabled={!next} onClick={() => set(next)}>{needs && target ? `Set: ${target.name}` : 'Set'}</button>
      </div>
      {needs && !target && <small>Select a {needs === 'world' ? 'planet or moon' : 'place'} on the map first.</small>}
      <small>Counts from the moment the stage opens, with the player’s own discovery journal. Landings and distances need game telemetry on their side.</small>
    </>
  )
}

function Clues({ clues, set }: { clues: string[]; set: (clues: string[]) => void }) {
  return (
    <div className="exp-list">
      <span>Clues, handed out one at a time</span>
      {clues.map((c, i) => (
        <div key={i}>
          <textarea rows={2} maxLength={MOST.clue} aria-label={`Clue ${i + 1}`} value={c} onChange={(e) => set(clues.map((v, k) => (k === i ? e.target.value : v)))} />
          <button type="button" aria-label={`Remove clue ${i + 1}`} onClick={() => set(clues.filter((_, k) => k !== i))}>✕</button>
        </div>
      ))}
      {clues.length < MOST.clues && <button type="button" onClick={() => set([...clues, ''])}>+ Clue</button>}
    </div>
  )
}

function Ways({ a, stage: s, set }: { a: Adventure; stage: Stage; set: (patch: Partial<Stage>) => void }) {
  const later = a.stages.filter((v) => leadsOn(a, s, v.id))
  const way = (to: string) => ({ id: crypto.randomUUID(), label: '', to })
  const Targets = ({ children }: { children?: ReactNode }) => (
    <>{children}{later.map((v) => <option key={v.id} value={v.id}>{a.stages.indexOf(v) + 1}. {v.name}</option>)}{a.endings.map((e) => <option key={e.id} value={e.id}>Ending: {e.name}</option>)}</>
  )
  const first = later[0]?.id ?? a.endings[0].id
  if (s.ways.length < 2) return (
    <>
      <label>Then goes on to{' '}
        <select value={s.ways[0]?.to ?? ''} onChange={(e) => set({ ways: e.target.value ? [way(e.target.value)] : [] })}>{Targets({ children: <option value="">{later.length ? 'the next stage' : 'the first ending'}</option> })}</select>
      </label>
      <div className="pin-actions"><button type="button" onClick={() => set({ ways: [s.ways[0] ?? way(first), way(first)] })}>Let the player choose</button></div>
    </>
  )
  return (
    <div className="exp-list">
      <span>The player chooses between</span>
      {s.ways.map((w) => (
        <div key={w.id} className="exp-way">
          <input type="text" maxLength={MOST.name} placeholder="Follow the tracks" aria-label="Choice" value={w.label} onChange={(e) => set({ ways: s.ways.map((v) => (v.id === w.id ? { ...v, label: e.target.value } : v)) })} />
          <select aria-label="Leads to" value={leadsOn(a, s, w.to) ? w.to : ''} onChange={(e) => set({ ways: s.ways.map((v) => (v.id === w.id ? { ...v, to: e.target.value } : v)) })}>{Targets({ children: !leadsOn(a, s, w.to) && <option value="" disabled>Choose where it leads</option> })}</select>
          <button type="button" aria-label="Remove choice" onClick={() => set({ ways: s.ways.filter((v) => v.id !== w.id) })}>✕</button>
        </div>
      ))}
      {s.ways.length < MOST.ways && <button type="button" onClick={() => set({ ways: [...s.ways, way(first)] })}>+ Choice</button>}
    </div>
  )
}

function EndingRow({ a, ending: e }: { a: Adventure; ending: Ending }) {
  const photosOf = (photos: string[]): Partial<Adventure> => ({ endings: a.endings.map((v) => (v.id === e.id ? { ...v, photos } : v)) })
  return (
    <article>
      <input type="text" maxLength={MOST.name} aria-label="Name of the ending" value={e.name} onChange={(ev) => changeEnding(e.id, { name: ev.target.value })} />
      <textarea rows={4} maxLength={MOST.text} placeholder="How the story ends" aria-label={`Text of ${e.name}`} value={e.text} onChange={(ev) => changeEnding(e.id, { text: ev.target.value })} />
      <PhotoPicker a={a} ids={e.photos} put={photosOf} />
      {a.endings.length > 1 && <div className="pin-actions"><Twice sure="Confirm: remove ending" onClick={() => removeEnding(e.id)}>Remove ending</Twice></div>}
    </article>
  )
}
