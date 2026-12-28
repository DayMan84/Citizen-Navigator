import { reply, type Database, type Row } from './api'
import { plain, sameKey } from './places'
import { isId } from './rules'

/**
 * Maps painted by players. Nobody else sees one until the owner of the map has approved it.
 *
 * What a player sends is a layer, and never changes afterwards. A version of a world's map is a list of layers, drawn
 * in that order. Every decision adds a version, also going back to an older one, so nothing is lost and each version
 * only costs a short list.
 */

/** What was done to get to a version. */
export const REASONS = ['added', 'removed', 'reverted'] as const
export type MapVersion = {
  /** Counts up from 1 for each world. */
  n: number; at: number; why: (typeof REASONS)[number]
  /** The layer that was added or removed, or the version that was brought back. */
  about: number
  note: string; layers: number[]
}
export type LiveMap = { system: string; body: string; n: number; at: number; layers: number[] }
export type LayerState = 'waiting' | 'live' | 'refused'
/** What the owner sees while deciding. `by` stands for the copy of the app it came from. */
export type LayerToReview = { n: number; id: string; system: string; body: string; note: string; items: number; size: number; saved: number; by: string }
/** What the owner can do. */
export type MapReview =
  | { action: 'list' }
  | { action: 'look'; id: string }
  | { action: 'approve'; id: string; note: string }
  | { action: 'refuse' | 'refuse-all'; id: string }
  | { action: 'revert'; system: string; body: string; to: number }
  | { action: 'remove'; system: string; body: string; layer: number }

export const NOTE_MAX = 200
/** Letters in the packed data of one layer. The free plan gives a request 10 ms of work, and 500,000 letters took 14. */
export const DATA_MAX = 300_000
export const ITEMS_MAX = 20_000
/** One copy of the app can send this many a day. */
export const PER_DAY = 10
const MOST_WAITING = 40
/** All layers together. The free plan's database holds 500 MB, and the players' reports need some of that. */
const TOTAL_MAX = 300_000_000
/** The versions given out for a world. Older ones stay in the database. */
const MOST_VERSIONS = 200
const MOST_LAYERS = 300
/** Long enough for the player to see that a map was not added. */
const REFUSED_MS = 30 * 24 * 3600_000
const DAY = 24 * 3600_000
const HEAD_MAX = 2_000
/** Tells the app what does fit, so that a copy with another limit can send the map in smaller parts. */
const tooLarge = () => reply(413, { error: 'Too large', max: DATA_MAX })

const SYSTEMS = ['stanton', 'pyro', 'nyx']
const isBody = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v)
const isWorld = (v: { system?: unknown; body?: unknown }) => SYSTEMS.includes(v.system as string) && isBody(v.body)
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0
const readNote = (v: unknown) => (typeof v === 'string' && plain(v).length <= NOTE_MAX ? plain(v) : null)
/** Packed data is gzip written as base64. Its contents are checked by the app, which has to unpack it anyway. */
const isData = (v: string) => v.startsWith('H4sI') && /^[A-Za-z0-9+/]+={0,2}$/.test(v)

const version = (r: Row): MapVersion => ({ n: Number(r.n), at: Number(r.at), why: r.why as MapVersion['why'], about: Number(r.about), note: String(r.note ?? ''), layers: JSON.parse(String(r.layers)) })
const live = async (db: Database, system: string, body: string) => {
  const [r] = (await db.prepare('SELECT * FROM map_versions WHERE system = ? AND body = ? AND live = 1').bind(system, body).all()).results
  return r ? version(r) : null
}

/** The next version of a world. Two at once would get the same number, and the second is then turned down whole. */
function next(db: Database, system: string, body: string, now: MapVersion | null, why: MapVersion['why'], about: number, layers: number[], at: number) {
  return [
    db.prepare('UPDATE map_versions SET live = 0 WHERE system = ? AND body = ? AND live = 1').bind(system, body),
    db.prepare('INSERT INTO map_versions (system, body, n, at, why, about, layers, live) VALUES (?, ?, ?, ?, ?, ?, ?, 1)').bind(system, body, (now?.n ?? 0) + 1, at, why, about, JSON.stringify(layers)),
  ]
}

