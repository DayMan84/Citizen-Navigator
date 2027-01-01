import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import './passengers.css'
import { BELT_BOX, BeltSign } from '@/components/BeltSign'
import { GameWindow } from '@/components/GameWindow'
import { FloatingPanel } from '@/components/FloatingPanel'
import { Tip } from '@/components/Tip'
import { formatDistance, loadOthers } from '@/data/stanton'
import { SYSTEM_IDS, systemName } from '@/data/systems'
import { useTelemetry } from '@/hooks/useTelemetry'
import { useShown, useShownIn } from '@/map/known'
import { AIR_LEFT_S, GATE_RANK, LOOK_S, MOOD_COLOURS, ON_TIME, PASS_BEST_S, PASS_GOOD, PASS_MOST, PASS_POOR, RANKS, SIGHT_M, STAY_M, afterFailure, costText, counts, goalOf, journey, letterText, moodOf, mostPoints, nextSight, partScore, rankAt, rankShare, ratingOf, skipCost, stayS, type Result, type Seen, type Sight, type Trip } from '@/nav/passengers'
import { PORT_NAMES, canJump, gateOffersAt, loadCabins, offersAt, roomOf, seatsFor, type Cabin, type Listed } from '@/nav/passengerFlights'
import { findable, isTourer, passText, toursAt, type ListedTour } from '@/nav/tours'
import { resolve } from '@/nav/telemetry'
import { say } from '@/store/dangerStore'
import { useDress } from '@/store/cockpitStore'
import { useNavStore } from '@/store/navStore'
import { closeWindow, useWindows } from '@/store/mapWindows'
import { useOverlayStore } from '@/store/overlayStore'
import { accept, closeGameList, dontTransfer, giveUp, leaveNow, stay, nextBoardMs, rankName, readLetter, readWarning, routeFlight, setSign, skipNext, toggleList, transferNow, usePassengers } from '@/store/passengerStore'
import { driveOf, loadFigures } from '@/store/routeStore'
import { useSystemStore } from '@/store/systemStore'
import { useWindowStore } from '@/store/windowStore'

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const people = (n: number) => `${n} passenger${n === 1 ? '' : 's'}`

/** The flight under way, while passenger mode is on. */
export const useAboard = () => {
  const on = useOverlayStore((s) => s.passengers)
  const trip = usePassengers((s) => s.trip)
  return on ? trip : null
}

/** What the passengers are doing, or how they feel. */
export function status(t: Trip): { text: string; colour: string } {
  if (t.failure === 'expired' || t.failure === 'lost') return { text: 'Lost', colour: MOOD_COLOURS.Lost }
  if (t.stage === 'boarding') return { text: `Boarding ${clock(Math.max(0, t.offer.loadS - t.doneS))}`, colour: '#8aeaff' }
  if (t.stage === 'unloading' && t.doorsShut) return { text: 'Doors opening', colour: '#8aeaff' }
  if (t.stage === 'unloading') return { text: `Leaving ${clock(Math.max(0, t.offer.unloadS - t.doneS))}`, colour: '#8aeaff' }
  const mood = moodOf(t)
  return { text: mood, colour: MOOD_COLOURS[mood] }
}
/** How the flight does against the time its passengers expect. Null for a failed flight, or one without a time. */
export function schedule(t: Trip): { label: string; /** Where there is little room. */ short?: string; value: string; colour?: string } | null {
  const { etaS } = t.offer
  if (!etaS || t.failure) return null
  if (t.offer.tour) {
    if (!t.departed && (t.stage === 'boarding' || t.stage === 'ready')) return { label: 'FLIGHT TIME', short: 'TIME', value: `${Math.round(etaS / 60)}+ min` }
    // Nobody is in a hurry, so the way to the next sight takes the place of the clock.
    if (t.stage !== 'flying' || nextSight(t) < 0) return null
    if (t.gate) return { label: 'NEXT: GATE TO', short: 'GATE', value: systemName(t.gate.to) }
    const { way } = t, unsure = !findable(way ?? null)
    return { label: `NEXT${way?.turn == null ? '' : ` ${way.turn < 0 ? '◀' : '▶'} ${Math.abs(Math.round(way.turn))}°`}`, short: 'NEXT', value: way ? `${unsure ? '~' : ''}${formatDistance(way.m)}` : 'NO FIX', ...(unsure && { colour: '#ffd24a' }) }
  }
  if (!t.departed && (t.stage === 'boarding' || t.stage === 'ready')) return { label: 'FLIGHT TIME', short: 'TIME', value: clock(etaS) }
  const left = etaS - (t.flownS ?? 0), close = Math.abs(left) <= etaS * ON_TIME
  if (t.stage === 'unloading') return { label: close ? 'ON TIME' : left > 0 ? 'EARLY' : 'LATE', value: clock(close ? t.flownS ?? 0 : Math.abs(left)), colour: close || left > 0 ? '#5dffa0' : '#ff5a4f' }
  return left >= 0 ? { label: 'DUE IN', value: clock(left) } : { label: 'LATE', value: clock(-left), colour: close ? '#ffd24a' : '#ff5a4f' }
}
const oclock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export const airLeft = (t: Trip) => (t.airOffS > 3 && t.failure !== 'expired' ? clock(Math.max(0, AIR_LEFT_S - t.airOffS)) : null)

