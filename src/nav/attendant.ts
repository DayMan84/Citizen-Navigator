import { moodOf, type Happening, type Trip } from './passengers'

/** The moments a flight attendant has something to say. `src/sounds/crew/README.md` tells what each one is. */
export const MOMENTS = [
  'welcome', 'transfer', 'boarded', 'seatbelt-on', 'seatbelt-off', 'seatbelt-again', 'takeoff-no-sign', 'landing-no-sign', 'hard-turn',
  'quantum', 'quantum-again', 'halfway-upset', 'interdiction', 'jump', 'approach', 'hard-landing', 'disembark', 'early', 'late',
  'air-off', 'air-on', 'complaints', 'cabin-clear', 'chat',
] as const
export type Moment = (typeof MOMENTS)[number]
/** A line to say. It is dropped if others keep it waiting for longer than `forS` seconds. */
export type Cue = { moment: Moment; tags: string[]; forS: number; /** Said instead by an attendant without a line for it. */ or?: Moment; /** Cuts off whatever is being said. */ urgent?: boolean }

export type Look = {
  at: number
  /** At the controls of the ship the passengers are in. */
  piloting: boolean
  sign: boolean
  travelling: boolean
  /** Metres left of the quantum jump. */
  left?: number
  /** Seconds left of it. */
  eta?: number
  speed?: number
  system?: string
  /** Metres to the destination, or null while unknown. */
  toGo: number | null
}

/** A jump that ends with more than this share of it left was cut short. */
const CUT_SHARE = 0.1
const CUT_M = 5e6
/** Close enough to the destination to be on the approach: around the same world, but not another planet. */
const NEAR_M = 5e7
/** How long after a jump the position may take to come back. */
const FIX_MS = 15_000
/** A game that reports the end of a jump for less than this has not ended it. */
const SETTLE_MS = 1000
/** Touching down faster than this is a hard landing. A guess, in m/s. */
export const HARD_MS = 8
const TOUCH_MS = 500
/** The same announcement is not made twice within this time. */
const AGAIN_MS = 120_000
/** Small talk only comes when nothing was said for this long. */
const QUIET_MS = 30_000
const CHAT_CHANCE = 0.6
/** After how many flights in one sitting the attendant sighs. */
const SITTING = 3

/** Listens to a flight and says when the flight attendant speaks. It only ever talks, and changes nothing. */
export class Attendant {
  private key = ''
  private said = new Map<Moment, number>()
  private spokeAt = 0
  private last?: Look
  private jump: { total: number; left: number } | null = null
  private ended: { at: number; cut: boolean } | null = null
  private crossed: { at: number; speed?: number } | null = null
  private speeds: { at: number; speed: number }[] = []
  /** Seconds after take-off for small talk, or null for none. */
  private chatS: number | null = null
  private flights = 0

  constructor(private random = Math.random) {}

  private clear() {
    this.said.clear()
    this.jump = this.ended = this.crossed = this.chatS = null
    this.speeds = []
    this.last = undefined
    this.spokeAt = 0
  }

