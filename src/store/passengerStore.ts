import { create } from 'zustand'
import type { Frame } from '../../electron/services/telemetry'
import { distanceMeters, getBody, getQtMarkers } from '@/data/stanton'
import { Attendant } from '@/nav/attendant'
import { hush, isWaiting, sightLine, speak } from '@/nav/attendantVoice'
import { currentGlobalPosition } from '@/nav/frames'
import { extrapolate, trackPointFor, type TrackPoint } from '@/nav/liveNav'
import { currentSystem, currentWorld, type SpaceWay } from '@/nav/telemetry'
import { wayHeading } from '@/nav/spaceNav'
import { getPorts, gateFor, gateTo, isAt, isBeside, limitOf, loadCabins, portHere, roomOf, SLOT_MS, spotHere, stretchIn, type Cabin, type Port } from '@/nav/passengerFlights'
import { approaching, bearingsOf, etaFor, findable, passText, refreshed, sightsAhead, sightsAt, wayTo, worldsAround } from '@/nav/tours'
import { goalOf, PARTY_FROM, RANKS, afterFailure, chainOf, complaintsOf, counts, earned, forgive, letterText, moodOf, momentOf, newTrip, nextSight, rankAt, resultOf, shipKey, skipSight, step, stopsLeft, transfer, type Happening, type Letter, type Offer, type Result, type Trip } from '@/nav/passengers'
import type { Drive } from '@/nav/routePlan'
import { playCabin, playSign } from '@/nav/signSound'
import { WormholeWatch } from '@/nav/wormhole'
import { systemName } from '@/data/systems'
import { say } from './dangerStore'
import { atEnd, holdWaypoints, useNavStore, type PlayerFix } from './navStore'
import { toggleWindow } from '@/store/mapWindows'
import { useOverlayStore } from './overlayStore'
import { useSystemStore } from './systemStore'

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
  /** What the icon beside the map says of the flight under way, or of the flights leaving here. */
  note: { text: string; ready: boolean } | null
  /** The list of flights is open over the game, in a window of its own. */
  gameList: boolean
  /** Switches passenger mode off, and waits for the player to agree to lose the flight. */
  leaving: (() => void) | null
  /** Another ship the player has taken the seat of during a flight, and whether everyone can move to it. */
  other: { key: string; name: string; /** Seats, or null while unknown. */ room: number | null; can: 'yes' | 'full' | 'apart' } | null
  /** The question whether to move them waits for an answer. */
  asking: boolean
  /** What the flight card shows of the passengers, or null while it has nothing to show. */
  inCard: { /** Flights leaving here. */ count: number; hotkey: string } | null
}
const EMPTY: Saved = { points: 0, results: [], flown: 0, carried: 0, trip: null, sign: false, letter: null, taken: [], ship: null }

const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0
function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    if (v && isNumber(v.points) && Array.isArray(v.results)) {
      const trip = v.trip && isNumber(v.trip.score) && v.trip.offer?.to?.id ? { ...v.trip, offer: refreshed(v.trip.offer) } : null
      return { ...EMPTY, ...v, trip, ...forgive(v.points, v.results.filter((r) => r && isNumber(r.score)).slice(-KEPT)), taken: Array.isArray(v.taken) ? v.taken : [] }
    }
  } catch { /* Start a new career. */ }
  return EMPTY
}

export const usePassengers = create<State>(() => ({ ...load(), here: null, warning: null, note: null, gameList: false, leaving: null, other: null, asking: false, inCard: null }))
const { getState: get, setState: set } = usePassengers

