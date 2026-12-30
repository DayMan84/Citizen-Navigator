import { useEffect, useState } from 'react'
import { PanelSection } from '@/components/PanelSection'
import { Tip } from '@/components/Tip'
import { agoText } from '@/map/operation'
import { approve, goToFriend, hostSession, joinSession, leaveSession, lock, networks, removeFriend, setCallsign, setSharing, setStatus, useLive } from '@/store/liveStore'
import { useOpenPlan } from '@/store/opsStore'
import type { How } from '../../electron/services/live'
import { STATUSES, type Status } from '../../server/live'
import { MOST } from '../../server/ops'

function Callsign() {
  const callsign = useLive((s) => s.callsign)
  return <label>Your callsign<input type="text" maxLength={MOST.name} value={callsign} onChange={(e) => setCallsign(e.target.value)} /></label>
}
const PHASES = { off: '', starting: 'Opening the session…', connecting: 'Connecting to the host…', waiting: 'Waiting for the host to let you in…', in: '', back: 'Connection lost. Trying to get back…' }

/** Join someone else's session with their code. */
export function JoinSession() {
  const { phase, problem, callsign } = useLive()
  const [code, setCode] = useState('')
  return (
    <PanelSection title="Join a live session" tip="Paste the invite code from the host. Everything between you and the host is encrypted.">
      <div className="pins">
        {phase === 'off' ? (
          <form className="pins" onSubmit={(e) => { e.preventDefault(); void joinSession(code) }}>
            <Callsign />
            <label>Invite code<input type="text" autoComplete="off" spellCheck={false} maxLength={60} value={code} onChange={(e) => setCode(e.target.value)} /></label>
            <Tip about="what the host sees" tip="The host will see your IP address. Other members won’t. Your position stays private until you share it."><button type="submit" className="pin-primary live-join" disabled={!callsign.trim() || !code.trim()}>Join</button></Tip>
          </form>
        ) : <div className="pin-actions"><span role="status">{PHASES[phase]}</span><button type="button" onClick={() => leaveSession()}>Cancel</button></div>}
        {problem && <b role="alert">{problem}</b>}
      </div>
    </PanelSection>
  )
}

function HostForm() {
  const callsign = useLive((s) => s.callsign)
  const [how, setHow] = useState<How>('auto')
  const [nets, setNets] = useState<{ name: string; address: string }[]>([])
  const [net, setNet] = useState('')
  const [address, setAddress] = useState('')
  const [port, setPort] = useState('47200')
  useEffect(() => { if (how === 'here') void networks().then(setNets) }, [how])
  return (
    <form className="pins" onSubmit={(e) => { e.preventDefault(); void hostSession(how, how === 'here' ? net || nets[0]?.address : address.trim(), Number(port)) }}>
      <Callsign />
      <label>How members reach you{' '}
        <select value={how} onChange={(e) => setHow(e.target.value as How)}>
          <option value="auto">Internet, my router opens a port</option>
          <option value="hand">Internet, I opened a port myself</option>
          <option value="here">Same network or private network app</option>
        </select>
      </label>
      {how === 'here' && <label>Network{' '}<select value={net} onChange={(e) => setNet(e.target.value)}>{nets.map((n) => <option key={n.address} value={n.address}>{n.name} ({n.address})</option>)}</select></label>}
      {how === 'hand' && (
        <>
          <label>Your address on the internet<input type="text" placeholder="203.0.113.7" value={address} onChange={(e) => setAddress(e.target.value)} /></label>
          <label>Port, TCP<input type="number" min={1024} max={65535} value={port} onChange={(e) => setPort(e.target.value)} /></label>
        </>
      )}
      <button type="submit" className="pin-primary" disabled={!callsign.trim() || (how === 'here' && !nets.length)}>Host this operation</button>
      <small>{how === 'auto' && 'Your router opens one port while the session runs. '}You will see the IP address of everyone who connects, and they will see yours. The invite code contains your address, so only send it to people you trust.</small>
    </form>
  )
}

/** The session of the open plan: start one, or see who is in it. */
export function LiveSession() {
  const s = useLive()
  const plan = useOpenPlan()
  const [copied, setCopied] = useState(false)
  // Keeps the ages of positions up to date.
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 15_000); return () => clearInterval(t) }, [])
  const host = s.role === 'host'
  if (s.phase === 'off' || s.phase === 'starting' || (host && s.planId !== plan?.id)) {
    return (
      <PanelSection title="Live session" hint="Host this operation from your PC, so that the group sees changes, statuses and shared positions as they happen.">
        <div className="pins">
          {s.phase === 'off' ? <HostForm /> : <div className="pin-actions"><span role="status">{PHASES[s.phase] || 'You are hosting another operation.'}</span><button type="button" onClick={() => leaveSession()}>{s.phase === 'in' ? 'End that session' : 'Cancel'}</button></div>}
          {s.problem && <b role="alert">{s.problem}</b>}
        </div>
      </PanelSection>
    )
  }
  return (
    <PanelSection title="Live session" actions={<span className="panel-count">{s.crew.length}</span>}>
      <div className="pins">
        {s.phase !== 'in' && <b role="status">{PHASES[s.phase]}</b>}
        {host && (
          <>
            <label>Invite code<input type="text" readOnly value={s.code} onFocus={(e) => e.target.select()} /></label>
            <div className="pin-actions">
              <button type="button" className="pin-primary" onClick={() => void navigator.clipboard.writeText(s.code).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy code'}</button>
              <button type="button" aria-pressed={s.locked} onClick={() => lock(!s.locked)}>{s.locked ? 'Locked, let people ask again' : 'Lock'}</button>
            </div>
            {s.waiting.map((w) => (
              <div key={w.id} className="pin-actions"><strong>{w.callsign} wants to join</strong><button type="button" onClick={() => approve(w.id, true)}>Let in</button><button type="button" onClick={() => approve(w.id, false)}>Refuse</button></div>
            ))}
          </>
        )}
        <label>My status{' '}<select value={s.status} onChange={(e) => setStatus(e.target.value as Status)}>{STATUSES.map((v) => <option key={v}>{v}</option>)}</select></label>
        <label><input type="checkbox" checked={s.sharing} onChange={(e) => setSharing(e.target.checked)} /> Share my position with the group</label>
        {s.sharing && <small>Each /showlocation is sent to the group and forgotten after 15 minutes. Positions from telemetry are never sent.</small>}
        {s.crew.map((f) => (
          <article key={f.id}>
            <strong>{f.callsign}{f.id === s.you && ' (you)'}</strong>
            <small>{[f.host ? 'Host' : '', plan?.members.find((m) => m.id === f.as)?.role, f.here ? f.status : 'Disconnected', f.fix ? `position ${agoText(f.fix.at)}` : 'position not shared'].filter(Boolean).join(' · ')}</small>
            {f.id !== s.you && (f.fix || host) && (
              <div className="pin-actions">
                {f.fix && <><button type="button" onClick={() => goToFriend(f)}>Show</button><button type="button" onClick={() => goToFriend(f, true)}>Route to</button></>}
                {host && <button type="button" onClick={() => removeFriend(f.id)}>Remove</button>}
              </div>
            )}
          </article>
        ))}
        {s.endsAt > 0 && <small>Ends at {new Date(s.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} at the latest.</small>}
        <button type="button" onClick={() => leaveSession()}>{host ? 'End the session for everyone' : 'Leave the session'}</button>
      </div>
    </PanelSection>
  )
}
