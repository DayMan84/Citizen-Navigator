import { useEffect, useMemo, useRef, useState } from 'react'
import './passengers.css'
import { FloatingPanel } from '@/components/FloatingPanel'
import { formatDistance, getBody } from '@/data/stanton'
import { findShip } from '@/data/ships'
import { useTelemetry } from '@/hooks/useTelemetry'
import { useShown } from '@/map/known'
import { AIR_LEFT_S, MOOD_COLOURS, RANKS, letterText, moodOf, rankAt, rankShare, ratingOf, type Trip } from '@/nav/passengers'
import { PORT_NAMES, loadCabins, offersAt, roomIn, seatsFor, type Cabin, type Listed } from '@/nav/passengerFlights'
import { resolve } from '@/nav/telemetry'
import { say } from '@/store/dangerStore'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { accept, giveUp, nextBoardMs, rankName, readLetter, readWarning, setSign, usePassengers } from '@/store/passengerStore'
import { useSystemStore } from '@/store/systemStore'

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const people = (n: number) => `${n} passenger${n === 1 ? '' : 's'}`

/** The flight under way, while passenger mode is on. */
export const useAboard = () => {
  const on = useOverlayStore((s) => s.passengers)
  const trip = usePassengers((s) => s.trip)
  return on ? trip : null
}

/** What the passengers are doing, or how they feel. */
function status(t: Trip): { text: string; colour: string } {
  if (t.failure === 'expired' || t.failure === 'lost') return { text: 'Lost', colour: MOOD_COLOURS.Lost }
  if (t.stage === 'boarding') return { text: `Boarding ${clock(Math.max(0, t.offer.loadS - t.doneS))}`, colour: '#8aeaff' }
  if (t.stage === 'unloading') return { text: `Leaving ${clock(Math.max(0, t.offer.unloadS - t.doneS))}`, colour: '#8aeaff' }
  const mood = moodOf(t)
  return { text: mood, colour: MOOD_COLOURS[mood] }
}
const airLeft = (t: Trip) => (t.airOffS > 3 && t.failure !== 'expired' ? clock(Math.max(0, AIR_LEFT_S - t.airOffS)) : null)

function SignIcon({ on }: { on: boolean }) {
  const colour = on ? '#ffc53d' : '#6d7a86'
  return (
    <g fill="none" stroke={colour} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <rect x={0.8} y={0.8} width={22.4} height={17.4} rx={3} fill={on ? '#ffc53d' : 'none'} fillOpacity={0.18} />
      <path d="M1 9.5H7M17 9.5H23" /><rect x={7} y={5.5} width={10} height={8} rx={1.5} /><path d="M12 8V11" />
    </g>
  )
}

/** The passengers' mood, the score and the seatbelt sign, in a corner of the flight card. The room narrows downwards. */
export function CabinMark({ trip }: { trip: Trip }) {
  const sign = usePassengers((s) => s.sign)
  const { text, colour } = status(trip)
  const air = airLeft(trip)
  return (
    <g className="card-cabin" fontWeight={600}>
      <text y={13} fontSize={16} fill={colour} {...(text.length > 12 ? { textLength: 90, lengthAdjust: 'spacingAndGlyphs' as const } : {})}>{text}</text>
      {air ? <text y={33} fontSize={15} fill="#ff5a4f"><tspan fontSize={12}>NO AIR </tspan>{air}</text>
        : <text y={33} fontSize={17} fill="#fff">{Math.ceil(trip.score)}<tspan dx={7} fontSize={12} fontWeight={500} fill="#a3adb6">{trip.offer.passengers} PAX</tspan></text>}
      <g transform="translate(0 41)"><SignIcon on={sign} /></g>
    </g>
  )
}
export function cabinCell(trip: Trip, sign: boolean) {
  const { text, colour } = status(trip), air = airLeft(trip)
  return { key: 'cabin', label: air ? 'NO LIFE SUPPORT' : `PASSENGERS ${trip.offer.passengers}${sign ? ' · BELTS ON' : ''}`, value: air ?? `${text} ${Math.ceil(trip.score)}`, colour: air ? '#ff5a4f' : colour }
}