/** The passengers' mood, the score and the seatbelt sign, in a corner of the flight card. The room narrows downwards. */
export function CabinMark({ trip }: { trip: Trip }) {
  const sign = usePassengers((s) => s.sign)
  // The block over the game has the sign, larger.
  const bar = useOverlayStore((s) => s.passengerBar)
  const { text, colour } = status(trip)
  const air = airLeft(trip), due = schedule(trip)
  return (
    <g className="card-cabin" fontWeight={600}>
      <text y={13} fontSize={16} fill={colour} {...(text.length > 12 ? { textLength: 90, lengthAdjust: 'spacingAndGlyphs' as const } : {})}>{text}</text>
      {air ? <text y={33} fontSize={15} fill="#ff5a4f"><tspan fontSize={12}>NO AIR </tspan>{air}</text>
        : <text y={33} fontSize={17} fill="#fff">{Math.ceil(trip.score)}<tspan dx={7} fontSize={12} fontWeight={500} fill={due?.colour ?? '#a3adb6'}>{due ? `${due.short ?? due.label} ${due.value}` : `${trip.offer.passengers} PAX`}</tspan></text>}
      {!bar && <g transform="translate(0 42)"><BeltSign on={sign} width={66} height={(66 * BELT_BOX.height) / BELT_BOX.width} /></g>}
    </g>
  )
}
export function cabinCell(trip: Trip, sign: boolean) {
  const { text, colour } = status(trip), air = airLeft(trip), due = schedule(trip)
  return { key: 'cabin', label: air ? 'NO LIFE SUPPORT' : `${due ? `${due.label} ${due.value}` : `${trip.offer.passengers} PAX`} · BELTS ${sign ? 'ON' : 'OFF'}`, value: air ?? `${text} ${Math.ceil(trip.score)}`, colour: air ? '#ff5a4f' : colour }
}

function useCabins() {
  const on = useOverlayStore((s) => s.passengers)
  const [cabins, setCabins] = useState<Cabin[] | null>(null)
  // The figures of the drives come first, as the flight times need them.
  useEffect(() => { if (on) loadFigures().then(loadCabins).then(setCabins).catch(() => setCabins([])) }, [on])
  return cabins
}

/** True once the maps of the other systems are there, which flights through the jump gates need. */
function useOthers(system: string) {
  const on = useOverlayStore((s) => s.passengers)
  const [ready, setReady] = useState('')
  useEffect(() => {
    if (!on) return
    let gone = false
    loadOthers(SYSTEM_IDS.filter((s) => s !== system)).then(() => { if (!gone) setReady(system) }, () => { /* Flights in this system go on without them. */ })
    return () => { gone = true }
  }, [on, system])
  return ready === system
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
  const shown = useShown(), shownIn = useShownIn()
  const others = useOthers(system)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setTimeout(() => setNow(Date.now()), nextBoardMs(Date.now()) + 50)
    return () => window.clearTimeout(timer)
  }, [now])
  const room = cabins && ship ? roomOf(cabins, ship) : null
  const offers = useMemo<Listed[]>(() => {
    void others
    if (!here || !ship || room == null) return []
    const route = [destination, ...waypoints.map((w) => w.id), target].filter((id): id is string => !!id)
    const goals = { route, contract: title || objective ? { title: title ?? '', objective: objective ?? '' } : undefined }
    const o = { room, rank, system, now, drive: driveOf(ship.key, ship.name), goals, taken }
    return [...offersAt(here, { ...o, shown }), ...gateOffersAt(here, { ...o, shownIn })]
  }, [here, ship, room, rank, system, now, destination, waypoints, target, title, objective, taken, shown, shownIn, others])
  const touring = Boolean(cabins && ship && isTourer(cabins, ship))
  const tours = useMemo<ListedTour[]>(() => (touring && here && ship && room ? toursAt(here, { room, rank, system, now, drive: driveOf(ship.key, ship.name), taken, shown, shownIn }) : []), [touring, here, ship, room, rank, system, now, taken, shown, shownIn, others])
  return { here, ship, room, rank, offers, touring, tours }
}

/** The window with the flights, the seatbelt sign on the map, and the news of a flight. The window opens from the bar beside the map. */
export function MapPassengers({ covered, framed }: { covered: boolean; /** Without the frame there is no bar, and no windows either. */ framed: boolean }) {
  const on = useOverlayStore((s) => s.passengers)
  return on ? <Passengers covered={covered} framed={framed} /> : null
}

