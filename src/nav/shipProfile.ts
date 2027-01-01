import type { Frame } from '../../electron/services/telemetry'

/**
 * What the app has learned about how one ship flies, from the game's telemetry. The game's developer terms (section 5)
 * keep telemetry on the player's own device, so a profile is never sent anywhere.
 *
 * The game sends speed, climb, fuel, air density, boost and hull health. It sends no thrust, mass, cargo, pitch or roll.
 * So everything here is what the ship was seen to do, not what it can do.
 */
export type ShipProfile = {
  version: 1
  id: string
  name: string
  updatedAt: number
  /** Seconds and metres flown, and the share of a full hydrogen tank they took. */
  seconds: number; metres: number; hydrogen: number
  /** Rates in m/s² for each speed band, newest last, by what was measured and where. See `rateKey`. */
  rates: Record<string, Record<number, number[]>>
  /** Highest speed seen without boost, by air. */
  top: Partial<Record<Air, number>>
  /** Metres a full quantum tank would last, one for each long jump. */
  quantum: number[]
  /** Metres a second: sinking just before touchdown, and speed when last 100 m up. */
  landings: { sink: number; speed?: number }[]
}

/** How much air the ship is flying through. The bounds are guesses, chosen to keep different handling apart. */
export type Air = 'space' | 'thin' | 'thick'
export const airOf = (density: number): Air => (density < 0.002 ? 'space' : density < 0.3 ? 'thin' : 'thick')

export type Move = 'brake' | 'speedup'
/** `where` is the kind of air, or for straight up and down the world, as every world pulls differently. */
export const rateKey = (move: Move, where: Air | `down:${string}` | `up:${string}`, boost = false) => `${move}/${where}${boost ? '/boost' : ''}`

/** Speed bands in m/s. A ship brakes differently at speed, so each band is learned by itself. */
export const BANDS = [0, 25, 50, 100, 150, 200, 250, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1500, 1700]
/** Runs kept for each band. Old ones drop out, so a ship with new parts is learned again. */
const KEEP = 12
/** Slower changes than this are drifting or easing off, not braking. */
const LEAST = 2
/** Nothing flies like this. It hit something, or the reading is wrong. */
const MOST = 400
const WINDOW_MS = 250
const GAP_MS = 400
/** Hull health under which a ship no longer flies like itself. */
export const DAMAGED = 0.9
/** The thruster lamp on the warning panel is on for a major fault. */
export const damaged = (f: Frame) => (f.hull != null && f.hull < DAMAGED) || (f.thrusterLamp ?? 0) >= 5

export const newProfile = (id: string, name: string): ShipProfile =>
  ({ version: 1, id, name, updatedAt: 0, seconds: 0, metres: 0, hydrogen: 0, rates: {}, top: {}, quantum: [], landings: [] })

const push = <T,>(list: T[], item: T) => { list.push(item); if (list.length > KEEP) list.shift() }
const round = (n: number) => Math.round(n * 100) / 100

type Point = { t: number; v: number }
type Run = { key: string; move: Move; points: Point[] }

/** Watches one stream of speeds and splits it into runs of steady speeding up or slowing down. */
class Runs {
  private recent: Point[] = []
  private run?: Run
  constructor(private done: (run: Run) => void) {}

  /** `where` is undefined while the readings say nothing about the ship. */
  add(t: number, v: number, where: Parameters<typeof rateKey>[1] | undefined, boost: boolean) {
    if (!where) return this.cut()
    this.recent.push({ t, v })
    while (this.recent.length > 2 && t - this.recent[1].t >= WINDOW_MS) this.recent.shift()
    const first = this.recent[0]
    if (t - first.t < WINDOW_MS * 0.8) return
    const slope = ((v - first.v) * 1000) / (t - first.t)
    const move = slope <= -LEAST ? 'brake' : slope >= LEAST ? 'speedup' : undefined
    const key = move && rateKey(move, where, boost)
    if (this.run && this.run.key !== key) this.finish()
    if (!move || !key) return
    if (this.run) this.run.points.push({ t, v })
    else this.run = { key, move, points: [...this.recent] }
  }
  private finish() {
    if (this.run) this.done(this.run)
    this.run = undefined
    // What was before belongs to the other run.
    this.recent = this.recent.slice(-1)
  }
  /** Ends a run that was good up to here. */
  cut() { this.finish(); this.recent = [] }
  /** Forgets a run that can't be trusted. */
  drop() { this.run = undefined; this.recent = [] }
}