  frame(t: Trip, now: Look, happened: Happening[]): Cue[] {
    const out: Cue[] = []
    const cue = (moment: Moment, forS: number, more: Pick<Cue, 'or' | 'urgent'> = {}) => {
      out.push({ moment, tags: [t.shipName, now.system ?? ''], forS, ...more })
      this.said.set(moment, now.at)
      this.spokeAt = now.at
    }
    const recently = (m: Moment) => now.at - (this.said.get(m) ?? -Infinity) < AGAIN_MS

    const key = `${t.startedAt}:${t.offer.id}:${t.transfers ?? 0}`
    if (key !== this.key) {
      this.key = key
      this.clear()
      // Not for a flight that goes on after the app was closed.
      if (t.stage === 'boarding' && t.doneS < 2) t.transfers ? cue('transfer', 30, { or: 'welcome' }) : cue('welcome', 30)
    }
    const was = this.last
    this.last = now
    if (happened.some((h) => h.kind === 'complaints')) cue('complaints', 30)
    if (t.failure) return out

    if (happened.some((h) => h.kind === 'boarded') && !now.sign) cue('boarded', 20)
    if (t.stage === 'ready' && now.sign && !this.said.has('seatbelt-on')) cue('seatbelt-on', 60)
    const flying = t.stage === 'flying' && !t.parked
    if (flying && was?.sign && !now.sign && !recently('seatbelt-off')) cue('seatbelt-off', 20)

    if (flying && t.sinceMoveS > 10 && was && !was.sign && now.sign && !recently('seatbelt-again')) cue('seatbelt-again', 20)

    for (const h of happened) {
      if (h.kind === 'fault' && h.what === 'turn' && !recently('hard-turn')) cue('hard-turn', 10)
      if (h.kind === 'fault' && h.what === 'takeoff') cue('takeoff-no-sign', 20)
      if (h.kind === 'fault' && h.what === 'landing') cue('landing-no-sign', 30)
      if (h.kind === 'airOff') cue('air-off', 15, { urgent: true })
      if (h.kind === 'airOn') cue('air-on', 15)
      if (h.kind === 'takeoff' && this.chatS == null) this.chatS = this.random() < CHAT_CHANCE ? (0.3 + 0.3 * this.random()) * (t.offer.etaS ?? 600) : Infinity
      // The game's speed is already zero in the frame that says the ship is down.
      if (h.kind === 'landed' && Math.max(0, ...this.speeds.filter((s) => now.at - s.at <= TOUCH_MS).map((s) => s.speed)) > HARD_MS) cue('hard-landing', 30)
    }
    if (t.stage === 'unloading' && !this.said.has('disembark')) cue('disembark', 60)
    if (happened.some((h) => h.kind === 'arrived' && h.change > 0)) cue('early', 60)
    if (flying && t.lateCost && !this.said.has('late')) cue('late', 30)
    if (!now.piloting || !flying) {
      if (!flying) this.jump = this.ended = this.crossed = null
      this.speeds = []
      return out
    }
    if (now.speed != null) this.speeds = [...this.speeds.filter((s) => now.at - s.at <= TOUCH_MS), { at: now.at, speed: now.speed }]

    // The location changes inside the tunnel, where the speed reading sticks on one value. It comes loose at the exit.
    if (was?.system && now.system && was.system !== now.system) this.crossed = { at: now.at, speed: now.speed }
    if (this.crossed && Math.abs((now.speed ?? 0) - (this.crossed.speed ?? 0)) > 0.5) {
      this.crossed = null
      cue('jump', 30)
    }

    if (now.travelling) {
      this.ended = null
      if (!this.jump) {
        this.jump = { total: 0, left: 0 }
        if (recently('interdiction')) cue('quantum-again', 15, { or: 'quantum' })
        else if (!recently('quantum')) cue('quantum', 15)
      }
      if (now.left != null && now.left >= 0) {
        // A new leg has further to go than the end of the one before.
        if (now.left > this.jump.left + 1e6) this.jump.total = now.left
        const before = this.jump.left
        this.jump.left = now.left
        const half = this.jump.total / 2
        if (before > half && now.left <= half && (now.eta ?? Infinity) > 20 && !this.said.has('halfway-upset') && !['Happy', 'Uncomfortable'].includes(moodOf(t))) cue('halfway-upset', 10)
      }
    } else if (this.jump) {
      this.ended ??= { at: now.at, cut: this.jump.left > Math.max(CUT_M, this.jump.total * CUT_SHARE) }
      const since = now.at - this.ended.at
      if (since >= SETTLE_MS && this.ended.cut) {
        cue('interdiction', 10, { urgent: true })
        this.jump = this.ended = null
      } else if (since >= SETTLE_MS && (now.toGo != null || since > FIX_MS)) {
        if (now.toGo != null && now.toGo < NEAR_M && !this.said.has('approach')) cue('approach', 30)
        this.jump = this.ended = null
      }
    }

    if (this.chatS != null && (t.flownS ?? 0) >= this.chatS && !out.length && now.at - this.spokeAt > QUIET_MS && !t.airOff && !recently('interdiction') && !this.said.has('approach') && !(now.toGo != null && now.toGo < NEAR_M)) {
      this.chatS = Infinity
      cue('chat', 5)
    }
    return out
  }

  /** The flight is over and nobody is aboard any more. */
  over(t: Trip, failed: boolean): Cue[] {
    this.key = ''
    this.clear()
    if (failed || ++this.flights % SITTING) return []
    return [{ moment: 'cabin-clear', tags: [t.shipName], forS: 60 }]
  }
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
/** How often a line marked as rare is said in place of the usual ones. */
export const RARE_CHANCE = 0.05
/** `approach.pyro-2` is the second line for the approach in Pyro, and `disembark-rare` one that is seldom said. */
export function lineOf(file: string) {
  const [, moment, tag, rare] = /([a-z-]+?)(?:\.([a-z0-9]+))?(-rare)?(?:-\d+)?\.mp3$/.exec(file.split('/').at(-1)!) ?? []
  return moment ? { moment, tag, rare: Boolean(rare) } : null
}
/** The recording for a cue out of one attendant's files. `used` lists the ones played, latest last. */
export function pickLine(files: string[], cue: Pick<Cue, 'moment' | 'tags' | 'or'>, used: string[], random = Math.random): string | undefined {
  const fits = files.map((file) => ({ file, ...lineOf(file) })).filter((l) => l.moment === cue.moment)
  const special = fits.filter((l) => l.tag && cue.tags.some((t) => plain(t).includes(l.tag!)))
  const all = special.length ? special : fits.filter((l) => !l.tag)
  const usual = all.filter((l) => !l.rare), rare = all.filter((l) => l.rare)
  const choice = (rare.length && (!usual.length || random() < RARE_CHANCE) ? rare : usual).map((l) => l.file)
  const fresh = choice.filter((f) => !used.includes(f))
  if (!choice.length && cue.or) return pickLine(files, { moment: cue.or, tags: cue.tags }, used, random)
  if (fresh.length) return fresh[Math.floor(random() * fresh.length)]
  // All were heard: the one that is longest ago.
  return choice.sort((a, b) => used.lastIndexOf(a) - used.lastIndexOf(b))[0]
}
