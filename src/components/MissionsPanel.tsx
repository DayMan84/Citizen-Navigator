import { useEffect, useState } from 'react'
import { PanelSection } from '@/components/PanelSection'
import { ShardPicker } from '@/components/ShardPicker'
import { SYSTEM_IDS, systemName } from '@/data/systems'
import { SERVICE } from '@/store/dangerStore'
import { acceptMission, closeMission, leaveMission, postMission, rateMission, readHandle, refreshMissions, startMission, useMissions } from '@/store/missionStore'
import { useShard } from '@/store/shardStore'
import { useSystemStore } from '@/store/systemStore'
import { LIMITS, ROLES, seatsOf, type Mission, type MyMission, type Role, type Share } from '../../server/missions'
import './markers.css'

const LOOK_MS = 60_000
const LENGTHS = [30, 60, 90, 120, 180, 240, 360, 480, 720]
const BAD_HANDLE = 'Use the handle as the game shows it: letters, numbers, _ and -'
const roles = Object.keys(ROLES) as Role[]
const hours = (min: number) => (min < 60 ? `${min} min` : `${min / 60} h`)
const pay = (n: number) => (n ? `${n.toLocaleString()} aUEC each` : 'No pay')
const seats = (m: Mission) => roles.filter((r) => m.needs[r]).map((r) => `${ROLES[r]} ${m.filled[r]} of ${m.needs[r]}`).join(' · ')

