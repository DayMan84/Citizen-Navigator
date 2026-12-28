import { GONE, LIFE_MS, RECORD_MS, REPEAT_MS, isId, readReport, repeats, type Area, type Offender, type Report, type Snapshot } from './rules'

type Row = Record<string, string | number | null>
type Statement = { bind(...values: unknown[]): Statement; all(): Promise<{ results: Row[] }> }
/** The part of a Cloudflare D1 database used here. */
export type Database = { prepare(sql: string): Statement; batch(list: Statement[]): Promise<unknown> }

const HEADERS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'content-type': 'application/json' }
const DAY = 24 * 3600_000
const PER_HOUR = 20
const MAX_BODY = 8_000

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: HEADERS })

function area(r: Row): Area {
  return {
    id: String(r.id), kind: r.kind as Area['kind'], system: String(r.system), body: r.body as string | null, km: [Number(r.x), Number(r.y), Number(r.z)],
    ...(r.killer ? { killer: String(r.killer) } : {}), at: Number(r.at), lastAt: Number(r.last_at), gone: Number(r.gone ?? 0),
  }
}

export async function snapshot(db: Database, now: number): Promise<Snapshot> {
  const areas = await db.prepare('SELECT a.*, (SELECT COUNT(*) FROM quiet q WHERE q.area = a.id) AS gone FROM areas a WHERE a.last_at > ? ORDER BY a.at DESC LIMIT 2000').bind(now - LIFE_MS).all()
  const kills = await db.prepare('SELECT handle, COUNT(*) AS reports, MAX(at) AS last_at FROM kills WHERE at > ? GROUP BY handle ORDER BY reports DESC LIMIT 2000').bind(now - RECORD_MS).all()
  return {
    areas: areas.results.map(area).filter((a) => a.gone < GONE),
    offenders: kills.results.map((r): Offender => ({ handle: String(r.handle), reports: Number(r.reports), lastAt: Number(r.last_at) })),
  }
}

async function addReport(db: Database, reporter: string, report: Report, now: number) {
  const recent = (await db.prepare('SELECT * FROM areas WHERE reporter = ? AND at > ?').bind(reporter, now - 3600_000).all()).results.map(area)
  if (recent.some((r) => r.id === report.id || repeats(report, r, now))) return true
  if (recent.length >= PER_HOUR) return false
  const { id, kind, system, body, km, killer } = report
  await db.batch([
    db.prepare('DELETE FROM quiet WHERE area IN (SELECT id FROM areas WHERE last_at <= ?)').bind(now - LIFE_MS),
    db.prepare('DELETE FROM areas WHERE last_at <= ?').bind(now - LIFE_MS),
    db.prepare('DELETE FROM kills WHERE at <= ?').bind(now - RECORD_MS),
    db.prepare('INSERT OR IGNORE INTO areas (id, reporter, kind, system, body, x, y, z, killer, at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, reporter, kind, system, body, ...km, killer ?? null, now, now),
    ...(killer ? [db.prepare('INSERT OR IGNORE INTO kills (handle, reporter, day, area, at) VALUES (?, ?, ?, ?, ?)').bind(killer, reporter, Math.floor(now / DAY), id, now)] : []),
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
export async function handle(request: Request, db: Database, now = Date.now()): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { headers: HEADERS })
  const { pathname } = new URL(request.url)
  if (request.method === 'GET' && pathname === '/v1/areas') return reply(200, await snapshot(db, now))
  if (request.method !== 'POST') return reply(404, { error: 'Not found' })

  const text = await request.text()
  if (text.length > MAX_BODY) return reply(413, { error: 'Too large' })
  let body: Record<string, unknown>
  try { body = JSON.parse(text) } catch { return reply(400, { error: 'Bad JSON' }) }
  // A random number made by the app, never the player's name.
  const reporter = body?.reporter
  if (!isId(reporter)) return reply(400, { error: 'Bad reporter' })

  if (pathname === '/v1/reports') {
    const report = readReport(body.report)
    if (!report) return reply(400, { error: 'Bad report' })
    if (!(await addReport(db, reporter, report, now))) return reply(429, { error: 'Too many reports' })
  } else if (pathname === '/v1/answers') {
    const { ids, present } = body
    if (!Array.isArray(ids) || !ids.length || ids.length > 50 || !ids.every(isId) || typeof present !== 'boolean') return reply(400, { error: 'Bad answer' })
    await addAnswer(db, reporter, ids, present, now)
  } else if (pathname === '/v1/undo') {
    if (!isId(body.id)) return reply(400, { error: 'Bad id' })
    await undo(db, reporter, body.id, now)
  } else return reply(404, { error: 'Not found' })
  return reply(200, await snapshot(db, now))
}
