/**
 * Who killed the player, from Game.log.
 *
 * The old <Actor Death> lines ended with 4.3. Two others still give a name: <Vehicle Destroyed>, matched by vehicle id
 * to the death line that follows it, and the notice "X committed Homicide against you", where the law records the crime.
 * A death on foot where no law applies names nobody.
 *
 * The formats come from another open source reader, tested on 5.0 logs: https://github.com/Signal-Thread/OrbitOS/pull/8
 */
export type DeathEvent =
  /** Another player killed the player. */
  | { type: 'killed'; killer: string; at: number }
  /** Another player destroyed a ship, or committed a crime against the player, close enough to be in the log. */
  | { type: 'seen'; handle: string; at: number }

const STAMP = /^<(\d{4}-\d\d-\d\dT[\d:.]+Z)>/
const OWN_NAME = /User Login Success - Handle\[([^\]]+)\]|nickname="([^"]+)"\s+playerGEID=/
const DESTROYED = /<Vehicle Destroyed> Vehicle '[^']*' \[(\d+)\].*? killer '([^']*)' \[(\d+)\]/
const DEAD = /<\[ActorState\] Dead>.*?Actor '([^']+)'(?:.*?ejected from zone '[^']*' \[(\d+)\])?/
const CRIME = /<SHUDEvent_OnNotification> Added notification "\s*(\S+) committed (.+?) against you/
/** One kill can be in the log twice, once for the ship and once for the crime. */
const SAME_KILL_MS = 30_000

export class DeathLog {
  private me = ''
  private destroyed = new Map<string, string>()
  private last = { killer: '', at: 0 }

  /** The player's own name is only written near the start of the log. */
  learnName(text: string) {
    for (const m of text.matchAll(new RegExp(OWN_NAME, 'g'))) this.me = m[1] ?? m[2]
  }

  private killed(killer: string, at: number): DeathEvent[] {
    if (killer === this.me) return []
    if (this.last.killer === killer && Math.abs(at - this.last.at) < SAME_KILL_MS) return []
    this.last = { killer, at }
    return [{ type: 'killed', killer, at }]
  }

  line(line: string): DeathEvent[] {
    const stamp = STAMP.exec(line)
    const at = stamp ? Date.parse(stamp[1]) : NaN
    if (!Number.isFinite(at)) return []
    this.learnName(line)

    const ship = DESTROYED.exec(line)
    if (ship) {
      const [, vehicle, killer, killerId] = ship
      // An entity's name ends in its own id. A player's does not.
      if (killerId === '0' || !killer || /\s/.test(killer) || killer.endsWith('_' + killerId)) return []
      this.destroyed.delete(vehicle)
      this.destroyed.set(vehicle, killer)
      if (this.destroyed.size > 64) this.destroyed.delete(this.destroyed.keys().next().value!)
      return killer === this.me ? [] : [{ type: 'seen', handle: killer, at }]
    }
    const dead = DEAD.exec(line)
    if (dead) {
      this.me ||= dead[1]
      const killer = dead[2] && this.destroyed.get(dead[2])
      return killer && killer !== dead[1] ? this.killed(killer, at) : []
    }
    const crime = CRIME.exec(line)
    if (!crime) return []
    return /homicide|murder/i.test(crime[2]) ? this.killed(crime[1], at) : [{ type: 'seen', handle: crime[1], at }]
  }
}