function About({ m }: { m: Mission }) {
  return (
    <>
      <strong>{seats(m)}</strong>
      <small>{systemName(m.system)} · about {hours(m.minutes)} · {pay(m.pay)} · posted {new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
      {m.note && <p>{m.note}</p>}
    </>
  )
}

/** Shown beside the name of the window. */
export const PAY_TERMS = 'Pay is in-game money only, and you pay it in the game. RSI’s terms forbid in-game work for real money. The app can’t check who a player is, or that anyone pays.'

/** Ask for escorts and gunners, or fly for someone who did. */
export function MissionsPanel() {
  const code = useShard((s) => s.code)
  const { open, mine, available, error } = useMissions()
  useEffect(() => {
    void refreshMissions()
    const look = setInterval(() => void refreshMissions(), LOOK_MS)
    return () => clearInterval(look)
  }, [code])
  if (!SERVICE || !available) return <PanelSection title="Missions"><p className="ovl-note">The shared service does not offer missions yet.</p></PanelSection>
  const going = mine.filter((m) => m.state !== 'closed')
  const others = open.filter((m) => !mine.some((o) => o.id === m.id))
  return (
    <>
      {error && <PanelSection title="Something went wrong"><div className="pins"><b role="alert">{error}</b></div></PanelSection>}
      <PanelSection title="Your shard"><ShardPicker what="missions" /></PanelSection>
      {going.length > 0 && <PanelSection title="Your missions"><div className="pins">{going.map((m) => <Mine key={m.id} m={m} />)}</div></PanelSection>}
      {code && (
        <PanelSection title="Open missions" hint="From players on your shard.">
          <div className="pins">
            {others.length ? others.map((m) => <Offer key={m.id} m={m} />) : <small>Nobody is looking for help right now.</small>}
          </div>
        </PanelSection>
      )}
      {code && <Ask />}
    </>
  )
}

function Offer({ m }: { m: Mission }) {
  const busy = useMissions((s) => s.busy)
  const before = useMissions((s) => s.earlier.find((e) => e.id === m.id))
  const [role, setRole] = useState<Role | null>(null)
  const [handle, setHandle] = useState('')
  const [share, setShare] = useState<Share>('mission')
  const [bad, setBad] = useState(false)
  const accept = async (typed: string) => {
    const name = readHandle(typed)
    if (name === undefined || !role) return setBad(true)
    if (await acceptMission(m.id, role, name, share)) setHandle('')
  }
  return (
    <article>
      <About m={m} />
      {before && <small>You gave this player {before.stars} of 5 before, and said they {before.paid ? 'paid you' : 'did not pay you'}. Only you see this.</small>}
      {!role ? (
        <div className="pin-actions">
          {roles.filter((r) => m.filled[r] < m.needs[r]).map((r) => <button key={r} type="button" onClick={() => setRole(r)}>Accept as {ROLES[r].toLowerCase()}</button>)}
        </div>
      ) : (
        <form className="pins" onSubmit={(e) => { e.preventDefault(); void accept(handle) }}>
          <label>Share your in-game handle?<input type="text" maxLength={60} spellCheck={false} autoFocus placeholder="Type it here to share it" value={handle} onChange={(e) => { setHandle(e.target.value); setBad(false) }} /></label>
          <label><input type="checkbox" checked={share === 'everyone'} onChange={(e) => setShare(e.target.checked ? 'everyone' : 'mission')} />Also show it to the others who accepted</label>
          <small>The mission giver sees it once the mission starts, to invite you in the game. It is deleted when the mission closes. Without it, find each other in the game yourselves.</small>
          {bad && <b role="alert">{BAD_HANDLE}</b>}
          <div className="pin-actions">
            <button type="submit" className="pin-primary" disabled={busy || !handle.trim()}>Share and accept</button>
            <button type="button" disabled={busy} onClick={() => void accept('')}>Accept without a handle</button>
            <button type="button" onClick={() => setRole(null)}>Cancel</button>
          </div>
        </form>
      )}
    </article>
  )
}

function Mine({ m }: { m: MyMission }) {
  const busy = useMissions((s) => s.busy)
  const [sure, setSure] = useState<'start' | 'close' | null>(null)
  const [copied, setCopied] = useState('')
  const here = seatsOf(m.filled), missing = seatsOf(m.needs) - here
  const copy = async (handle: string) => { try { await navigator.clipboard.writeText(handle); setCopied(handle) } catch { /* It can still be read. */ } }
  return (
    <article>
      <small>{m.own ? 'You asked for this' : `You fly as ${m.role ? ROLES[m.role].toLowerCase() : 'crew'}`} · {m.state === 'active' ? 'started' : 'waiting to start'}</small>
      <About m={m} />
      {m.state === 'active' && m.handles.map((h) => (
        <div key={h.who + h.handle} className="pin-actions">
          <span>{h.who === 'giver' ? 'Mission giver' : ROLES[h.who]}: {h.handle}</span>
          <button type="button" onClick={() => void copy(h.handle)}>{copied === h.handle ? 'Copied' : 'Copy'}</button>
        </div>
      ))}
      {m.state === 'active' && m.silent > 0 && <small>{m.silent} without a handle to show you. Find each other in the game.</small>}
      {sure === 'start' && <small>{missing} of {seatsOf(m.needs)} places are still free. Nobody can join after the start.</small>}
      {sure === 'close' && <small>{m.state === 'open' ? 'This takes the mission off the list for everyone.' : 'This deletes the handles, and asks the others whether they were paid.'}</small>}
      <div className="pin-actions">
        {m.own && m.state === 'open' && sure !== 'close' && (
          <button type="button" className="pin-primary" disabled={busy || !here} onClick={() => (missing && sure !== 'start' ? setSure('start') : void startMission(m.id, missing > 0).then(() => setSure(null)))}>{sure === 'start' ? `Start with ${here}` : here ? 'Start mission' : 'Waiting for players'}</button>
        )}
        {m.own && sure !== 'start' && <button type="button" className="op-delete" disabled={busy} onClick={() => (sure ? void closeMission(m.id) : setSure('close'))}>{sure ? 'Confirm' : m.state === 'open' ? 'Call off' : 'Close mission'}</button>}
        {!m.own && <button type="button" className="op-delete" disabled={busy} onClick={() => void leaveMission(m.id)}>Leave mission</button>}
        {sure && <button type="button" onClick={() => setSure(null)}>Not yet</button>}
      </div>
    </article>
  )
}

const EMPTY = { escort: 1, gunner: 0, minutes: 60, pay: '', note: '', handle: '' }
function Ask() {
  const busy = useMissions((s) => s.busy)
  const system = useSystemStore((s) => s.systemId)
  const [v, setV] = useState({ ...EMPTY, system: system as string })
  const [bad, setBad] = useState('')
  const set = (p: Partial<typeof v>) => { setV({ ...v, ...p }); setBad('') }
  const send = async () => {
    const handle = readHandle(v.handle), money = Number(v.pay || 0), needs = { escort: v.escort, gunner: v.gunner }
    if (handle === undefined) return setBad(BAD_HANDLE)
    if (!seatsOf(needs) || seatsOf(needs) > LIMITS.seats) return setBad(`Ask for 1 to ${LIMITS.seats} players`)
    if (!Number.isInteger(money) || money < 0 || money > LIMITS.pay) return setBad('Give the pay as a whole number')
    if (await postMission({ system: v.system, needs, minutes: v.minutes, pay: money, note: v.note }, handle)) setV({ ...EMPTY, system: v.system })
  }
  return (
    <PanelSection title="Ask for help">
      <form className="pins" onSubmit={(e) => { e.preventDefault(); void send() }}>
        {roles.map((r) => <label key={r}>{r === 'escort' ? 'Escort pilots' : 'Gunners'}<input type="number" min={0} max={LIMITS.seats} value={v[r]} onChange={(e) => set({ [r]: Math.max(0, Math.floor(Number(e.target.value))) })} /></label>)}
        <label>For about<select value={v.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })}>{LENGTHS.map((n) => <option key={n} value={n}>{hours(n)}</option>)}</select></label>
        <label>In<select value={v.system} onChange={(e) => set({ system: e.target.value })}>{SYSTEM_IDS.map((id) => <option key={id} value={id}>{systemName(id)}</option>)}</select></label>
        <label>Expected pay for each player, in aUEC<input type="number" min={0} max={LIMITS.pay} step={1} placeholder="0" value={v.pay} onChange={(e) => set({ pay: e.target.value })} /></label>
        <label>What is it about?<textarea rows={2} maxLength={LIMITS.note} placeholder="Cargo run with a Caterpillar, turrets need crew" value={v.note} onChange={(e) => set({ note: e.target.value })} /></label>
        <small>Everyone on your shard can read this, so leave names out.</small>
        <label>Your handle, if you want to share it<input type="text" maxLength={60} spellCheck={false} value={v.handle} onChange={(e) => set({ handle: e.target.value })} /></label>
        <small>Those who accepted see it once you start the mission. It is deleted when you close it.</small>
        {bad && <b role="alert">{bad}</b>}
        <div className="pin-actions"><button type="submit" className="pin-primary" disabled={busy}>Post mission</button></div>
      </form>
    </PanelSection>
  )
}

