// Escort and gunner missions: who sees which handle and when, places, starting early, closing, ratings and shards.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const SERVICE = 'https://reports.test', SHARD = 'pub_use1b_12345678_010', OTHER = 'pub_use1b_12345678_020'
async function bundle(contents, define = {}) {
  const { outputFiles } = await build({
    stdin: { contents, resolveDir: root, loader: 'ts' }, define, logLevel: 'error',
    bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', alias: { '@': path.join(root, 'src') },
  })
  return outputFiles[0].text
}
const run = (code, localStorage, fetch) => {
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', 'localStorage', 'fetch', code)(mod, mod.exports, createRequire(import.meta.url), localStorage, fetch)
  return mod.exports
}
const [app, server] = await Promise.all([
  bundle("export * from './src/store/missionStore'; export * from './src/store/shardStore'; export { useDanger } from './src/store/dangerStore'", { 'import.meta.env': JSON.stringify({ VITE_REPORT_URL: SERVICE }) }),
  bundle("export * from './server/api'; export * from './server/missions'"),
])
const { handle, KEEP_MS, LIMITS } = run(server)

function service() {
  const sql = new DatabaseSync(':memory:')
  sql.exec(fs.readFileSync(path.join(root, 'server/schema.sql'), 'utf8'))
  const statement = (text, values = []) => ({ bind: (...v) => statement(text, v), all: async () => ({ results: sql.prepare(text).all(...values) }) })
  const db = { prepare: (text) => statement(text), batch: async (list) => { for (const s of list) await s.all() } }
  const s = { sql, now: undefined, answers: [], sent: [] }
  s.fetch = async (url, init) => {
    s.sent.push(url + (init?.body ?? ''))
    const res = await handle(new Request(url, init), db, s.now)
    s.answers.push(await res.clone().text())
    return res
  }
  s.dump = () => ['missions', 'mission_crew', 'mission_ratings', 'mission_posts'].map((t) => JSON.stringify(sql.prepare(`SELECT * FROM ${t}`).all())).join()
  return s
}
async function player(s, shard = SHARD) {
  const store = new Map()
  const m = run(app, { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) }, s.fetch)
  await m.confirmShard(shard)
  return { ...m, store, state: () => m.useMissions.getState(), mine: () => m.useMissions.getState().mine, open: () => m.useMissions.getState().open }
}
const ASK = { system: 'stanton', needs: { escort: 2, gunner: 1 }, minutes: 90, pay: 50_000, note: 'Cargo run' }
/** A giver with a mission, and players who can see it. */
async function posted(n, ask = {}, name = 'Giver_One') {
  const s = service(), giver = await player(s), crew = []
  assert.equal(await giver.postMission({ ...ASK, ...ask }, name), true)
  for (let i = 0; i < n; i++) { const p = await player(s); await p.refreshMissions(); crew.push(p) }
  return { s, giver, crew, id: giver.mine()[0].id }
}

