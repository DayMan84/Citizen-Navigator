import { handleApproaches } from './approaches'
import { handleMaps } from './maps'
import { handleMissions } from './missions'
import { handleOres } from './ores'
import { handlePlaces } from './places'
import { GONE, LIFE_MS, NAME_MS, RECORD_MS, REPEAT_MS, isHandle, isId, isShard, readReport, repeats, type Area, type Offender, type Report, type Snapshot } from './rules'

export type Row = Record<string, string | number | null>
type Statement = { bind(...values: unknown[]): Statement; all(): Promise<{ results: Row[] }> }
/** The part of a Cloudflare D1 database used here. */
export type Database = { prepare(sql: string): Statement; batch(list: Statement[]): Promise<unknown> }

const HEADERS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'content-type': 'application/json' }
const DAY = 24 * 3600_000
const PER_HOUR = 20
const MAX_BODY = 8_000

/** A string is JSON already. */
export const reply = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: HEADERS })

function area(r: Row): Area {
  return {
    id: String(r.id), kind: r.kind as Area['kind'], system: String(r.system), body: r.body as string | null, km: [Number(r.x), Number(r.y), Number(r.z)],
    ...(r.killer ? { killer: String(r.killer), ...(r.typed ? { typed: true as const } : {}) } : {}), at: Number(r.at), lastAt: Number(r.last_at), gone: Number(r.gone ?? 0),
  }
}

/**
 * Everything reported on one shard. The answer never says which shard that is.
 * Older copies of the app don't name one. They only get each other's reports, which have an empty shard.
 * `none` is a player who has not confirmed a shard yet.
 */
export async function snapshot(db: Database, now: number, shard = ''): Promise<Snapshot> {
  if (shard === 'none') return { areas: [], offenders: [], separate: true }
  const areas = await db.prepare('SELECT a.*, (SELECT COUNT(*) FROM quiet q WHERE q.area = a.id) AS gone FROM areas a WHERE a.shard = ? AND a.last_at > ? ORDER BY a.at DESC LIMIT 2000').bind(shard, now - LIFE_MS).all()
  const kills = await db.prepare(`SELECT COALESCE(MAX(CASE typed WHEN 0 THEN handle END), MAX(handle)) AS name, SUM(typed = 0) AS reports,
    COUNT(DISTINCT CASE typed WHEN 1 THEN reporter END) AS typed, MAX(at) AS last_at FROM kills WHERE shard = ? AND at > ? GROUP BY handle ORDER BY reports DESC, typed DESC LIMIT 2000`).bind(shard, now - RECORD_MS).all()
  return {
    areas: areas.results.map(area).filter((a) => a.gone < GONE),
    offenders: kills.results.map((r): Offender => ({ handle: String(r.name), reports: Number(r.reports), typed: Number(r.typed), lastAt: Number(r.last_at) })),
    ...(shard ? { separate: true as const } : {}),
  }
}

/** Counts a name against its player. The log's word replaces a typed one from the same day. */
const blame = (db: Database, killer: string, reporter: string, area: string, typed: boolean, shard: string, now: number) =>
  db.prepare(`INSERT INTO kills (handle, reporter, day, area, at, typed, shard) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO UPDATE SET handle = excluded.handle, typed = 0, area = excluded.area, at = excluded.at WHERE excluded.typed < typed`)
    .bind(killer, reporter, Math.floor(now / DAY), area, now, typed ? 1 : 0, shard)

