import type { Frame } from '../../electron/services/telemetry'

/**
 * Virtual passengers: the rules of one flight, and the pilot's rank. Nobody here is a real player, no UEC changes
 * hands and nothing leaves this computer. The numbers are John's where John gave them, and marked where not.
 */

export const SIGN_COST = 10
/** For most ships. The game's reading has no direction: up, down and braking all count as the same positive number. */
export const HIGH_G = 7
export const HIGH_G_S = 2.5
/** Ours to choose, by the size class of the ship: nobody expects a fighter to fly like a liner. */
export const gLimitFor = (size = 4) => (size <= 2 ? 8 : size >= 6 ? 6 : HIGH_G)
/** Leaving NAV mode brakes a fast ship by itself. Ours to choose: how long after the switch, and what is felt as hard. */
const DROP_S = 6
const DROP_G = 3
const DROP_MS = 30
const NAV = 1
export const HIGH_G_COST = 5
/** Without life support for this long, nobody on board is left alive. */
export const AIR_LEFT_S = 300
export const FAIL_BELOW = 10
/** Chosen by us: points lost each second without life support, which is 60 over the full five minutes. */
const NO_AIR_COST = 0.2
/** A power cycle or a wrong reading is not an outage. */
const NO_AIR_GRACE_S = 3
/** A bounce this soon after the last take-off or landing is part of it. */
const BOUNCE_S = 20
/** A high-g turn is over once it has been calm for this long. */
const CALM_S = 1
/** Without a respawn event, being up and about this long after a death counts as one. */
const REVIVE_S = 20
/** A frame gap longer than this says nothing about what happened in it. */
const GAP_S = 1.5
/** Ours to choose: what changing ships costs, and for how long it leaves everyone a mood lower. */
export const TRANSFER_COST = 5
const UPSET_S = 180
/** Ours to choose: this close to the expected flight time is on time. */
export const ON_TIME = 0.1
/** Beyond that, each percent of the flight time early or late is a point of the score, up to these. */
export const MOST_EARLY = 10
export const MOST_LATE = 20
/** Ours to choose: a sight counts from this close, and once everyone has looked at it for this long. */
export const SIGHT_M = 5000
/** Once there, the ship may go this far and still be at the sight: a map point is only one spot of a river or a canyon. */
export const STAY_M = 10_000
export const LOOK_S = 30
/** Ours to choose: skipping every sight leaves a tour with a score of 10. */
export const skipCost = (sights: number) => Math.floor((100 - FAIL_BELOW) / sights)
/** Ours to choose: how far out the pilot hears of the next sight and how to fly past it. */
export const AHEAD_M = 15_000
/** Ours to choose: this far off the height or speed asked for, as a share of it, is still perfect, and this far off is worth nothing. */
const PASS_CLOSE = 0.3
const PASS_LOST = 1
/** Ours to choose: a sight starts to count once the ship is down to this many times the height asked for, and a pilot who stays above that hears of it after this many seconds. */
export const DOWN_TO = 2
const TOO_HIGH_S = 15
/** Degrees from the nose or the tail within which a sight is on neither side. */
const SIDE_EDGE = 10
/** It is only on the wrong side once it is this far from both. On the way to it, a pilot has not passed it yet. */
const SIDE_WRONG = 45
/** A part counts once it was measured for this many seconds, and after as many the attendant may speak up about it. */
const PASS_LEAST_S = 5
const PASS_TELL_S = 15
/** Each part counts by its best stretch of this many seconds. Over a mountain nobody can hold a height above the ground. */
export const PASS_BEST_S = 10
export const PASS_GOOD = 0.8
export const PASS_POOR = 0.4
/** Ours to choose: what perfect fly-pasts add to a tour in all, and what the worst ones take off. */
export const PASS_MOST = 20
const passShare = (sights: number) => Math.round(PASS_MOST / sights)
/** Lifted off, for a ship the game never calls landed because it was docked. */
const MOVING = 1

export type Mood = 'Happy' | 'Uncomfortable' | 'Agitated' | 'Unhappy' | 'Angry' | 'Furious' | 'Lost'
/** John's bands, joined up so every score has one. */
const MOODS: [number, Mood][] = [[90, 'Happy'], [70, 'Uncomfortable'], [50, 'Agitated'], [30, 'Unhappy'], [FAIL_BELOW, 'Angry']]
export const MOOD_COLOURS: Record<Mood, string> = { Happy: '#5dffa0', Uncomfortable: '#d8f05a', Agitated: '#ffd24a', Unhappy: '#ffb02e', Angry: '#ff7a3c', Furious: '#ff5a4f', Lost: '#ff5a4f' }

export function moodOf(t: Pick<Trip, 'score' | 'failure' | 'airOffS' | 'upsetS'>): Mood {
  if (t.failure === 'expired' || t.failure === 'lost') return 'Lost'
  const band = MOODS.findIndex(([from]) => t.score >= from)
  const mood = band < 0 ? 'Furious' : MOODS[Math.min(MOODS.length - 1, band + (t.upsetS ? 1 : 0))][1]
  return mood === 'Happy' && t.airOffS > NO_AIR_GRACE_S ? 'Uncomfortable' : mood
}