function useCabins() {
  const on = useOverlayStore((s) => s.passengers)
  const [cabins, setCabins] = useState<Cabin[] | null>(null)
  useEffect(() => { if (on) loadCabins().then(setCabins).catch(() => setCabins([])) }, [on])
  return cabins
}

/** The flights on offer where the player is. Places the fog hides stay out of the list. */
function useBoard() {
  const cabins = useCabins()
  const here = usePassengers((s) => s.here)
  const ship = usePassengers((s) => s.ship)
  const rank = usePassengers((s) => rankAt(s.points))
  const taken = usePassengers((s) => s.taken)
  const system = useSystemStore((s) => s.systemId)
  const destination = useNavStore((s) => s.destination?.id)
  const waypoints = useNavStore((s) => s.waypoints)
  const target = useTelemetry((s) => resolve(s.frame?.qt?.target)?.id)
  const title = useTelemetry((s) => s.wallet?.contract?.title)
  const objective = useTelemetry((s) => s.wallet?.contract?.objective)
  const shown = useShown()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setTimeout(() => setNow(Date.now()), nextBoardMs(Date.now()) + 50)
    return () => window.clearTimeout(timer)
  }, [now])
  const room = cabins && ship ? roomIn(findShip(cabins, ship.key) ?? findShip(cabins, ship.name)) : null
  const offers = useMemo<Listed[]>(() => {
    if (!here || room == null) return []
    const route = [destination, ...waypoints.map((w) => w.id), target].filter((id): id is string => !!id)
    const goals = { route, contract: title || objective ? { title: title ?? '', objective: objective ?? '' } : undefined }
    return offersAt(here, { room, rank, system, now, goals, taken }).filter((o) => { const p = getBody(o.to.id); return p && shown(p) })
  }, [here, room, rank, system, now, destination, waypoints, target, title, objective, taken, shown])
  return { here, ship, room, rank, offers }
}

/** The button on the map, the list it opens, and the news of a flight. */
export function MapPassengers({ covered }: { covered: boolean }) {
  const on = useOverlayStore((s) => s.passengers)
  return on ? <Passengers covered={covered} /> : null
}

function Passengers({ covered }: { covered: boolean }) {
  const board = useBoard()
  const { here, offers } = board
  const trip = usePassengers((s) => s.trip)
  const open = usePassengers((s) => s.open)
  const sign = usePassengers((s) => s.sign)
  const warning = usePassengers((s) => s.warning)
  const interactive = useNavStore((s) => s.interactive)
  const count = offers.length, at = here?.place.id
  // Said once on arrival, as the button is only on the map.
  const told = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!at) told.current = undefined
    if (!at || told.current === at || trip || !count) return
    told.current = at
    if (interactive) return
    void window.scNav?.getSettings?.().then((s) => say(`${count} passenger flights here · ${s.hotkeys.toggleInteractive.replace('CommandOrControl', 'Ctrl')} opens the map`, true, 10_000))
  }, [at, count, trip, interactive])
  if (!interactive) return null
  const now = trip && status(trip)
  return (
    <>
      {!covered && (
        <div className="pax-bar">
          <button type="button" className={`pax-open ${here && !trip && count ? 'ready' : ''}`} aria-expanded={open} onClick={() => usePassengers.setState({ open: !open })}>
            {trip && now ? <>To {trip.offer.to.name} <b style={{ color: now.colour }}>{now.text}</b> {Math.ceil(trip.score)}</> : here && count ? <><b>{count}</b> passenger flights</> : 'Passenger flights'}
          </button>
          {trip && <SignSwitch on={sign} />}
        </div>
      )}
      {warning && <div className="map-danger pax-warning" role="alert"><strong>Passenger flight</strong><span>{warning}</span><button type="button" className="ovl-chip" onClick={readWarning}>OK</button></div>}
      {open && !covered && (
        <FloatingPanel title="Passenger flights" storageKey="sc-nav-passenger-panel" wide={440} onClose={() => usePassengers.setState({ open: false })}>
          <Pilot />
          {trip ? <Flight trip={trip} /> : <Board {...board} />}
          <Results />
        </FloatingPanel>
      )}
    </>
  )
}

