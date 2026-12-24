import type { Frame } from '../../electron/services/telemetry'
import { resolve } from './telemetry'
import type { Wormhole } from './wormhole'

/** Where the quantum drive is set to go. The figures are only known while travelling. */
export type Trip = { name: string | null; travelling: boolean; progress: number; speed: number | null; /** Set inside a wormhole, where the game gives no progress. */ wormhole?: Wormhole }

/** Speed is measured over this long, as the distance left arrives in small steps. */
const SPEED_MS = 1500

/** Whole percent of a jump under way. Never 100, as the last stretch is slow and the game says when it is over. */
export const jumpPercent = (progress: number) => Math.max(0, Math.min(99, Math.floor(progress * 100 + 1e-6)))

/** The name the game gives a destination, or ours if the game sent an internal one. */
export function targetName(f: Frame): string | null {
  const target = f.qt?.target
  if (!target) return null
  return target.name && !/[<>=@_]/.test(target.name) ? target.name : resolve(target)?.name ?? null
}

/** Follows a jump from the distance left. The game itself reports a speed of zero while travelling. */
export class TripMeter {
  private key: string | null = null
  private total = 0
  private samples: { at: number; left: number }[] = []

  update(f: Frame | undefined): Trip | null {
    const qt = f?.qt
    const name = f ? targetName(f) : null
    if (!f || qt?.state !== 4) {
      this.key = null
      return name ? { name, travelling: false, progress: 0, speed: null } : null
    }
    const left = qt.remaining
    const key = qt.target?.id || name || ''
    // A new leg starts with a new destination, or further to go than before.
    if (this.key !== key || (left != null && left > (this.samples.at(-1)?.left ?? left) + 1e6)) {
      this.key = key
      this.total = 0
      this.samples = []
    }
    if (left == null || left < 0) return { name, travelling: true, progress: 0, speed: null }
    this.total = Math.max(this.total, left)
    if (f.at !== this.samples.at(-1)?.at) this.samples.push({ at: f.at, left })
    while (this.samples.length > 2 && f.at - this.samples[1].at >= SPEED_MS) this.samples.shift()
    const first = this.samples[0]
    const ms = f.at - first.at
    return {
      name, travelling: true,
      progress: this.total ? 1 - left / this.total : 0,
      speed: ms >= 400 ? Math.max(0, ((first.left - left) * 1000) / ms) : null,
    }
  }
}
