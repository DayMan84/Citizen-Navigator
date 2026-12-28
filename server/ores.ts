import { reply, type Database } from './api'
import { isId, type Km } from './rules'

/** Players' ore finds. The app and the shared service both follow the rules here. */

/** Somewhere a player found an ore, on the ground of a world. */
export type OreReport = {
  id: string; ore: string; system: string; body: string; km: Km
  /** When the position was measured. */
  at: number
  /** Whether `km` turns with the world. False where the app does not know how fast the world turns, so the place can't be shown yet. */
  turns: boolean
  /** Game version, such as 5.0. */
  patch: string
}
/** Finds close together: how many players logged this ore there on one patch, and the middle of their places. */
export type OreCell = { system: string; body: string; ore: string; patch: string; cell: string; km: Km; players: number }
export type OreMap = {
  /** When this list was made. Later finds are not in it yet. */
  built: number
  cells: OreCell[]
  /** Players' finds on worlds where they can't be placed yet. */
  unplaced: { system: string; body: string; ore: string; players: number }[]
}

/** Size of a cell as an angle: 6 km across on a small moon, 25 km on Hurston. */
const CELL = 0.025
/** Rocks come and go, but an area stays good for much longer. */
export const FIND_LIFE_MS = 180 * 24 * 3600_000
export const BATCH = 25
const PER_HOUR = 100
/** All players together. Keeps room in the free plan for the PvP reports. */
const PER_DAY = 5_000
/** The list is made at most this often, because it reads every find. */
export const REBUILD_MS = 30 * 60_000
const MOST_CELLS = 12_000
const MAX_BODY = 8_000

const SYSTEMS = ['stanton', 'pyro', 'nyx']
const isPatch = (v: unknown): v is string => typeof v === 'string' && /^\d{1,2}\.\d{1,2}$/.test(v)
const isKm = (v: unknown): v is Km => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Math.abs(n) < 100_000) && Math.hypot(...v) > 0.1
const isName = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z][A-Za-z ]{1,23}$/.test(v)
const isBody = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v)

/** The cell a place is in. Cells get fewer towards the poles, so they stay about the same size. */
export function cellOf([x, y, z]: Km) {
  const row = Math.floor(Math.asin(z / Math.hypot(x, y, z)) / CELL)
  const across = Math.max(1, Math.round((2 * Math.PI * Math.cos((row + 0.5) * CELL)) / CELL))
  return `${row}:${Math.min(across - 1, Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * across))}`
}

/** A find with only the fields it should have, or null when something is wrong with it. */
export function readFind(v: unknown, now: number): OreReport | null {
  const r = v as OreReport
  if (!r || typeof r !== 'object' || !isId(r.id) || !isName(r.ore) || !SYSTEMS.includes(r.system) || !isBody(r.body) || !isKm(r.km)) return null
  if (typeof r.turns !== 'boolean' || !isPatch(r.patch) || !Number.isFinite(r.at)) return null
  // A find made offline can be old, and clocks are a little off.
  if (r.at > now + 3600_000 || r.at < now - FIND_LIFE_MS) return null
  const { id, ore, system, body, km, at, turns, patch } = r
  return { id, ore, system, body, km: [km[0], km[1], km[2]], at: Math.round(at), turns, patch }
}

/** What the service sends, checked. Rows that make no sense are left out. */
export function readMap(v: unknown): OreMap {
  const { built, cells, unplaced } = v as { built: number; cells: unknown[][]; unplaced: unknown[][] }
  if (!Number.isFinite(built) || !Array.isArray(cells) || !Array.isArray(unplaced)) throw new Error('Not an ore list')
  return {
    built,
    cells: cells.map(([system, body, ore, patch, cell, x, y, z, players]) => ({ system, body, ore, patch, cell, km: [x, y, z], players }) as OreCell)
      .filter((c) => SYSTEMS.includes(c.system) && isBody(c.body) && isName(c.ore) && isPatch(c.patch) && isKm(c.km) && c.players > 0),
    unplaced: unplaced.map(([system, body, ore, players]) => ({ system, body, ore, players }) as OreMap['unplaced'][number])
      .filter((c) => isBody(c.body) && isName(c.ore) && c.players > 0),
  }
}

