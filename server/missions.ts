import { reply, type Database, type Row } from './api'
import { plain } from './places'
import { isHandle, isId, isShard } from './rules'

/**
 * Players asking others on the same shard for escorts and gunners.
 *
 * Nobody is told who posted a mission or which shard it is on. Ratings only go back to the player who gave them.
 *
 * Handles: a player only gives one if they want to. Until the mission starts the service gives them to nobody, then
 * only to those the player chose. They are deleted when the mission ends, or when the player leaves it.
 * The pay is in-game money, paid in the game. RSI's terms forbid in-game services for payment outside it.
 */

export const ROLES = { escort: 'Escort pilot', gunner: 'Gunner' } as const
export type Role = keyof typeof ROLES
export type Seats = Record<Role, number>
/** `mission` lets the mission giver see it, `everyone` the other players on the mission as well. */
export type Share = 'mission' | 'everyone'
export type MissionPost = {
  id: string; system: string; needs: Seats
  /** Expected length. */
  minutes: number
  /** aUEC for each player. */
  pay: number
  note: string
}
export type Mission = MissionPost & { at: number; filled: Seats }
/** What this player said about the giver of a mission after an earlier one. Nobody else gets to see it. */
export type Earlier = { id: string; stars: number; paid: boolean }
export type MissionState = 'open' | 'active' | 'closed'
export type MyMission = Mission & {
  state: MissionState
  /** Whether this player made it. */
  own: boolean
  /** This player's place in it. */
  role: Role | null
  /** Handles this player may see. Empty until the mission starts. */
  handles: { who: Role | 'giver'; handle: string }[]
  /** Players who don't share a handle, for those who may see handles. */
  silent: number
}

export const LIMITS = { seats: 20, minutes: [15, 720], pay: 100_000_000, note: 200, /** Missions one copy of the app can have going at once, made and accepted each. */ live: 3, perDay: 10 } as const
/** Nothing about a mission stays longer than this, whatever its players do. */
export const KEEP_MS = 7 * 24 * 3600_000
export const RATING_MS = 365 * 24 * 3600_000
const DAY = 24 * 3600_000
const MOST_LISTED = 200
const MAX_BODY = 2_000

const SYSTEMS = ['stanton', 'pyro', 'nyx']
const whole = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
export const isRole = (v: unknown): v is Role => v === 'escort' || v === 'gunner'
const isShare = (v: unknown): v is Share => v === 'mission' || v === 'everyone'
export const seatsOf = (s: Seats) => s.escort + s.gunner

/** A mission with only the fields it should have, or null when something is wrong with it. */
export function readMission(v: unknown): MissionPost | null {
  const m = v as MissionPost
  if (!m || typeof m !== 'object' || !isId(m.id) || !SYSTEMS.includes(m.system) || typeof m.note !== 'string') return null
  const note = plain(m.note)
  if (note.length > LIMITS.note || !m.needs || !whole(m.needs.escort, 0, LIMITS.seats) || !whole(m.needs.gunner, 0, LIMITS.seats)) return null
  if (!whole(seatsOf(m.needs), 1, LIMITS.seats) || !whole(m.minutes, ...LIMITS.minutes) || !whole(m.pay, 0, LIMITS.pay)) return null
  return { id: m.id, system: m.system, needs: { escort: m.needs.escort, gunner: m.needs.gunner }, minutes: m.minutes, pay: m.pay, note }
}
/** What the service sends, checked. Rows that make no sense are left out. */
export function readListed(v: unknown): Mission[] {
  return (Array.isArray(v) ? v : []).flatMap((m) => {
    const post = readMission(m), { filled, at } = (m ?? {}) as Mission
    if (!post || !Number.isFinite(at) || !filled || !whole(filled.escort, 0, LIMITS.seats) || !whole(filled.gunner, 0, LIMITS.seats)) return []
    return [{ ...post, at, filled: { escort: filled.escort, gunner: filled.gunner } }]
  })
}
export const readEarlier = (v: unknown): Earlier[] => (Array.isArray(v) ? v : []).filter((e: Earlier) => e && isId(e.id) && whole(e.stars, 1, 5) && typeof e.paid === 'boolean').map(({ id, stars, paid }: Earlier) => ({ id, stars, paid }))
export function readMine(v: unknown): MyMission[] {
  return (Array.isArray(v) ? v : []).flatMap((m: MyMission) => {
    const [listed] = readListed([m])
    if (!listed || !['open', 'active', 'closed'].includes(m.state) || !(m.role === null || isRole(m.role)) || !Array.isArray(m.handles)) return []
    return [{ ...listed, state: m.state, own: m.own === true, role: m.role, silent: Number(m.silent) || 0, handles: m.handles.filter((h) => h && isHandle(h.handle) && (h.who === 'giver' || isRole(h.who))).map(({ who, handle }) => ({ who, handle })) }]
  })
}