async function addReport(db: Database, reporter: string, report: Report, shard: string, now: number) {
  const recent = (await db.prepare('SELECT * FROM areas WHERE reporter = ? AND at > ?').bind(reporter, now - 3600_000).all()).results.map((r) => ({ ...area(r), shard: r.shard }))
  if (recent.some((r) => r.id === report.id || (r.shard === shard && repeats(report, r, now)))) return true
  if (recent.length >= PER_HOUR) return false
  const { id, kind, system, body, km, killer, typed = false } = report
  await db.batch([
    db.prepare('DELETE FROM quiet WHERE area IN (SELECT id FROM areas WHERE last_at <= ?)').bind(now - LIFE_MS),
    db.prepare('DELETE FROM areas WHERE last_at <= ?').bind(now - LIFE_MS),
    db.prepare('DELETE FROM kills WHERE at <= ?').bind(now - RECORD_MS),
    db.prepare('INSERT OR IGNORE INTO areas (id, reporter, kind, system, body, x, y, z, killer, typed, at, last_at, shard) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, reporter, kind, system, body, ...km, killer ?? null, typed ? 1 : 0, now, now, shard),
    ...(killer ? [blame(db, killer, reporter, id, typed, shard, now)] : []),
  ])
  return true
}

/** Adds or corrects the attacker's name on the player's own recent report. A name from the game log stands. */
async function addName(db: Database, reporter: string, id: string, killer: string, now: number) {
  const own = await db.prepare('SELECT id, shard FROM areas WHERE id = ? AND reporter = ? AND at > ? AND (killer IS NULL OR typed = 1)').bind(id, reporter, now - NAME_MS).all()
  if (!own.results.length) return false
  await db.batch([
    db.prepare('DELETE FROM kills WHERE area = ? AND reporter = ? AND typed = 1').bind(id, reporter),
    db.prepare('UPDATE areas SET killer = ?, typed = 1 WHERE id = ?').bind(killer, id),
    blame(db, killer, reporter, id, true, String(own.results[0].shard), now),
  ])
  return true
}

async function addAnswer(db: Database, reporter: string, ids: string[], present: boolean, now: number) {
  const marks = ids.map(() => '?').join(',')
  if (present) {
    return db.batch([
      db.prepare(`UPDATE areas SET last_at = ? WHERE id IN (${marks})`).bind(now, ...ids),
      db.prepare(`DELETE FROM quiet WHERE area IN (${marks})`).bind(...ids),
    ])
  }
  const cleared = `SELECT area FROM quiet WHERE area IN (${marks}) GROUP BY area HAVING COUNT(*) >= ${GONE}`
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO quiet (area, reporter) SELECT id, ? FROM areas WHERE id IN (${marks})`).bind(reporter, ...ids),
    db.prepare(`DELETE FROM areas WHERE id IN (${cleared})`).bind(...ids),
    db.prepare(`DELETE FROM quiet WHERE area IN (${marks}) AND area NOT IN (SELECT id FROM areas)`).bind(...ids),
  ])
}

/** Takes back the player's own report, soon after it was made. */
async function undo(db: Database, reporter: string, id: string, now: number) {
  const own = 'SELECT id FROM areas WHERE id = ? AND reporter = ? AND at > ?'
  const args = [id, reporter, now - REPEAT_MS]
  await db.batch([
    db.prepare(`DELETE FROM kills WHERE area IN (${own})`).bind(...args),
    db.prepare(`DELETE FROM quiet WHERE area IN (${own})`).bind(...args),
    db.prepare(`DELETE FROM areas WHERE id IN (${own})`).bind(...args),
  ])
}

/** Every request is answered with the whole list, which is what a player's map needs next. */
export async function handle(request: Request, db: Database, now = Date.now(), reviewKey = ''): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { headers: HEADERS })
  const url = new URL(request.url), { pathname } = url
  if (/^\/v1\/ores(\/|$)/.test(pathname)) return handleOres(request, pathname, db, now)
  if (/^\/v1\/places(\/|$)/.test(pathname)) return handlePlaces(request, pathname, db, now, reviewKey)
  if (/^\/v1\/maps(\/|$)/.test(pathname)) return handleMaps(request, pathname, db, now, reviewKey)
  if (/^\/v1\/approaches(\/|$)/.test(pathname)) return handleApproaches(request, url, db, now, reviewKey)
  if (/^\/v1\/missions(\/|$)/.test(pathname)) return handleMissions(request, url, db, now)
  const known = (v: unknown) => isShard(v) || v === 'none'
  if (request.method === 'GET' && pathname === '/v1/areas') {
    const asked = url.searchParams.get('shard') ?? undefined
    return asked === undefined || known(asked) ? reply(200, await snapshot(db, now, asked)) : reply(400, { error: 'Bad shard' })
  }
  if (request.method !== 'POST') return reply(404, { error: 'Not found' })

  const text = await request.text()
  if (text.length > MAX_BODY) return reply(413, { error: 'Too large' })
  let body: Record<string, unknown>
  try { body = JSON.parse(text) } catch { return reply(400, { error: 'Bad JSON' }) }
  // A random number made by the app, never the player's name.
  const reporter = body?.reporter
  if (!isId(reporter)) return reply(400, { error: 'Bad reporter' })
  const shard = body.shard === undefined ? '' : String(body.shard)
  if (shard && !known(shard)) return reply(400, { error: 'Bad shard' })

  if (pathname === '/v1/reports') {
    const report = readReport(body.report)
    if (!report) return reply(400, { error: 'Bad report' })
    // The player left their shard while this was on its way. The app keeps it.
    if (shard === 'none') return reply(409, { error: 'No shard' })
    if (!(await addReport(db, reporter, report, shard, now))) return reply(429, { error: 'Too many reports' })
  } else if (pathname === '/v1/answers') {
    const { ids, present } = body
    if (!Array.isArray(ids) || !ids.length || ids.length > 50 || !ids.every(isId) || typeof present !== 'boolean') return reply(400, { error: 'Bad answer' })
    await addAnswer(db, reporter, ids, present, now)
  } else if (pathname === '/v1/name') {
    if (!isId(body.id) || !isHandle(body.killer)) return reply(400, { error: 'Bad name' })
    if (!(await addName(db, reporter, body.id, body.killer, now))) return reply(409, { error: 'Too late' })
  } else if (pathname === '/v1/undo') {
    if (!isId(body.id)) return reply(400, { error: 'Bad id' })
    await undo(db, reporter, body.id, now)
  } else return reply(404, { error: 'Not found' })
  return reply(200, await snapshot(db, now, shard))
}
