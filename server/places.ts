import { reply, type Database, type Row } from './api'
import { isId, type Km } from './rules'

/** Locations players say are missing from the map. Nobody else sees one until the owner of the map has approved it. */

/** What a player can say a place is, and the map's own type for it, which picks its symbol and filter. */
export const PLACE_TYPES = {
  Cave: 'Cave', Outpost: 'Outpost', Settlement: 'Outpost', 'Mining site': 'AsteroidBase', 'Underground facility': 'Underground Facility',
  Bunker: 'Security Outpost', 'Drug lab': 'DrugLab', Wreck: 'Wreck', 'Abandoned site': 'Abandoned Outpost', Racetrack: 'Racetrack (Community)',
  'Comm array': 'Comm Array', Station: 'Orbital Station', Other: undefined,
} as const
export type PlaceType = keyof typeof PLACE_TYPES

/**
 * What `km` is measured from:
 * - `ground`: the ground of `body`, and it turns with it.
 * - `space`: the star, and it stays put.
 * - `unturned`: the star at the time `at`, but on the ground of `body`. Used where the app does not know yet how the
 *   world turns. It can only be shown once that is known.
 */
export const FRAMES = ['ground', 'space', 'unturned'] as const
/** `measured` is from /showlocation, `estimated` from following the flight, and `map` a click on the map. */
export const SOURCES = ['measured', 'estimated', 'map'] as const
export type PlaceReport = {
  id: string; name: string; type: PlaceType; note: string
  system: string; body: string | null; frame: (typeof FRAMES)[number]; km: Km
  source: (typeof SOURCES)[number]; at: number
}
export type PlaceState = 'waiting' | 'live' | 'refused'
/** What the owner sees while deciding. `by` stands for the copy of the app it came from. */
export type PlaceToReview = PlaceReport & { state: PlaceState; saved: number; by: string }
/** What the owner can do. */
export type Review =
  | { action: 'list' }
  | { action: 'approve'; id: string; name: string; type: PlaceType; note: string }
  | { action: 'refuse' | 'refuse-all' | 'remove'; id: string }

export const NAME_MAX = 60
export const NOTE_MAX = 300
/** One copy of the app can send this many a day. */
export const PER_DAY = 10
/** No more are taken in once this many wait for a decision. */
const MOST_WAITING = 500
const MOST_LIVE = 5_000
/** Long enough for the player to see that a place was not added. */
const REFUSED_MS = 30 * 24 * 3600_000
const DAY = 24 * 3600_000
const MAX_BODY = 4_000

const SYSTEMS = ['stanton', 'pyro', 'nyx']
/** One line of plain text: without control characters, or the invisible ones that can reorder or hide what is read. */
export const plain = (v: string) => v.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
const isType = (v: unknown): v is PlaceType => typeof v === 'string' && Object.hasOwn(PLACE_TYPES, v)

/** The words of a place, tidied, or null when they can't be used. */
export function readWords(v: unknown): Pick<PlaceReport, 'name' | 'type' | 'note'> | null {
  const { name, type, note } = (v ?? {}) as PlaceReport
  if (typeof name !== 'string' || typeof note !== 'string' || !isType(type)) return null
  const words = { name: plain(name), type, note: plain(note) }
  return words.name.length >= 2 && words.name.length <= NAME_MAX && /[\p{L}\p{N}]/u.test(words.name) && words.note.length <= NOTE_MAX ? words : null
}

/** A place with only the fields it should have, or null when something is wrong with it. */
export function readPlace(v: unknown, now: number): PlaceReport | null {
  const r = v as PlaceReport
  const words = readWords(v)
  if (!words || !isId(r.id) || !SYSTEMS.includes(r.system) || !FRAMES.includes(r.frame) || !SOURCES.includes(r.source)) return null
  if (r.frame === 'space' ? r.body !== null : !(typeof r.body === 'string' && /^[\w-]{1,64}$/.test(r.body))) return null
  if (!Array.isArray(r.km) || r.km.length !== 3 || !r.km.every((n) => typeof n === 'number' && Math.abs(n) < (r.frame === 'ground' ? 1e5 : 1e9))) return null
  if (!Number.isFinite(r.at) || r.at < 0 || r.at > now + 3600_000) return null
  const { id, system, body, frame, km, source, at } = r
  return { id, ...words, system, body, frame, km: [km[0], km[1], km[2]], source, at: Math.round(at) }
}

const place = (r: Row): PlaceReport => ({
  id: String(r.id), name: String(r.name), type: r.type as PlaceType, note: String(r.note), system: String(r.system), body: r.body as string | null,
  frame: r.frame as PlaceReport['frame'], km: [Number(r.x), Number(r.y), Number(r.z)], source: r.source as PlaceReport['source'], at: Number(r.at),
})

