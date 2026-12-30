import { create } from 'zustand'
import type { Frame } from '../../electron/services/telemetry'
import { getBody } from '@/data/stanton'
import { isAt, portHere, SLOT_MS, type Port } from '@/nav/passengerFlights'
import { RANKS, afterFailure, complaintsOf, counts, earned, letterText, moodOf, momentOf, newTrip, rankAt, shipKey, step, type Happening, type Letter, type Offer, type Result, type Trip } from '@/nav/passengers'
import { playCabin, playSign } from '@/nav/signSound'
import { say } from './dangerStore'
import { useNavStore, type PlayerFix } from './navStore'
import { useOverlayStore } from './overlayStore'

/**
 * The pilot's passenger career. On this computer only: scores, ranks and flights come from telemetry, whose terms keep
 * them with the player, and nothing here is ever sent or put in a file to share.
 */
const KEY = 'sc-nav-passengers-v1'
const SAVE_MS = 5000
const PUBLISH_MS = 250
/** Enough for the rating and a short list. */
const KEPT = 50

type Saved = {
  points: number; results: Result[]; flown: number; carried: number
  trip: Trip | null; sign: boolean; letter: Letter | null
  /** Flights already taken, so they leave the board. */
  taken: string[]
  /** The ship last flown, which is the one the passengers board. */
  ship: { key: string; name: string } | null
}
type State = Saved & {
  /** The port the player is at, down on the ground or on foot. */
  here: Port | null
  /** A warning that waits to be read. */
  warning: string | null
  /** The list of flights is open over the map. */
  open: boolean
  /** The list of flights is open over the game, in a window of its own. */
  gameList: boolean
  /** Switches passenger mode off, and waits for the player to agree to lose the flight. */
  leaving: (() => void) | null
  /** What the flight card shows of the passengers, or null while it has nothing to show. */
  inCard: { /** Flights leaving here. */ count: number; hotkey: string } | null
}
const EMPTY: Saved = { points: 0, results: [], flown: 0, carried: 0, trip: null, sign: false, letter: null, taken: [], ship: null }

const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0
function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    if (v && isNumber(v.points) && Array.isArray(v.results)) {
      const trip = v.trip && isNumber(v.trip.score) && v.trip.offer?.to?.id ? v.trip : null
      return { ...EMPTY, ...v, trip, results: v.results.filter((r) => r && isNumber(r.score)).slice(-KEPT), taken: Array.isArray(v.taken) ? v.taken : [] }
    }
  } catch { /* Start a new career. */ }
  return EMPTY
}

export const usePassengers = create<State>(() => ({ ...load(), here: null, warning: null, open: false, gameList: false, leaving: null, inCard: null }))
const { getState: get, setState: set } = usePassengers

let savedAt = 0
export function savePassengers(now = Date.now()) {
  savedAt = now
  const { points, results, flown, carried, trip, sign, letter, taken, ship } = get()
  try { localStorage.setItem(KEY, JSON.stringify({ points, results, flown, carried, trip, sign, letter, taken, ship } satisfies Saved)) } catch { /* Kept until the app closes. */ }
}

export const rankName = (points: number) => RANKS[rankAt(points)].name
/** People come aboard while the ship waits, so the pilot can take a flight before getting in. */
export function accept(offer: Offer, now = Date.now()) {
  const { ship, trip } = get()
  if (trip || !ship) return
  // Flights older than the board are gone anyway.
  const taken = [...get().taken, offer.id].slice(-60)
  looked = 0
  live = newTrip({ ...offer }, ship.key, ship.name, now)
  set({ trip: { ...live }, taken })
  const nav = useNavStore.getState()
  const place = getBody(offer.to.id)
  if (place && !nav.destination && !nav.waypoints.length) nav.setDestinationFromPlace(place)
  savePassengers(now)
}

