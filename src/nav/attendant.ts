import { PASS_GOOD, PASS_POOR, moodOf, nextSight, type Happening, type Trip } from './passengers'

/** The moments a flight attendant has something to say. `src/sounds/crew/README.md` tells what each one is. */
export const MOMENTS = [
  'welcome', 'transfer', 'boarded', 'seatbelt-on', 'seatbelt-off', 'seatbelt-again', 'takeoff-no-sign', 'landing-no-sign', 'hard-turn',
  'quantum', 'quantum-next', 'quantum-again', 'halfway-upset', 'interdiction', 'jump', 'approach', 'hard-landing', 'disembark', 'early', 'late',
  'air-off', 'air-on', 'complaints', 'cabin-clear', 'chat',
  'tour-welcome', 'sight-ahead', 'sight-look', 'sight-port', 'sight-starboard', 'pass-high', 'pass-low', 'pass-fast', 'pass-slow', 'pass-side', 'pass-good', 'pass-poor', 'tour-home',
] as const
export type Moment = (typeof MOMENTS)[number]
/** A line to say. It is dropped if others keep it waiting for longer than `forS` seconds. */
export type Cue = { moment: Moment; tags: string[]; forS: number; /** Said instead by an attendant without a line for it, the first there is. */ or?: Moment | Moment[]; /** Cuts off whatever is being said. */ urgent?: boolean; /** What it tells about, by its number on the tour. */ sight?: number }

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
  /** Close to a place a quantum drive can be set to, where jumps end by themselves. Null while unknown. */
  atMarker?: () => boolean | null
  /** A party group, on a pilot who has flown a few flights in a row. */
  party?: boolean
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
/** A jump has to last this long before it is announced, and to have this many seconds left. The line takes longer than a hop. */
const HOP_MS = 2500
const HOP_LEFT_S = 15
/** Shorter jumps are not worth an interdiction, and the last distance they report says little. */
const CUT_AFTER_MS = 5000
/** Seconds a jump must have left for small talk, so it is over before the ship arrives. */
const CHAT_LEFT_S = 40
/** Touching down faster than this is a hard landing: the average speed just before, in m/s. A guess. 8 at the peak was too strict. */
export const HARD_MS = 12
const TOUCH_MS = 500
/** The same announcement is not made twice within this time. */
const AGAIN_MS = 120_000
const JUST_MS = 15_000
/** Small talk only comes when nothing was said for this long. */
const QUIET_MS = 30_000
const CHAT_CHANCE = 0.6
/** What is said of a sight can take a minute and a half, and the lines after it wait for that. */
const LONG_S = 100
/** After how many flights in one sitting the attendant sighs. */
const SITTING = 3

/** Listens to a flight and says when the flight attendant speaks. It only ever talks, and changes nothing. */
export class Attendant {
  private key = ''
  private said = new Map<Moment, number>()
  private spokeAt = 0
  private last?: Look
  private jump: { at: number; total: number; left: number; told: boolean } | null = null
  private ended: { at: number; cut: boolean } | null = null
  private crossed: { at: number; speed?: number } | null = null
  private speeds: { at: number; speed: number }[] = []
  /** Seconds after take-off for small talk, or null for none. */
  private chatS: number | null = null
  private flights = 0
  /** There were still sights of a tour to see. */
  private touring = false

  constructor(private random = Math.random) {}

  private clear() {
    this.said.clear()
    this.jump = this.ended = this.crossed = this.chatS = null
    this.speeds = []
    this.last = undefined
    this.touring = false
    this.spokeAt = 0
  }