export type Stop = { id: string; name: string; system: string }
/** A jump point on the map of `system`, which leads to another one. */
export type Gate = Stop & { to: string }
/** Where a ship stands: at a port, or on open ground at an offset from the middle of a world. */
export type Spot = { port?: Stop; ground?: { body: string; km: [number, number, number] } }
/** Something to look at on a tour. The id is that of a place on the map. */
export type Sight = { id: string; /** Its star system. Missing from tours taken on an older version, which never left one. */ system?: string; /** Its other end on the map, for one that is long. */ to?: string; /** Points along it, in km from the middle of its world, for one whose course was measured. */ course?: [number, number, number][]; /** Metres it goes on from its point, for a river whose course the map does not know. */ wide?: number; /** The side its recording speaks of, where none is asked for. */ told?: Pass['side']; name: string; about: string; pass?: Pass }
/** How the passengers want to fly past it. Height is in metres above the ground, speed in m/s. Only what the game can tell there is asked. */
export type Pass = { height?: number; speed?: number; side?: 'port' | 'starboard' }
export type PassPart = keyof Pass
/** What to change about a fly-past. */
export type Off = 'high' | 'low' | 'fast' | 'slow' | 'side'
/** Metres to a sight, degrees to turn for it with left below zero, and how far off the position may be. */
export type Way = { m: number; turn: number | null; driftM: number }
/** How well each of the last seconds went, the one under way as its length and sum, and the average of the best stretch. */
type Flown = { last: number[]; now: [number, number]; best?: number }
/** A sight as the flight goes on. */
export type Seen = {
  /** Seconds spent there, and how it was ticked off. */
  s: number; done?: 'seen' | 'skipped'
  /** That was long enough, but the ship is still on its way there. */
  coming?: boolean
  /** How many of them it takes to hear the attendant out. */
  needS?: number
  /** Seconds spent over it, still too high for it to count. Missing once the ship is down. */
  highS?: number
  /** The pilot has been told that it is ahead. */
  ahead?: boolean
  /** How well each part was flown. */
  flown?: Partial<Record<PassPart, Flown>>
  /** Points of the score it has changed so far. */
  paid?: number
  /** The attendant has asked for a change. */
  told?: boolean
  /** From 0 to 1, once it is done. Missing when nothing could be measured. */
  accuracy?: number
}
export type Offer = {
  id: string; from: Stop; to: Stop; passengers: number
  /** Seconds to get everyone on, and off again. */
  loadS: number; unloadS: number
  /** They travel together and are in the mood for it. */
  party?: boolean
  /** Rank points for a score of 100. Arriving early can pay more. */
  points: number
  /** What a failure is measured by, for a tour: the points of a standard flight as long. */
  standard?: number
  metres: number
  /** Jump gates on the way. */
  gates?: number
  /** Seconds from take-off to landing that the passengers expect. For a tour, about the least it takes. Flights saved by an older version have none. */
  etaS?: number
  /** A round trip past these sights, in this order. It ends where it started. */
  tour?: { id: string; name: string; sights: Sight[] }
}
/** Cancelled is the player switching passenger mode off in the middle of a flight. */
export type Failure = 'complaints' | 'expired' | 'lost' | 'cancelled'
/** boarding, then ready with everyone on, flying, and unloading at the destination. */
export type Stage = 'boarding' | 'ready' | 'flying' | 'unloading'
export type Trip = {
  offer: Offer
  ship: string; shipName: string
  stage: Stage
  /** Seconds of boarding or unloading done. */
  doneS: number
  score: number
  /** Down on the ground or a pad, or docked with the pilot out of the seat. */
  parked: boolean
  /** Metres a second when the pilot was last at the controls. */
  lastSpeed?: number
  signFaults: number; turns: number; airlessS: number
  /** How many of `signFaults` were landings. Flights saved by an older version do not have it. */
  signLandings?: number
  /** At the destination, with the doors still shut. */
  doorsShut?: boolean
  /** Seconds since the last take-off or landing. */
  sinceMoveS: number
  gS: number; calmS: number; gCounted: boolean
  /** Life support has been seen on in this ship, so its absence means something. */
  airSeen: boolean; airOff: boolean; airOffS: number
  /** Has taken off with passengers, even if they are now boarding another ship. */
  departed?: boolean
  /** Metres flown since the first take-off. */
  awayM?: number
  /** Seconds since the pilot was last at the controls. */
  outS?: number
  /** Where the ship was last seen standing. Null once it moves. */
  spot?: Spot | null
  /** Where people board. Left out for the port the flight starts from. */
  board?: Spot
  /** The ship was last flown somewhere else than where people board. */
  astray?: boolean
  /** The player has flown another ship since, so where they are says nothing about this one. */
  left?: boolean
  /** How often everyone had to change ships, and the seconds they stay upset about it. */
  transfers?: number; upsetS?: number
  /** Seconds since the first take-off. */
  flownS?: number
  /** Points of the score lost to being late so far, and won by arriving early. */
  lateCost?: number; earlyBonus?: number
  /** For each sight of a tour. */
  sights?: Seen[]
  /** The way to the next sight, or null while it is unknown. */
  way?: Way | null
  /** The jump point to fly through first, while the next stop is in another system. */
  gate?: Gate | null
  failure?: Failure
  /** The pilot died with the ship, and corporate waits for them to wake up. */
  deadS?: number
  /** The master mode last seen, and while the ship may brake from leaving NAV, the seconds since and the speed before. */
  master?: number; navSpeed?: number; drop?: { s: number; speed: number } | null
  startedAt: number
}