test('a mission is only shown on its own shard, and nothing says who made it or where', async () => {
  const { s, giver, crew: [a], id } = await posted(1)
  const far = await player(s, OTHER)
  await far.refreshMissions()
  assert.deepEqual(far.open(), [])
  assert.equal(await far.acceptMission(id, 'escort', null, 'mission'), false, 'not even with its number')
  const [m] = a.open()
  assert.deepEqual({ system: m.system, needs: m.needs, minutes: m.minutes, pay: m.pay, note: m.note, filled: m.filled }, { ...ASK, filled: { escort: 0, gunner: 0 } })
  const { code } = giver.useShard.getState(), number = giver.store.get('sc-nav-missions-v1')
  for (const secret of ['Giver_One', SHARD, code, number]) assert(!s.answers.some((t) => t.includes(secret)), secret)
  assert(!s.sent.some((t) => t.includes(SHARD)), 'the name of the shard stays on the computer')
})
test('handles show once the mission starts, and only to those the player chose', async () => {
  const { s, giver, crew: [a, b, c], id } = await posted(3)
  assert.equal(await a.acceptMission(id, 'escort', 'Pilot_A', 'mission'), true)
  assert.equal(await b.acceptMission(id, 'escort', 'Pilot_B', 'everyone'), true)
  assert.equal(await c.acceptMission(id, 'gunner', null, 'mission'), true)
  const all = [giver, a, b, c]
  for (const p of all) { await p.refreshMissions(); assert.deepEqual(p.mine()[0].handles, []); assert.equal(p.mine()[0].silent, 0) }
  assert(!s.answers.some((t) => /Pilot_|Giver_/.test(t)))
  await giver.startMission(id, false)
  for (const p of all) await p.refreshMissions()
  const seen = (p) => [p.mine()[0].handles.map((h) => h.handle), p.mine()[0].silent]
  assert.deepEqual(seen(giver), [['Pilot_A', 'Pilot_B'], 1])
  assert.deepEqual(seen(a), [['Giver_One', 'Pilot_B'], 1])
  assert.deepEqual(seen(b), [['Giver_One'], 2])
  assert.deepEqual(seen(c), [['Giver_One', 'Pilot_B'], 1])
  assert.match(a.useDanger.getState().note.text, /has started/)
  await giver.closeMission(id)
  assert(!/Pilot_|Giver_/.test(s.dump()), 'deleted when the mission closes')
})
test('a mission works with no handles at all', async () => {
  const { giver, crew: [a], id } = await posted(1, { needs: { escort: 0, gunner: 1 } }, null)
  await a.acceptMission(id, 'gunner', null, 'mission')
  await giver.startMission(id, false)
  await a.refreshMissions()
  for (const p of [giver, a]) assert.deepEqual([p.mine()[0].state, p.mine()[0].handles, p.mine()[0].silent], ['active', [], 1])
  await giver.closeMission(id); await a.refreshMissions()
  assert.equal(a.mine()[0].state, 'closed')
})
test('places run out, and the giver can start with fewer only after saying so', async () => {
  const { giver, crew: [a, b], id } = await posted(2, { needs: { escort: 1, gunner: 1 } })
  assert.equal(await giver.startMission(id, true), false, 'nobody there yet')
  await a.acceptMission(id, 'escort', null, 'mission')
  assert.equal(await b.acceptMission(id, 'escort', null, 'mission'), false)
  assert.match(b.state().error, /taken/)
  assert.equal(await giver.startMission(id, false), false)
  assert.equal(giver.mine()[0].state, 'open')
  assert.equal(await giver.startMission(id, true), true)
  assert.equal(giver.mine()[0].state, 'active')
  assert.equal(await b.acceptMission(id, 'gunner', null, 'mission'), false, 'started')
  await b.refreshMissions()
  assert.deepEqual(b.open(), [])
  assert.equal(await a.startMission(id, true), false, 'only the giver can')
})
test('closing asks those who flew, and only they see their own answer later', async () => {
  const { s, giver, crew: [a, b], id } = await posted(2)
  await a.acceptMission(id, 'escort', 'Pilot_A', 'mission'); await b.acceptMission(id, 'escort', null, 'mission')
  assert.equal(await a.rateMission(id, 1, false), true)
  assert.equal(s.sql.prepare('SELECT COUNT(*) AS n FROM mission_ratings').get().n, 0, 'not before it is over')
  await giver.startMission(id, true); await giver.closeMission(id)
  assert.deepEqual(giver.mine(), [])
  await a.refreshMissions(); await b.refreshMissions()
  assert.equal(a.mine()[0].state, 'closed')
  await a.rateMission(id, 2, false)
  assert.deepEqual(a.mine(), [], 'asked once')
  await b.rateMission(id, null)
  assert.equal(s.sql.prepare('SELECT COUNT(*) AS n FROM missions').get().n, 0, 'gone once everyone answered')
  await giver.postMission(ASK, null)
  s.answers.length = 0
  for (const p of [giver, a, b]) await p.refreshMissions()
  assert.deepEqual(a.state().earlier, [{ id: giver.mine()[0].id, stars: 2, paid: false }])
  assert.deepEqual([giver.state().earlier, b.state().earlier], [[], []])
  assert.equal(s.answers.filter((t) => t.includes('stars')).length, 1)
})
test('calling off or leaving removes everything at once', async () => {
  const { s, giver, crew: [a], id } = await posted(1)
  await a.acceptMission(id, 'escort', 'Pilot_A', 'mission')
  await a.leaveMission(id)
  assert(!s.dump().includes('Pilot_A'))
  await a.acceptMission(id, 'escort', 'Pilot_A', 'mission')
  await giver.closeMission(id); await a.refreshMissions()
  assert.deepEqual(a.mine(), [])
  assert.match(a.useDanger.getState().note.text, /called off/)
  assert.deepEqual([s.sql.prepare('SELECT COUNT(*) AS n FROM missions').get().n, s.sql.prepare('SELECT COUNT(*) AS n FROM mission_crew').get().n], [0, 0])
})
test('nonsense and floods are refused, and nothing stays longer than a week', async () => {
  const s = service(), p = await player(s), { code } = p.useShard.getState(), reporter = crypto.randomUUID()
  const post = async (path, body) => (await s.fetch(`${SERVICE}/v1/missions${path}`, { method: 'POST', body: JSON.stringify({ reporter, shard: code, ...body }) })).status
  const good = () => ({ ...ASK, id: crypto.randomUUID() })
  for (const bad of [{ needs: { escort: 0, gunner: 0 } }, { needs: { escort: LIMITS.seats, gunner: 1 } }, { minutes: 5 }, { pay: -1 }, { pay: 1.5 }, { note: 'x'.repeat(201) }, { system: 'sol' }, { id: 'x' }]) assert.equal(await post('', { mission: { ...good(), ...bad } }), 400, JSON.stringify(bad))
  assert.equal(await post('', { mission: good(), handle: 'not a name' }), 400)
  assert.equal(await post('', { mission: good(), shard: 'pub_use1b' }), 400)
  assert.equal((await s.fetch(`${SERVICE}/v1/missions`)).status, 400)
  for (let i = 0; i < LIMITS.perDay; i++) { const mission = good(); assert.equal(await post('', { mission }), 200); await post('/close', { id: mission.id }) }
  assert.equal(await post('', { mission: good() }), 429, 'calling off does not reset the day')
  s.now = Date.now() + 25 * 3600_000
  for (let i = 0; i < LIMITS.live; i++) assert.equal(await post('', { mission: good(), handle: 'Giver_One' }), 200)
  assert.equal(await post('', { mission: good() }), 429)
  s.now += KEEP_MS + 1000
  await post('/mine', {})
  assert(!s.dump().includes('Giver_One'))
})
