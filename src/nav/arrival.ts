import type { Frame } from '../../electron/services/telemetry'
import { classifyPoi } from '@/map/poiIcons'
import { currentStation } from './station'
import { airSource, conditions, resolve } from './telemetry'

export type TitleExit = 'fade' | 'invert'
export type TitlePresentation = ArrivalTitle & { exit: TitleExit; /** A letter: the text under the title. It stays longer. */ body?: string[]; /** Draws the animated skull, for deaths. */ skull?: boolean }
export type ArrivalTitle = { kicker: string; title: string; where: string; detail: string }

/** How long a title is on screen. Matches the animation in src/styles/title.css. */
export const TITLE_MS = 5500

/** The same place is not announced again this soon. */
const REPEAT_MS = 10 * 60_000

const isSystem = (name: string) => / system$/i.test(name)

/** Title for the innermost place in the game's location list. */
export function titleFor(f: Frame): ArrivalTitle | null {
  const chain = f.locations.filter((l) => l.name && !/[<>=@_]/.test(l.name))
  const last = chain.at(-1)
  if (!last) return null
  const place = resolve(last)
  // Just the system, or its star, which has the same name.
  if (isSystem(last.name) || place?.kind === 'star' || (chain.length === 2 && isSystem(chain[0].name) && chain[0].name.startsWith(last.name)))
    return { kicker: 'STAR SYSTEM', title: last.name.replace(/ system$/i, ''), where: '', detail: '' }
  const station = currentStation({ locations: [last], qt: undefined })
  const type = place && classifyPoi(place)
  const kicker = station ? 'SPACE STATION'
    : place?.kind === 'planet' ? 'PLANET'
    : place?.kind === 'moon' ? 'MOON'
    : place?.kind === 'lagrange' ? 'LAGRANGE POINT'
    : type === 'city' ? 'LANDING ZONE'
    : 'LOCATION'
  const title = station?.name ?? last.name
  const around = chain.slice(0, -1).reverse().map((l) => l.name.replace(/ system$/i, ''))
  const where = [...new Set([station?.code, ...around])].filter((n) => n && n !== title).join('  ·  ')
  return { kicker, title, where, detail: airSource(f) === 'outside' && f.air?.temperature != null ? conditions(f) ?? '' : '' }
}

/** Notices when the player reaches somewhere new. */
export class Arrivals {
  private at: string[] | undefined
  private next = ''
  private since = 0
  private shown = new Map<string, number>()

  /** The game names a place before you are really there, so it has to hold for `delayMs` first. */
  update(f: Frame, delayMs: number, inWormhole = false): ArrivalTitle | null {
    // Worlds passed during a jump are not arrivals, and the wait starts over once it ends. In a wormhole the
    // game names the far side while you are still inside.
    const jumping = f.qt?.state === 4 || inWormhole
    if (jumping) this.next = ''
    if (!f.actor || !f.locations.length || jumping) return null
    const chain = f.locations.map((l) => l.id || l.name)
    const key = chain.join('|')
    if (key === this.at?.join('|')) { this.next = ''; return null }
    if (key !== this.next) [this.next, this.since] = [key, f.at]
    // The place at startup is only a starting point, so it needs no wait.
    if (this.at && f.at - this.since < delayMs) return null
    const before = this.at
    this.at = chain
    this.next = ''
    // Nothing on connecting, nor when only leaving a place for the one around it.
    if (!before || chain.every((id, i) => before[i] === id)) return null
    const title = titleFor(f)
    if (!title || f.at - (this.shown.get(title.title) ?? -Infinity) < REPEAT_MS) return null
    this.shown.set(title.title, f.at)
    return title
  }
}