export type Happening =
  | { kind: 'boarded' | 'takeoff' | 'landed' | 'airOff' | 'airOn' | 'expired' | 'complaints' | 'lost' }
  /** The ship braked hard on leaving NAV mode, without the sign. It costs nothing by itself. */
  | { kind: 'drop' }
  /** Close enough to a sight to look at it, and then done looking. */
  | { kind: 'ahead' | 'look'; sight: number }
  | { kind: 'off'; sight: number; what: Off }
  | { kind: 'descend'; sight: number }
  | { kind: 'seen'; sight: number; /** Points of the score for how it was flown past. */ change: number; accuracy?: number }
  | { kind: 'arrived'; /** Points won by being early, or lost by being late. */ change: number }
  | { kind: 'fault'; what: 'takeoff' | 'landing' | 'turn'; cost: number; /** The limit that was passed. */ g?: number }
  /** The flight is over: delivered, or failed and due a letter. */
  | { kind: 'over'; failure?: Failure }

export const newTrip = (offer: Offer, ship: string, shipName: string, now: number): Trip => ({
  offer, ship, shipName, stage: 'boarding', doneS: 0, score: 100, parked: true, signFaults: 0, signLandings: 0, turns: 0, airlessS: 0,
  sinceMoveS: BOUNCE_S, gS: 0, calmS: 0, gCounted: false, airSeen: false, airOff: false, airOffS: 0, flownS: 0, lateCost: 0, earlyBonus: 0, startedAt: now,
  ...(offer.tour ? { sights: offer.tour.sights.map(() => ({ s: 0 })) } : {}),
})
/** The next sight of a tour in its order, or -1 when there is none left to see. */
export const nextSight = (t: Pick<Trip, 'sights'>) => t.sights?.findIndex((s) => !s.done) ?? -1
/** Where the ship has to go now. */
export const goalOf = (t: Pick<Trip, 'offer' | 'sights'>): { id: string; name: string } => t.offer.tour?.sights[nextSight(t)] ?? t.offer.to
/** All the stops that are left, with the system each is in. */
export const stopsLeft = ({ offer, sights }: Pick<Trip, 'offer' | 'sights'>): Stop[] =>
  [...(offer.tour?.sights.flatMap((s, i) => (sights?.[i]?.done ? [] : { id: s.id, name: s.name, system: s.system ?? offer.from.system })) ?? []), offer.to]
/** Leaves out the next sight. That takes off its share of the score, but never fails the tour by itself. */
export function skipSight(t: Trip) {
  const i = nextSight(t)
  if (i < 0 || t.stage !== 'flying' || t.failure) return null
  t.sights![i].done = 'skipped'
  t.score -= Math.min(skipCost(t.sights!.length), Math.max(0, t.score - FAIL_BELOW))
  return t.offer.tour!.sights[i]
}

/** Seconds to stay at a sight: until everyone has looked, and the attendant has told all about it. */
export const stayS = (s: Pick<Seen, 'needS'>) => Math.max(LOOK_S, s.needS ?? 0)
/** How well one part of a fly-past was flown in its best stretch, or null when it could not be measured for long enough. */
export const partScore = (s: Seen, part: PassPart) => s.flown?.[part]?.best ?? null
/** How well a sight was flown past in all, or undefined when nothing was measured. */
function passScore(s: Seen, pass: Pass | undefined) {
  const parts = pass ? (['height', 'speed', 'side'] as const).flatMap((p) => (pass[p] && partScore(s, p)) ?? []) : []
  return parts.length ? parts.reduce((a, b) => a + b) / parts.length : undefined
}
const worthOf = (accuracy: number, sights: number) => Math.round((accuracy * 2 - 1) * passShare(sights))
/** From 0 to 1: how close a height or speed comes to the one asked for. */
export const closeness = (value: number, target: number) => Math.min(1, Math.max(0, (PASS_LOST - Math.abs(value - target) / target) / (PASS_LOST - PASS_CLOSE)))
/** The side a sight is on, by its bearing from the nose. */
export const sideOf = (bearing: number, edge = SIDE_EDGE): Pass['side'] | null => {
  const b = ((((bearing + 180) % 360) + 360) % 360) - 180
  return Math.abs(b) < edge || Math.abs(b) > 180 - edge ? null : b > 0 ? 'starboard' : 'port'
}
/** Judges one frame of a fly-past. */
function judge(s: Seen, pass: Pass, i: number, m: Moment): Off | null {
  if (!m.piloting || !m.dt) return null
  const flown = (s.flown ??= {})
  const add = (part: PassPart, value: number) => {
    const f = (flown[part] ??= { last: [], now: [0, 0] })
    f.now = [f.now[0] + m.dt, f.now[1] + value * m.dt]
    if (f.now[0] < 0.999) return
    f.last = [...f.last, f.now[1] / f.now[0]].slice(-PASS_BEST_S)
    f.now = [0, 0]
    if (f.last.length >= PASS_LEAST_S) f.best = Math.max(f.last.length < PASS_BEST_S ? 0 : f.best ?? 0, f.last.reduce((a, b) => a + b) / f.last.length)
  }
  if (pass.height && m.height != null) add('height', closeness(m.height, pass.height))
  if (pass.speed && m.speed != null) add('speed', closeness(m.speed, pass.speed))
  const bearing = m.bearings?.[i]
  // Ahead or behind it is not on the wrong side, and says nothing.
  const side = bearing == null ? null : sideOf(bearing) === pass.side ? pass.side : sideOf(bearing, SIDE_WRONG)
  if (pass.side && side) add('side', side === pass.side ? 1 : 0)
  if (s.told || s.s < PASS_TELL_S) return null
  const worst = (['height', 'speed', 'side'] as const).flatMap((part) => { const v = partScore(s, part); return v != null && v < PASS_POOR ? [{ part, v }] : [] }).sort((a, b) => a.v - b.v)[0]?.part
  // Only for what is still wrong now.
  const off: Off | null = worst === 'height' && m.height != null && closeness(m.height, pass.height!) < PASS_POOR ? (m.height > pass.height! ? 'high' : 'low')
    : worst === 'speed' && m.speed != null && closeness(m.speed, pass.speed!) < PASS_POOR ? (m.speed > pass.speed! ? 'fast' : 'slow')
    : worst === 'side' && side && side !== pass.side ? 'side' : null
  if (off) s.told = true
  return off
}
/** How well a tour was flown past its sights on average, or null when nothing was measured. */
export function accuracyOf(t: Pick<Trip, 'sights'>) {
  const all = t.sights?.flatMap((s) => s.accuracy ?? []) ?? []
  return all.length ? all.reduce((a, b) => a + b) / all.length : null
}

