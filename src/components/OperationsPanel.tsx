import { useRef, useState } from 'react'
import { JoinSession, LiveSession } from '@/components/LiveSession'
import { PanelSection } from '@/components/PanelSection'
import { formatDistance, getBodies, getBody } from '@/data/stanton'
import { systemName, type SystemId } from '@/data/systems'
import {
  addMember, assign, assignRoute, briefingText, callsign, change, changeMember, changePoint, changeRoute, clearSectors, deletePlan, divideWorld, drawOn, dropLastStop, exportPlan, followRoute, goTo, iAm, importPlan, newPlan,
  pointColor, removeMember, removePoint, removeRoute, routeAll, routeTo, settle, shareOut, showPlan, useMe, useOpenPlan, useOps,
} from '@/store/opsStore'
import { routeColor } from '@/map/operation'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { MOST, POINTS, ROLES, SHAPES, type Member, type Plan, type Point, type Role, type Route } from '../../server/ops'
import './markers.css'

/** `datetime-local` wants the player's own time, without a zone. */
const localTime = (at: number) => new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
const where = (p: { system: string; body: string | null }) => `${systemName(p.system as SystemId)}, ${p.body ? getBody(p.body)?.name ?? p.body : 'in space'}`

/** Plan an operation for a group, hand it out as a file, and follow it. */
export function OperationsPanel() {
  const plan = useOpenPlan()
  const incoming = useOps((s) => s.incoming)
  const guest = useOps((s) => s.live !== null)
  return (
    <>
      {incoming && (
        <PanelSection title="You have this operation already">
          <div className="pins">
            <small>The file holds “{incoming.name}”, saved {new Date(incoming.savedAt).toLocaleString()}. It differs from your copy.</small>
            <div className="pin-actions">
              <button type="button" className="pin-primary" onClick={() => settle('replace')}>Replace my copy</button>
              <button type="button" onClick={() => settle('both')}>Keep both</button>
              <button type="button" onClick={() => settle('cancel')}>Cancel</button>
            </div>
          </div>
        </PanelSection>
      )}
      {guest && plan ? <><LiveSession /><GuestPlan plan={plan} /></> : plan ? <OpenPlan key={plan.id} plan={plan} /> : <><PlanList /><JoinSession /></>}
    </>
  )
}

function PlanList() {
  const plans = useOps((s) => s.plans)
  const file = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  return (
    <PanelSection title="Operations" hint="Plan a group operation and hand it out as a file. Plans stay on your computer, and never hold where players are.">
      <div className="pins">
        <div className="pin-actions">
          <button type="button" className="pin-primary" onClick={newPlan}>New operation</button>
          <button type="button" onClick={() => file.current?.click()}>Open a file</button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={async (e) => {
            const chosen = e.target.files?.[0]
            // The same file can be chosen again.
            e.target.value = ''
            if (chosen) setError(importPlan(await chosen.text()) ?? '')
          }} />
        </div>
        {error && <b role="alert">{error}</b>}
        {plans.map((p) => (
          <article key={p.id}>
            <button type="button" className="pin-name" onClick={() => showPlan(p.id)}>{p.name}</button>
            <small>{p.startsAt ? new Date(p.startsAt).toLocaleString() : 'No start time'} · {p.members.length} people · {p.sectors.length} sectors · {p.points.length} points</small>
            <div className="pin-actions"><button type="button" onClick={() => showPlan(p.id)}>Open</button></div>
          </article>
        ))}
      </div>
    </PanelSection>
  )
}

function OpenPlan({ plan }: { plan: Plan }) {
  const [sure, setSure] = useState(false)
  const [copied, setCopied] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(briefingText(plan)); setCopied('Copied') } catch { setCopied('Could not copy') }
  }
  return (
    <>
      <PanelSection title="Operation" actions={<button type="button" className="ghost-btn" onClick={() => showPlan(null)}>Close plan</button>}>
        <div className="pins">
          <label>Name<input type="text" maxLength={MOST.name} value={plan.name} onChange={(e) => change({ name: e.target.value })} /></label>
          <label>Starts, in your time<input type="datetime-local" value={plan.startsAt ? localTime(plan.startsAt) : ''} onChange={(e) => change({ startsAt: e.target.value ? new Date(e.target.value).getTime() : null })} /></label>
          <label>Briefing<textarea rows={4} maxLength={MOST.briefing} value={plan.briefing} onChange={(e) => change({ briefing: e.target.value })} /></label>
          <div className="pin-actions">
            <button type="button" className="pin-primary" onClick={exportPlan}>Export file</button>
            <button type="button" onClick={() => void copy()}>Copy as text</button>
            <button type="button" className="op-delete" onClick={() => (sure ? deletePlan(plan.id) : setSure(true))}>{sure ? 'Confirm delete' : 'Delete'}</button>
            {copied && <small role="status">{copied}</small>}
          </div>
          <small>Send the file to your group. They open it here and choose who they are. It holds no player positions.</small>
        </div>
      </PanelSection>
      <LiveSession />
      <MyPart plan={plan} />
      <People plan={plan} />
      <Points plan={plan} />
      <Routes plan={plan} />
      <Sectors plan={plan} />
      <Area plan={plan} />
    </>
  )
}

