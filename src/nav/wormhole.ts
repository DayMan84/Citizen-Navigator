import type { Frame } from '../../electron/services/telemetry'

/** Where a wormhole leads, and when the ship went in. */
export type Wormhole = { to: string | null; since: number }

const SYSTEMS = 'Stanton|Pyro|Nyx|Terra|Castra|Magnus'
/** The game's own name for a jump point has the systems on both sides, like RR_JP_StantonPyro. */
const BETWEEN = new RegExp(`(?:^|_)JP_?(${SYSTEMS})(${SYSTEMS})`, 'i')
const GATE = new RegExp(`(${SYSTEMS}) (?:gateway|jump point)|jump point`, 'i')

/** The jump point the player is at, if any, with the system on its far side. */
export function jumpPoint(f: Pick<Frame, 'locations'>): { to: string | null } | null {
  for (const { id, name } of [...f.locations].reverse()) {
    const between = BETWEEN.exec(id)
    if (between) return { to: between[2][0].toUpperCase() + between[2].slice(1).toLowerCase() }
    const gate = GATE.exec(name)
    if (gate) return { to: gate[1] ?? null }
  }
  return null
}

/** The speed reading counts as stuck while it stays this close, in m/s. */
const STUCK = 0.01
/** And as working again once it is this far off. */
const FREED = 0.5
/** Quantum fuel used while stuck that shows the jump drive is running. */
const USED = 0.002
/** No ship is thrown about like this while its speed stays the same. */
const JOLT_G = 50
const JOLT_MS = 800
/** After a jolt the drive starts using fuel within this long, or it was something else. */
const PROOF_MS = 12_000
/** The pilot's readings can drop out for a moment. */
const GAP_MS = 30_000

/**
 * Notices a trip through a wormhole. The game never says so, but its speed reading sticks on one value from entry
 * to exit while quantum fuel goes down with no quantum travel under way. The location changes well before the
 * exit, so only the speed coming back marks that. Worked out from a recorded jump from Stanton to Pyro.
 */
export class WormholeWatch {
  private stuck: { speed: number; fuel: number } | null = null
  private jolt = 0
  private proven = false
  /** A jolt that came to nothing. Ignored until the ship moves again. */
  private wrong = false
  private heard = 0
  private inside: Wormhole | null = null

  private clear() {
    this.stuck = this.inside = null
    this.jolt = 0
    this.proven = this.wrong = false
    return null
  }

  /** Without a frame the last answer stands, unless the connection is off. */
  update(f: Frame | undefined, connected = true): Wormhole | null {
    if (!f) return connected ? this.inside : this.clear()
    const speed = f.flight?.speed
    const fuel = f.flight?.quantum
    if (f.died || f.qt?.state === 4) return this.clear()
    if (f.vehicle == null || speed == null || fuel == null) {
      return this.inside && f.at - this.heard < GAP_MS ? this.inside : this.clear()
    }
    this.heard = f.at
    if (!this.stuck || Math.abs(speed - this.stuck.speed) > (this.inside ? FREED : STUCK)) {
      this.clear()
      this.stuck = { speed, fuel }
      return null
    }
    const burning = this.stuck.fuel - fuel >= USED
    if (this.inside) {
      this.proven ||= burning
      if (this.proven || f.at - this.jolt < PROOF_MS) return this.inside
      this.inside = null
      this.wrong = true
      return null
    }
    const gate = jumpPoint(f)
    // Sitting still with a full tank says nothing yet. Only what is used from here on counts.
    if (!gate || f.flight?.landed) {
      this.stuck.fuel = fuel
      this.jolt = 0
      return null
    }
    if ((f.flight?.g ?? 0) < JOLT_G) this.jolt = this.jolt && burning ? this.jolt : 0
    else this.jolt ||= f.at
    const jolted = this.jolt > 0 && f.at - this.jolt >= JOLT_MS && !this.wrong
    if (!burning && !jolted) return null
    this.proven = burning
    return (this.inside = { to: gate.to, since: this.jolt || f.at })
  }
}