/** What one frame says, as far as passengers care. */
export type Moment = {
  /** Seconds since the last frame, or 0 when unknown. */
  dt: number
  sign: boolean
  /** At the controls of the ship the passengers are in. */
  piloting: boolean
  landed?: boolean; speed?: number; g?: number; air?: boolean
  /** 1 is NAV. Ready is false while the ship is still changing over. */
  master?: number; modeReady?: boolean
  /** What this ship's passengers put up with, for the usual limit. */
  limitG?: number
  died?: boolean; revived?: boolean
  /** The player is a person in the world, not in a menu. */
  present: boolean
  atOrigin: boolean; atDestination: boolean
  /** The sights of a tour that are close by, and those that are not far ahead. */
  near?: number[]; ahead?: number[]
  /** The ones the ship is still getting closer to. */
  coming?: number[]
  /** Degrees from the nose to each sight, clockwise, where they are known well enough. */
  bearings?: (number | null)[]
  /** Metres above the ground. */
  height?: number
  /** The sight the attendant is telling about, with the seconds left, or null while that is not known yet. */
  telling?: { sight: number; leftS: number | null } | null
  /** Inside a jump tunnel, where the game's g reading hangs on a value nobody feels. */
  tunnel?: boolean
  /** Nobody gets off until the attendant has opened the doors. */
  doorsShut?: boolean
}

export function momentOf(f: Frame, last: Frame | undefined, ship: string, extra: Pick<Moment, 'sign' | 'atOrigin' | 'atDestination' | 'doorsShut' | 'limitG' | 'near' | 'ahead' | 'coming' | 'bearings' | 'telling' | 'tunnel'>): Moment {
  const dt = last ? ((f.gameAt ?? f.at) - (last.gameAt ?? last.at)) / 1000 : 0
  const piloting = f.vehicle != null && f.vehicle < 2 && shipKey(f) === ship
  return {
    ...extra, dt: dt > 0 && dt <= GAP_S ? dt : 0, piloting, present: f.actor, died: f.died, revived: f.revived,
    ...(piloting ? { landed: f.flight?.landed, speed: f.flight?.speed, height: (f.flight?.radar ?? -1) >= 0 ? f.flight!.radar : undefined, g: f.flight?.g, air: f.lifeSupport, master: f.master, modeReady: f.modeReady } : {}),
  }
}
/** Everyone moves to another ship, which stands beside the first. Before take-off the new ship brings its own flight time. */
export function transfer(t: Trip, ship: string, shipName: string, etaS?: number) {
  t.departed ||= t.stage === 'flying'
  if (etaS && t.offer.etaS && !t.departed) t.offer = { ...t.offer, etaS }
  t.board = t.spot ?? { port: t.offer.from }
  // Like being late, it never fails a flight by itself.
  t.score -= Math.min(TRANSFER_COST, Math.max(0, t.score - FAIL_BELOW))
  Object.assign(t, { ship, shipName, stage: 'boarding', doneS: 0, parked: true, astray: false, left: false, lastSpeed: undefined, spot: t.board, master: undefined, drop: null, transfers: (t.transfers ?? 0) + 1, upsetS: UPSET_S, gS: 0, calmS: 0, gCounted: false, airSeen: false, airOff: false, airOffS: 0 } satisfies Partial<Trip>)
}
export const shipKey = (f: Pick<Frame, 'ship' | 'shipClass'>) => f.shipClass || f.ship || ''