function Passengers({ covered, framed }: { covered: boolean; framed: boolean }) {
  const board = useBoard()
  const { here, offers } = board
  const trip = usePassengers((s) => s.trip)
  const open = useWindows((s) => s.open.includes('passengers'))
  const sign = usePassengers((s) => s.sign)
  const warning = usePassengers((s) => s.warning)
  const interactive = useNavStore((s) => s.interactive)
  const count = offers.length, at = here?.place.id
  // Said once on arrival.
  const told = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!at) told.current = undefined
    if (!at || told.current === at || trip || !count) return
    told.current = at
    if (interactive) return
    void window.scNav?.getSettings?.().then((s) => say(`${count} passenger flights here · ${keyName(s.hotkeys.passengerList)} opens the list`, true, 10_000))
  }, [at, count, trip, interactive])
  const wanted = useOverlayStore((s) => s.passengerBar)
  const spread = useDress().style === 'dash'
  const [hotkey, setHotkey] = useState('')
  useEffect(() => { void window.scNav?.getSettings?.().then((s) => setHotkey(keyName(s.hotkeys.passengerList))) }, [interactive])
  const inCard = wanted && !spread && Boolean(trip || (here && count))
  useEffect(() => { usePassengers.setState({ inCard: inCard ? { count, hotkey } : null }) }, [inCard, count, hotkey])
  useEffect(() => () => usePassengers.setState({ inCard: null }), [])
  const text = trip ? `To ${goalOf(trip).name}: ${status(trip).text}, ${Math.ceil(trip.score)}` : here && count ? `${count} from here` : ''
  const ready = Boolean(here && count && !trip)
  useEffect(() => { usePassengers.setState({ note: text ? { text, ready } : null }) }, [text, ready])
  // Passenger mode was switched off.
  useEffect(() => () => { usePassengers.setState({ note: null }); closeWindow('passengers') }, [])
  if (!interactive) return <OverGame board={board} spread={spread} />
  return (
    <>
      {!covered && trip && <div className="pax-bar"><SignSwitch on={sign} /></div>}
      {warning && <div className="map-danger pax-warning" role="alert"><strong>Passenger flight</strong><span>{warning}</span><button type="button" className="ovl-chip" onClick={readWarning}>OK</button></div>}
      {open && framed && (
        <FloatingPanel id="passengers" title="Passenger flights" storageKey="sc-nav-passenger-panel" wide={440}>
          <Pages board={board} />
        </FloatingPanel>
      )}
    </>
  )
}

const keyName = (k: string) => k.replace('CommandOrControl', 'Ctrl')

/** The sign and the button over the game, and the list they open. The rectangle and the circle draw them in the card. */
function OverGame({ board, spread }: { board: ReturnType<typeof useBoard>; spread: boolean }) {
  const inCard = usePassengers((s) => Boolean(s.inCard))
  const bar = useOverlayStore((s) => s.passengerBar)
  const list = usePassengers((s) => s.gameList)
  // Going back to the map takes the list along, so it can't pop up in the next game.
  useEffect(() => closeGameList, [])
  return (
    <>
      {bar && spread && <GameWindow key="block" name="pax-bar" title="Passenger flights"><GameBar board={board} /></GameWindow>}
      {inCard && !spread && <GameWindow key="spots" name="pax-bar" title="Passenger flights"><HotSpots /></GameWindow>}
      {list && <GameWindow name="pax-list" title="Passenger flights" onClose={closeGameList}><GameList board={board} /></GameWindow>}
    </>
  )
}

/** The bar is laid out this wide and enlarged to its window. The same as BAR in electron/services/cardPlacement.ts. */
const BAR_WIDTH = 300, LIST_WIDTH = 1920

/** In flight the player's clicks fire weapons, and the game may have hidden the pointer right here. */
const useFlying = () => useTelemetry((s) => Boolean(s.frame && s.frame.vehicle != null && s.frame.vehicle < 2 && !s.frame.flight?.landed))

type Spot = { x: number; y: number; width: number; height: number }
const SPOT_MS = 250