async function add(db: Database, reporter: string, p: PlaceReport, now: number) {
  const [{ mine, waiting }] = (await db.prepare(`SELECT (SELECT COUNT(*) FROM places WHERE reporter = ? AND saved > ? AND id <> ?) AS mine,
    (SELECT COUNT(*) FROM places WHERE state = 'waiting') AS waiting`).bind(reporter, now - DAY, p.id).all()).results
  if (Number(mine) >= PER_DAY || Number(waiting) >= MOST_WAITING) return false
  await db.batch([
    db.prepare("DELETE FROM places WHERE state = 'refused' AND decided < ?").bind(now - REFUSED_MS),
    db.prepare(`INSERT OR IGNORE INTO places (id, reporter, name, type, note, system, body, frame, x, y, z, source, at, state, saved, decided)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?, 0)`).bind(p.id, reporter, p.name, p.type, p.note, p.system, p.body, p.frame, ...p.km, p.source, p.at, now),
  ])
  return true
}

async function review(db: Database, body: Record<string, unknown>, now: number) {
  const { action, id } = body as { action: Review['action']; id: string }
  if (action !== 'list') {
    if (!isId(id)) return reply(400, { error: 'Bad id' })
    if (action === 'approve') {
      const words = readWords(body)
      if (!words) return reply(400, { error: 'Bad name' })
      await db.prepare("UPDATE places SET state = 'live', name = ?, type = ?, note = ?, decided = ? WHERE id = ?").bind(words.name, words.type, words.note, now, id).all()
    } else if (action === 'refuse' || action === 'remove') {
      await db.prepare("UPDATE places SET state = 'refused', decided = ? WHERE id = ?").bind(now, id).all()
    } else if (action === 'refuse-all') {
      await db.prepare("UPDATE places SET state = 'refused', decided = ? WHERE state = 'waiting' AND reporter = (SELECT reporter FROM places WHERE id = ?)").bind(now, id).all()
    } else return reply(400, { error: 'Bad action' })
  }
  const rows = (await db.prepare("SELECT * FROM places WHERE state <> 'refused' ORDER BY state DESC, saved LIMIT 6000").bind().all()).results
  return reply(200, { places: rows.map((r): PlaceToReview => ({ ...place(r), state: r.state as PlaceState, saved: Number(r.saved), by: String(r.reporter).slice(0, 8) })) })
}

/** Compares without giving away, through the time it takes, how much of the key was right. */
export async function sameKey(given: unknown, key: string) {
  if (typeof given !== 'string' || key.length < 32) return false
  const [a, b] = await Promise.all([given, key].map(async (v) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)))))
  return a.reduce((diff, v, i) => diff | (v ^ b[i]), 0) === 0
}

/** Answers everything under /v1/places. `reviewKey` is a secret of the service. Without one, nobody can approve anything. */
export async function handlePlaces(request: Request, pathname: string, db: Database, now: number, reviewKey: string): Promise<Response> {
  if (request.method === 'GET' && pathname === '/v1/places') {
    const rows = (await db.prepare(`SELECT * FROM places WHERE state = 'live' ORDER BY decided LIMIT ${MOST_LIVE}`).bind().all()).results
    return reply(200, { places: rows.map(place) })
  }
  if (request.method !== 'POST') return reply(404, { error: 'Not found' })
  const text = await request.text()
  if (text.length > MAX_BODY) return reply(413, { error: 'Too large' })
  let body: Record<string, unknown>
  try { body = JSON.parse(text) } catch { return reply(400, { error: 'Bad JSON' }) }

  if (pathname === '/v1/places/review') {
    if (!(await sameKey(request.headers.get('authorization')?.replace(/^Bearer /, ''), reviewKey))) return reply(403, { error: 'Not allowed' })
    return review(db, body ?? {}, now)
  }
  const reporter = body?.reporter
  if (!isId(reporter)) return reply(400, { error: 'Bad reporter' })
  if (pathname === '/v1/places') {
    const p = readPlace(body.place, now)
    if (!p) return reply(400, { error: 'Bad place' })
    return (await add(db, reporter, p, now)) ? reply(200, { ok: true }) : reply(429, { error: 'Too many places' })
  }
  if (pathname === '/v1/places/mine') {
    const rows = (await db.prepare('SELECT id, state FROM places WHERE reporter = ? ORDER BY saved DESC LIMIT 200').bind(reporter).all()).results
    return reply(200, { places: rows.map((r) => ({ id: r.id, state: r.state })) })
  }
  if (pathname === '/v1/places/undo') {
    if (!isId(body.id)) return reply(400, { error: 'Bad id' })
    // An approved place belongs to the map, so only the owner can take it off.
    await db.prepare("DELETE FROM places WHERE id = ? AND reporter = ? AND state <> 'live'").bind(body.id, reporter).all()
    return reply(200, { ok: true })
  }
  return reply(404, { error: 'Not found' })
}