/** The moment a run passed a speed. */
function crossing(points: Point[], v: number) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]
    if (a.v !== b.v && (v - a.v) * (v - b.v) <= 0) return a.t + ((b.t - a.t) * (v - a.v)) / (b.v - a.v)
  }
}

/** Adds what a run shows about each band it crossed enough of. */
function learn(profile: ShipProfile, run: Run) {
  const speeds = run.points.map((p) => p.v)
  const low = Math.min(...speeds), high = Math.max(...speeds)
  let news = false
  for (let i = 0; i < BANDS.length - 1; i++) {
    const from = Math.max(BANDS[i], low), to = Math.min(BANDS[i + 1], high)
    // A short piece at the top still counts when it is enough to measure a rate by.
    if (to - from < Math.min(0.4 * (BANDS[i + 1] - BANDS[i]), Math.max(10, 0.05 * to))) continue
    const a = crossing(run.points, from), b = crossing(run.points, to)
    if (a == null || b == null || a === b) continue
    const rate = ((to - from) * 1000) / Math.abs(b - a)
    if (rate > MOST) return news
    push(((profile.rates[run.key] ??= {})[i] ??= []), round(rate))
    news = true
  }
  return news
}

/** Learns from live frames. Give it every frame, whatever the player is doing. */
export class ShipLearner {
  private clock?: number
  private ship?: string
  private level: Runs
  private upright: Runs
  private profile?: ShipProfile
  private fuel?: number
  private master?: number
  private hull?: number
  private settle = 0
  private landed?: boolean
  private sinks: Point[] = []
  private low?: number
  private jump?: { fuel: number; left: number; used: number; gone: number }

  /** `find` gives the profile to write to, and `changed` is called when something was learned. */
  constructor(private find: (id: string, name: string) => ShipProfile, private changed: (p: ShipProfile) => void) {
    const done = (run: Run) => { if (this.profile && learn(this.profile, run)) this.changed(this.profile) }
    this.level = new Runs(done)
    this.upright = new Runs(done)
  }

  /** Forgets the moment, not what was learned. */
  reset() {
    this.level.drop()
    this.upright.drop()
    this.endJump()
    this.clock = this.fuel = this.master = this.hull = this.landed = this.low = undefined
    this.sinks = []
  }

  add(f: Frame, world?: string) {
    const i = f.flight
    const t = f.gameAt ?? f.at
    const id = shipId(f)
    // Only while flying a ship, not driving, walking or being carried.
    if (!i || !id || f.vehicle !== 1 || f.reset) return this.reset()
    const dt = this.clock == null ? 0 : t - this.clock
    if (id !== this.ship || dt < 0 || dt > GAP_MS) this.reset()
    this.ship = id
    const known = this.clock != null
    this.clock = t
    const p = (this.profile = this.find(id, f.ship || id))

    const jumping = f.qt?.state === 4
    this.follow(f, jumping)
    // Changing mode, jumping and taking hits all change the speed by themselves.
    if (jumping || f.modeReady === false || (this.master != null && f.master !== this.master)) this.settle = t + 3000
    const hit = this.hull != null && f.hull != null && f.hull < this.hull - 0.001
    this.master = f.master
    this.hull = f.hull
    if (hit) { this.level.drop(); this.upright.drop(); this.settle = t + 1000 }

    const boost = Boolean(i.boost)
    const flying = !i.landed && !damaged(f) && t >= this.settle
    if (known && !i.landed && !jumping) {
      p.seconds += dt / 1000
      p.metres += (i.speed * dt) / 1000
      // Rising again means refuelling.
      if (this.fuel != null && i.hydrogen < this.fuel) p.hydrogen += this.fuel - i.hydrogen
    }
    this.fuel = i.hydrogen
    const near = i.altitude != null
    const air = airOf(i.density)
    if (flying && !boost && i.speed > (p.top[air] ?? 0)) p.top[air] = round(i.speed)

    // On a slope the pull of the world adds to the thrusters, so near one only fairly level flight counts.
    this.level.add(t, i.speed, flying && (!near || Math.abs(i.climb) < i.speed * 0.4) ? air : undefined, boost)
    const steep = near && world && flying && Math.abs(i.climb) > 3 && Math.abs(i.climb) > i.speed * 0.85
    this.upright.add(t, Math.abs(i.climb), steep ? `${i.climb < 0 ? 'down' : 'up'}:${world}` : undefined, boost)
    this.touch(p, t, i)
  }

