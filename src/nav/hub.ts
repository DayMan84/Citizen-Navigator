import type { Frame } from '../../electron/services/telemetry'
import { isGroundVehicle } from './mode'
import { currentStation } from './station'
import { resolve } from './telemetry'

/** At a space station or in a main city, where the game has a mini map of its own. */
export const atHub = (f: Frame) =>
  Boolean(f.actor) && f.qt?.state !== 4 &&
  (Boolean(currentStation(f)) || f.locations.some((l) => resolve(l)?.poiType === 'Landing Zone'))

/** Being somewhere else on foot has to last this long, so a wrong report or two doesn't open the card. */
const LEAVE_MS = 10_000
/** Busy menus, like a hangar lift's, can stop the game saying where the player is, or anything at all. That is not leaving. */
export const GAP_MS = 30_000

/** Whether the game says where the player is. */
export const placed = (f?: Frame) => Boolean(f?.actor && f.locations.length)
/** Just after a title would have come up, so one that does is always waited for. */
const AFTER_TITLE_MS = 500
/** A ship has to stay down this long, so a bounce or a brief touch doesn't fold the card. */
const LANDED_MS = 2000

/** Decides when the flight card folds up: on settling in at a hub, once its title has gone. */
export class HubFold {
  folded = false
  private place: string | null = null
  private since = 0
  /** The hub the game last named, flying or not, and since when. Its title counts from here. */
  private near: string | null = null
  private nearSince = 0
  private left = 0
  private heard = 0
  private started = false

  /** Forgets the place, for when the readings have been gone too long. */
  open() {
    this.folded = false
    this.place = null
    this.left = 0
  }

  /** `titleEnds` is when the last title fades, and `delayMs` how long titles wait before they show. */
  update(f: Frame, delayMs: number, titleEnds: number): boolean {
    // Flying past a hub is not being there, but a ship set down at one is.
    const landed = f.vehicle != null && !isGroundVehicle(f) && Boolean(f.flight?.landed)
    const piloting = (f.vehicle != null && !landed) || f.qt?.state === 4
    const there = atHub(f)
    // Once folded, getting in or out of a seat changes nothing.
    const hub = !piloting && there && f.locomotion !== 2 && (landed || this.folded || f.locomotion !== 3)
    const name = there ? f.locations.map((l) => l.id || l.name).join('|') : null
    if (name !== this.near) [this.near, this.nearSince] = [name, f.at]
    const place = hub ? name : null
    if (placed(f)) this.heard = f.at
    if (this.folded) {
      if (hub) this.left = 0
      else if (piloting) this.folded = false
      else if (!placed(f)) this.folded = f.at - this.heard < GAP_MS
      else if (!this.left) this.left = f.at
      else if (f.at - this.left >= LEAVE_MS) this.folded = false
      if (!this.folded) [this.place, this.left] = [null, 0]
    } else if (!place) this.place = null
    else {
      if (place !== this.place) [this.place, this.since] = [place, f.at]
      // Already here when the overlay started: there is no title to wait for.
      const wait = this.started ? delayMs + AFTER_TITLE_MS : 0
      // The title came up on the way in, so a landing only has to last.
      const ready = landed ? f.at - this.nearSince >= wait && f.at - this.since >= Math.min(wait, LANDED_MS) : f.at - this.since >= wait
      if (ready && f.at >= titleEnds) this.folded = true
    }
    if (f.actor && f.locations.length) this.started = true
    return this.folded
  }
}
