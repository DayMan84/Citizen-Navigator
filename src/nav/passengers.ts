import type { Frame } from '../../electron/services/telemetry'

/**
 * Virtual passengers: the rules of one flight, and the pilot's rank. Nobody here is a real player, no UEC changes
 * hands and nothing leaves this computer. The numbers are John's where John gave them, and marked where not.
 */

export const SIGN_COST = 10
export const HIGH_G = 4
export const HIGH_G_S = 5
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
/** Lifted off, for a ship the game never calls landed because it was docked. */
const MOVING = 1

export type Mood = 'Happy' | 'Uncomfortable' | 'Agitated' | 'Unhappy' | 'Angry' | 'Furious' | 'Lost'
/** John's bands, joined up so every score has one. */
const MOODS: [number, Mood][] = [[90, 'Happy'], [70, 'Uncomfortable'], [50, 'Agitated'], [30, 'Unhappy'], [FAIL_BELOW, 'Angry']]
export const MOOD_COLOURS: Record<Mood, string> = { Happy: '#5dffa0', Uncomfortable: '#d8f05a', Agitated: '#ffd24a', Unhappy: '#ffb02e', Angry: '#ff7a3c', Furious: '#ff5a4f', Lost: '#ff5a4f' }

export function moodOf(t: Pick<Trip, 'score' | 'failure' | 'airOffS'>): Mood {
  if (t.failure === 'expired' || t.failure === 'lost') return 'Lost'
  const mood = MOODS.find(([from]) => t.score >= from)?.[1] ?? 'Furious'
  return mood === 'Happy' && t.airOffS > NO_AIR_GRACE_S ? 'Uncomfortable' : mood
}

export type Stop = { id: string; name: string; system: string }
export type Offer = {
  id: string; from: Stop; to: Stop; passengers: number
  /** Seconds to get everyone on, and off again. */
  loadS: number; unloadS: number
  /** Rank points for a perfect flight. */
  points: number
  metres: number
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
  /** Seconds since the last take-off or landing. */
  sinceMoveS: number
  gS: number; calmS: number; gCounted: boolean
  /** Life support has been seen on in this ship, so its absence means something. */
  airSeen: boolean; airOff: boolean; airOffS: number
  failure?: Failure
  /** The pilot died with the ship, and corporate waits for them to wake up. */
  deadS?: number
  startedAt: number
}

export type Happening =
  | { kind: 'boarded' | 'takeoff' | 'landed' | 'airOff' | 'airOn' | 'expired' | 'complaints' | 'lost' }
  | { kind: 'fault'; what: 'takeoff' | 'landing' | 'turn'; cost: number }
  /** The flight is over: delivered, or failed and due a letter. */
  | { kind: 'over'; failure?: Failure }

export const newTrip = (offer: Offer, ship: string, shipName: string, now: number): Trip => ({
  offer, ship, shipName, stage: 'boarding', doneS: 0, score: 100, parked: true, signFaults: 0, turns: 0, airlessS: 0,
  sinceMoveS: BOUNCE_S, gS: 0, calmS: 0, gCounted: false, airSeen: false, airOff: false, airOffS: 0, startedAt: now,
})

/** What one frame says, as far as passengers care. */
export type Moment = {
  /** Seconds since the last frame, or 0 when unknown. */
  dt: number
  sign: boolean
  /** At the controls of the ship the passengers are in. */
  piloting: boolean
  landed?: boolean; speed?: number; g?: number; air?: boolean
  died?: boolean; revived?: boolean
  /** The player is a person in the world, not in a menu. */
  present: boolean
  atOrigin: boolean; atDestination: boolean
}

