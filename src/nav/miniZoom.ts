/** Radar height jumps with every rock and ridge below, so the zoom follows its average over about this long. */
const STEADY_MS = 1500
/** Radar drops out for moments at a time. The last height counts for this long. */
const HOLD_MS = 5000
/** Smaller changes of scale than this are not worth moving for. */
const IGNORE = Math.log(1.08)

/** Radar height steadied for zooming: no jitter over rough ground, and no reaction to a missed reading. */
export class SteadyHeight {
  private height: number | null = null
  private read = 0
  private seen = 0

  /** Null when there has been no height for a while. */
  update(radar: number | undefined, now: number) {
    if (this.height != null && now - this.seen > HOLD_MS) this.height = null
    if (radar != null && Number.isFinite(radar) && radar >= 0) {
      // In proportion, so 50 m matters close to the ground and not from high up.
      const log = Math.log(radar + 100)
      this.height = this.height == null ? log : this.height + (log - this.height) * (1 - Math.exp(-(now - this.read) / STEADY_MS))
      this.seen = now
    }
    this.read = now
    return this.height == null ? null : Math.exp(this.height) - 100
  }
  clear() { this.height = null }
}

/** Keeps a goal until the wanted scale is clearly different. */
export const settledGoal = (goal: number, wanted: number) => (Math.abs(Math.log(wanted / goal)) < IGNORE ? goal : wanted)

/** Zoom that speeds up and slows down gently, and never overshoots. Works in proportions, so each doubling feels the same. */
export class Glide {
  private speed = 0
  constructor(public scale: number) {}
  jump(scale: number) {
    this.scale = scale
    this.speed = 0
  }
  /** Moves towards the goal. `pace` is how quickly, per second. True once it is there. */
  step(goal: number, ms: number, pace: number) {
    // Right for any frame rate, as the game can leave the card few frames. A long stall is not made up in one go.
    const dt = Math.min(ms, 250) / 1000
    const gap = Math.log(this.scale / goal)
    const push = (this.speed + pace * gap) * dt
    const fade = Math.exp(-pace * dt)
    this.scale = goal * Math.exp((gap + push) * fade)
    this.speed = (this.speed - pace * push) * fade
    if (Math.abs(Math.log(this.scale / goal)) > 0.001 || Math.abs(this.speed) > 0.005) return false
    this.jump(goal)
    return true
  }
}