/** Clear buttons over the sign and the flights button that are drawn in the flight card, which lets clicks through. */
function HotSpots() {
  const placing = useWindowStore((s) => Boolean(s.placing))
  const flying = useFlying()
  const sign = usePassengers((s) => s.sign)
  const list = usePassengers((s) => s.gameList)
  const [spots, setSpots] = useState<{ sign?: Spot; list?: Spot }>({})
  // The card folds, slides and changes size, so look where they are now.
  useEffect(() => {
    const look = () => {
      const next: { sign?: Spot; list?: Spot } = {}
      for (const el of document.querySelectorAll<SVGElement>('.game-card [data-pax]')) {
        const { x, y, width, height } = el.getBoundingClientRect()
        next[el.dataset.pax as 'sign' | 'list'] = { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
      }
      setSpots((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next))
    }
    look()
    const timer = window.setInterval(look, SPOT_MS)
    return () => window.clearInterval(timer)
  }, [])
  const box = useMemo(() => {
    const all = Object.values(spots)
    if (!all.length) return null
    const x = Math.min(...all.map((s) => s.x)), y = Math.min(...all.map((s) => s.y))
    return { x, y, width: Math.max(...all.map((s) => s.x + s.width)) - x, height: Math.max(...all.map((s) => s.y + s.height)) - y }
  }, [spots])
  const clickable = Boolean(box) && !placing && !flying
  useEffect(() => { window.scNav?.passengerBar?.({ tall: false, clickable, spot: box }) }, [clickable, box])
  if (!box) return null
  const over = (s: Spot) => ({ left: s.x - box.x, top: s.y - box.y, width: s.width, height: s.height })
  return (
    <>
      {spots.sign && <button type="button" role="switch" aria-checked={sign} aria-label="Fasten seatbelt sign" className="game-spot" style={over(spots.sign)} onClick={() => setSign(!sign)} />}
      {spots.list && <button type="button" aria-expanded={list} aria-label="Passenger flights" className="game-spot" style={over(spots.list)} onClick={toggleList} />}
    </>
  )
}

function GameBar({ board: { here, offers } }: { board: ReturnType<typeof useBoard> }) {
  const trip = usePassengers((s) => s.trip)
  const sign = usePassengers((s) => s.sign)
  const list = usePassengers((s) => s.gameList)
  const asking = usePassengers((s) => s.asking)
  const placing = useWindowStore((s) => Boolean(s.placing))
  const flying = useFlying()
  const tall = Boolean(trip) || sign, clickable = placing || !flying
  const [key, setKey] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const from = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => { void window.scNav?.getSettings?.().then((s) => setKey(keyName(s.hotkeys.passengerList))) }, [])
  useEffect(() => { window.scNav?.passengerBar?.({ tall, clickable }) }, [tall, clickable])
  useEffect(() => {
    const view = box.current?.ownerDocument.defaultView
    if (!view) return
    const fit = () => setZoom(view.innerWidth / BAR_WIDTH || 1)
    fit()
    view.addEventListener('resize', fit)
    return () => view.removeEventListener('resize', fit)
  }, [])
  const drag = (phase: 'start' | 'move' | 'end') => (e: ReactPointerEvent<HTMLElement>) => {
    if (phase === 'start') {
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      from.current = { x: e.screenX, y: e.screenY }
    }
    if (!from.current) return
    window.scNav?.dragPassengerBar?.({ phase, dx: e.screenX - from.current.x, dy: e.screenY - from.current.y })
    if (phase === 'end') from.current = null
  }
  const now = trip && status(trip), count = offers.length
  return (
    <div ref={box} className="game-bar" style={{ zoom }}>
      {tall && (
        <button type="button" role="switch" aria-checked={sign} aria-label="Fasten seatbelt sign" className={`game-sign ${sign ? 'on' : ''}`} onClick={() => setSign(!sign)}>
          <BeltSign on={sign} />
        </button>
      )}
      <div className="game-flights">
        <span className="game-grip" title="Drag to move" onPointerDown={drag('start')} onPointerMove={drag('move')} onPointerUp={drag('end')} onPointerCancel={drag('end')} />
        <button type="button" className={here && count && !trip ? 'ready' : ''} aria-expanded={list} onClick={toggleList}>
          {asking ? <span><b style={{ color: '#ffd24a' }}>Transfer passengers?</b></span> : trip && now ? <span><b style={{ color: now.colour }}>{now.text}</b> {Math.ceil(trip.score)} · {goalOf(trip).name}</span> : <span>{here && count > 0 && <b>{count} </b>}Passenger flights</span>}
          {key && <kbd>{key}</kbd>}
        </button>
      </div>
    </div>
  )
}

function GameList({ board }: { board: ReturnType<typeof useBoard> }) {
  const trip = usePassengers((s) => s.trip)
  const warning = usePassengers((s) => s.warning)
  const ui = useOverlayStore((s) => s.uiScale)
  const box = useRef<HTMLElement>(null)
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    const view = box.current?.ownerDocument.defaultView
    if (view?.screen.height) setZoom((Math.min(view.screen.width, (view.screen.height * 16) / 9) / LIST_WIDTH) * ui)
  }, [ui])
  return (
    <section ref={box} className="game-list" aria-label="Passenger flights">
      <header className="float-head" style={{ zoom }}><h2>Passenger flights</h2><button type="button" className="icon-btn" aria-label="Close passenger flights" autoFocus onClick={closeGameList}>×</button></header>
      <div className="float-body" style={{ zoom }}>
        {warning && <p className="pax-air" role="alert">{warning}</p>}
        <Pages board={board} />
      </div>
      <footer style={{ zoom }}>Esc closes this. Then click the game to go on.</footer>
    </section>
  )
}

