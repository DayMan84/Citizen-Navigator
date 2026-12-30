/** What counts as a report and how areas change. The app and the shared service both follow these rules. */

export const KINDS = ['pvp', 'griefing'] as const
export type Kind = (typeof KINDS)[number]
export type Km = [number, number, number]

/** A place: on the turning ground of a world, or fixed in its star system when `body` is null. */
export type Spot = { system: string; body: string | null; km: Km }
export type Report = Spot & { id: string; kind: Kind; /** The player who did it, if known. */ killer?: string; /** The name was typed by the player who made the report, and did not come from the game log. */ typed?: true }
/** A reported area as every player sees it. */
export type Area = Report & { at: number; /** Last time it was reported or confirmed. */ lastAt: number; /** Players who found it quiet since then. */ gone: number }
/** How often a player has been reported. */
export type Offender = {
  handle: string
  /** Kills the game log named them for. */
  reports: number
  /** Players who typed their name. Nothing backs this up, so it counts apart. */
  typed: number
  lastAt: number
}

/** An area reaches this far from the attack. */
export const RADIUS_KM = 50
/** This many players finding it quiet takes an area off the map. */
export const GONE = 2
/** An area nobody has reported or confirmed for this long is dropped. */
export const LIFE_MS = 24 * 3600_000
/** The same player reporting the same fight again. */
export const REPEAT_MS = 10 * 60_000
/** A player can add or correct the attacker's name for this long after reporting. */
export const NAME_MS = 30 * 60_000
/** Typed names only set off a warning once this many players agree. */
export const AGREE = 2
/** Reports against a player are forgotten after this long. */
export const RECORD_MS = 90 * 24 * 3600_000

const SYSTEMS = ['stanton', 'pyro', 'nyx']
/** Names are the same whatever their capitals, because players type them by hand. */
export const sameName = (a: string | undefined, b: string | undefined) => a?.toLowerCase() === b?.toLowerCase()

const ID = /^[0-9a-f-]{36}$/

export const isHandle = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{2,60}$/.test(v)
export const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v)

/** A shard's name, scrambled by the app. */
export const isShard = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v)

/** A report with only the fields it should have, or null when something is wrong with it. */
export function readReport(v: unknown): Report | null {
  const r = v as Report
  if (!r || typeof r !== 'object' || !isId(r.id) || !KINDS.includes(r.kind) || !SYSTEMS.includes(r.system)) return null
  if (r.body !== null && !(typeof r.body === 'string' && /^[\w-]{1,64}$/.test(r.body))) return null
  if (!Array.isArray(r.km) || r.km.length !== 3 || !r.km.every((n) => typeof n === 'number' && Math.abs(n) < 1e9)) return null
  if (r.killer !== undefined && !isHandle(r.killer)) return null
  const { id, kind, system, body, km, killer, typed } = r
  return { id, kind, system, body, km: [km[0], km[1], km[2]], ...(killer ? { killer, ...(typed ? { typed: true as const } : {}) } : {}) }
}

/** Both in the same frame and within one area's reach of each other. */
export function overlaps(a: Spot, b: Spot) {
  return a.system === b.system && a.body === b.body && Math.hypot(...a.km.map((v, i) => v - b.km[i])) <= RADIUS_KM
}

export const isLive = (a: Pick<Area, 'lastAt' | 'gone'>, now: number) => a.gone < GONE && now - a.lastAt < LIFE_MS
/** Red while it stands, yellow once a player has found it quiet. */
export const levelOf = (a: Pick<Area, 'gone'>) => (a.gone > 0 ? 'yellow' : 'red')
/** The same player sending the same fight twice. Being killed there by someone else is news, and so is the log backing up a typed name. */
export function repeats(next: Report, before: Report & { at: number }, now: number) {
  return next.kind === before.kind && overlaps(next, before) && now - before.at < REPEAT_MS && (!next.killer || (sameName(next.killer, before.killer) && (next.typed || !before.typed)))
}

/** What the service answers to every request. */
export type Snapshot = { areas: Area[]; offenders: Offender[]; /** Set when this is one shard only. */ separate?: true }