  frame(t: Trip, now: Look, happened: Happening[]): Cue[] {
    const out: Cue[] = []
    const cue = (moment: Moment, forS: number, more: Pick<Cue, 'or' | 'urgent' | 'sight'> = {}, about: string[] = []) => {
      out.push({ moment, tags: [...about, t.shipName, now.system ?? '', ...(now.party ? ['party'] : [])], forS, ...more })
      this.said.set(moment, now.at)
      this.spokeAt = now.at
    }
    const recently = (m: Moment) => now.at - (this.said.get(m) ?? -Infinity) < AGAIN_MS

    const key = `${t.startedAt}:${t.offer.id}:${t.transfers ?? 0}`
    if (key !== this.key) {
      this.key = key
      this.clear()
      // Not for a flight that goes on after the app was closed.
      if (t.stage === 'boarding' && t.doneS < 2) t.transfers ? cue('transfer', 30, { or: 'welcome' }) : t.offer.tour ? cue('tour-welcome', 30, { or: 'welcome' }, [t.offer.tour.name]) : cue('welcome', 30)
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
      // Each drop out of NAV is remarked on, unless the line has only just been said.
      if (h.kind === 'drop' && now.at - (this.said.get('hard-turn') ?? -Infinity) > JUST_MS) cue('hard-turn', 10)
      if (h.kind === 'fault' && h.what === 'takeoff') cue('takeoff-no-sign', 20)
      if (h.kind === 'fault' && h.what === 'landing') cue('landing-no-sign', 30)
      if (h.kind === 'airOff') cue('air-off', 15, { urgent: true })
      if (h.kind === 'airOn') cue('air-on', 15)
      if (h.kind === 'takeoff' && this.chatS == null) this.chatS = now.party || this.random() < CHAT_CHANCE ? (0.3 + 0.3 * this.random()) * (t.offer.etaS ?? 600) : Infinity
      // The game's speed is already zero in the frame that says the ship is down.
      if (h.kind === 'landed') {
        const speeds = this.speeds.filter((s) => now.at - s.at <= TOUCH_MS).map((s) => s.speed)
        if (speeds.length && speeds.reduce((a, b) => a + b) / speeds.length > HARD_MS) cue('hard-landing', 30)
      }
    }
    if (t.offer.tour) {
      const { name, sights } = t.offer.tour
      for (const h of happened) {
        if (!('sight' in h)) continue
        const { name: sight, pass, told } = sights[h.sight], side = pass?.side ?? told, tags = [sight, name]
        if (h.kind === 'ahead') cue('sight-ahead', 20, {}, tags)
        if (h.kind === 'look') side ? cue(`sight-${side}`, 20, { or: 'sight-look', sight: h.sight }, tags) : cue('sight-look', 20, { sight: h.sight }, tags)
        if (h.kind === 'off') cue(`pass-${h.what}`, 12, {}, tags)
        if (h.kind === 'seen' && h.accuracy != null && (h.accuracy >= PASS_GOOD || h.accuracy < PASS_POOR)) cue(h.accuracy >= PASS_GOOD ? 'pass-good' : 'pass-poor', LONG_S, {}, tags)
      }
      const left = nextSight(t) >= 0
      if (this.touring && !left && flying) cue('tour-home', LONG_S, {}, [name])
      this.touring = left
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
      this.jump ??= { at: now.at, total: 0, left: 0, told: false }
      if (!this.jump.told && now.at - this.jump.at >= HOP_MS) {
        this.jump.told = true
        if ((now.eta ?? Infinity) < HOP_LEFT_S) { /* Over before the line is. */ }
        else if (recently('interdiction')) cue('quantum-again', 5, { or: 'quantum' })
        // The whole announcement is for the first jump of a flight.
        else if (!this.said.has('quantum')) cue('quantum', 5)
        else if (!recently('quantum') && !recently('quantum-next')) cue('quantum-next', 5, { or: ['quantum-again', 'quantum'] })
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
      this.ended ??= { at: now.at, cut: now.at - this.jump.at >= CUT_AFTER_MS && this.jump.left > Math.max(CUT_M, this.jump.total * CUT_SHARE) }
      const since = now.at - this.ended.at
      // Near a marker the jump has simply arrived, whatever distance the game gave last.
      const marker = this.ended.cut && since >= SETTLE_MS ? now.atMarker?.() ?? null : null
      if (marker) this.ended.cut = false
      if (since >= SETTLE_MS && this.ended.cut) {
        if (marker == null && since < CUT_AFTER_MS) return out
        cue('interdiction', 10, { urgent: true })
        this.jump = this.ended = null
      } else if (since >= SETTLE_MS && (now.toGo != null || since > FIX_MS)) {
        if (now.toGo != null && now.toGo < NEAR_M && !this.said.has('approach')) cue('approach', 30)
        this.jump = this.ended = null
      }
    }

    if (this.chatS != null && (t.flownS ?? 0) >= this.chatS && !out.length && now.at - this.spokeAt > QUIET_MS && !t.airOff && !(now.travelling && (now.eta ?? Infinity) < CHAT_LEFT_S) && !this.ended && !recently('interdiction') && !this.said.has('approach') && !(now.toGo != null && now.toGo < NEAR_M)) {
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
  // Most recordings about a sight name no side. They come before a general line that does.
  if (!special.length && (cue.moment === 'sight-port' || cue.moment === 'sight-starboard') && files.some((f) => { const l = lineOf(f); return l?.moment === 'sight-look' && l.tag && cue.tags.some((t) => plain(t).includes(l.tag!)) })) return pickLine(files, { moment: 'sight-look', tags: cue.tags }, used, random)
  const all = special.length ? special : fits.filter((l) => !l.tag)
  const usual = all.filter((l) => !l.rare), rare = all.filter((l) => l.rare)
  const choice = (rare.length && (!usual.length || random() < RARE_CHANCE) ? rare : usual).map((l) => l.file)
  const fresh = choice.filter((f) => !used.includes(f))
  if (!choice.length && cue.or) {
    const [moment, ...or] = [cue.or].flat()
    return moment && pickLine(files, { moment, tags: cue.tags, or }, used, random)
  }
  if (fresh.length) return fresh[Math.floor(random() * fresh.length)]
  // All were heard: the one that is longest ago.
  return choice.sort((a, b) => used.lastIndexOf(a) - used.lastIndexOf(b))[0]
}