/** Moves a flight on by one frame. The trip is changed in place. */
export function step(t: Trip, m: Moment): Happening[] {
  const out: Happening[] = []
  t.sinceMoveS += m.dt

  if (t.failure === 'lost') {
    t.deadS = (t.deadS ?? 0) + (m.present ? m.dt : 0)
    if ((m.revived && !m.died) || t.deadS >= REVIVE_S) out.push({ kind: 'over', failure: 'lost' })
    return out
  }
  t.outS = m.piloting ? 0 : t.outS == null ? undefined : t.outS + m.dt
  // Dying at the controls of a ship that has not taken off yet means it blew up where it stood.
  const atControls = !t.departed && t.outS != null && t.outS < GAP_S
  if (m.died && ((t.stage === 'flying' || t.departed) && !t.parked || atControls)) {
    // Passengers who were already dead are not lost twice, but the letter still waits for the pilot to wake up.
    t.failure = 'lost'
    t.deadS = 0
    return [{ kind: 'lost' }]
  }

  if (m.piloting) t.left = false
  if (t.upsetS && t.stage !== 'boarding') t.upsetS = Math.max(0, t.upsetS - m.dt)
  const wasParked = t.parked
  if (m.piloting && m.landed) t.parked = true
  else if (m.piloting && m.landed === false && (m.speed ?? 0) > MOVING) t.parked = false
  // A docked ship is not landed, so there the pilot leaving the seat is what ends the flight.
  else if (!m.piloting && !t.left && m.present && m.atDestination && t.stage === 'flying' && (t.lastSpeed ?? 0) < MOVING) t.parked = true
  if (m.piloting) t.lastSpeed = m.speed

  // Only the pilot can take the ship away, so boarding goes on wherever else the player is.
  if (m.piloting) t.astray = !m.atOrigin
  if (t.stage === 'boarding' && t.parked && !t.astray) {
    t.doneS += m.dt
    if (t.doneS >= t.offer.loadS) {
      t.stage = 'ready'
      out.push({ kind: 'boarded' })
    }
  }

  const fault = (what: 'takeoff' | 'landing' | 'turn', cost: number) => {
    t.score = Math.max(0, t.score - cost)
    if (what === 'turn') t.turns++
    else {
      t.signFaults++
      if (what === 'landing' && t.signLandings != null) t.signLandings++
    }
    out.push({ kind: 'fault', what, cost, ...(what === 'turn' && { g: m.limitG ?? HIGH_G }) })
  }
  const aboard = t.stage === 'ready' || t.stage === 'flying'
  if (aboard && wasParked !== t.parked) {
    if (!t.parked) {
      t.awayM ??= 0
      t.stage = 'flying'
      t.departed = true
      out.push({ kind: 'takeoff' })
    } else out.push({ kind: 'landed' })
    if (!m.sign && t.sinceMoveS >= BOUNCE_S && !t.failure) fault(t.parked ? 'landing' : 'takeoff', SIGN_COST)
    t.sinceMoveS = 0
  }

  // The clock also runs through a stop on the way. Being late alone never fails a flight. Nobody on a tour is in a
  // hurry: finding a landmark can take any time, so there the clock only counts.
  if ((t.stage === 'flying' || (t.departed && t.stage !== 'unloading')) && t.offer.etaS && !t.failure) {
    t.flownS = (t.flownS ?? 0) + m.dt
    const late = t.offer.tour ? 0 : Math.max(0, -timeScore(t.flownS, t.offer.etaS)), more = late - (t.lateCost ?? 0)
    if (more > 0) {
      t.score -= Math.min(more, Math.max(0, t.score - FAIL_BELOW))
      t.lateCost = late
    }
  }

  if (t.stage === 'flying' && !t.parked) {
    if (m.piloting) t.awayM = (t.awayM ?? 0) + (m.speed ?? 0) * m.dt
    if (m.piloting && !m.tunnel && Math.abs(m.g ?? 0) > (m.limitG ?? HIGH_G)) {
      t.calmS = 0
      // The sign goes on for a turn, not after it: only the seconds without it count.
      t.gS = m.sign ? 0 : t.gS + m.dt
      if (t.gS >= HIGH_G_S && !t.gCounted && !t.failure) {
        t.gCounted = true
        fault('turn', HIGH_G_COST)
      }
    } else if ((t.calmS += m.dt) >= CALM_S) {
      t.gS = 0
      t.gCounted = false
    }
  }

  if (m.piloting && m.master != null) {
    if (t.master === NAV && m.master !== NAV) t.drop = { s: 0, speed: t.navSpeed ?? m.speed ?? 0 }
    else if (m.master === NAV) t.drop = null
    t.master = m.master
    t.navSpeed = m.speed
  }
  if (t.drop) {
    // The clock starts once the ship has changed over.
    if (m.modeReady !== false) t.drop.s += m.dt
    if (t.stage !== 'flying' || t.parked || t.failure || t.drop.s > DROP_S) t.drop = null
    else if (m.piloting && !m.tunnel && !m.sign && Math.abs(m.g ?? 0) > DROP_G && t.drop.speed - (m.speed ?? Infinity) > DROP_MS) {
      t.drop = null
      out.push({ kind: 'drop' })
    }
  }

  if (m.air != null) {
    if (m.air) t.airSeen = true
    if (t.airSeen) t.airOff = !m.air
  }
  // On the ground a ship may be powered down, and people can step outside.
  if (t.airOff && t.stage === 'flying' && !t.parked && t.failure !== 'expired') {
    const before = t.airOffS
    t.airOffS += m.dt
    if (before <= NO_AIR_GRACE_S && t.airOffS > NO_AIR_GRACE_S) out.push({ kind: 'airOff' })
    if (t.airOffS > NO_AIR_GRACE_S) {
      t.airlessS += m.dt
      t.score = Math.max(0, t.score - NO_AIR_COST * m.dt)
    }
    if (t.airOffS >= AIR_LEFT_S) {
      t.failure = 'expired'
      t.score = 0
      out.push({ kind: 'expired' })
    }
  } else if ((!t.airOff || t.parked) && t.airOffS) {
    if (t.airOffS > NO_AIR_GRACE_S && !t.failure) out.push({ kind: 'airOn' })
    t.airOffS = 0
  }

  if (aboard && !t.failure && t.score < FAIL_BELOW) {
    t.failure = 'complaints'
    out.push({ kind: 'complaints' })
  }
  if (t.failure) {
    if (t.parked) out.push({ kind: 'over', failure: t.failure })
    return out
  }

  if (t.stage === 'flying' && !t.left && t.sights) {
    for (const i of m.ahead ?? []) {
      const s = t.sights[i]
      if (!s || i !== nextSight(t) || s.s || s.ahead) continue
      s.ahead = true
      if (!m.near?.includes(i)) out.push({ kind: 'ahead', sight: i })
    }
    for (const i of m.near ?? []) {
      const s = t.sights[i], pass = t.offer.tour?.sights[i]?.pass
      if (!s) continue
      if (s.done) {
        // Still there, so it can only get better.
        if (!pass || s.accuracy == null) continue
        // A tour from an older version did not keep this.
        s.paid ??= worthOf(s.accuracy, t.sights.length)
        judge(s, pass, i, m)
        const accuracy = passScore(s, pass) ?? 0
        if (accuracy <= (s.accuracy ?? 0)) continue
        const more = Math.max(0, worthOf(accuracy, t.sights.length) - s.paid)
        s.accuracy = accuracy
        s.paid += more
        t.score += more
        continue
      }
      // Flying past a later one, or high over this one on the way, neither uses it up nor costs anything.
      if (i !== nextSight(t)) continue
      if (!s.s && pass?.height && m.height != null && m.height > pass.height * DOWN_TO) {
        const was = s.highS ?? 0
        s.highS = was + m.dt
        if (was < TOO_HIGH_S && s.highS >= TOO_HIGH_S) out.push({ kind: 'descend', sight: i })
        continue
      }
      delete s.highS
      if (!s.s) out.push({ kind: 'look', sight: i })
      s.s += m.dt || 0.001
      const off = pass && judge(s, pass, i, m)
      if (off) out.push({ kind: 'off', sight: i, what: off })
      const told = m.telling?.sight === i ? m.telling : null
      if (told?.leftS) s.needS = Math.max(s.needS ?? 0, s.s + told.leftS)
      if (s.s < stayS(s) || told?.leftS === null) continue
      // Nobody turns to the next one just before they get there.
      s.coming = m.coming?.includes(i)
      if (s.coming) continue
      delete s.coming
      s.done = 'seen'
      let change = 0
      s.accuracy = passScore(s, pass)
      if (s.accuracy != null) {
        change = worthOf(s.accuracy, t.sights.length)
        // Like being late, it never fails a flight by itself.
        if (change < 0) change = -Math.min(-change, Math.max(0, t.score - FAIL_BELOW))
        t.score += change
        s.paid = change
      }
      out.push({ kind: 'seen', sight: i, change, accuracy: s.accuracy })
    }
  }

  // A tour ends where it began, so being there means nothing while there are sights left.
  if (t.stage === 'flying' && t.parked && m.atDestination && !t.left && nextSight(t) < 0) {
    t.stage = 'unloading'
    t.doneS = 0
    if (t.offer.etaS) {
      t.earlyBonus = t.offer.tour ? 0 : Math.max(0, timeScore(t.flownS ?? 0, t.offer.etaS))
      t.score += t.earlyBonus
      out.push({ kind: 'arrived', change: t.earlyBonus - (t.lateCost ?? 0) })
    }
  } else if (t.stage === 'unloading' && t.parked) {
    t.doorsShut = m.doorsShut
    if (!m.doorsShut) t.doneS += m.dt
    if (t.doneS >= t.offer.unloadS) out.push({ kind: 'over' })
  }
  return out
}