const LISTED = `SELECT m.*, (SELECT COUNT(*) FROM mission_crew c WHERE c.mission = m.id AND c.role = 'escort') AS in_escort,
  (SELECT COUNT(*) FROM mission_crew c WHERE c.mission = m.id AND c.role = 'gunner') AS in_gunner FROM missions m`
const listed = (r: Row): Mission => ({
  id: String(r.id), system: String(r.system), needs: { escort: Number(r.escort), gunner: Number(r.gunner) }, minutes: Number(r.minutes), pay: Number(r.pay), note: String(r.note),
  at: Number(r.at), filled: { escort: Number(r.in_escort), gunner: Number(r.in_gunner) },
})

/** The missions a player made or accepted, with the handles they may see. */
async function mine(db: Database, reporter: string): Promise<MyMission[]> {
  const rows = (await db.prepare(`${LISTED} WHERE m.owner = ? OR m.id IN (SELECT mission FROM mission_crew WHERE reporter = ? AND answered = 0) ORDER BY m.at DESC LIMIT 50`).bind(reporter, reporter).all()).results
  const out: MyMission[] = []
  for (const r of rows) {
    const own = r.owner === reporter, state = r.state as MissionState
    // What the giver has closed is only kept for the others to answer about.
    if (own && state === 'closed') continue
    const crew = (await db.prepare('SELECT reporter, role, handle, share FROM mission_crew WHERE mission = ? ORDER BY at, rowid').bind(String(r.id)).all()).results
    const me = crew.find((c) => c.reporter === reporter)
    const others = state === 'active' ? crew.filter((c) => c !== me) : []
    const seen = others.filter((c) => c.handle && (own || c.share === 'everyone'))
    out.push({
      ...listed(r), state, own, role: (me?.role as Role) ?? null, silent: others.length - seen.length + (state === 'active' && !own && !r.handle ? 1 : 0),
      handles: [...(state === 'active' && !own && r.handle ? [{ who: 'giver' as const, handle: String(r.handle) }] : []), ...seen.map((c) => ({ who: c.role as Role, handle: String(c.handle) }))],
    })
  }
  return out
}

/** Removes everything that is past its time, and missions with nobody left to answer. */
const tidy = (db: Database, now: number) => [
  db.prepare('DELETE FROM missions WHERE at < ?').bind(now - KEEP_MS),
  db.prepare("DELETE FROM missions WHERE state = 'closed' AND NOT EXISTS (SELECT 1 FROM mission_crew c WHERE c.mission = missions.id AND c.answered = 0)").bind(),
  db.prepare('DELETE FROM mission_crew WHERE mission NOT IN (SELECT id FROM missions)').bind(),
  db.prepare('DELETE FROM mission_ratings WHERE at < ?').bind(now - RATING_MS),
]