async function list(db: Database, now: number) {
  const [row] = (await db.prepare('SELECT built, changed FROM ore_map WHERE id = 1').bind().all()).results
  if (!row || (Number(row.changed) >= Number(row.built) && now - Number(row.built) >= REBUILD_MS)) {
    // SQLite writes the JSON itself: reading thousands of rows here would take more time than the free plan gives.
    await db.batch([
      db.prepare('DELETE FROM ore_finds WHERE saved < ?').bind(now - FIND_LIFE_MS),
      db.prepare(`INSERT INTO ore_map (id, built, changed, cells, unplaced) VALUES (1, ?, 0,
        (SELECT json_group_array(json_array(system, body, ore, patch, cell, x, y, z, players)) FROM
          (SELECT system, body, ore, patch, cell, ROUND(AVG(x), 1) AS x, ROUND(AVG(y), 1) AS y, ROUND(AVG(z), 1) AS z, COUNT(*) AS players
            FROM ore_finds WHERE turns = 1 GROUP BY system, body, ore, patch, cell ORDER BY MAX(saved) DESC LIMIT ${MOST_CELLS})),
        (SELECT json_group_array(json_array(system, body, ore, players)) FROM
          (SELECT system, body, ore, COUNT(*) AS players FROM ore_finds WHERE turns = 0 GROUP BY system, body, ore)))
        ON CONFLICT (id) DO UPDATE SET built = excluded.built, changed = 0, cells = excluded.cells, unplaced = excluded.unplaced`).bind(now),
    ])
  }
  const [made] = (await db.prepare('SELECT built, cells, unplaced FROM ore_map WHERE id = 1').bind().all()).results
  return `{"built":${Number(made.built)},"cells":${made.cells},"unplaced":${made.unplaced}}`
}

async function add(db: Database, reporter: string, finds: OreReport[], now: number) {
  const [{ mine }] = (await db.prepare('SELECT COUNT(*) AS mine FROM ore_finds WHERE reporter = ? AND saved > ?').bind(reporter, now - 3600_000).all()).results
  if (Number(mine) + finds.length > PER_HOUR) return false
  // Row numbers go up by one, so this counts a day's finds without reading them.
  const [{ today }] = (await db.prepare('SELECT MAX(rowid) - (SELECT rowid FROM ore_finds WHERE saved > ? ORDER BY saved LIMIT 1) AS today FROM ore_finds').bind(now - 24 * 3600_000).all()).results
  if (Number(today ?? 0) + finds.length > PER_DAY) return false
  await db.batch([
    // One player counts once in a cell, however many rocks they log there.
    ...finds.map((f) => db.prepare(`INSERT INTO ore_finds (reporter, system, body, ore, patch, cell, id, x, y, z, turns, at, saved) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (reporter, system, body, ore, patch, cell) DO UPDATE SET saved = excluded.saved`)
      .bind(reporter, f.system, f.body, f.ore, f.patch, cellOf(f.km), f.id, ...f.km, f.turns ? 1 : 0, f.at, now)),
    db.prepare('UPDATE ore_map SET changed = ? WHERE id = 1').bind(now),
  ])
  return true
}

/** Answers everything under /v1/ores. The PvP reports have their own tables and are not touched here. */
export async function handleOres(request: Request, pathname: string, db: Database, now: number): Promise<Response> {
  if (request.method === 'GET' && pathname === '/v1/ores') return reply(200, await list(db, now))
  if (request.method !== 'POST') return reply(404, { error: 'Not found' })
  const text = await request.text()
  if (text.length > MAX_BODY) return reply(413, { error: 'Too large' })
  let body: Record<string, unknown>
  try { body = JSON.parse(text) } catch { return reply(400, { error: 'Bad JSON' }) }
  const reporter = body?.reporter
  if (!isId(reporter)) return reply(400, { error: 'Bad reporter' })

  if (pathname === '/v1/ores') {
    if (!Array.isArray(body.finds) || !body.finds.length || body.finds.length > BATCH) return reply(400, { error: 'Bad finds' })
    const finds = body.finds.map((f) => readFind(f, now))
    if (!finds.every((f) => f !== null)) return reply(400, { error: 'Bad find' })
    return (await add(db, reporter, finds, now)) ? reply(200, { ok: true }) : reply(429, { error: 'Too many finds' })
  }
  if (pathname === '/v1/ores/undo') {
    const { ids } = body
    if (!Array.isArray(ids) || !ids.length || ids.length > BATCH || !ids.every(isId)) return reply(400, { error: 'Bad ids' })
    await db.batch([
      db.prepare(`DELETE FROM ore_finds WHERE reporter = ? AND id IN (${ids.map(() => '?').join(',')})`).bind(reporter, ...ids),
      db.prepare('UPDATE ore_map SET changed = ? WHERE id = 1').bind(now),
    ])
    return reply(200, { ok: true })
  }
  return reply(404, { error: 'Not found' })
}
