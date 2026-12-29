import { reply, type Database, type Row } from './api'
import { plain, sameKey } from './places'
import { isId, type Km } from './rules'

/**
 * Landing approaches players share. Nobody else sees one until the owner of the map has approved it.
 *
 * Nothing here may come from the game's telemetry: its developer terms (section 5) don't let that be pooled across
 * players. So a touchdown or gate marked as an estimate is turned down, and so is anything with an `own` part.
 */

export const SIZES = ['small', 'medium', 'large', 'capital'] as const
export type Size = (typeof SIZES)[number]
/** What the player sets for a straight approach. Speeds are in metres a second. */
export type Plan = { course: number; slope: number; length: number; hover: number; speed: number }
export const LIMITS: Record<keyof Plan, [number, number]> = { course: [0, 360], slope: [1, 80], length: [500, 30_000], hover: [5, 1000], speed: [10, 500] }
export const MAX_GATES = 12

/** `fix`: /showlocation. `map`: a place or click on the map. `typed`: worked out from what the player typed. */
export const SHARED_ORIGINS = ['fix', 'map', 'typed'] as const
type From = (typeof SHARED_ORIGINS)[number]
export type SharedGate = { e: number; n: number; u: number; from: From }
export type SharedApproach = {
  id: string; name: string; note: string; system: string; placeName: string
  site: { frame: 'ground' | 'space'; body: string | null; km: Km }
  siteFrom: From; siteHeight: boolean
  kind: 'straight' | 'recorded'
  plan: Plan
  /** Empty for a straight one, as they follow from the plan. */
  gates: SharedGate[]
  missed: { climb: number; heading: number }
  /** Largest ship it suits, as chosen by the player who shared it. */
  size: Size | null
}
/** For each ship size: how many said it worked, and how many voted. */
export type Votes = Partial<Record<Size, [yes: number, all: number]>>
export type LiveApproach = SharedApproach & { votes: Votes }
export type ApproachState = 'waiting' | 'live' | 'refused'
/** What the owner sees while deciding. `by` stands for the copy of the app it came from. */
export type ApproachToReview = LiveApproach & { state: ApproachState; saved: number; by: string }
/** What the owner can do. `keep` drops the votes, which brings back one that players voted off the list. */
export type ApproachReview =
  | { action: 'list' }
  | { action: 'approve'; id: string; name: string; note: string; size: Size | null }
  | { action: 'refuse' | 'refuse-all' | 'remove' | 'keep'; id: string }

export const NAME_MAX = 80
export const NOTE_MAX = 500
/** One copy of the app can send this many a day. */
export const PER_DAY = 10
export const VOTES_PER_DAY = 50
const MOST_WAITING = 300
/** In one star system, so that the list stays small enough to send. */
const MOST_LIVE = 1000
/** Long enough for the player to see that an approach was not added. */
const REFUSED_MS = 30 * 24 * 3600_000
const DAY = 24 * 3600_000
const MAX_BODY = 6_000
/** Below this many votes for a ship size, they say little. */
export const FEW_VOTES = 3

const SYSTEMS = ['stanton', 'pyro', 'nyx']
const isSize = (v: unknown): v is Size => SIZES.includes(v as Size)
const within = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max
const isFrom = (v: unknown): v is From => SHARED_ORIGINS.includes(v as From)
const line = (v: unknown, max: number) => (typeof v === 'string' && plain(v).length <= max ? plain(v) : null)

/** The words of an approach, tidied, or null when they can't be used. */
export function readWords(v: unknown): Pick<SharedApproach, 'name' | 'note' | 'size'> | null {
  const r = (v ?? {}) as SharedApproach
  const name = line(r.name, NAME_MAX), note = line(r.note, NOTE_MAX)
  return name && /[\p{L}\p{N}]/u.test(name) && note !== null && (r.size === null || isSize(r.size)) ? { name, note, size: r.size } : null
}

