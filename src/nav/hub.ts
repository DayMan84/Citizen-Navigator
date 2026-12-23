import type { Frame } from '../../electron/services/telemetry'
import { currentStation } from './station'
import { resolve } from './telemetry'

/** At a space station or in a main city, where the game has a mini map of its own. */
export const atHub = (f: Frame) =>
  Boolean(f.actor) && f.qt?.state !== 4 &&
  (Boolean(currentStation(f)) || f.locations.some((l) => resolve(l)?.poiType === 'Landing Zone'))

/** Leaving has to last this long, so a gap in the game's reports doesn't open the card. */
const LEAVE_MS = 2000
/** Just after a title would have come up, so one that does is always waited for. */
const AFTER_TITLE_MS = 500

/** Decides when the flight card folds up: on settling in at a hub, once its title has gone. */
export class HubFold {
  folded = false
  private place: string | null = null
  private since = 0
  private left = 0
  private started = false

  /** `titleEnds` is when the last title fades, and `delayMs` how long titles wait before they show. */
  update(f: Frame, delayMs: number, titleEnds: number): boolean {
    // Flying past a hub or touching down is not disembarking.
    const piloting = f.vehicle != null || f.qt?.state === 4
    const hub = !piloting && f.locomotion !== 2 && f.locomotion !== 3 && atHub(f)
    const place = hub ? f.locations.map((l) => l.id || l.name).join('|') : null
    if (this.folded) {
      if (hub) this.left = 0
      else if (piloting) this.folded = false
      else if (!this.left) this.left = f.at
      else if (f.at - this.left >= LEAVE_MS) this.folded = false
      if (!this.folded) [this.place, this.left] = [null, 0]
    } else if (!place) this.place = null
    else {
      if (place !== this.place) [this.place, this.since] = [place, f.at]
      // Already here when the overlay started: there is no title to wait for.
      const wait = this.started ? delayMs + AFTER_TITLE_MS : 0
      if (f.at - this.since >= wait && f.at >= titleEnds) this.folded = true
    }
    if (f.actor && f.locations.length) this.started = true
    return this.folded
  }
}
