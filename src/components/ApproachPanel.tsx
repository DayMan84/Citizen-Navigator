import { useMemo, useState } from 'react'
import { PanelSection } from './PanelSection'
import { adviceFor, metresText } from './ApproachView'
import { getBody } from '@/data/stanton'
import { DEFAULT_PLAN, LIMITS, SIZES, shareable, straightApproach, unusable, type Approach, type Plan, type Size } from '@/nav/approach'
import { downloadJson } from '@/nav/download'
import { approachFromLanding, deleteApproach, flyApproach, importApproach, keepApproach, siteHere, siteOfPlace, stopApproach, useApproaches, type LandingSite } from '@/store/approachStore'
import { useFlightLog } from '@/store/flightLog'
import { useNavStore } from '@/store/navStore'
import { alreadySent, isWithdrawn, shareApproach, useSharedApproaches } from '@/store/sharedApproachStore'
import { useSystemStore } from '@/store/systemStore'
import './markers.css'

const FIELDS: [keyof Plan, string][] = [['course', 'Approach heading (°)'], ['slope', 'Glide slope (°)'], ['length', 'Length (m)'], ['hover', 'Hover height over the pad (m)'], ['speed', 'Speed at the first gate (m/s)']]
const SIZE_NAMES: Record<Size, string> = { small: 'Small', medium: 'Medium', large: 'Large', capital: 'Capital' }
const FROM = { fix: 'measured with /showlocation', map: 'from the map', typed: 'typed in', estimate: 'estimated' }

type Draft = { a: Approach; isNew: boolean }

function start(s: LandingSite): Approach | string {
  const problem = unusable(s.site)
  if (problem) return problem
  return straightApproach({ ...s, name: s.name.slice(0, 80), system: useSystemStore.getState().systemId }, DEFAULT_PLAN)
}

function Editor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const [a, set] = useState(draft.a)
  const [error, setError] = useState('')
  const [values, setValues] = useState(() => Object.fromEntries([...FIELDS.map(([k]) => [k, String(draft.a.plan[k])]), ['climb', String(draft.a.missed.climb)], ['leave', String(draft.a.missed.heading)]]) as Record<string, string>)
  const straight = a.kind === 'straight'
  const field = (key: string, label: string) => (
    <label key={key}>{label}<input type="number" value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.value })} /></label>
  )
  const submit = () => {
    if (!a.name.trim()) return setError('Enter a name.')
    for (const [k, label] of straight ? FIELDS : []) {
      const n = Number(values[k]), [min, max] = LIMITS[k]
      if (!values[k].trim() || !(n >= min && n <= max)) return setError(`${label} has to be between ${min} and ${max}.`)
    }
    const climb = Number(values.climb), heading = Number(values.leave)
    if (!(climb >= 10 && climb <= 20_000) || !values.leave.trim() || !(heading >= 0 && heading <= 360)) return setError('Climb to between 10 and 20000 m, on a heading from 0 to 360.')
    // A changed community approach is the player's own from here on, so votes stay with the one they were given for.
    const id = useSharedApproaches.getState().taken.includes(a.id) ? crypto.randomUUID() : a.id
    const words = { ...a, id, name: a.name.trim(), note: a.note.trim(), missed: { climb, heading: heading % 360 } }
    const plan = Object.fromEntries(FIELDS.map(([k]) => [k, Number(values[k])])) as Plan
    if (!keepApproach(straight ? straightApproach(words, plan) : words)) return setError('This approach can’t be saved. Check the free space on this computer.')
    onClose()
  }
  return (
    <form className="pins" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <small>Touchdown {FROM[a.siteFrom]}{a.own?.drift ? `, within about ${Math.round(a.own.drift)} m` : ''}.{!a.siteHeight && ' Its height is not known, so the descent uses your height above the ground.'}</small>
      <label>Name<input type="text" maxLength={80} value={a.name} onChange={(e) => set({ ...a, name: e.target.value })} /></label>
      {straight ? FIELDS.map(([k, label]) => field(k, label)) : <small>{a.gates.length} gates from your landing, heading {a.plan.course}°, {metresText(a.plan.length)} long.</small>}
      {field('climb', 'Missed approach: climb to (m above the pad)')}
      {field('leave', 'Missed approach: heading (°)')}
      <label>Largest ship it suits<select value={a.size ?? ''} onChange={(e) => set({ ...a, size: (e.target.value || null) as Size | null })}>
        <option value="">Not set</option>{SIZES.map((s) => <option key={s} value={s}>{SIZE_NAMES[s]}</option>)}
      </select></label>
      <textarea rows={2} maxLength={500} placeholder="Notes, such as which pad or what to look out for" aria-label="Notes" value={a.note} onChange={(e) => set({ ...a, note: e.target.value })} />
      {straight && <small>The app has no terrain heights. Check that the way in and the way out are clear.</small>}
      {error && <b role="alert">{error}</b>}
      <div className="pin-actions"><button type="submit" className="pin-primary">Save approach</button><button type="button" onClick={onClose}>Cancel</button></div>
    </form>
  )
}