/** What the flight time does to the score: above zero for early, below it for late. */
export function timeScore(flownS: number, etaS: number) {
  const off = (etaS - flownS) / etaS
  // The small extra keeps a round share from falling just short of its point.
  const points = Math.floor((Math.abs(off) - ON_TIME) * 100 + 1e-6)
  return points <= 0 ? 0 : off > 0 ? Math.min(MOST_EARLY, points) : -Math.min(MOST_LATE, points)
}
/** The most a flight can pay, for a perfect one that is early. */
export const mostPoints = (o: Pick<Offer, 'points' | 'etaS' | 'tour'>) => {
  const passes = o.tour?.sights.filter((s) => s.pass).length ?? 0
  return Math.round((o.points * (100 + (o.etaS && !o.tour ? MOST_EARLY : 0) + (passes && passes * passShare(o.tour!.sights.length)))) / 100)
}

/** John's ranks. How many points each takes, and how many passengers it may carry, are ours. */
export const RANKS = [
  { name: 'Cadet', from: 0, most: 4 },
  { name: 'Trainee', from: 250, most: 6 },
  { name: 'Second Officer', from: 1000, most: 10 },
  { name: 'First Officer', from: 3000, most: 20 },
  { name: 'Senior First Officer', from: 7500, most: 40 },
  { name: 'Captain', from: 15_000, most: 56 },
] as const
/** Flights and tours through jump gates are for this rank and up, by its place in the list: First Officer. Ours to choose. */
export const GATE_RANK = 3
/** Points past Captain that fill the bar. */
const CAPTAIN_SPAN = 7500