/** An approach with only the fields it should have, or null when something is wrong with it. */
export function readApproach(v: unknown): SharedApproach | null {
  const r = v as SharedApproach & { own?: unknown }
  const words = readWords(v)
  if (!words || r.own !== undefined || !isId(r.id) || !SYSTEMS.includes(r.system) || !isFrom(r.siteFrom) || typeof r.siteHeight !== 'boolean') return null
  const placeName = line(r.placeName ?? '', NAME_MAX), { site, plan, missed, kind } = r
  if (placeName === null || !site || !plan || !missed) return null
  if (site.frame === 'ground' ? !(typeof site.body === 'string' && /^[\w-]{1,64}$/.test(site.body)) : site.frame !== 'space' || site.body !== null) return null
  const far = site.frame === 'ground' ? 1e5 : 1e9
  if (!Array.isArray(site.km) || site.km.length !== 3 || !site.km.every((n) => within(n, -far, far))) return null
  if (!(Object.keys(LIMITS) as (keyof Plan)[]).every((k) => within(plan[k], ...LIMITS[k]))) return null
  if (!within(missed.climb, 1, 20_000) || !within(missed.heading, 0, 360)) return null
  let gates: SharedGate[] = []
  if (kind === 'recorded') {
    if (!Array.isArray(r.gates) || !r.gates.length || r.gates.length > MAX_GATES) return null
    if (!r.gates.every((g) => g && isFrom(g.from) && [g.e, g.n, g.u].every((n) => within(n, -100_000, 100_000)))) return null
    gates = r.gates.map(({ e, n, u, from }) => ({ e, n, u, from }))
  } else if (kind !== 'straight') return null
  const { id, system, siteFrom, siteHeight } = r
  return {
    id, ...words, system, placeName, site: { frame: site.frame, body: site.body, km: [site.km[0], site.km[1], site.km[2]] }, siteFrom, siteHeight, kind,
    plan: { course: plan.course, slope: plan.slope, length: plan.length, hover: plan.hover, speed: plan.speed }, gates,
    missed: { climb: missed.climb, heading: missed.heading },
  }
}

/** The share of yes votes that the votes so far make likely at least (Wilson), so one yes does not beat nineteen of twenty. */
export function score([yes, all]: [number, number]) {
  if (!all) return 0
  const z = 1.96, p = yes / all
  return (p + (z * z) / (2 * all) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * all)) / all)) / (1 + (z * z) / all)
}

/** Voted off the list: five votes or more, and for no ship size did three in ten say it worked. */
export function votedOff(votes: Votes) {
  const list = Object.values(votes)
  return list.reduce((sum, [, all]) => sum + all, 0) >= 5 && list.every(([yes, all]) => yes / all < 0.3)
}

const votesOf = (r: Row) => JSON.parse(String(r.votes)) as Votes
const live = (r: Row): LiveApproach => ({ ...(JSON.parse(String(r.data)) as SharedApproach), votes: votesOf(r) })
/** Counted from the votes themselves, so two votes at once can't lose one. */
const COUNT = `UPDATE approaches SET votes = (SELECT json_group_object(size, json_array(yes, n)) FROM
  (SELECT size, SUM(good) AS yes, COUNT(*) AS n FROM approach_votes WHERE approach = ? GROUP BY size)) WHERE id = ?`

async function add(db: Database, reporter: string, a: SharedApproach, now: number) {
  const [{ mine, waiting }] = (await db.prepare(`SELECT (SELECT COUNT(*) FROM approaches WHERE reporter = ? AND saved > ? AND id <> ?) AS mine,
    (SELECT COUNT(*) FROM approaches WHERE state = 'waiting') AS waiting`).bind(reporter, now - DAY, a.id).all()).results
  if (Number(mine) >= PER_DAY || Number(waiting) >= MOST_WAITING) return false
  await db.batch([
    db.prepare("DELETE FROM approaches WHERE state = 'refused' AND decided < ?").bind(now - REFUSED_MS),
    db.prepare(`INSERT OR IGNORE INTO approaches (id, reporter, system, data, votes, state, saved, decided) VALUES (?, ?, ?, ?, '{}', 'waiting', ?, 0)`)
      .bind(a.id, reporter, a.system, JSON.stringify(a), now),
  ])
  return true
}

async function vote(db: Database, reporter: string, id: string, size: Size, good: boolean, now: number) {
  const [r] = (await db.prepare(`SELECT (SELECT COUNT(*) FROM approaches WHERE id = ? AND state = 'live' AND reporter <> ?) AS found,
    (SELECT COUNT(*) FROM approach_votes WHERE reporter = ? AND at > ? AND NOT (approach = ? AND size = ?)) AS today`).bind(id, reporter, reporter, now - DAY, id, size).all()).results
  if (!Number(r.found)) return reply(409, { error: 'No vote on this approach' })
  if (Number(r.today) >= VOTES_PER_DAY) return reply(429, { error: 'Too many votes' })
  await db.batch([
    db.prepare(`INSERT INTO approach_votes (approach, reporter, size, good, at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET good = excluded.good, at = excluded.at`).bind(id, reporter, size, good ? 1 : 0, now),
    db.prepare(COUNT).bind(id, id),
  ])
  const [row] = (await db.prepare('SELECT votes FROM approaches WHERE id = ?').bind(id).all()).results
  return reply(200, { votes: row ? votesOf(row) : {} })
}