const attendant = new Attendant()
/** Quantum travel ends within this distance of the surface or station it goes to. */
const MARKER_M = 1e7
/** Switching the voice off also ends the line being said. */
useOverlayStore.subscribe((s) => { if (!s.passengerVoice || !s.passengers) hush() })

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
  live = { ...newTrip({ ...offer }, ship.key, ship.name, now), spot: { port: offer.from } }
  lookForGate(offer.from.system)
  set({ trip: { ...live }, taken })
  routeFlight()
  savePassengers(now)
}
/** Puts what is left of the flight on the map as the route that leads: the sights of a tour still to see, then the port. In another system than the next stop, the way ends at the gate. */
export function routeFlight() {
  if (!live) return
  const { offer } = live
  const places = stretchIn(live, useSystemStore.getState().systemId).flatMap((s) => {
    // Under the name the list of flights gives it.
    const place = getBody(s.id)
    return place ? { ...place, name: s.name } : []
  })
  useNavStore.getState().leadFlight(places, offer.from.id)
}
/** All the flight may have put on the map that is loaded, with the gates to the systems it goes to. */
function placesOf({ offer }: Trip) {
  const stops = stopsLeft({ offer }), gates = [...new Set(stops.map((s) => s.system))].flatMap((s) => gateTo(s)?.id ?? [])
  return [...stops.map((s) => s.id), ...gates]
}
/** A detour of the player's own goes first. Once it is done, the way leads on to the flight's next stop. */
function keepLeading(here: string | undefined) {
  const nav = useNavStore.getState()
  if (!live || nav.lead === 'flight' || nav.flightOff) return
  const { destination, waypoints } = nav
  const done = !waypoints.length && (!destination || destination.id === here || atEnd(nav))
  // Without this the detour would be put aside as unfinished.
  if (done && destination && nav.lead === 'own') nav.clearRoute()
  // One set in the game goes first too, unless it is where the flight goes anyway.
  if (done || (nav.lead === 'game' && !waypoints.length && [goalOf(live).id, live.gate?.id].includes(destination?.id))) routeFlight()
}
export function skipNext() {
  const sight = live && skipSight(live)
  if (!live || !sight) return
  dropWaypoint(sight.id)
  // Without that sight the way may lead through another gate, or through none.
  lookForGate(useSystemStore.getState().systemId)
  const nav = useNavStore.getState()
  if (nav.lead === 'flight' && nav.destination?.id !== stretchIn(live, useSystemStore.getState().systemId).at(-1)?.id) routeFlight()
  set({ trip: { ...live } })
  savePassengers()
}
/** A sight that is done is no longer on the way. */
function dropWaypoint(id: string) {
  const nav = useNavStore.getState()
  if (nav.waypoints.some((w) => w.id === id)) nav.removeWaypoint(id)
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
    useNavStore.getState().endFlight(placesOf(live))
    live = null
    hush()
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
  if (useNavStore.getState().interactive) toggleWindow('passengers')
  else set({ gameList: !get().gameList })
}
export const closeGameList = () => { if (get().gameList) set({ gameList: false }) }
export const readLetter = () => { set({ letter: null }); savePassengers() }
export const readWarning = () => set({ warning: null })

/** Inside a jump tunnel the game's readings hang on one value. */
const tunnel = new WormholeWatch()
/** Which gate the flight goes through next, if any. */
function lookForGate(system: string) {
  if (live) live.gate = gateFor(live, system)
}

/** Changed in place on every frame. The store gets copies, a few times a second. */
let live = get().trip && { ...get().trip! }
let last: Frame | undefined
let published = 0, looked = 0
let atOrigin = false, atDestination = false
let toSights: ReturnType<typeof approaching> | undefined
let near: number[] = [], ahead: number[] = [], bearings: (number | null)[] = []
/** The last position known while tracking goes on or not, and how many metres off it may be by now. */
let spot: { point: TrackPoint; system: string; m: number } | null = null
/**
 * Tracking gives up within moments when the ship flies decoupled or away from a world, even right after /showlocation.
 * How far the ship has flown since is still known, and next to a sight hundreds of kilometres away that is little.
 */