async function add(db: Database, head: Record<string, unknown>, data: string, now: number) {
  const { reporter, id, system, body, items } = head, note = readNote(head.note)
  if (!isId(reporter) || !isId(id) || !isWorld(head) || note === null || !isCount(items) || items > ITEMS_MAX || !isData(data)) return reply(400, { error: 'Bad map' })
  const [r] = (await db.prepare(`SELECT (SELECT COUNT(*) FROM maps WHERE reporter = ? AND saved > ? AND id <> ?) AS mine,
    (SELECT COUNT(*) FROM maps WHERE state = 'waiting') AS waiting, (SELECT COALESCE(SUM(size), 0) FROM maps) AS total`).bind(reporter, now - DAY, id).all()).results
  if (Number(r.mine) >= PER_DAY || Number(r.waiting) >= MOST_WAITING) return reply(429, { error: 'Too many maps' })
  if (Number(r.total) + data.length > TOTAL_MAX) return reply(507, { error: 'Full' })
  await db.batch([
    db.prepare("DELETE FROM maps WHERE state = 'refused' AND decided < ?").bind(now - REFUSED_MS),
    db.prepare(`INSERT OR IGNORE INTO maps (id, reporter, system, body, note, items, size, data, state, saved, decided)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?, 0)`).bind(id, reporter, system, body, note, items, data.length, data, now),
  ])
  return reply(200, { ok: true })
}

async function review(db: Database, step: Record<string, unknown>, now: number): Promise<Response> {
  const { action, id, system, body } = step as { action: string; id: string; system: string; body: string }
  if (action === 'look' || action === 'approve' || action === 'refuse' || action === 'refuse-all') {
    if (!isId(id)) return reply(400, { error: 'Bad id' })
    const [layer] = (await db.prepare(`SELECT n, system, body, state${action === 'look' ? ', data' : ''} FROM maps WHERE id = ?`).bind(id).all()).results
    if (!layer) return reply(404, { error: 'Not found' })
    if (action === 'look') return reply(200, `{"data":"${layer.data}"}`)
    // Approving twice, or refusing what is already on the map, changes nothing.
    if (action === 'approve' && layer.state === 'waiting') {
      const note = readNote(step.note), n = Number(layer.n), [s, b] = [String(layer.system), String(layer.body)]
      if (note === null) return reply(400, { error: 'Bad note' })
      const was = await live(db, s, b)
      if ((was?.layers.length ?? 0) >= MOST_LAYERS) return reply(409, { error: 'Too many layers' })
      await db.batch([
        db.prepare("UPDATE maps SET state = 'live', note = ?, decided = ? WHERE id = ?").bind(note, now, id),
        ...next(db, s, b, was, 'added', n, [...(was?.layers ?? []), n], now),
      ])
    }
    // Only the answer is kept, so that refused maps take no room.
    const refuse = "UPDATE maps SET state = 'refused', data = '', size = 0, decided = ? WHERE state = 'waiting' AND "
    if (action === 'refuse') await db.prepare(`${refuse} id = ?`).bind(now, id).all()
    if (action === 'refuse-all') await db.prepare(`${refuse} reporter = (SELECT reporter FROM maps WHERE id = ?)`).bind(now, id).all()
  } else if (action === 'revert' || action === 'remove') {
    if (!isWorld(step)) return reply(400, { error: 'Bad world' })
    const was = await live(db, system, body)
    if (!was) return reply(404, { error: 'Not found' })
    if (action === 'revert') {
      // Version 0 is the map before anything was added.
      const to = step.to === 0 ? null : (await db.prepare('SELECT * FROM map_versions WHERE system = ? AND body = ? AND n = ?').bind(system, body, isCount(step.to) ? step.to : -1).all()).results[0]
      if (to === undefined) return reply(404, { error: 'Not found' })
      await db.batch(next(db, system, body, was, 'reverted', Number(step.to), to ? version(to).layers : [], now))
    } else {
      const layer = Number(step.layer)
      if (!was.layers.includes(layer)) return reply(404, { error: 'Not found' })
      await db.batch(next(db, system, body, was, 'removed', layer, was.layers.filter((n) => n !== layer), now))
    }
  } else if (action !== 'list') return reply(400, { error: 'Bad action' })

  const rows = (await db.prepare("SELECT n, id, reporter, system, body, note, items, size, saved FROM maps WHERE state = 'waiting' ORDER BY saved LIMIT 100").bind().all()).results
  const waiting = rows.map((r): LayerToReview => ({
    n: Number(r.n), id: String(r.id), system: String(r.system), body: String(r.body), note: String(r.note), items: Number(r.items), size: Number(r.size), saved: Number(r.saved), by: String(r.reporter).slice(0, 8),
  }))
  return reply(200, { waiting, live: await liveMaps(db) })
}