/** Calls the flight off: free before take-off, a failure after it. A flight that has already failed has to be landed. */
export function giveUp(now = Date.now()) {
  if (live && !live.failure) callOff(now)
}
function callOff(now: number) {
  if (!live) return
  if (counts(live)) {
    live.failure ??= 'cancelled'
    finish(live, now)
  } else {
    live = null
    set({ trip: null, leaving: null })
  }
  savePassengers(now)
}

export function setSign(sign: boolean) {
  if (get().sign === sign) return
  set({ sign })
  if (useOverlayStore.getState().passengerSound) playSign()
  savePassengers()
}
/** The seatbelt hotkey. It only changes the sign in this app, never anything in the game. */
export function toggleSign() {
  if (!useOverlayStore.getState().passengers) return say('Passenger flights are switched off in Settings', false)
  setSign(!get().sign)
  if (!get().trip) say(`Seatbelt sign ${get().sign ? 'on' : 'off'}`, true)
}
/** The button and the hotkey for the list of flights, on the map or over the game. */
export function toggleList() {
  if (!useOverlayStore.getState().passengers) return say('Passenger flights are switched off in Settings', false)
  if (useNavStore.getState().interactive) set({ open: !get().open })
  else set({ gameList: !get().gameList })
}
export const closeGameList = () => { if (get().gameList) set({ gameList: false }) }
export const readLetter = () => { set({ letter: null }); savePassengers() }
export const readWarning = () => set({ warning: null })

/** Changed in place on every frame. The store gets copies, a few times a second. */
let live = get().trip && { ...get().trip! }
let last: Frame | undefined
let published = 0, looked = 0
let atOrigin = false, atDestination = false

/** Large words over the game. On the map, a warning box has the same news. */
function announce(title: string, where: string, detail = '') {
  if (!useNavStore.getState().interactive) window.scNav?.showTitle?.({ kicker: 'PASSENGERS', title, where, detail, exit: 'fade' })
}

function finish(t: Trip, now: number) {
  const { points: before, results, flown, carried } = get()
  const failure = t.failure
  const points = failure ? afterFailure(before, t, failure) : before + earned(t)
  const result: Result = { at: now, score: failure ? 0 : Math.round(t.score), points: points - before, passengers: t.offer.passengers, to: t.offer.to.name, failure }
  live = null
  // The question whether to lose this flight has answered itself.
  set({ leaving: null })
  const letter: Letter | null = failure ? { failure, at: now, to: t.offer.to.name, passengers: t.offer.passengers, before, after: points, complaints: failure === 'lost' || failure === 'cancelled' ? [] : complaintsOf(t) } : get().letter
  set({ trip: null, points, letter, results: [...results, result].slice(-KEPT), flown: flown + 1, carried: carried + (failure ? 0 : t.offer.passengers), warning: failure ? null : get().warning })
  if (failure) {
    const { subject, body } = letterText(letter!)
    if (!useNavStore.getState().interactive) window.scNav?.showTitle?.({ kicker: 'LETTER FROM CORPORATE', title: subject, where: '', detail: '', exit: 'fade', body: [...body.slice(0, 1), ...letter!.complaints, ...body.slice(1)] })
    return
  }
  const promoted = rankAt(points) > rankAt(before)
  say(`${t.offer.passengers} delivered · flight score ${Math.round(t.score)} · +${points - before} rank points`, true, 12_000)
  if (promoted) announce(rankName(points), 'You have been promoted', `Up to ${RANKS[rankAt(points)].most} passengers a flight`)
}

/** Runs what switches passenger mode off. After take-off that costs the flight, so the player is asked first. */
export function leave(off: () => void) {
  const on = useOverlayStore.getState().passengers
  if (live && on && counts(live)) return set({ leaving: off })
  if (on) callOff(Date.now())
  off()
}
export const stay = () => set({ leaving: null })
/** The player agreed: the flight fails, and the mode goes off. */
export function leaveNow(now = Date.now()) {
  const off = get().leaving
  if (!off) return
  callOff(now)
  set({ leaving: null })
  off()
}