  private touch(p: ShipProfile, t: number, i: NonNullable<Frame['flight']>) {
    if (!i.landed) {
      this.sinks.push({ t, v: -i.climb })
      while (this.sinks.length && t - this.sinks[0].t > 1500) this.sinks.shift()
      if (i.radar > 100) this.low = i.speed
    } else if (this.landed === false && this.sinks.length > 1) {
      // The last reading may already be the bump.
      push(p.landings, { sink: round(Math.max(0, ...this.sinks.map((s) => s.v))), ...(this.low != null ? { speed: round(this.low) } : {}) })
      this.changed(p)
      this.low = undefined
      this.sinks = []
    }
    this.landed = i.landed
  }

  private follow(f: Frame, jumping: boolean) {
    const fuel = f.flight?.quantum, left = f.qt?.remaining
    if (!jumping) return this.endJump()
    if (fuel == null || left == null) return
    const j = this.jump
    if (!j || left > j.left || fuel > j.fuel) { this.endJump(); this.jump = { fuel, left, used: 0, gone: 0 } }
    else this.jump = { fuel, left, used: j.used + j.fuel - fuel, gone: j.gone + j.left - left }
  }
  private endJump() {
    const j = this.jump
    this.jump = undefined
    if (!j || !this.profile || j.used < 0.01 || j.gone < 1e6) return
    push(this.profile.quantum, Math.round(j.gone / j.used))
    this.changed(this.profile)
  }
}

export const shipId = (f: Frame) => f.shipClass || f.ship || ''

// ---------------------------------------------------------------- reading

export function quantile(list: number[], q: number) {
  const s = [...list].sort((a, b) => a - b)
  const at = (s.length - 1) * q
  return s[Math.floor(at)] + (s[Math.ceil(at)] - s[Math.floor(at)]) * (at % 1)
}

export type Level = 'good' | 'fair' | 'rough'
export type Estimate = {
  /** How far it usually takes, and how far to allow for. */
  metres: number; most: number
  seconds: number
  level: Level
  /** Runs behind it, on average over the way. */
  runs: number
}
/** Room added to an estimate, however well the runs agree: cargo, damage and flying at an angle don't show in them. */
const MARGIN: Record<Level, number> = { good: 1.1, fair: 1.25, rough: 1.5 }

/**
 * The way needed to change speed between a stop and `speed`. Null until enough of it was seen: at least two runs over
 * most of the distance. Bands without any run borrow from their nearest neighbour, which lowers the confidence.
 */