function SignSwitch({ on }: { on: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="pax-sign" onClick={() => setSign(!on)}>
      <BeltSign on={on} width={86} height={18} />Seatbelt sign {on ? 'on' : 'off'}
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

/** John's words, for the question on the map and the one in the list. */
const transferText = (trip: Trip, name: string) => `Would you like to move your ${trip.offer.passengers === 1 ? 'passenger' : 'passengers'} from the ${trip.shipName} to your ${name}? Moving passengers will restart the boarding timer and inconvenience passengers. The process will negatively impact overall flight quality.`
const move = () => {
  const { other } = usePassengers.getState()
  if (other) transferNow(driveOf(other.key, other.name))
}
/** While the player sits in another ship: move the passengers, or why that can't be done. */
function Transfer({ trip }: { trip: Trip }) {
  const other = usePassengers((s) => s.other)
  const asking = usePassengers((s) => s.asking)
  if (!other) return null
  if (other.can !== 'yes') return <p>{other.can === 'full' ? `Your ${other.name} has room for ${other.room}, so your ${people(trip.offer.passengers)} can't move to it.` : `To move your passengers to your ${other.name}, land it beside your ${trip.shipName}.`}</p>
  return (
    <div className="pax-transfer" role={asking ? 'alert' : undefined}>
      <p>{transferText(trip, other.name)}</p>
      <button type="button" className="ovl-chip active" onClick={move}>Transfer them</button>
      {asking && <button type="button" className="ovl-chip" onClick={dontTransfer}>Leave them there</button>}
    </div>
  )
}

function Flight({ trip }: { trip: Trip }) {
  const sign = usePassengers((s) => s.sign)
  const [asking, setAsking] = useState(false)
  const points = usePassengers((s) => s.points)
  const { offer } = trip, now = status(trip), air = airLeft(trip), due = schedule(trip), other = usePassengers((s) => s.other)
  const leads = useNavStore((s) => s.lead === 'flight')
  const under = Boolean(trip.departed) || trip.stage === 'flying'
  const next = trip.failure ? 'The flight has failed. Land to hear from corporate.'
    : other ? `Your passengers wait in your ${trip.shipName}. Take its pilot seat to go on.`
    : trip.stage === 'boarding' ? (!trip.parked || trip.astray ? `Land ${trip.board ? 'where you changed ships' : `at ${offer.from.name}`} again, so everyone can come aboard.` : 'Keep the ship on the ground until everyone is aboard. You can leave your seat.')
      : trip.stage === 'ready' ? 'Everyone is aboard. Switch the seatbelt sign on, then take off.'
        : trip.stage === 'unloading' ? 'Keep the ship on the ground until everyone has left. You can leave your seat.'
          : trip.gate ? `Fly through the ${trip.gate.name} to ${systemName(trip.gate.to)}. ${offer.tour ? 'The tour' : 'The flight'} goes on there${nextSight(trip) < 0 ? `, to ${offer.to.name}` : ''}.`
          : nextSight(trip) >= 0 ? null
            : `Fly ${offer.tour ? 'back ' : ''}to ${offer.to.name}. Switch the seatbelt sign on before landing.`
  return (
    <section className="pax-flight">
      {other && <Transfer trip={trip} />}
      <h3>{offer.tour ? `${offer.tour.name}, from ${offer.from.name}` : `${offer.from.name} to ${offer.to.name}`}{offer.to.system !== offer.from.system && ` in ${systemName(offer.to.system)}`}</h3>
      <p>{people(offer.passengers)}{offer.party && ', a party group,'} in your {trip.shipName}</p>
      <dl>
        <div><dt>{trip.stage === 'boarding' || trip.stage === 'unloading' ? 'Now' : 'Mood'}</dt><dd style={{ color: now.colour }}>{now.text}</dd></div>
        <div><dt>Score</dt><dd>{Math.ceil(trip.score)}</dd></div>
        {offer.tour && offer.etaS && !under && <div><dt>Flight time</dt><dd>At least {Math.round(offer.etaS / 60)} min</dd></div>}
        {due && offer.etaS && !offer.tour && (
          <div>
            <dt>{trip.stage === 'unloading' ? 'Arrival' : under ? 'Expected arrival' : 'Expected flight time'}</dt>
            <dd style={{ color: due.colour }}>{under && trip.stage !== 'unloading' ? `${oclock(Date.now() + (offer.etaS - (trip.flownS ?? 0)) * 1000)} (${due.label === 'LATE' ? `${due.value} late` : `in ${due.value}`})`
              : trip.stage === 'unloading' ? (due.label === 'ON TIME' ? 'On time' : `${due.value} ${due.label.toLowerCase()}`) : due.value}</dd>
          </div>
        )}
        <div><dt>Pays now</dt><dd>{Math.round((offer.points * trip.score) / 100)} points</dd></div>
      </dl>
      {air && <p className="pax-air" role="alert">Life support is off. Passengers survive another {air}.</p>}
      {offer.tour && <Sights trip={trip} />}
      {next && <p>{next}</p>}
      <footer>
        <SignSwitch on={sign} />
        {!leads && <button type="button" className="ovl-chip" onClick={routeFlight}>Route on the map</button>}
        {!trip.failure && (asking
          ? <><span>{counts(trip) ? `End this flight? It counts as a failed flight. ${costText(points, afterFailure(points, trip, 'cancelled'))}` : 'End this flight? Before take-off this costs nothing.'}</span><button type="button" className="ovl-chip" onClick={() => giveUp()}>End it</button><button type="button" className="ovl-chip" onClick={() => setAsking(false)}>Keep flying</button></>
          : <button type="button" className="ovl-chip" onClick={() => setAsking(true)}>Give up flight</button>)}
      </footer>
    </section>
  )
}

const TOUR_TIP = `Fly within ${SIGHT_M / 1000} km of a sight, then stay within ${STAY_M / 1000} km of it for ${LOOK_S} seconds, or until your attendant has told all about it. It is never over while you are still on your way there. A sight only counts when it is next on the list, and once you have come down towards its height. Once you have seen them all, land where you started. Take all the time you need: a tour is never late. Meanwhile, fly at the height above ground and the speed each sight asks for, and keep it on the side it asks for: port is left, starboard is right. Your best ${PASS_BEST_S} seconds of each count, so a mountain in the way is no problem, and they can still get better while you stay around. Together they change your score by up to ${PASS_MOST} either way. The side only counts while your position is exact, so send /showlocation shortly before. What can't be measured costs nothing.`

/** How to get to the next sight, and whether to trust it. */
function Lead({ trip: { way } }: { trip: Trip }) {
  if (!way) return <small className="pax-ask"><span className="fair">Position unknown. Send /showlocation to find it.</span></small>
  const turn = way.turn == null ? null : Math.round(way.turn)
  return (
    <small className="pax-ask">
      <span>{[`${way.driftM > 1000 ? 'About ' : ''}${formatDistance(way.m)} away`, turn != null && (Math.abs(turn) < 3 ? 'straight ahead' : `${Math.abs(turn)}° to the ${turn < 0 ? 'left' : 'right'}`)].filter(Boolean).join(', ')}</span>
      {!findable(way) && <span className="fair">Off by up to {formatDistance(way.driftM)}. Send /showlocation.</span>}
    </small>
  )
}

/** What a sight asks for, coloured by how well it goes. */
function Ask({ pass, seen }: { pass: NonNullable<Sight['pass']>; seen: Seen }) {
  return (
    <small className="pax-ask">
      {(['height', 'speed', 'side'] as const).filter((p) => pass[p]).map((p) => {
        const v = partScore(seen, p)
        return <span key={p} className={v == null ? '' : v >= PASS_GOOD ? 'good' : v < PASS_POOR ? 'poor' : 'fair'}>{passText({ [p]: pass[p] })}{v == null && seen.s >= 6 && ' (not measured)'}</span>
      })}
    </small>
  )
}

/** The sights of the tour under way, with what is left to see. */
function Sights({ trip }: { trip: Trip }) {
  const { offer } = trip, { sights } = offer.tour!, next = nextSight(trip)
  return (
    <>
      <ol className="pax-sights">
        {sights.map((s, i) => {
          const seen = trip.sights![i], { done, s: spent } = seen
          return (
            <li key={s.id} className={done ?? (i === next ? 'next' : '')}>
              <div><Tip about={s.name} tip={s.about}>{s.name}</Tip>{s.pass && !done && <Ask pass={s.pass} seen={seen} />}{s.system && s.system !== offer.from.system && !done && <small className="pax-ask"><span>In {systemName(s.system)}</span></small>}{i === next && trip.stage === 'flying' && !done && !trip.gate && <Lead trip={trip} />}</div>
              <span>{done === 'seen' ? `Seen${seen.accuracy == null ? '' : ` · ${Math.round(seen.accuracy * 100)}%`}` : done ? 'Skipped' : seen.coming ? 'Fly on to it' : spent > 0 ? `${Math.max(1, Math.ceil(stayS(seen) - spent))} s to stay` : seen.highS && i === next ? 'Too high' : ''}</span>
            </li>
          )
        })}
      </ol>
      {next >= 0 && !trip.failure && (
        <div className="pax-sight-tools">
          {trip.stage === 'flying' && <button type="button" className="ovl-chip" onClick={skipNext}>Skip {sights[next].name} (−{skipCost(sights.length)})</button>}
          <Tip about="the sights" tip={TOUR_TIP} />
        </div>
      )}
    </>
  )
}

function Tours({ here, ship, room, rank, tours }: ReturnType<typeof useBoard>) {
  const live = useTelemetry((s) => Boolean(s.frame))
  const note = !live && !here ? 'Connect game telemetry to see the tours where you are.'
    : !here ? 'Land at a station, city, rest stop or safe outpost to start a tour.'
      : !tours.length ? 'No tours here right now. They return on the next half hour.' : null
  return (
    <section className="pax-board">
      <h3><Tip about="tours" tip={<>{TOUR_TIP} For your {ship?.name}, with up to {seatsFor(room ?? 0, rank)} seats as {RANKS[rank].name}.</>}>{here ? `Round trips from ${here.place.name.replace(/^R&R /, '')}` : 'Scenic tours'}</Tip></h3>
      {note ? <p>{note}</p> : (
        <>
        <ul>
          {tours.map(({ hidden, kind: _, ...o }) => (
            <li key={o.id}>
              <div>
                <strong>{o.tour.name}</strong>
                {o.gates && <span><Gates n={o.gates} /> {[...new Set(o.tour.sights.map((s) => s.system!))].filter((s) => s !== o.from.system).map(systemName).join(' and ')}</span>}
                <span className="pax-stops">{o.tour.sights.filter((s) => !hidden.includes(s.id)).map((s) => <Tip key={s.id} about={s.name} tip={s.about}>{s.name}</Tip>)}{hidden.length > 0 && <i>{hidden.length} undiscovered place{hidden.length === 1 ? '' : 's'}</i>}</span>
                <span>{people(o.passengers)} · at least {Math.round(o.etaS! / 60)} min · up to {mostPoints(o)} points</span>
              </div>
              <button type="button" className="ovl-chip" aria-label={`Accept the tour ${o.tour.name}`} onClick={() => accept(o)}>Accept</button>
            </li>
          ))}
        </ul>
        <GateNote ship={ship} rank={rank} what="Tours" />
        </>
      )}
    </section>
  )
}

const WHY = { route: 'On your route', contract: 'On your contract' }

/** Marks what leads through jump gates. */
const Gates = ({ n }: { n: number }) => <em>{n === 1 ? 'Through a jump gate' : `Through ${n} jump gates`}</em>
/** Why there is nothing through the jump gates, if so. */
function GateNote({ ship, rank, what }: { ship: { key: string; name: string } | null; rank: number; what: string }) {
  const text = rank < GATE_RANK ? `${what} through jump gates open at ${RANKS[GATE_RANK].name}, from ${RANKS[GATE_RANK].from.toLocaleString('en-US')} points.`
    : ship && !canJump(driveOf(ship.key, ship.name)) ? `Your ${ship.name} can't fly through jump gates.` : null
  return text && <p>{text}</p>
}

function Board({ here, ship, room, rank, offers }: ReturnType<typeof useBoard>) {
  const live = useTelemetry((s) => Boolean(s.frame))
  const note = !live && !here ? 'Connect game telemetry to see the flights where you are.'
    : !here ? 'Land at a station, city, rest stop or safe outpost to see its flights.'
      : !ship ? 'Take the pilot seat of your ship once, so passengers know what they will fly in.'
        : room === 0 ? `There is no room for passengers in your ${ship.name}. Fly something with seats for them.`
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
                  <strong>{o.to.name}{o.gates ? `, ${systemName(o.to.system)}` : ''}</strong>
                  {o.gates && <span><Gates n={o.gates} /></span>}
                  <span>{o.match && <em>{WHY[o.match]}</em>}{PORT_NAMES[o.kind]} · {formatDistance(o.metres)}</span>
                  <span>{people(o.passengers)}{o.party && ', a party group'} · boarding {clock(o.loadS)} · up to {mostPoints(o)} points</span>
                  <span>Expected flight time {clock(o.etaS!)}, arriving about {oclock(Date.now() + (o.loadS + o.etaS!) * 1000)}</span>
                </div>
                <button type="button" className="ovl-chip" aria-label={`Accept the flight to ${o.to.name}`} onClick={() => accept(o)}>Accept</button>
              </li>
            ))}
          </ul>
          <GateNote ship={ship} rank={rank} what="Flights" />
        </>
      )}
    </section>
  )
}