/** The host's plan, as members of a session see it. */
function GuestPlan({ plan }: { plan: Plan }) {
  return (
    <>
      <PanelSection title={plan.name}>
        <div className="pins">
          {plan.startsAt && <small>Starts {new Date(plan.startsAt).toLocaleString()}</small>}
          {plan.briefing && <p className="op-briefing">{plan.briefing}</p>}
          {plan.formation && <small>Formation: {plan.formation.shape}, {formatDistance(plan.formation.spacingM)} apart</small>}
          <small>The host changes the plan and draws the routes. Right-click the map to send a hazard, deposit or note to everyone.</small>
        </div>
      </PanelSection>
      <MyPart plan={plan} />
      {plan.points.length > 0 && (
        <PanelSection title="Points on the map">
          <div className="pins">
            {plan.points.map((p) => (
              <article key={p.id}>
                <small style={{ color: pointColor[p.kind] }}>{POINTS[p.kind]} · {where(p)}</small>
                <strong>{p.name}</strong>
                {p.note && <small>{p.note}</small>}
                <div className="pin-actions"><button type="button" onClick={() => goTo(p)}>Show</button><button type="button" onClick={() => routeTo(p)}>Route to</button></div>
              </article>
            ))}
          </div>
        </PanelSection>
      )}
      {plan.routes.length > 0 && (
        <PanelSection title="Routes">
          <div className="pins">
            {plan.routes.map((r) => (
              <article key={r.id}>
                <RouteTitle plan={plan} route={r} />
                <small>{stopNames(plan, r)}</small>
                <small>{crewOf(plan, r) || 'Nobody is assigned yet'}</small>
                <div className="pin-actions"><button type="button" onClick={() => followRoute(r)}>Follow route</button></div>
              </article>
            ))}
          </div>
        </PanelSection>
      )}
    </>
  )
}

const stopNames = (plan: Plan, r: Route) => r.stops.map((id) => plan.points.find((p) => p.id === id)?.name || 'Unnamed').join(' → ')
const crewOf = (plan: Plan, r: Route) => plan.members.filter((m) => r.members.includes(m.id)).map(callsign).join(', ')
function RouteTitle({ plan, route }: { plan: Plan; route: Route }) {
  const me = useMe()
  return <strong className="op-route" style={{ color: routeColor(plan, route, me?.id) }}>{route.name || 'Route'}</strong>
}

function MyPart({ plan }: { plan: Plan }) {
  const me = useMe()
  const mine = plan.sectors.filter((s) => me?.sectors.includes(s.id))
  const routes = plan.routes.filter((r) => me && r.members.includes(me.id))
  if (!plan.members.length) return null
  return (
    <PanelSection title="My part">
      <div className="pins">
        <label>I am{' '}
          <select value={me?.id ?? ''} onChange={(e) => iAm(e.target.value || null)}>
            <option value="">Not chosen</option>
            {plan.members.map((m) => <option key={m.id} value={m.id}>{m.callsign || 'Open place'} ({m.role})</option>)}
          </select>
        </label>
        {me && <small>{ROLES[me.role]}{me.task && ` · ${me.task}`}</small>}
        {mine.map((s) => (
          <div key={s.id} className="pin-actions"><span>{s.name}</span><button type="button" onClick={() => goTo(s)}>Show</button><button type="button" onClick={() => routeTo(s)}>Route to</button></div>
        ))}
        {routes.map((r) => (
          <div key={r.id} className="pin-actions"><span>{r.name}: {stopNames(plan, r)}</span><button type="button" onClick={() => followRoute(r)}>Follow route</button></div>
        ))}
        {me && !mine.length && plan.sectors.length > 0 && <small>No sector is assigned to you.</small>}
        {me && !routes.length && plan.routes.length > 0 && <small>No route is assigned to you.</small>}
      </div>
    </PanelSection>
  )
}