/** Answers everything under /v1/missions. */
export async function handleMissions(request: Request, url: URL, db: Database, now: number): Promise<Response> {
  const { pathname } = url
  if (request.method === 'GET' && pathname === '/v1/missions') {
    const shard = url.searchParams.get('shard')
    if (!isShard(shard)) return reply(400, { error: 'Bad shard' })
    const rows = (await db.prepare(`${LISTED} WHERE m.shard = ? AND m.state = 'open' AND m.at >= ? ORDER BY m.at DESC LIMIT ${MOST_LISTED}`).bind(shard, now - KEEP_MS).all()).results
    return reply(200, { missions: rows.map(listed) })
  }
  if (request.method !== 'POST') return reply(404, { error: 'Not found' })
  const text = await request.text()
  if (text.length > MAX_BODY) return reply(413, { error: 'Too large' })
  let body: Record<string, unknown>
  try { body = JSON.parse(text) } catch { return reply(400, { error: 'Bad JSON' }) }
  // A random number made by the app for missions only, so nothing links them to the player's reports.
  const reporter = body?.reporter, { id } = body ?? {}
  if (!isId(reporter)) return reply(400, { error: 'Bad reporter' })
  const one = async (sql: string, ...values: unknown[]) => (await db.prepare(sql).bind(...values).all()).results[0] as Row | undefined
  const shard = isShard(body.shard) ? body.shard : null
  const done = async () => {
    const earlier = !shard ? [] : (await db.prepare(`SELECT m.id, r.stars, r.paid FROM mission_ratings r JOIN missions m ON m.owner = r.owner WHERE r.reporter = ? AND m.shard = ? AND m.state = 'open' LIMIT ${MOST_LISTED}`).bind(reporter, shard).all()).results
    return reply(200, { missions: await mine(db, reporter), earlier: earlier.map((e): Earlier => ({ id: String(e.id), stars: Number(e.stars), paid: e.paid === 1 })) })
  }
  // Read as missing or right, never as wrong and dropped, so nobody thinks they shared a name that was not taken.
  const handle = body.handle ?? null
  if (handle !== null && !isHandle(handle)) return reply(400, { error: 'Bad handle' })

  if (pathname === '/v1/missions/mine') {
    await db.batch(tidy(db, now))
    return done()
  }
  if (pathname === '/v1/missions') {
    const m = readMission(body.mission)
    if (!m || !shard) return reply(400, { error: 'Bad mission' })
    await db.batch(tidy(db, now))
    // The count of the day outlives missions that were called off, or posting and cancelling would have no limit.
    const n = await one(`SELECT (SELECT COUNT(*) FROM missions WHERE owner = ? AND state <> 'closed' AND id <> ?) AS live, (SELECT n FROM mission_posts WHERE reporter = ? AND day = ?) AS today, (SELECT COUNT(*) FROM missions WHERE id = ?) AS here`, reporter, m.id, reporter, Math.floor(now / DAY), m.id)
    if (Number(n!.here)) return done()
    if (Number(n!.live) >= LIMITS.live || Number(n!.today ?? 0) >= LIMITS.perDay) return reply(429, { error: 'Too many missions' })
    await db.batch([
      db.prepare('DELETE FROM mission_posts WHERE day < ?').bind(Math.floor(now / DAY)),
      db.prepare('INSERT INTO mission_posts (reporter, day, n) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1').bind(reporter, Math.floor(now / DAY)),
      db.prepare("INSERT OR IGNORE INTO missions (id, owner, shard, system, escort, gunner, minutes, pay, note, handle, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)")
        .bind(m.id, reporter, shard, m.system, m.needs.escort, m.needs.gunner, m.minutes, m.pay, m.note, handle, now),
    ])
    return done()
  }
  if (!isId(id)) return reply(400, { error: 'Bad id' })

  if (pathname === '/v1/missions/accept') {
    const { role, share } = body
    if (!shard || !isRole(role) || (handle !== null && !isShare(share))) return reply(400, { error: 'Bad answer' })
    const n = await one("SELECT COUNT(*) AS live FROM mission_crew c JOIN missions m ON m.id = c.mission WHERE c.reporter = ? AND m.state <> 'closed' AND m.id <> ?", reporter, id)
    if (Number(n!.live) >= LIMITS.live) return reply(429, { error: 'Too many missions' })
    // One statement, so that two players can't take the last place at once.
    await db.prepare(`INSERT OR IGNORE INTO mission_crew (mission, reporter, role, handle, share, answered, at)
      SELECT m.id, ?, ?, ?, ?, 0, ? FROM missions m WHERE m.id = ? AND m.shard = ? AND m.state = 'open' AND m.at >= ? AND m.owner <> ?
        AND (SELECT COUNT(*) FROM mission_crew c WHERE c.mission = m.id AND c.role = ?) < CASE ? WHEN 'escort' THEN m.escort ELSE m.gunner END`)
      .bind(reporter, role, handle, handle ? share : null, now, id, shard, now - KEEP_MS, reporter, role, role).all()
    if (!(await one('SELECT 1 AS here FROM mission_crew WHERE mission = ? AND reporter = ?', id, reporter))) return reply(409, { error: 'No place left' })
    return done()
  }
  if (pathname === '/v1/missions/leave') {
    // Whoever was there when it ended can still answer, so leaving is only for missions that are going on.
    await db.prepare("DELETE FROM mission_crew WHERE mission = ? AND reporter = ? AND (SELECT state FROM missions WHERE id = ?) <> 'closed'").bind(id, reporter, id).all()
    return done()
  }
  if (pathname === '/v1/missions/start') {
    const m = await one(`${LISTED} WHERE m.id = ? AND m.owner = ?`, id, reporter)
    if (!m) return reply(404, { error: 'Not found' })
    if (m.state === 'open') {
      const { filled, needs } = listed(m)
      if (!seatsOf(filled)) return reply(409, { error: 'Nobody accepted yet' })
      if (seatsOf(filled) < seatsOf(needs) && body.partial !== true) return reply(409, { error: 'Not full' })
      await db.prepare("UPDATE missions SET state = 'active' WHERE id = ? AND owner = ? AND state = 'open'").bind(id, reporter).all()
    }
    return done()
  }
  if (pathname === '/v1/missions/close') {
    // A mission that never started has nothing to answer about, so it goes at once with everything in it.
    const own = 'SELECT id FROM missions WHERE id = ? AND owner = ?'
    await db.batch([
      db.prepare("DELETE FROM missions WHERE id = ? AND owner = ? AND state = 'open'").bind(id, reporter),
      db.prepare(`UPDATE mission_crew SET handle = NULL, share = NULL WHERE mission IN (${own})`).bind(id, reporter),
      db.prepare("UPDATE missions SET state = 'closed', handle = NULL WHERE id = ? AND owner = ?").bind(id, reporter),
      ...tidy(db, now),
    ])
    return done()
  }
  if (pathname === '/v1/missions/rate') {
    const { stars, paid } = body
    // Without stars the player would rather not say, and is not asked again.
    if (stars !== null && !(whole(stars, 1, 5) && typeof paid === 'boolean')) return reply(400, { error: 'Bad rating' })
    const m = await one("SELECT m.owner FROM missions m JOIN mission_crew c ON c.mission = m.id WHERE m.id = ? AND c.reporter = ? AND c.answered = 0 AND m.state = 'closed'", id, reporter)
    if (!m) return done()
    await db.batch([
      // A player counts once for a mission giver, with their latest answer.
      ...(stars === null ? [] : [db.prepare('INSERT INTO mission_ratings (owner, reporter, stars, paid, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET stars = excluded.stars, paid = excluded.paid, at = excluded.at').bind(m.owner, reporter, stars, paid ? 1 : 0, now)]),
      db.prepare('UPDATE mission_crew SET answered = 1 WHERE mission = ? AND reporter = ?').bind(id, reporter),
      ...tidy(db, now),
    ])
    return done()
  }
  return reply(404, { error: 'Not found' })
}