const FAILED = { cancelled: 'Cancelled', complaints: 'Failed: passenger complaints', expired: 'Failed: no life support', lost: 'Failed: ship lost' }
/** How many flights the history shows. */
const HISTORY = 20
function arrival({ flownS, etaS, tour }: Result) {
  if (flownS == null || !etaS) return null
  if (tour) return `took ${Math.round(flownS / 60)} min`
  const left = etaS - flownS
  return Math.abs(left) <= etaS * ON_TIME ? 'on time' : `${clock(Math.abs(left))} ${left > 0 ? 'early' : 'late'}`
}
function History() {
  const results = usePassengers((s) => s.results)
  if (!results.length) return <p className="pax-none">No flights yet. Each one is listed here once it is over.</p>
  const last = results.slice(-HISTORY).reverse()
  return (
    <ul className="pax-history">
      {last.map((r) => (
        <li key={r.at} className={r.failure ? 'failed' : ''}>
          <div>
            <strong>{r.tour ? `${r.tour}, from ${r.from}` : r.from ? `${r.from} to ${r.to}` : `To ${r.to}`}</strong>
            <span>{[new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), r.ship, people(r.passengers)].filter(Boolean).join(' · ')}</span>
            <span><b>{r.failure ? FAILED[r.failure] : 'Completed'}</b>{!r.failure && [`score ${r.score}`, r.accuracy != null && `fly-pasts ${Math.round(r.accuracy * 100)}%`, arrival(r)].filter(Boolean).map((x) => ` · ${x}`)}</span>
            {r.notes?.map((n) => <small key={n}>{n}</small>)}
          </div>
          <span>{r.points > 0 ? '+' : r.points < 0 ? '−' : ''}{Math.abs(r.points).toLocaleString('en-US')}<small>points</small></span>
        </li>
      ))}
    </ul>
  )
}