function People({ plan }: { plan: Plan }) {
  return (
    <PanelSection title="People" actions={<span className="panel-count">{plan.members.length}</span>}>
      <div className="pins">
        {plan.members.map((m) => <Person key={m.id} member={m} />)}
        <button type="button" onClick={addMember} disabled={plan.members.length >= MOST.members}>+ Add a person</button>
      </div>
    </PanelSection>
  )
}
function Person({ member: m }: { member: Member }) {
  return (
    <div className="op-person">
      <input type="text" maxLength={MOST.name} placeholder="Callsign" aria-label="Callsign" value={m.callsign} onChange={(e) => changeMember(m.id, { callsign: e.target.value })} />
      <select aria-label={`Role of ${m.callsign || 'this person'}`} title={ROLES[m.role]} value={m.role} onChange={(e) => changeMember(m.id, { role: e.target.value as Role })}>
        {Object.keys(ROLES).map((r) => <option key={r}>{r}</option>)}
      </select>
      <button type="button" aria-label={`Remove ${m.callsign || 'this person'}`} onClick={() => removeMember(m.id)}>✕</button>
      <input type="text" className="op-task" maxLength={MOST.text} placeholder={ROLES[m.role]} aria-label={`Task of ${m.callsign || 'this person'}`} value={m.task} onChange={(e) => changeMember(m.id, { task: e.target.value })} />
    </div>
  )
}

function Points({ plan }: { plan: Plan }) {
  const many = plan.points.filter((p) => p.kind === 'destination').length > 1
  return (
    <PanelSection title="Points on the map" hint="Right-click the map to add a rally point, destination, hazard or note. Everyone with the plan is told when they get close to one.">
      <div className="pins">
        {plan.points.map((p) => <PointRow key={p.id} point={p} />)}
        {many && <button type="button" onClick={routeAll}>Route along all destinations</button>}
      </div>
    </PanelSection>
  )
}
function PointRow({ point: p }: { point: Point }) {
  return (
    <article>
      <small style={{ color: pointColor[p.kind] }}>{POINTS[p.kind]} · {where(p)}</small>
      <input type="text" maxLength={MOST.name} aria-label="Name of the point" value={p.name} onChange={(e) => changePoint(p.id, { name: e.target.value })} />
      <input type="text" maxLength={MOST.text} placeholder="Note (optional)" aria-label={`Note for ${p.name}`} value={p.note} onChange={(e) => changePoint(p.id, { note: e.target.value })} />
      <div className="pin-actions">
        <button type="button" onClick={() => goTo(p)}>Show</button>
        <button type="button" onClick={() => routeTo(p)}>Route to</button>
        <button type="button" onClick={() => removePoint(p.id)}>Remove</button>
      </div>
    </article>
  )
}

function Routes({ plan }: { plan: Plan }) {
  return (
    <PanelSection title="Routes" hint="Hold Shift and drag with the left mouse button from one point on the map to another. Where there is no point yet, you get a new destination." actions={<span className="panel-count">{plan.routes.length}</span>}>
      <div className="pins">
        {plan.routes.map((r) => <RouteRow key={r.id} plan={plan} route={r} />)}
      </div>
    </PanelSection>
  )
}
function RouteRow({ plan, route: r }: { plan: Plan; route: Route }) {
  const drawing = useOps((s) => s.drawing === r.id)
  const last = plan.points.find((p) => p.id === r.stops.at(-1))?.name
  return (
    <article>
      <RouteTitle plan={plan} route={r} />
      <input type="text" maxLength={MOST.name} aria-label="Name of the route" value={r.name} onChange={(e) => changeRoute(r.id, { name: e.target.value })} />
      <small>{stopNames(plan, r)}</small>
      {plan.members.length ? (
        <div className="op-crew" role="group" aria-label={`Who flies ${r.name}`}>
          {plan.members.map((m) => {
            const on = r.members.includes(m.id)
            return <button key={m.id} type="button" aria-pressed={on} onClick={() => assignRoute(r.id, m.id, !on)}>{callsign(m)}</button>
          })}
        </div>
      ) : <small>Add people to assign them to this route.</small>}
      <div className="pin-actions">
        <button type="button" onClick={() => followRoute(r)}>Follow route</button>
        <button type="button" aria-pressed={drawing} onClick={() => drawOn(drawing ? null : r.id)}>{drawing ? 'Adding stops' : 'Add stops'}</button>
        <button type="button" onClick={() => dropLastStop(r.id)}>Remove last stop</button>
        <button type="button" onClick={() => removeRoute(r.id)}>Remove route</button>
      </div>
      {drawing && <small>Shift and drag from {last} to add the next stop. Press “Adding stops” to start a separate route from there instead.</small>}
    </article>
  )
}