function SignSwitch({ on }: { on: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="pax-sign" onClick={() => setSign(!on)}>
      <svg viewBox="0 0 24 19" width={24} height={19} aria-hidden><SignIcon on={on} /></svg>Seatbelt sign {on ? 'on' : 'off'}
    </button>
  )
}

function Pilot() {
  const points = usePassengers((s) => s.points)
  const results = usePassengers((s) => s.results)
  const flown = usePassengers((s) => s.flown)
  const carried = usePassengers((s) => s.carried)
  const uec = useTelemetry((s) => s.wallet?.uec)
  const rank = rankAt(points), next = RANKS[rank + 1], rating = ratingOf(results)
  return (
    <section className="pax-pilot">
      <header><strong>{RANKS[rank].name}</strong><span>{next ? `${points.toLocaleString('en-US')} of ${next.from.toLocaleString('en-US')} points to ${next.name}` : `${points.toLocaleString('en-US')} points`}</span></header>
      <progress max={1} value={rankShare(points)} aria-label="Progress to the next rank" />
      <dl>
        <div><dt>Pilot rating</dt><dd>{rating == null ? '—' : `${Math.round(rating)}`}</dd></div>
        <div><dt>Flights</dt><dd>{flown.toLocaleString('en-US')}</dd></div>
        <div><dt>Carried</dt><dd>{carried.toLocaleString('en-US')}</dd></div>
        <div title="Your balance in the game, shown on this computer only. Passenger flights do not change it."><dt>Balance</dt><dd>{uec == null ? '—' : `${uec.toLocaleString('en-US')} UEC`}</dd></div>
      </dl>
    </section>
  )
}

function Flight({ trip }: { trip: Trip }) {
  const sign = usePassengers((s) => s.sign)
  const [asking, setAsking] = useState(false)
  const { offer } = trip, now = status(trip), air = airLeft(trip)
  const next = trip.failure ? 'The flight has failed. Land to hear from corporate.'
    : trip.stage === 'boarding' ? `Stay on the ground at ${offer.from.name} until everyone is aboard.`
      : trip.stage === 'ready' ? 'Everyone is aboard. Switch the seatbelt sign on, then take off.'
        : trip.stage === 'unloading' ? 'Stay on the ground until everyone has left.'
          : `Fly to ${offer.to.name}. Switch the seatbelt sign on before landing.`
  return (
    <section className="pax-flight">
      <h3>{offer.from.name} to {offer.to.name}</h3>
      <p>{people(offer.passengers)} in your {trip.shipName}</p>
      <dl>
        <div><dt>{trip.stage === 'boarding' || trip.stage === 'unloading' ? 'Now' : 'Mood'}</dt><dd style={{ color: now.colour }}>{now.text}</dd></div>
        <div><dt>Score</dt><dd>{Math.ceil(trip.score)}</dd></div>
        <div><dt>Pays now</dt><dd>{Math.round((offer.points * trip.score) / 100)} points</dd></div>
      </dl>
      {air && <p className="pax-air" role="alert">Life support is off. Passengers survive another {air}.</p>}
      <p>{next}</p>
      <footer>
        <SignSwitch on={sign} />
        {!trip.failure && (asking
          ? <><span>End this flight without points?</span><button type="button" className="ovl-chip" onClick={giveUp}>End it</button><button type="button" className="ovl-chip" onClick={() => setAsking(false)}>Keep flying</button></>
          : <button type="button" className="ovl-chip" onClick={() => setAsking(true)}>Give up flight</button>)}
      </footer>
    </section>
  )
}

const WHY = { route: 'On your route', contract: 'On your contract' }