const TABS = [['flights', 'Flights'], ['tours', 'Tours'], ['history', 'History']] as const
/** What the window with the flights has in it, on the map and over the game. */
function Pages({ board }: { board: ReturnType<typeof useBoard> }) {
  const trip = usePassengers((s) => s.trip)
  const [picked, setPage] = useState<(typeof TABS)[number][0]>('flights')
  // Tours are for luxury, touring and exploration ships only.
  const tabs = TABS.filter(([key]) => key !== 'tours' || board.touring)
  const page = tabs.some(([key]) => key === picked) ? picked : 'flights'
  const id = useId()
  return (
    <>
      <Pilot />
      <div role="tablist" aria-label="Passenger flights" className="pax-tabs"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')]
          const other = all[(all.findIndex((b) => b.ariaSelected === 'true') + (e.key === 'ArrowLeft' ? -1 : 1) + all.length) % all.length]
          other?.click()
          other?.focus()
        }}>
        {tabs.map(([key, label]) => (
          <button key={key} type="button" role="tab" id={`${id}-${key}`} aria-selected={page === key} aria-controls={`${id}-page`} tabIndex={page === key ? 0 : -1} onClick={() => setPage(key)}>{label}</button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-page`} aria-labelledby={`${id}-${page}`}>
        {page === 'history' ? <History /> : trip ? <Flight trip={trip} /> : page === 'tours' ? <Tours {...board} /> : <Board {...board} />}
      </div>
    </>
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

/** Asks before the end of passenger mode costs the player a flight and points. */
export function PassengerLeave() {
  const leaving = usePassengers((s) => Boolean(s.leaving))
  const trip = usePassengers((s) => s.trip)
  const points = usePassengers((s) => s.points)
  const interactive = useNavStore((s) => s.interactive)
  const box = useRef<HTMLDialogElement>(null)
  const open = Boolean(leaving && trip && interactive)
  useEffect(() => { if (open && !box.current?.open) box.current?.showModal() }, [open])
  if (!open || !trip) return null
  return (
    <dialog ref={box} className="update-prompt pax-letter" aria-labelledby="pax-leave-title" onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); stay() }}>
      <h2 id="pax-leave-title">Cancel your passenger flight?</h2>
      <p>Turning off passenger mode cancels your {journey(trip.offer.to.name, trip.offer.tour?.name)} with {people(trip.offer.passengers)}. It counts as a failed flight.</p>
      <p>{costText(points, afterFailure(points, trip, trip.failure ?? 'cancelled'))}</p>
      <footer>
        <button type="button" className="ovl-chip" onClick={() => leaveNow()}>Turn off and fail the flight</button>
        <button type="button" className="ovl-chip active" autoFocus onClick={stay}>Keep flying</button>
      </footer>
    </dialog>
  )
}

/** Asks what happens to the passengers when the player takes another ship. Over the game the list asks it. */
export function PassengerTransfer() {
  const other = usePassengers((s) => s.other)
  const trip = usePassengers((s) => s.trip)
  const asking = usePassengers((s) => s.asking)
  const interactive = useNavStore((s) => s.interactive)
  const box = useRef<HTMLDialogElement>(null)
  const open = Boolean(asking && other?.can === 'yes' && trip && interactive)
  useEffect(() => { if (open && !box.current?.open) box.current?.showModal() }, [open])
  if (!open || !trip || !other) return null
  return (
    <dialog ref={box} className="update-prompt pax-letter" aria-labelledby="pax-move-title" onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); dontTransfer() }}>
      <h2 id="pax-move-title">Transfer your passengers?</h2>
      <p>{transferText(trip, other.name)}</p>
      <p>If you leave them there, they wait until you are back in your {trip.shipName}.</p>
      <footer>
        <button type="button" className="ovl-chip" onClick={move}>Transfer them</button>
        <button type="button" className="ovl-chip active" autoFocus onClick={dontTransfer}>Leave them there</button>
      </footer>
    </dialog>
  )
}

/** Says what the green glow is, in the view that shows it. */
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