function tell(h: Happening, t: Trip) {
  switch (h.kind) {
    case 'boarded':
      if (useOverlayStore.getState().passengerSound) playCabin()
      return say(`${t.offer.passengers} passengers aboard · seatbelt sign on before take-off`, true, 12_000)
    case 'arrived': {
      const s = Math.abs(Math.round(t.offer.etaS! - t.flownS!)), time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
      return say(h.change > 0 ? `${time} ahead of schedule · +${h.change}` : h.change < 0 ? `${time} behind schedule · −${-h.change}` : 'Arrived on time', h.change >= 0)
    }
    case 'fault': return say(h.what === 'turn' ? `Over 4 g without the seatbelt sign · −${h.cost}` : `No seatbelt sign on ${h.what === 'takeoff' ? 'take-off' : 'landing'} · −${h.cost}`)
    case 'airOff':
      set({ warning: 'Life support is off. Your passengers are uncomfortable and will not survive five minutes of this.' })
      return announce('Life support off', 'Your passengers can feel it', 'They will not survive five minutes of this')
    case 'airOn':
      set({ warning: null })
      return say('Life support is back on', true)
    case 'expired':
      set({ warning: 'All passengers have died without life support. The flight has failed. Land to hear from corporate.' })
      return announce('Passengers lost', 'Everyone on board has died without life support', 'The flight has failed. Land to hear from corporate')
    case 'complaints':
      set({ warning: 'Your passengers have had enough. The flight has failed. Land to hear from corporate.' })
      return announce('Flight failed', 'Your passengers have had enough', 'Land to hear from corporate')
  }
}

/** Every new frame. `system` is null while the map shows somewhere else than where the player is. */
export function passengerFrame(f: Frame, system: string | null, player: PlayerFix | null) {
  if (!useOverlayStore.getState().passengers) {
    last = undefined
    if (get().here) set({ here: null })
    return
  }
  const flying = f.vehicle != null && f.vehicle < 2
  const key = shipKey(f)
  if (flying && key && get().ship?.key !== key) set({ ship: { key, name: f.ship || key } })
  const known = player && player.source !== 'log' && !['LAST KNOWN', 'QUANTUM', 'APPROXIMATE'].includes(player.label ?? '')
  const where = { system: system ?? '', pos: system && known ? [player.x, player.y, player.z] as [number, number, number] : null, at: f.at }

  if (f.at - looked >= 1000 || f.at < looked) {
    looked = f.at
    // Nobody boards a ship that is flying past.
    const settled = f.actor && f.qt?.state !== 4 && (!flying || !!f.flight?.landed)
    const here = system && settled ? portHere(f, where) : null
    if (here?.place.id !== get().here?.place.id) set({ here })
    atOrigin = !!live && isAt(live.offer.from, f, where)
    atDestination = !!live && isAt(live.offer.to, f, where)
  }
  if (live) {
    const happened = step(live, momentOf(f, last, live.ship, { sign: get().sign, atOrigin, atDestination }))
    const t = live
    for (const h of happened) h.kind === 'over' ? finish(t, f.at) : tell(h, t)
    if (live && (happened.length || Math.abs(f.at - published) >= PUBLISH_MS) && shown(live) !== shown(get().trip!)) {
      published = f.at
      set({ trip: { ...live } })
    }
    if (happened.length || f.at - savedAt >= SAVE_MS) savePassengers(f.at)
  }
  last = f
}
/** What of a flight can be seen, so nothing is drawn again without a reason. */
const shown = (t: Trip) => [t.stage, Math.floor(t.doneS), Math.ceil(t.score), moodOf(t), Math.floor(t.airOffS), Math.floor(t.flownS ?? 0), t.parked, t.failure].join()

/** Boards change every half hour. */
export const nextBoardMs = (now: number) => SLOT_MS - (now % SLOT_MS)