function keepSpot(f: Frame, system: string | null, player: PlayerFix | null, pos: [number, number, number] | null, driftM: number | undefined) {
  if (!system || !f.actor || f.reset || f.qt?.state === 4 || (spot && spot.system !== system)) spot = null
  if (!system || !f.actor || f.reset || f.qt?.state === 4) return
  const measured = player && (player.source === 'clipboard' || player.source === 'manual') ? player : null
  if (pos && driftM != null) spot = { point: trackPointFor(pos, player!.at), system, m: driftM }
  else if (measured && f.at - measured.at < 10_000 && measured.at > (spot?.point.at ?? 0)) spot = { point: trackPointFor([measured.x, measured.y, measured.z], measured.at), system, m: 0 }
  // On foot there is no speed to read.
  else if (spot && last) spot.m += ((f.at - last.at) / 1000) * Math.max(0, f.flight?.speed ?? 5)
}

/** Since when the way to the next sight has been a guess, and when the player was last told. */
let unsureAt = 0, askedAt = 0
let cabins: Cabin[] | null = null
let limitG: number | undefined
/** Seconds in the seat of the same ship, or out of any, before it counts. A gap in the telemetry is neither. */
const SETTLE_S = 2
let seat = '', seatName = '', held = '', seatS = 0
/** The ship the player has been asked about, so they are asked once. */
let asked = ''

/** Notices when the player takes another ship in the middle of a flight, and asks what is to happen to the passengers. */
function lookAtSeat(f: Frame, where: Parameters<typeof isAt>[2]) {
  const { other: was } = get()
  const other = live && seat && seat !== live.ship && !live.failure && live.stage !== 'unloading' ? { key: seat, name: seatName } : null
  if (!live || !other) {
    if (live && seat === live.ship) asked = ''
    if (was) {
      if (get().asking) asked = ''
      set({ other: null, asking: false })
    }
    return
  }
  // The first ship stands wherever it was left. A docked one is never landed.
  if (!live.left) {
    live.left = true
    if ((live.lastSpeed ?? 0) < 1) live.parked = true
  }
  const still = f.flight?.landed || (f.flight?.speed ?? Infinity) < 1
  const spot = live.spot === undefined && !live.departed && live.stage !== 'flying' ? { port: live.offer.from } : live.spot
  const room = cabins && roomOf(cabins, other)
  const can = !still || !live.parked || !spot || !isBeside(spot, f, where) ? 'apart' : room != null && room >= live.offer.passengers ? 'yes' : room == null ? 'apart' : 'full'
  const next = { ...other, room, can } as const
  if (JSON.stringify(was) !== JSON.stringify(next)) set({ other: next })
  if (can === 'apart' || asked === seat) return
  asked = seat
  if (can === 'full') return say(`Your ${other.name} has room for ${room}. Your ${live.offer.passengers} passengers stay in your ${live.shipName}`, false, 12_000)
  set({ asking: true })
  const hotkey = get().inCard?.hotkey
  announce('Transfer passengers?', `From your ${live.shipName} to your ${other.name}`, `${hotkey ? `${hotkey} opens` : 'Open'} the passenger flights to answer`)
}
/** The passengers stay where they are. The player can still move them from the flight's page. */
export const dontTransfer = () => set({ asking: false })
export function transferNow(drive?: Drive) {
  const { other } = get()
  if (!live || other?.can !== 'yes' || !last || shipKey(last) !== other.key) return
  transfer(live, other.key, other.name, drive && etaFor(live.offer, getPorts().find((p) => p.place.id === live!.offer.from.id), drive, last.at))
  set({ trip: { ...live }, other: null, asking: false })
  savePassengers(last.at)
}

/** Ours to choose. A short gap in the position is normal, and nobody wants to be told twice in a row. */
const UNSURE_MS = 4000
const ASK_MS = 120_000
/** Close to a sight an old position leads the player astray, so they are told to take a new one. Only they can: nothing here sends it. */
function lookAtWay(t: Trip, f: Frame) {
  const i = nextSight(t), sight = t.offer.tour?.sights[i]
  // A whole world is hard to miss.
  const there = sight && getBody(sight.id)?.containerId && t.stage === 'flying' && !t.failure && !t.left && f.qt?.state !== 4 && currentWorld(f)?.id === getBody(sight.id)?.containerId
  if (!there || findable(t.way ?? null)) return void (unsureAt = 0)
  unsureAt ||= f.at
  if (f.at - unsureAt < UNSURE_MS || Math.abs(f.at - askedAt) < ASK_MS) return
  askedAt = f.at
  const ask = (how: string) => say(`${how} to find ${sight.name} · your position is ${t.way ? 'only a rough guess' : 'unknown'}`, false, 12_000)
  const settings = window.scNav?.getSettings?.()
  if (settings) void settings.then((s) => ask(`Press ${s.hotkeys.showLocation.replace('CommandOrControl', 'Ctrl')}`), () => ask('Use /showlocation'))
  else ask('Use /showlocation')
}