export function wayFor(profile: ShipProfile | undefined, key: string, speed: number): Estimate | null {
  const bands = profile?.rates[key]
  if (!bands || !(speed > 0) || speed > BANDS.at(-1)!) return null
  const known = Object.keys(bands).map(Number)
  let metres = 0, slow = 0, seconds = 0, seen = 0, runs = 0
  for (let i = 0; i < BANDS.length - 1 && BANDS[i] < speed; i++) {
    const near = known.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a))
    const to = Math.min(speed, BANDS[i + 1])
    // The harder runs show what the ship does when asked to stop. Gentle ones are the pilot's choice.
    const usual = quantile(bands[near], 0.75), gentle = quantile(bands[near], 0.25)
    const way = (to * to - BANDS[i] ** 2) / 2
    metres += way / usual
    slow += way / gentle
    seconds += (to - BANDS[i]) / usual
    if (near === i) { seen += way / usual; runs += (bands[i].length * way) / usual }
  }
  runs /= metres
  const share = seen / metres, spread = slow / metres - 1
  if (share < 0.7 || runs < 2) return null
  const level = share > 0.95 && runs >= 5 && spread < 0.15 ? 'good' : share > 0.8 && runs >= 3 && spread < 0.4 ? 'fair' : 'rough'
  return { metres, most: Math.max(slow, metres * MARGIN[level]), seconds, level, runs }
}

export type Cue = { stage: 'soon' | 'now' | 'late'; stop: Estimate; /** Metres to go, as the card shows it elsewhere. */ away: number; /** Straight down, so the ground is what counts. */ ground: boolean }

/** Seconds to read the cue and act on it. */
const REACT_S = 2

/**
 * When to start slowing down. `way` is the distance to the destination in metres, how fast it shrinks and how far out
 * the position may be. Without one, only a straight drop to the ground is judged. Null when there is nothing to say,
 * or not enough is known to say it.
 */
export function brakeCue(profile: ShipProfile | undefined, f: Frame, world: string | undefined, way: { metres: number; closing: number; drift: number } | null): Cue | null {
  const i = f.flight
  if (!i || f.vehicle !== 1 || i.landed || f.qt?.state === 4 || damaged(f)) return null
  const sink = -i.climb
  const judge = (key: string, speed: number, away: number, room: number, ground: boolean): Cue | null => {
    const stop = wayFor(profile, key, speed)
    if (!stop) return null
    const stage = room < stop.metres ? 'late' : room < stop.most + speed * REACT_S ? 'now' : room < stop.most * 1.2 + speed * (REACT_S + 5) ? 'soon' : null
    return stage && { stage, stop, away, ground }
  }
  if (world && i.altitude != null && i.radar >= 0 && sink > 15 && sink > i.speed * 0.85) return judge(rateKey('brake', `down:${world}`), sink, i.radar, i.radar, true)
  // Flying past, or a position too vague to brake by, is no reason to call out.
  if (!way || i.speed < 30 || way.closing < i.speed * 0.8 || way.drift > way.metres * 0.3) return null
  return judge(rateKey('brake', airOf(i.density)), i.speed, way.metres, way.metres - way.drift, false)
}

/** How fast a distance shrinks, from readings over the last second or so. */
export class Closing {
  private seen: { at: number; id: string; metres: number }[] = []
  update(at: number, id: string | undefined, metres: number | null | undefined) {
    if (!id || metres == null) { this.seen = []; return 0 }
    const last = this.seen.at(-1)
    if (last && (last.id !== id || at - last.at > 1500 || at < last.at)) this.seen = []
    if (!this.seen.length || last?.at !== at) this.seen.push({ at, id, metres })
    while (this.seen.length > 2 && at - this.seen[1].at >= 1000) this.seen.shift()
    const first = this.seen[0]
    return at - first.at >= 800 ? ((first.metres - metres) * 1000) / (at - first.at) : 0
  }
}

const numbers = (v: unknown): v is number[] => Array.isArray(v) && v.length <= KEEP && v.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
/** Whether something read back from storage is a profile this version can use. */
export function isProfile(v: unknown): v is ShipProfile {
  const p = v as ShipProfile
  return !!p && p.version === 1 && typeof p.id === 'string' && typeof p.name === 'string' &&
    [p.updatedAt, p.seconds, p.metres, p.hydrogen].every(Number.isFinite) && !!p.rates && !!p.top && typeof p.top === 'object' &&
    Object.values(p.rates).every((b) => !!b && Object.values(b).every((l) => numbers(l) && l.length > 0)) && numbers(p.quantum) &&
    Array.isArray(p.landings) && p.landings.every((l) => l && Number.isFinite(l.sink))
}