/** Asks how it went, once the giver has closed a mission this player flew in. */
export function MissionEnd() {
  const m = useMissions((s) => s.mine.find((o) => o.state === 'closed' && !o.own))
  return m ? <Rate key={m.id} m={m} /> : null
}
function Rate({ m }: { m: MyMission }) {
  const { busy, error } = useMissions()
  const [paid, setPaid] = useState<boolean | null>(null)
  const [stars, setStars] = useState(0)
  return (
    <div className="map-danger mission-end" role="dialog" aria-label="Mission ended">
      <div className="pins">
        <strong>Your mission has ended</strong>
        <small>{m.role && ROLES[m.role]}, {pay(m.pay)}{m.note && `: ${m.note}`}</small>
        <div className="pin-actions"><span>Were you paid?</span>{[true, false].map((v) => <button key={String(v)} type="button" aria-pressed={paid === v} onClick={() => setPaid(v)}>{v ? 'Yes' : 'No'}</button>)}</div>
        <div className="pin-actions"><span>The mission giver</span>{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" aria-label={`${n} of 5`} aria-pressed={stars === n} onClick={() => setStars(n)}>{n <= stars ? '★' : '☆'}</button>)}</div>
        <small>No other player sees your answer. The app shows it to you when this player asks for help again.</small>
        {error && <b role="alert">{error}</b>}
        <div className="pin-actions">
          <button type="button" className="pin-primary" disabled={busy || paid === null || !stars} onClick={() => void rateMission(m.id, stars, paid!)}>Send</button>
          <button type="button" disabled={busy} onClick={() => void rateMission(m.id, null)}>Rather not say</button>
        </div>
      </div>
    </div>
  )
}