export function momentOf(f: Frame, last: Frame | undefined, ship: string, extra: Pick<Moment, 'sign' | 'atOrigin' | 'atDestination'>): Moment {
  const dt = last ? ((f.gameAt ?? f.at) - (last.gameAt ?? last.at)) / 1000 : 0
  const piloting = f.vehicle != null && f.vehicle < 2 && shipKey(f) === ship
  return {
    ...extra, dt: dt > 0 && dt <= GAP_S ? dt : 0, piloting, present: f.actor, died: f.died, revived: f.revived,
    ...(piloting ? { landed: f.flight?.landed, speed: f.flight?.speed, g: f.flight?.g, air: f.lifeSupport } : {}),
  }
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
  if (m.died && t.stage === 'flying' && !t.parked) {
    // Passengers who were already dead are not lost twice, but the letter still waits for the pilot to wake up.
    t.failure = 'lost'
    t.deadS = 0
    return [{ kind: 'lost' }]
  }

  const wasParked = t.parked
  if (m.piloting && m.landed) t.parked = true
  else if (m.piloting && m.landed === false && (m.speed ?? 0) > MOVING) t.parked = false
  // A docked ship is not landed, so there the pilot leaving the seat is what ends the flight.
  else if (!m.piloting && m.present && m.atDestination && t.stage === 'flying' && (t.lastSpeed ?? 0) < MOVING) t.parked = true
  if (m.piloting) t.lastSpeed = m.speed

  if (t.stage === 'boarding' && t.parked && m.atOrigin) {
    t.doneS += m.dt
    if (t.doneS >= t.offer.loadS) {
      t.stage = 'ready'
      out.push({ kind: 'boarded' })
    }
  }

  const fault = (what: 'takeoff' | 'landing' | 'turn', cost: number) => {
    t.score = Math.max(0, t.score - cost)
    if (what === 'turn') t.turns++
    else t.signFaults++
    out.push({ kind: 'fault', what, cost })
  }
  const aboard = t.stage === 'ready' || t.stage === 'flying'
  if (aboard && wasParked !== t.parked) {
    if (!t.parked) {
      t.stage = 'flying'
      out.push({ kind: 'takeoff' })
    } else out.push({ kind: 'landed' })
    if (!m.sign && t.sinceMoveS >= BOUNCE_S && !t.failure) fault(t.parked ? 'landing' : 'takeoff', SIGN_COST)
    t.sinceMoveS = 0
  }

  if (t.stage === 'flying' && !t.parked) {
    if (m.piloting && Math.abs(m.g ?? 0) > HIGH_G) {
      t.calmS = 0
      // The sign goes on for a turn, not after it: only the seconds without it count.
      t.gS = m.sign ? 0 : t.gS + m.dt
      if (t.gS > HIGH_G_S && !t.gCounted && !t.failure) {
        t.gCounted = true
        fault('turn', HIGH_G_COST)
      }
    } else if ((t.calmS += m.dt) >= CALM_S) {
      t.gS = 0
      t.gCounted = false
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

  if (t.stage === 'flying' && t.parked && m.atDestination) {
    t.stage = 'unloading'
    t.doneS = 0
  } else if (t.stage === 'unloading' && t.parked) {
    t.doneS += m.dt
    if (t.doneS >= t.offer.unloadS) out.push({ kind: 'over' })
  }
  return out
}

/** John's ranks. How many points each takes, and how many passengers it may carry, are ours. */
export const RANKS = [
  { name: 'Cadet', from: 0, most: 4 },
  { name: 'Trainee', from: 250, most: 8 },
  { name: 'Second Officer', from: 1000, most: 16 },
  { name: 'First Officer', from: 3000, most: 40 },
  { name: 'Senior First Officer', from: 7500, most: 90 },
  { name: 'Captain', from: 15_000, most: 200 },
] as const
/** Points past Captain that count as a full rank, for working out what is left after losing one. */
const CAPTAIN_SPAN = 7500

export const rankAt = (points: number) => Math.max(0, RANKS.filter((r) => points >= r.from).length - 1)
/** How far through the rank, from 0 to 1. */
export function rankShare(points: number) {
  const i = rankAt(points)
  const span = i + 1 < RANKS.length ? RANKS[i + 1].from - RANKS[i].from : CAPTAIN_SPAN
  return Math.min(1, (points - RANKS[i].from) / span)
}
/** One full rank down, as far through the lower one as the pilot was through this. A Cadet starts over. */
export function demoted(points: number) {
  const i = rankAt(points)
  if (i <= 0) return 0
  const low = RANKS[i - 1].from, top = RANKS[i].from
  return Math.min(top - 1, Math.floor(low + rankShare(points) * (top - low)))
}
export const earned = (t: Pick<Trip, 'offer' | 'score'>) => Math.round((t.offer.points * t.score) / 100)

export type Result = { at: number; score: number; points: number; passengers: number; to: string; failure?: Failure }
/** The pilot rating: the average of the latest flights, a failed one counting as nothing. */
export const RATED = 20
export function ratingOf(results: Result[]) {
  const last = results.slice(-RATED)
  return last.length ? last.reduce((sum, r) => sum + (r.failure ? 0 : r.score), 0) / last.length : null
}

export type Letter = { failure: Failure; at: number; to: string; passengers: number; before: number; after: number; complaints: string[] }
export function complaintsOf(t: Pick<Trip, 'signFaults' | 'turns' | 'airlessS'>) {
  const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)
  return [
    ...(t.signFaults ? [`The seatbelt sign was off for a take-off or landing ${times(t.signFaults)}.`] : []),
    ...(t.turns ? [`Passengers were thrown about without a seatbelt sign ${times(t.turns)}.`] : []),
    ...(t.airlessS >= 1 ? [`The cabin was without life support for ${t.airlessS < 60 ? `${Math.round(t.airlessS)} seconds` : `${Math.floor(t.airlessS / 60)} min ${Math.round(t.airlessS % 60)} s`}.`] : []),
  ]
}
/** The words of a letter from corporate. */
export function letterText(l: Letter): { subject: string; body: string[] } {
  const people = l.passengers === 1 ? 'the passenger' : `all ${l.passengers} passengers`
  const rank = l.before !== l.after && rankAt(l.before) !== rankAt(l.after)
    ? `Your rank is reduced from ${RANKS[rankAt(l.before)].name} to ${RANKS[rankAt(l.after)].name}, effective immediately.`
    : 'You are already a Cadet, the lowest rank there is. Your progress towards the next one has been cancelled.'
  if (l.failure === 'complaints') return {
    subject: 'Complaints about your flight',
    body: [`We are displeased with your performance on the flight to ${l.to}. Your passengers left the ship angry, and their complaints have reached this office.`, rank],
  }
  if (l.failure === 'expired') return {
    subject: 'Loss of all passengers',
    body: [`Life support on your flight to ${l.to} stayed off until ${people} had died. This was avoidable, and there is no excuse for it.`, rank],
  }
  if (l.failure === 'cancelled') return {
    subject: 'Cancelled flight',
    body: [`You left passenger service in the middle of your flight to ${l.to}, and ${l.passengers === 1 ? 'your passenger' : `your ${l.passengers} passengers`} never got there. The company counts this as a failed flight.`, rank],
  }
  return {
    subject: 'Loss of ship and life',
    body: [`Your ship was lost on the way to ${l.to}, and ${people} died with it. The company has informed the families. We are glad that you recovered. We cannot overlook this loss of life.`, rank],
  }
}