export const rankAt = (points: number) => Math.max(0, RANKS.filter((r) => points >= r.from).length - 1)
/** How far through the rank, from 0 to 1. */
export function rankShare(points: number) {
  const i = rankAt(points)
  const span = i + 1 < RANKS.length ? RANKS[i + 1].from - RANKS[i].from : CAPTAIN_SPAN
  return Math.min(1, (points - RANKS[i].from) / span)
}
/**
 * What a failure costs, in times what the flight pays for a score of 100, so it weighs the same at every rank. Ours to
 * choose. Calling a flight off costs as much as complaints, or it would be the cheap way out of a bad one.
 */
export const FAILURE_COST: Record<Failure, number> = { cancelled: 2, complaints: 2, expired: 3, lost: 3 }
/** A ship lost before it has flown this many metres never really left, and costs nothing. Ours to choose. */
export const AWAY_M = 1000
/** The ship was lost where it stood or right after lifting off, often to something nobody could see. */
export const neverLeft = (t: Partial<Pick<Trip, 'awayM'>>, failure: Failure) => failure === 'lost' && (t.awayM ?? 0) < AWAY_M
/** Whether calling the flight off counts as a failure: from take-off on, also after a landing somewhere else. */
export const counts = (t: Pick<Trip, 'stage' | 'failure' | 'departed'>) => Boolean(t.failure || t.departed) || t.stage === 'flying' || t.stage === 'unloading'
/** The pilot's points after a failure. The rank follows from them. */
export const afterFailure = (points: number, t: Pick<Trip, 'offer'> & Partial<Pick<Trip, 'awayM'>>, failure: Failure) => neverLeft(t, failure) ? points : Math.max(0, points - (t.offer.standard ?? t.offer.points) * FAILURE_COST[failure])
/** What that does to the pilot, for the warning and the letter. */
export function costText(before: number, after: number) {
  const was = RANKS[rankAt(before)].name, now = RANKS[rankAt(after)].name, lost = before - after
  if (!lost) return `You have no rank points to lose, so you stay a ${was}.`
  const points = `${lost.toLocaleString('en-US')} rank point${lost === 1 ? '' : 's'}`
  return was === now ? `This costs you ${points}. You keep your rank of ${was}.`
    : `This costs you ${points}. That is below the minimum for ${was}, so your rank drops to ${now}.`
}
export const earned = (t: Pick<Trip, 'offer' | 'score'>) => Math.round((t.offer.points * t.score) / 100)

export type Result = { at: number; score: number; points: number; passengers: number; to: string; failure?: Failure
  /** For a lost ship: whether it was lost before it really left, which counts for nothing. Missing from losses under the old rule. */
  free?: boolean
  /** The name of the tour, for one. */
  tour?: string
  /** The rest is missing from flights recorded before there was a history. */
  from?: string; ship?: string
  /** The flight time and the expected one in seconds, for a flight that got there. */
  flownS?: number; etaS?: number
  /** How well a tour was flown past its sights, from 0 to 1. */
  accuracy?: number
  /** What cost points on the way. */
  notes?: string[]
}
/** What the history keeps of a flight that is over. */
export const resultOf = (t: Trip, now: number, points: number): Result => ({
  at: now, score: t.failure ? 0 : Math.round(t.score), points, passengers: t.offer.passengers, to: t.offer.to.name, from: t.offer.from.name, ship: t.shipName, ...(t.offer.tour && { tour: t.offer.tour.name }), ...(accuracyOf(t) != null && { accuracy: accuracyOf(t)! }),
  ...(t.failure ? { failure: t.failure, ...(t.failure === 'lost' && { free: neverLeft(t, t.failure) }) } : t.offer.etaS ? { flownS: Math.round(t.flownS ?? 0), etaS: t.offer.etaS } : {}),
  // How late it was has a place of its own for a flight that got there.
  notes: complaintsOf(t.failure ? t : { ...t, lateCost: 0 }),
})
/**
 * Losses used to cost five times the flight's pay, even for a ship that had barely lifted off, and the history does not
 * tell which ones those were. So each is given back in full. A loss says ever since whether it was free, so this finds
 * nothing the second time.
 */
export function forgive(points: number, results: Result[]) {
  let back = 0
  const all = results.map((r): Result => {
    if (r.failure !== 'lost' || r.free !== undefined) return r
    const lost = Math.max(0, -r.points) || 0
    back += lost
    return { ...r, points: 0, free: true, notes: [...(r.notes ?? []), lost ? `The ${lost.toLocaleString('en-US')} rank points for this loss were given back.` : 'This loss no longer counts for your rating.'] }
  })
  return { points: points + back, results: all }
}
/** The pilot rating: the average of the latest flights, a failed one counting as nothing. One that never left is no flight. */
export const RATED = 20
export function ratingOf(results: Result[]) {
  const last = results.filter((r) => !r.free).slice(-RATED)
  return last.length ? last.reduce((sum, r) => sum + (r.failure ? 0 : Math.min(100, r.score)), 0) / last.length : null
}