function Sectors({ plan }: { plan: Plan }) {
  const system = useSystemStore((s) => s.systemId)
  const ready = useNavStore((s) => s.ready)
  const selected = useNavStore((s) => s.selectedBodyId)
  // An asteroid cluster has no single ground to split.
  const worlds = ready ? getBodies().filter((b) => (b.kind === 'planet' || b.kind === 'moon') && b.radiusKm && b.shape !== 'asteroid') : []
  const [chosen, setChosen] = useState('')
  const [count, setCount] = useState(8)
  const world = worlds.find((w) => w.id === chosen) ?? worlds.find((w) => w.id === selected) ?? worlds[0]
  const had = plan.sectors.some((s) => s.body === world?.id)
  const bodies = [...new Set(plan.sectors.map((s) => s.body))]
  return (
    <PanelSection title="Survey sectors" hint="Split a planet or moon into parts of the same size, and give each to someone.">
      <div className="pins">
        <div className="pin-actions">
          <select aria-label={`World in ${systemName(system)}`} value={world?.id ?? ''} onChange={(e) => setChosen(e.target.value)}>
            {worlds.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <select aria-label="Number of sectors" value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {[2, 4, 6, 8, 12, 16, 24, 32, 48, 60].map((n) => <option key={n} value={n}>{n} sectors</option>)}
          </select>
          <button type="button" disabled={!world} title={had ? 'The sectors it has now are replaced, with who they belong to.' : undefined} onClick={() => world && divideWorld(world, count)}>{had ? 'Split again' : 'Split'}</button>
        </div>
        {plan.sectors.length > 0 && plan.members.length > 0 && <button type="button" onClick={shareOut}>Share out evenly</button>}
        {bodies.map((body) => (
          <div key={body} className="op-sectors">
            <header><strong>{where({ system: plan.sectors.find((s) => s.body === body)!.system, body })}</strong><button type="button" onClick={() => clearSectors(body)}>Remove sectors</button></header>
            {plan.sectors.filter((s) => s.body === body).map((s) => (
              <div key={s.id}>
                <button type="button" onClick={() => goTo(s)}>{s.name}</button>
                <select aria-label={`Who gets ${s.name}`} value={plan.members.find((m) => m.sectors.includes(s.id))?.id ?? ''} onChange={(e) => assign(s.id, e.target.value || null)}>
                  <option value="">Nobody</option>
                  {plan.members.map((m) => <option key={m.id} value={m.id}>{m.callsign || m.role}</option>)}
                </select>
              </div>
            ))}
          </div>
        ))}
      </div>
    </PanelSection>
  )
}

function Area({ plan }: { plan: Plan }) {
  const { zone, formation } = plan
  return (
    <PanelSection title="Area and formation" hint="Right-click the map to put the middle of the area there. Members get a message when they leave it.">
      <div className="pins">
        {zone ? (
          <div className="pin-actions">
            <label>Area on {where(zone)}, radius in km
              <input type="number" min={0.1} max={1e8} step="any" value={zone.radiusKm} onChange={(e) => { const v = Number(e.target.value); if (v >= 0.1 && v <= 1e8) change({ zone: { ...zone, radiusKm: v } }) }} />
            </label>
            <button type="button" onClick={() => change({ zone: null })}>Remove area</button>
          </div>
        ) : <small>No area is set.</small>}
        <label>Formation{' '}
          <select value={formation?.shape ?? ''} onChange={(e) => change({ formation: e.target.value ? { shape: e.target.value as (typeof SHAPES)[number], spacingM: formation?.spacingM ?? 500 } : null })}>
            <option value="">None</option>
            {SHAPES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        {formation && (
          <label>Distance between ships in metres
            <input type="number" min={1} max={1e6} value={formation.spacingM} onChange={(e) => { const v = Number(e.target.value); if (v >= 1 && v <= 1e6) change({ formation: { ...formation, spacingM: v } }) }} />
          </label>
        )}
        {formation && <small>{formation.shape}, {formatDistance(formation.spacingM)} apart. This is a note for the group, the app can’t see how far apart you fly.</small>}
      </div>
    </PanelSection>
  )
}