function Board({ here, ship, room, rank, offers }: ReturnType<typeof useBoard>) {
  const live = useTelemetry((s) => Boolean(s.frame))
  const note = !live && !here ? 'Connect game telemetry to see the flights where you are.'
    : !here ? 'Land at a station, city, rest stop or outpost to see its flights.'
      : !ship ? 'Take the pilot seat of your ship once, so passengers know what they will fly in.'
        : room === 0 ? `There is no room for passengers in your ${ship.name}. Fly something with a cabin or a cargo hold.`
          : room == null ? 'Loading…'
            : !offers.length ? 'No flights here right now. The board changes every half hour.' : null
  return (
    <section className="pax-board">
      {here && <h3>{here.place.name.replace(/^R&R /, '')}</h3>}
      {note ? <p>{note}</p> : (
        <>
          <p>For your {ship!.name}, with up to {seatsFor(room!, rank)} seats as {RANKS[rank].name}.</p>
          <ul>
            {offers.map((o) => (
              <li key={o.id} className={o.match ? 'match' : ''}>
                <div>
                  <strong>{o.to.name}</strong>
                  <span>{o.match && <em>{WHY[o.match]}</em>}{PORT_NAMES[o.kind]} · {formatDistance(o.metres)}</span>
                  <span>{people(o.passengers)} · boarding {clock(o.loadS)} · up to {o.points} points</span>
                </div>
                <button type="button" className="ovl-chip" aria-label={`Accept the flight to ${o.to.name}`} onClick={() => accept(o)}>Accept</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

const FAILED = { complaints: 'Failed: complaints', expired: 'Failed: no life support', lost: 'Failed: ship lost' }
function Results() {
  const results = usePassengers((s) => s.results)
  if (!results.length) return null
  return (
    <details className="pax-results">
      <summary>Latest flights</summary>
      <ul>{results.slice(-10).reverse().map((r) => (
        <li key={r.at}><span>{r.to}</span><span>{r.failure ? FAILED[r.failure] : `Score ${r.score}`}</span><span>{r.points > 0 ? '+' : r.points < 0 ? '−' : ''}{Math.abs(r.points)}</span></li>
      ))}</ul>
    </details>
  )
}

/** The letter from corporate. Over the game it was only in sight for a moment, so it waits here to be read. */
export function PassengerLetter() {
  const letter = usePassengers((s) => s.letter)
  const interactive = useNavStore((s) => s.interactive)
  const ready = useNavStore((s) => s.ready)
  const box = useRef<HTMLDialogElement>(null)
  const open = Boolean(letter && interactive && ready)
  useEffect(() => { if (open && !box.current?.open) box.current?.showModal() }, [open])
  if (!open || !letter) return null
  const { subject, body } = letterText(letter)
  return (
    <dialog ref={box} className="update-prompt pax-letter" aria-labelledby="pax-letter-title" onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); readLetter() }}>
      <small>Letter from corporate · {new Date(letter.at).toLocaleDateString()}</small>
      <h2 id="pax-letter-title">{subject}</h2>
      <p>{rankName(letter.before)},</p>
      <p>{body[0]}</p>
      {letter.complaints.length > 0 && <ul>{letter.complaints.map((c) => <li key={c}>{c}</li>)}</ul>}
      {body.slice(1).map((p) => <p key={p}>{p}</p>)}
      <p>Passenger Operations</p>
      <footer><button type="button" className="ovl-chip active" autoFocus onClick={readLetter}>Understood</button></footer>
    </dialog>
  )
}

/** Says what the green grid is, in the view that shows it. */
export function TrafficLegend() {
  const on = useOverlayStore((s) => s.passengers && s.showTraffic)
  const away = useNavStore((s) => Boolean(s.focusRequest))
  if (!on || away) return null
  return (
    <div className="pax-legend" title="Virtual flights made up by the app, not other players">
      <span>Passenger flights</span><i aria-hidden /><small>few</small><small>many</small>
    </div>
  )
}