/** Large words over the game. On the map, a warning box has the same news. */
function announce(title: string, where: string, detail = '', skull = false) {
  if (!useNavStore.getState().interactive) window.scNav?.showTitle?.({ kicker: 'PASSENGERS', title, where, detail, exit: 'fade', ...(skull && { skull }) })
}

function finish(t: Trip, now: number) {
  const { points: before, results, flown, carried } = get()
  const failure = t.failure
  const points = failure ? afterFailure(before, t, failure) : before + earned(t)
  const result = resultOf(t, now, points - before)
  useNavStore.getState().endFlight(placesOf(t))
  live = null
  const last = attendant.over(t, !!failure)
  if (failure) hush()
  else if (useOverlayStore.getState().passengerVoice) speak(last, t.offer.id)
  // The question whether to lose this flight has answered itself.
  set({ leaving: null })
  const letter: Letter | null = failure ? { failure, ...(result.free && { free: true }), at: now, to: t.offer.to.name, tour: t.offer.tour?.name, passengers: t.offer.passengers, before, after: points, complaints: failure === 'lost' || failure === 'cancelled' ? [] : complaintsOf(t) } : get().letter
  set({ trip: null, points, letter, results: [...results, result].slice(-KEPT), flown: flown + 1, carried: carried + (failure ? 0 : t.offer.passengers), warning: failure ? null : get().warning })
  if (failure) {
    const { subject, body } = letterText(letter!)
    if (!useNavStore.getState().interactive) window.scNav?.showTitle?.({ kicker: 'LETTER FROM CORPORATE', title: subject, where: '', detail: '', exit: 'fade', ...((failure === 'lost' || failure === 'expired') && { skull: true }), body: [...body.slice(0, 1), ...letter!.complaints, ...body.slice(1)] })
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
      if (t.offer.tour) return say(`Back at ${t.offer.to.name} · the tour is over`, true)
      const s = Math.abs(Math.round(t.offer.etaS! - t.flownS!)), time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
      return say(h.change > 0 ? `${time} ahead of schedule · +${h.change}` : h.change < 0 ? `${time} behind schedule · −${-h.change}` : 'Arrived on time', h.change >= 0)
    }
    case 'ahead': {
      const { name, pass } = t.offer.tour!.sights[h.sight]
      return say([`${name} ahead`, passText(pass), pass?.side && bearings[h.sight] == null && 'check your location first, or the side will not count'].filter(Boolean).join(' · '), true, 12_000)
    }
    case 'descend': {
      const { name, pass } = t.offer.tour!.sights[h.sight]
      return say(`Come down to ${pass!.height} m above ground for ${name}`, true, 12_000)
    }
    case 'look': {
      const { name, pass } = t.offer.tour!.sights[h.sight]
      return say([name, passText(pass), 'stay close so everyone can look'].filter(Boolean).join(' · '), true, 8000)
    }
    case 'off': {
      const { side } = t.offer.tour!.sights[h.sight].pass!
      return say({ high: 'Too high for a good view', low: 'Too low for a good view', fast: 'Too fast for a good view', slow: 'Too slow for this sight', side: `Your passengers want it on the ${side} side` }[h.what], false)
    }
    case 'seen': {
      const { sights } = t.offer.tour!, next = sights[nextSight(t)]
      dropWaypoint(sights[h.sight].id)
      const flown = h.accuracy == null ? '' : ` · ${Math.round(h.accuracy * 100)}%${h.change ? ` · ${h.change > 0 ? '+' : '−'}${Math.abs(h.change)}` : ''}`
      return say(`${sights[h.sight].name} seen${flown} · ${next ? `next ${next.name}` : `back to ${t.offer.to.name}`}`, h.change >= 0, 10_000)
    }
    case 'fault': return say(h.what === 'turn' ? `Over ${h.g} g without the seatbelt sign · −${h.cost}` : `No seatbelt sign on ${h.what === 'takeoff' ? 'take-off' : 'landing'} · −${h.cost}`)
    case 'airOff':
      set({ warning: 'Life support is off. Your passengers are uncomfortable and will not survive five minutes of this.' })
      return announce('Life support off', 'Your passengers can feel it', 'They will not survive five minutes of this')
    case 'airOn':
      set({ warning: null })
      return say('Life support is back on', true)
    case 'expired':
      set({ warning: 'All passengers have died without life support. The flight has failed. Land to hear from corporate.' })
      return announce('Passengers lost', 'Everyone on board has died without life support', 'The flight has failed. Land to hear from corporate', true)
    case 'lost': return announce('Passengers lost', `${t.offer.passengers === 1 ? 'Your passenger' : `All ${t.offer.passengers} passengers`} died with the ship`, 'The flight has failed', true)
    case 'complaints':
      set({ warning: 'Your passengers have had enough. The flight has failed. Land to hear from corporate.' })
      return announce('Flight failed', 'Your passengers have had enough', 'Land to hear from corporate')
  }
}