function Row({ a, onEdit, onNotice }: { a: Approach; onEdit: () => void; onNotice: (s: string) => void }) {
  const active = useApproaches((s) => s.active === a.id)
  const guidance = useApproaches((s) => (s.active === a.id ? s.guidance : null))
  const [confirm, setConfirm] = useState(false)
  const [asking, setAsking] = useState(false)
  const taken = useSharedApproaches((s) => s.taken.includes(a.id))
  const withdrawn = useSharedApproaches((s) => isWithdrawn(a.id, a.system, s))
  const canShare = useSharedApproaches((s) => s.available) && !taken
  const mine = useSharedApproaches((s) => s.mine)
  const ask = () => {
    const copy = shareable(a)
    if (typeof copy === 'string') return onNotice(copy)
    if (alreadySent(a, mine)) return onNotice('You have already shared this one.')
    onNotice('')
    setAsking(true)
  }
  const clear = a.own?.clear?.filter((n): n is number => n != null)
  const save = () => {
    const copy = shareable(a)
    if (typeof copy === 'string') return onNotice(copy)
    downloadJson(JSON.stringify(copy, null, 1), `approach-${a.name.replace(/[^\w-]+/g, '-').slice(0, 40)}.json`)
    onNotice('Saved as a file without any telemetry, so you can pass it on.')
  }
  return (
    <article>
      <span className="pin-name" style={{ color: active ? '#7dffb2' : undefined }}>{a.name}</span>
      <small>{a.placeName && a.placeName !== a.name ? `${a.placeName} · ` : ''}{a.kind === 'recorded' ? 'Recorded landing' : 'Straight approach'} · heading {a.plan.course}° · slope {a.plan.slope}° · {metresText(a.plan.length)}{a.size ? ` · up to ${SIZE_NAMES[a.size].toLowerCase()} ships` : ''}</small>
      <small>{clear?.length ? `Lowest ground clearance on your way in: ${metresText(Math.min(...clear))}` : 'Terrain not checked'}</small>
      {withdrawn && <b>This one is no longer on the community list. It may not be safe.</b>}
      {a.note && <p>{a.note}</p>}
      {active && <small style={{ color: '#7dffb2' }}>{guidance ? adviceFor(guidance).text : 'Waiting for your position. Use /showlocation.'}</small>}
      <div className="pin-actions">
        <button className="pin-primary" onClick={() => (active ? stopApproach() : flyApproach(a))}>{active ? 'Stop' : 'Fly'}</button>
        <button onClick={onEdit}>Edit</button>
        <button title="Saves a file you can give to other players" onClick={save}>Export</button>
        {canShare && !asking && <button title="Sends it for approval, and then everyone can fly it" onClick={ask}>Share</button>}
        <button className="pin-delete" onClick={() => (confirm ? deleteApproach(a.id) : setConfirm(true))}>{confirm ? 'Confirm delete' : 'Delete'}</button>
      </div>
      {asking && <>
        <small>The name, notes, ship size, landing spot and gates are sent for approval, without anything from telemetry. Your player name is not. If it is approved, everyone can fly it.</small>
        <div className="pin-actions">
          <button className="pin-primary" onClick={() => { setAsking(false); onNotice(shareApproach(a) ?? '') }}>Send for approval</button>
          <button onClick={() => setAsking(false)}>Cancel</button>
        </div>
      </>}
    </article>
  )
}

/** Landing approaches: made from a landing or set up by hand, and flown on the flight card. */
export function ApproachPanel() {
  const system = useSystemStore((s) => s.systemId)
  const list = useApproaches((s) => s.list)
  const selectedId = useNavStore((s) => s.selectedBodyId)
  const hasFix = useNavStore((s) => s.ready && !!s.player)
  const landings = useFlightLog((s) => s.landings)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [notice, setNotice] = useState('')
  const here = list.filter((a) => a.system === system)
  const selected = useMemo(() => {
    const place = selectedId && !selectedId.startsWith('pin:approach:') ? getBody(selectedId) : undefined
    return place ? siteOfPlace(place) : null
  }, [selectedId, system])
  const open = (a: Approach | string) => {
    if (typeof a === 'string') return setNotice(a)
    setNotice('')
    setDraft({ a, isNew: true })
  }
  const fromLanding = () => { try { open(approachFromLanding()) } catch (err) { setNotice((err as Error).message) } }
  const fromHere = () => { const site = siteHere(); open(site ? start(site) : 'Use /showlocation where you want to land.') }

  return (
    <PanelSection title="Landing approaches" hint="Gates to follow down to a pad, shown on the flight card." actions={<span className="panel-count">{here.length}</span>}>
      <div className="pins approaches">
        {draft ? <Editor key={draft.a.id} draft={draft} onClose={() => setDraft(null)} /> : <>
          <div className="pin-actions">
            <button disabled={!landings} title="Needs live telemetry while you land" onClick={fromLanding}>Save my last landing</button>
            <button disabled={!hasFix} onClick={fromHere}>+ To my position</button>
            {selected && <button onClick={() => open(start(selected))}>+ To {selected.name}</button>}
          </div>
          {!landings && <small>Land with telemetry connected to save the way you flew. Or select a place on the map to set up a straight approach.</small>}
          {here.map((a) => <Row key={a.id} a={a} onNotice={setNotice} onEdit={() => setDraft({ a, isNew: false })} />)}
          <label>Add from a file <input type="file" accept=".json" aria-label="Approach file" onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            try {
              if (file.size > 100_000) throw Error('This is not a saved approach.')
              const a = importApproach(await file.text())
              setNotice(a.system === system ? `Added ${a.name}.` : `Added ${a.name}, in another star system.`)
            } catch (err) { setNotice(err instanceof SyntaxError ? 'This is not a saved approach.' : (err as Error).message) }
          }} /></label>
        </>}
        {notice && <small role="alert">{notice}</small>}
      </div>
    </PanelSection>
  )
}