async function liveMaps(db: Database): Promise<LiveMap[]> {
  const rows = (await db.prepare('SELECT system, body, n, at, layers FROM map_versions WHERE live = 1').bind().all()).results
  return rows.map((r) => ({ system: String(r.system), body: String(r.body), n: Number(r.n), at: Number(r.at), layers: JSON.parse(String(r.layers)) }))
}

/** Answers everything under /v1/maps. */
export async function handleMaps(request: Request, pathname: string, db: Database, now: number, reviewKey: string): Promise<Response> {
  const [what, more, ...rest] = pathname.slice('/v1/maps'.length).split('/').slice(1)
  if (rest.length) return reply(404, { error: 'Not found' })
  if (request.method === 'GET') {
    if (what === undefined) return reply(200, { maps: await liveMaps(db) })
    if (what === 'layer') {
      const [r] = /^\d{1,9}$/.test(more ?? '') ? (await db.prepare("SELECT data FROM maps WHERE n = ? AND state = 'live'").bind(Number(more)).all()).results : []
      return r ? reply(200, `{"data":"${r.data}"}`) : reply(404, { error: 'Not found' })
    }
    if (!isWorld({ system: what, body: more })) return reply(404, { error: 'Not found' })
    const rows = (await db.prepare(`SELECT v.*, m.note FROM map_versions v LEFT JOIN maps m ON v.why <> 'reverted' AND m.n = v.about
      WHERE v.system = ? AND v.body = ? ORDER BY v.n DESC LIMIT ${MOST_VERSIONS}`).bind(what, more).all()).results
    return reply(200, { versions: rows.map(version) })
  }
  if (request.method !== 'POST' || more !== undefined) return reply(404, { error: 'Not found' })
  if (Number(request.headers.get('content-length') ?? 0) > DATA_MAX + HEAD_MAX) return tooLarge()
  const text = await request.text()
  if (text.length > DATA_MAX + HEAD_MAX) return tooLarge()
  // A line about the map and then its data, so that the long part never has to be read as JSON.
  const cut = what === undefined ? text.indexOf('\n') : text.length
  if (cut < 0 || cut > HEAD_MAX) return reply(400, { error: 'Bad map' })
  let head: Record<string, unknown>
  try { head = JSON.parse(text.slice(0, cut)) ?? {} } catch { return reply(400, { error: 'Bad JSON' }) }

  if (what === undefined && text.length - cut - 1 > DATA_MAX) return tooLarge()
  if (what === undefined) return add(db, head, text.slice(cut + 1), now)
  if (what === 'review') {
    if (!(await sameKey(request.headers.get('authorization')?.replace(/^Bearer /, ''), reviewKey))) return reply(403, { error: 'Not allowed' })
    return review(db, head, now)
  }
  if (!isId(head.reporter)) return reply(400, { error: 'Bad reporter' })
  if (what === 'mine') {
    const rows = (await db.prepare('SELECT id, state FROM maps WHERE reporter = ? ORDER BY saved DESC LIMIT 200').bind(head.reporter).all()).results
    return reply(200, { maps: rows.map((r) => ({ id: r.id, state: r.state })) })
  }
  if (what === 'undo') {
    if (!isId(head.id)) return reply(400, { error: 'Bad id' })
    // Versions refer to approved layers, so only the owner can take those off the map.
    await db.prepare("DELETE FROM maps WHERE id = ? AND reporter = ? AND state <> 'live'").bind(head.id, head.reporter).all()
    return reply(200, { ok: true })
  }
  return reply(404, { error: 'Not found' })
}