async function review(db: Database, body: Record<string, unknown>, now: number) {
  const { action, id } = body as { action: ApproachReview['action']; id: string }
  const dropVotes = () => db.prepare('DELETE FROM approach_votes WHERE approach = ?').bind(id)
  if (action !== 'list') {
    if (!isId(id)) return reply(400, { error: 'Bad id' })
    if (action === 'approve') {
      const words = readWords(body)
      if (!words) return reply(400, { error: 'Bad name' })
      const [r] = (await db.prepare("SELECT a.data, a.state, (SELECT COUNT(*) FROM approaches b WHERE b.system = a.system AND b.state = 'live') AS n FROM approaches a WHERE a.id = ?").bind(id).all()).results
      if (!r) return reply(404, { error: 'Not found' })
      if (r.state !== 'live' && Number(r.n) >= MOST_LIVE) return reply(409, { error: 'Too many approaches' })
      await db.prepare("UPDATE approaches SET state = 'live', data = ?, decided = ? WHERE id = ?").bind(JSON.stringify({ ...JSON.parse(String(r.data)), ...words }), now, id).all()
    } else if (action === 'refuse' || action === 'remove') {
      await db.batch([db.prepare("UPDATE approaches SET state = 'refused', votes = '{}', decided = ? WHERE id = ?").bind(now, id), dropVotes()])
    } else if (action === 'keep') {
      await db.batch([dropVotes(), db.prepare("UPDATE approaches SET votes = '{}' WHERE id = ?").bind(id)])
    } else if (action === 'refuse-all') {
      await db.prepare("UPDATE approaches SET state = 'refused', decided = ? WHERE state = 'waiting' AND reporter = (SELECT reporter FROM approaches WHERE id = ?)").bind(now, id).all()
    } else return reply(400, { error: 'Bad action' })
  }
  const rows = (await db.prepare("SELECT * FROM approaches WHERE state <> 'refused' ORDER BY state DESC, saved LIMIT 4000").bind().all()).results
  return reply(200, { approaches: rows.map((r): ApproachToReview => ({ ...live(r), state: r.state as ApproachState, saved: Number(r.saved), by: String(r.reporter).slice(0, 8) })) })
}

/** Answers everything under /v1/approaches. `reviewKey` is a secret of the service. Without one, nobody can approve anything. */
export async function handleApproaches(request: Request, url: URL, db: Database, now: number, reviewKey: string): Promise<Response> {
  const { pathname } = url
  if (request.method === 'GET' && pathname === '/v1/approaches') {
    const system = url.searchParams.get('system')
    if (!SYSTEMS.includes(system ?? '')) return reply(400, { error: 'Bad system' })
    const rows = (await db.prepare(`SELECT data, votes FROM approaches WHERE system = ? AND state = 'live' ORDER BY decided DESC LIMIT ${MOST_LIVE}`).bind(system).all()).results
    return reply(200, { approaches: rows.filter((r) => !votedOff(votesOf(r))).map(live) })
  }
  if (request.method !== 'POST') return reply(404, { error: 'Not found' })
  const text = await request.text()
  if (text.length > MAX_BODY) return reply(413, { error: 'Too large' })
  let body: Record<string, unknown>
  try { body = JSON.parse(text) } catch { return reply(400, { error: 'Bad JSON' }) }

  if (pathname === '/v1/approaches/review') {
    if (!(await sameKey(request.headers.get('authorization')?.replace(/^Bearer /, ''), reviewKey))) return reply(403, { error: 'Not allowed' })
    return review(db, body ?? {}, now)
  }
  const reporter = body?.reporter
  if (!isId(reporter)) return reply(400, { error: 'Bad reporter' })
  if (pathname === '/v1/approaches') {
    const a = readApproach(body.approach)
    if (!a) return reply(400, { error: 'Bad approach' })
    return (await add(db, reporter, a, now)) ? reply(200, { ok: true }) : reply(429, { error: 'Too many approaches' })
  }
  if (pathname === '/v1/approaches/mine') {
    const rows = (await db.prepare('SELECT id, state FROM approaches WHERE reporter = ? ORDER BY saved DESC LIMIT 200').bind(reporter).all()).results
    return reply(200, { approaches: rows.map((r) => ({ id: r.id, state: r.state })) })
  }
  if (pathname === '/v1/approaches/undo') {
    if (!isId(body.id)) return reply(400, { error: 'Bad id' })
    // Once approved, others may be using it, so only the owner can take it off.
    await db.prepare("DELETE FROM approaches WHERE id = ? AND reporter = ? AND state <> 'live'").bind(body.id, reporter).all()
    return reply(200, { ok: true })
  }
  if (pathname === '/v1/approaches/vote') {
    if (!isId(body.id) || !isSize(body.size) || typeof body.good !== 'boolean') return reply(400, { error: 'Bad vote' })
    return vote(db, reporter, body.id, body.size, body.good, now)
  }
  return reply(404, { error: 'Not found' })
}