/** Flights delivered in a row right before this moment, without a long break. */
export function chainOf(results: Pick<Result, 'at' | 'failure'>[], startedAt: number) {
  let n = 0, next = startedAt
  for (const r of [...results].reverse()) {
    // The gap up to the flight before includes that flight.
    if (r.failure || next - r.at > (n ? CHAIN_FLIGHT_MS : CHAIN_BREAK_MS)) break
    next = r.at
    n++
  }
  return n
}
const CHAIN_BREAK_MS = 30 * 60_000, CHAIN_FLIGHT_MS = 90 * 60_000
/** A party group is this deep into the beer from the third flight in a row. */
export const PARTY_FROM = 2

export type Letter = { failure: Failure; /** The ship never really left, so it costs nothing. */ free?: boolean; at: number; to: string; tour?: string; passengers: number; before: number; after: number; complaints: string[] }
export function complaintsOf({ signFaults, signLandings, turns, airlessS, lateCost, flownS, offer, transfers, sights }: Pick<Trip, 'signFaults' | 'signLandings' | 'turns' | 'airlessS'> & Partial<Pick<Trip, 'lateCost' | 'flownS' | 'offer' | 'transfers' | 'sights'>>) {
  const often = (n: number) => (n === 1 ? '' : n === 2 ? ' twice' : ` ${n} times`)
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
  const out: string[] = []
  if (signLandings == null) {
    if (signFaults) out.push(`The seatbelt sign was off during ${signFaults === 1 ? 'a take-off or landing' : `${signFaults} take-offs or landings`}.`)
  } else {
    if (signFaults > signLandings) out.push(`You took off${often(signFaults - signLandings)} without the seatbelt sign on.`)
    if (signLandings) out.push(`You landed${often(signLandings)} without the seatbelt sign on.`)
  }
  if (turns) out.push(`${turns === 1 ? 'A hard turn' : 'Hard turns'} threw people about${often(turns)} while the seatbelt sign was off.`)
  if (transfers) out.push(`Everyone had to change ships${often(transfers)}.`)
  const skipped = sights?.filter((s) => s.done === 'skipped').length
  if (skipped) out.push(`You left out ${count(skipped, 'sight')} of the tour.`)
  const poor = sights?.filter((s) => s.accuracy != null && s.accuracy < PASS_POOR).length
  if (poor) out.push(`You flew past ${count(poor, 'sight')} in the wrong way.`)
  const span = (s: number) => [s >= 60 && count(Math.floor(s / 60), 'minute'), s % 60 && count(s % 60, 'second')].filter(Boolean).join(' and ')
  const s = Math.round(airlessS)
  if (s >= 1) out.push(`The cabin had no life support for ${span(s)}.`)
  if (lateCost && offer?.etaS) out.push(`The flight was ${span(Math.round((flownS ?? 0) - offer.etaS))} behind schedule.`)
  return out
}
/** What to call a flight in a sentence. */
export const journey = (to: string, tour?: string) => (tour ? `tour “${tour}”` : `flight to ${to}`)
/** The words of a letter from corporate. */
export function letterText(l: Letter): { subject: string; body: string[] } {
  const people = l.passengers === 1 ? 'your passenger' : `all ${l.passengers} passengers`
  const rank = costText(l.before, l.after)
  if (l.failure === 'complaints') return {
    subject: 'Complaints about your flight',
    body: [`We are displeased with your performance on the ${journey(l.to, l.tour)}. ${l.passengers === 1 ? 'Your passenger left the ship angry, and their complaint has' : 'Your passengers left the ship angry, and their complaints have'} reached this office.`, rank],
  }
  if (l.failure === 'expired') return {
    subject: 'Loss of all passengers',
    body: [`Life support on your ${journey(l.to, l.tour)} stayed off until ${people} had died. This was avoidable, and there is no excuse for it.`, rank],
  }
  if (l.failure === 'cancelled') return {
    subject: 'Cancelled flight',
    body: [`You called off your ${journey(l.to, l.tour)} with ${l.passengers === 1 ? 'a passenger' : `${l.passengers} passengers`} on board. The company counts this as a failed flight.`, rank],
  }
  if (l.free) return {
    subject: 'Loss of ship and life',
    body: [`Your ship was lost before your ${journey(l.to, l.tour)} had really begun, and ${people} died with it. The company has informed the ${l.passengers === 1 ? 'family' : 'families'}. We are glad that you recovered.`, `As you had barely left the ground, we do not hold this against you. It costs you no rank points, and you keep your rank of ${RANKS[rankAt(l.after)].name}.`],
  }
  return {
    subject: 'Loss of ship and life',
    body: [`Your ship was lost on ${l.tour ? `the ${journey(l.to, l.tour)}` : `the way to ${l.to}`}, and ${people} died with it. The company has informed the ${l.passengers === 1 ? 'family' : 'families'}. We are glad that you recovered. We cannot overlook this loss of life.`, rank],
  }
}
