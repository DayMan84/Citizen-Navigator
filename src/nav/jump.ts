import type { Frame } from '../../electron/services/telemetry'
import { resolve } from './telemetry'
import type { Wormhole } from './wormhole'

/** Where the quantum drive is set to go. The figures are only known while travelling. */
export type Trip = { name: string | null; travelling: boolean; /** Share of the time, from 0 to 1. */ progress: number; speed: number | null; /** Set inside a wormhole, where the game gives no progress. */ wormhole?: Wormhole }

/** Speed is measured over this long, as the distance left arrives in small steps. */
const SPEED_MS = 1500

/** Whole percent of a jump under way. Never 100, as the game says when it is over. */
export const jumpPercent = (progress: number) => Math.max(0, Math.min(99, Math.floor(progress * 100 + 1e-6)))

/** The name the game gives a destination, or ours if the game sent an internal one. */
export function targetName(f: Frame): string | null {
  const target = f.qt?.target
  if (!target) return null
  return target.name && !/[<>=@_]/.test(target.name) ? target.name : resolve(target)?.name ?? null
}

/** A gap in the telemetry longer than this may hide the start of another jump. */
const GAP_MS = 60_000
/** The start of a jump is remembered in steps of this. */
const CURVE_MS = 200

/**
 * Follows a jump from the distance left. The game itself reports a speed of zero while travelling.
 *
 * Progress is the share of the time, not of the distance. A drive takes as long to brake as it took to get up to
 * speed, and on a long jump nearly all of that time goes into the last 1% of the way.
 */
export class TripMeter {
  private key: string | null = null
  private total = 0
  private start = 0
  private progress = 0
  private rest: number | null = null
  private samples: { at: number; left: number }[] = []
  /** How far the ship had come at each moment of the first half. Braking is the same in reverse. */
  private curve: { ms: number; metres: number }[] = []

  private clear(key: string | null) {
    this.key = key
    this.total = this.start = this.progress = 0
    this.rest = null
    this.samples = []
    this.curve = []
  }

  /** Milliseconds still to go. Null until the ship moves. */
  private msLeft(left: number, speed: number | null) {
    const { curve } = this
    const top = curve.at(-1)!
    if (left > top.metres) return speed ? top.ms + ((left - top.metres) / speed) * 1000 : null
    const i = curve.findIndex((c) => c.metres >= left)
    if (i <= 0) return curve[0].ms
    const a = curve[i - 1], b = curve[i]
    return a.ms + ((left - a.metres) / (b.metres - a.metres)) * (b.ms - a.ms)
  }

  update(f: Frame | undefined): Trip | null {
    // Nothing arrived for a moment, which says nothing about the jump.
    if (!f) return null
    const qt = f.qt
    const name = targetName(f)
    if (qt?.state !== 4) {
      this.clear(null)
      return name ? { name, travelling: false, progress: 0, speed: null } : null
    }
    const left = qt.remaining
    const key = qt.target?.id || name || ''
    const last = this.samples.at(-1)
    // The distance goes blank a moment before a jump ends, sometimes with the destination.
    if (left == null || left < 0) return { name, travelling: true, progress: !key || key === this.key ? this.progress : 0, speed: null }
    // A new leg starts with a new destination, or further to go than before.
    if (this.key !== key || !last || left > last.left + 1e6 || f.at - last.at > GAP_MS) {
      this.clear(key)
      this.start = f.at
      this.total = left
      this.curve.push({ ms: 0, metres: 0 })
    }
    this.total = Math.max(this.total, left)
    if (f.at !== this.samples.at(-1)?.at) this.samples.push({ at: f.at, left })
    while (this.samples.length > 2 && f.at - this.samples[1].at >= SPEED_MS) this.samples.shift()
    const first = this.samples[0]
    const ms = f.at - first.at
    const speed = ms >= 400 ? Math.max(0, ((first.left - left) * 1000) / ms) : null

    const elapsed = f.at - this.start
    const metres = this.total - left
    const top = this.curve.at(-1)!
    // Not moving yet. The end of the jump will be as slow.
    if (!metres) top.ms = elapsed
    else if (top.metres < this.total / 2 && metres > top.metres && elapsed - top.ms >= CURVE_MS) this.curve.push({ ms: elapsed, metres })
    // With no change in the distance, only the clock moves on.
    const rest = this.rest != null && last?.left === left && this.key === key ? Math.max(0, this.rest - (f.at - last.at)) : this.msLeft(left, speed)
    this.rest = rest
    if (rest != null && metres > 0) this.progress = Math.max(this.progress, elapsed / (elapsed + rest))
    return { name, travelling: true, progress: this.progress, speed }
  }
}