/** Every new frame. `system` is null while the map shows somewhere else than where the player is. `driftM` is how far the position may be off, and `way` the direction flown where the game gives no heading. */
export function passengerFrame(f: Frame, system: string | null, player: PlayerFix | null, driftM?: number, way?: SpaceWay) {
  if (!useOverlayStore.getState().passengers) {
    last = undefined
    spot = null
    if (get().here) set({ here: null })
    holdWaypoints([])
    return
  }
  const flying = f.vehicle != null && f.vehicle < 2
  const key = shipKey(f)
  if (flying && key && get().ship?.key !== key) set({ ship: { key, name: f.ship || key } })
  const known = player && player.source !== 'log' && !['LAST KNOWN', 'QUANTUM', 'APPROXIMATE'].includes(player.label ?? '')
  const where = { system: system ?? '', pos: system && known ? [player.x, player.y, player.z] as [number, number, number] : null, at: f.at }

  keepSpot(f, system, player, where.pos, driftM)
  const under = flying ? key : ''
  const gap = last ? (f.at - last.at) / 1000 : 0
  if (under !== held) [held, seatS] = [under, 0]
  else if (gap > 0 && gap <= 1.5 && (seatS += gap) >= SETTLE_S) [seat, seatName] = [under, f.ship || under]

  if (f.at - looked >= 1000 || f.at < looked) {
    looked = f.at
    // Nobody boards a ship that is flying past.
    const settled = f.actor && f.qt?.state !== 4 && (!flying || !!f.flight?.landed)
    const here = system && settled ? portHere(f, where) : null
    if (here?.place.id !== get().here?.place.id) set({ here })
    if (live && flying && key === live.ship) live.spot = f.flight?.landed || (f.flight?.speed ?? Infinity) < 1 ? spotHere(f, where) : null
    atOrigin = !!live && (live.board ? isBeside(live.board, f, where) : isAt(live.offer.from, f, where))
    atDestination = !!live && isAt(live.offer.to, f, where)
    const touring = live?.offer.tour && f.qt?.state !== 4 ? live.offer : null
    const seen = { ...where, pos: where.pos ?? (spot && extrapolate(spot.point, null, f.at)) }, offM = where.pos && driftM != null ? driftM : spot?.m
    // Looking at a sight takes a position that is about as good as the eye.
    const close = where.pos || (offM ?? Infinity) <= 1000 ? seen : where
    near = touring ? [...sightsAt(touring, close, (i) => !!live!.sights?.[i]?.s, f.flight), ...worldsAround(touring, currentWorld(f)?.id, f.flight?.density, f.flight?.radar)] : []
    ahead = touring ? sightsAhead(touring, close) : []
    toSights = touring ? approaching(touring, close, toSights) : undefined
    // Away from a world the game sends a heading of zero.
    const heading = f.flight?.altitude != null ? f.flight.heading : undefined
    bearings = touring ? bearingsOf(touring, seen, heading, offM) : []
    holdWaypoints(live?.offer.tour?.sights.flatMap((s, i) => (live!.sights?.[i]?.done ? [] : s.id)) ?? [])
    if (live?.offer.tour) {
      live.way = touring && nextSight(live) >= 0 ? wayTo(touring, nextSight(live), seen, heading ?? (seen.pos && currentWorld(f) ? wayHeading(seen.pos, currentWorld(f)!, way, f.at) ?? undefined : undefined), offM) : null
      lookAtWay(live, f)
    }
    if (live && system) {
      const was = live.gate
      lookForGate(system)
      if (was && was.system !== system) say(live.gate ? `Welcome to ${systemName(system)} · next the ${live.gate.name}` : `Welcome to ${systemName(system)} · next ${goalOf(live).name}`, true, 10_000)
      keepLeading(here?.place.id)
    }
    if (live && !cabins) void loadCabins().then((c) => { cabins = c }, () => {})
    limitG = live ? limitOf(cabins, { key: live.ship, name: live.shipName }) : undefined
    lookAtSeat(f, where)
  }
  const inTunnel = Boolean(tunnel.update(f))
  if (live) {
    const voice = useOverlayStore.getState().passengerVoice
    // Nobody waits for a voice that was switched off.
    if (!voice) for (const s of live.sights ?? []) delete s.needS
    const happened = step(live, momentOf(f, last, live.ship, { sign: get().sign, atOrigin, atDestination, doorsShut: isWaiting('disembark'), limitG, tunnel: inTunnel, near, ahead, coming: toSights?.coming, bearings, telling: voice ? sightLine() : null }))
    const t = live
    const place = where.pos && where.system === t.offer.to.system ? getBody(t.offer.to.id) : undefined
    const lines = attendant.frame(t, {
      at: f.at, piloting: flying && key === t.ship, sign: get().sign, travelling: f.qt?.state === 4, left: f.qt?.remaining, eta: f.qt?.eta,
      speed: f.flight?.speed, system: currentSystem(f), toGo: place && where.pos && nextSight(t) < 0 ? distanceMeters(where.pos, currentGlobalPosition(place, f.at)) : null,
      atMarker: () => where.pos && getQtMarkers().some((p) => distanceMeters(where.pos!, currentGlobalPosition(p, f.at)) < MARKER_M + (p.radiusKm ?? 0) * 1000),
      party: t.offer.party && chainOf(get().results, t.startedAt) >= PARTY_FROM,
    }, happened)
    if (happened.some((h) => h.kind === 'lost' || h.kind === 'expired' || h.kind === 'complaints')) hush()
    if (useOverlayStore.getState().passengerVoice) speak(lines, t.offer.id, !useOverlayStore.getState().passengerSound ? undefined : happened.some((h) => h.kind === 'boarded') ? 4600 : lines.some((c) => c.moment.startsWith('seatbelt')) ? 3000 : undefined)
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
const shown = (t: Trip) => [t.stage, t.doorsShut, Math.floor(t.doneS), Math.ceil(t.score), moodOf(t), Math.floor(t.airOffS), Math.floor(t.flownS ?? 0), t.parked, t.failure, t.sights?.map((s) => s.done ?? Math.floor(s.s)).join('/'), t.gate?.id, t.gate?.system, t.way && [Math.round(t.way.m / 100), t.way.turn && Math.round(t.way.turn), Math.round(t.way.driftM / 100)].join('/')].join()

/** Boards change every half hour. */
export const nextBoardMs = (now: number) => SLOT_MS - (now % SLOT_MS)
