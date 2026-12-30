import assert from 'node:assert/strict'
import { build } from 'esbuild'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const SERVICE = 'https://reports.test'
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
const APP = `export * from './src/store/dangerStore'; export * from './src/store/holdStore'; export * from './src/store/shardStore'; export * from './src/nav/danger'; export * from './server/rules'
  export { patches } from './src/map/dangerZones'; export { toGlobe } from './src/nav/globeView'
  export { useNavStore } from './src/store/navStore'; export { useOverlayStore } from './src/store/overlayStore'
  export { loadSystemDump, getBody, getBodies, getAllPlaces } from './src/data/stanton'; export { localKmToGlobal, currentGlobalPosition } from './src/nav/frames'`
const [alone, connected, server, log] = await Promise.all([
  bundle(APP, { 'import.meta.env': JSON.stringify({ VITE_REPORT_URL: '' }) }), bundle(APP, { 'import.meta.env': JSON.stringify({ VITE_REPORT_URL: SERVICE }) }),
  bundle("export * from './server/api'"), bundle("export * from './electron/services/deathLog'"),
])

/** The service on a real SQLite database, which is what D1 is. */
function service() {
  const sql = new DatabaseSync(':memory:')
  sql.exec(fs.readFileSync(path.join(root, 'server/schema.sql'), 'utf8'))
  const statement = (text, values = []) => ({ bind: (...v) => statement(text, v), all: async () => ({ results: sql.prepare(text).all(...values) }) })
  const db = { prepare: (text) => statement(text), batch: async (list) => { for (const s of list) await s.all() } }
  const { handle } = run(server)
  const s = { sql, down: false, now: undefined, sent: [] }
  s.fetch = async (url, init) => {
    if (s.down) throw new TypeError('offline')
    if (init?.body) s.sent.push(init.body)
    return handle(new Request(url, init), db, s.now)
  }
  return s
}
const quiet = () => new Promise((r) => setTimeout(r, 40))
/** Every copy of the app in a test, so that settling also ends the time to cancel. */
const copies = []
const settle = () => { copies.forEach((m) => m.releaseAll()); return quiet() }
const SHARD = 'pub_use1b_12345678_010', OTHER = 'pub_use1b_12345678_020'
async function player(remote, shard = SHARD) {
  const store = new Map()
  const local = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) }
  const load = () => run(remote ? connected : alone, local, async (url, init) => String(url).startsWith('/data')
    ? { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, 'public', String(url).split('?')[0]), 'utf8')) } : remote.fetch(url, init))
  const m = load()
  copies.push(m)
  if (shard) await m.confirmShard(shard)
  await m.loadSystemDump('stanton')
  const stop = m.startDanger()
  let clock = Date.now() - 1000
  return {
    ...m, stop, load, store, state: () => m.useDanger.getState(),
    /** Stand on a world, `km` over the ground from longitude 20 on its equator. The watcher checks once a second. */
    async stand(id, km, { up = 0.1, label, source = 'clipboard' } = {}) {
      const body = m.getBody(id), r = body.radiusKm + up, a = 0.35 + km / body.radiusKm
      clock = Math.max(clock + 1100, Date.now())
      const real = Date.now
      Date.now = () => clock
      try {
        const [x, y, z] = m.localKmToGlobal([r * Math.cos(a), r * Math.sin(a), 0], body, clock)
        m.useNavStore.getState().setPlayer({ x, y, z, at: clock, source, label })
      } finally { Date.now = real }
      return clock
    },
  }
}

const L = {
  boom: (killer, id, vehicle = 1000000000001) => `<2026-12-27T03:11:37.678Z> [Notice] <Vehicle Destroyed> Vehicle 'DRAK_Cutlass_Black_${vehicle}' [${vehicle}] class 'X' (owner player [200000000001], driver [0]) destroyed: reason [Combat] level [0] -> [2] flags [4066] killer '${killer}' [${id}] authority [0] [Team_CGP4][Vehicle]`,
  dead: "<2026-12-27T03:11:37.732Z> [Notice] <[ActorState] Dead> [ACTOR STATE][CSCActorControlStateDead::PrePhysicsUpdate] Actor 'TestPilot' [200000000001] ejected from zone 'DRAK_Cutlass_Black_1000000000001' [1000000000001] to zone 'pyro2' [830000000001] due to previous zone being in a destroyed vehicle with detached interior. [Team_ActorFeatures][Actor]",
  crime: (who, crime, s = '38') => `<2026-12-27T03:11:${s}.874Z> [Notice] <SHUDEvent_OnNotification> Added notification "${who} committed ${crime} against you`,
}
const read = (...lines) => { const d = new (run(log).DeathLog)(); return lines.flatMap((l) => d.line(l)) }

test('the log names the player who destroyed the ship you died in, or who the law blames', () => {
  const at = Date.parse('2026-12-27T03:11:37.732Z')
  assert.deepEqual(read(L.boom('Some_Pilot', 200000000002), L.dead).at(-1), { type: 'killed', killer: 'Some_Pilot', at })
  assert.equal(read(L.crime('Some_Player', 'Homicide'))[0].type, 'killed')
  assert.equal(read(L.crime('Some_Player', 'Grievous Bodily Harm'))[0].type, 'seen')
  const both = read(L.boom('Some_Pilot', 200000000002), L.dead, L.crime('Some_Pilot', 'Homicide'))
  assert.equal(both.filter((e) => e.type === 'killed').length, 1, 'one kill counts once')
})
test('nobody is blamed for crashes, NPCs, other ships or your own kills', () => {
  const kills = (...l) => read(...l).filter((e) => e.type === 'killed')
  assert.deepEqual(kills(L.boom('TestPilot', 200000000001), L.dead), [])
  assert.deepEqual(kills(L.boom('none', 0), L.dead), [])
  assert.deepEqual(read(L.boom('AIModule_Unmanned_PU_SecurityNetwork_1000000000009', 1000000000009), L.dead), [])
  assert.deepEqual(kills(L.boom('Some_Pilot', 200000000002, 1000000000005), L.dead), [])
  assert.deepEqual(kills(L.dead), [])
  const name = '<2026-12-27T03:00:00.000Z> [Notice] <Legacy login response> User Login Success - Handle[TestPilot] - Time[1]'
  assert.deepEqual(read(name, L.boom('TestPilot', 200000000001)), [], 'you are not a stranger nearby')
})

test('an area covers 50 km, warns on the way in, asks inside, and clears in two answers', async () => {
  const p = await player()
  await p.stand('hurston', 0)
  p.reportHere('griefing')
  assert.equal(p.state().areas.length, 1)
  assert.equal(p.state().alert, null, 'your own report is no news to you')
  await p.stand('hurston', 200)
  assert.equal(p.state().alert, null)
  await p.stand('hurston', 65)
  assert.equal(p.state().alert.ask, false)
  assert.equal(p.state().alert.level, 'red')
  assert.match(p.state().alert.title, /Griefing reported/)
  const { at } = p.state().alert
  await p.stand('hurston', 45)
  assert.equal(p.state().alert.ask, true)
  assert.equal(p.state().alert.at, at, 'no second round of flashing')
  await p.answer(false)
  assert.equal(p.levelOf(p.state().areas[0]), 'yellow')
  await p.stand('hurston', 40)
  assert.equal(p.state().alert, null, 'asked once a visit')
  await p.stand('hurston', 300)
  await p.stand('hurston', 30)
  assert.equal(p.state().alert.level, 'yellow')
  await p.answer(true)
  assert.equal(p.levelOf(p.state().areas[0]), 'red', 'seen again, so red again')
  for (let i = 0; i < 2; i++) { await p.stand('hurston', 300); await p.stand('hurston', 30); await p.answer(false) }
  assert.equal(p.state().areas.length, 0)
  p.stop()
})
test('a report needs a real position, waits for one, and can be taken back', async () => {
  const p = await player()
  for (const bad of [{ source: 'log' }, { source: 'manual' }, { source: 'telemetry', label: 'QUANTUM' }, { source: 'telemetry', label: 'TRACKING' }]) await p.stand('hurston', 0, bad)
  p.reportHere('pvp')
  assert.equal(p.state().areas.length, 0)
  await p.stand('hurston', 5, { source: 'telemetry', label: 'TRACKING' })
  assert.equal(p.state().areas.length, 0, 'telemetry stays on this computer')
  await p.stand('hurston', 5)
  assert.equal(p.state().areas.length, 1)
  p.reportHere('pvp')
  assert.equal(p.state().areas.length, 1, 'the same fight counts once')
  assert.equal(p.load().useDanger.getState().areas.length, 1, 'kept after a restart')
  await p.undoReport()
  assert.equal(p.state().areas.length, 0)
  p.stop()
})
test('a death is reported where it happened, not where you wake up, and old log lines are ignored', async () => {
  const p = await player()
  const at = await p.stand('hurston', 0)
  await p.stand('hurston', 900)
  p.onDeath('Some_Pilot', at + 100)
  const [area] = p.state().areas
  assert.equal(area.killer, 'Some_Pilot')
  assert(p.overlaps(area, { ...area, km: [1000.1 * Math.cos(0.35), 1000.1 * Math.sin(0.35), 0] }))
  assert.deepEqual(p.state().offenders.map((o) => [o.handle, o.reports]), [['Some_Pilot', 1]])
  p.onDeath('Old_Pilot', Date.now() - 3600_000)
  assert.equal(p.state().areas.length, 1)
  p.onSeen('Stranger', Date.now())
  assert.equal(p.state().sighting, null)
  p.onSeen('Some_Pilot', Date.now())
  assert.equal(p.state().sighting.handle, 'Some_Pilot')
  p.stop()
})
test('a report never holds a position from telemetry, only the /showlocation before it', async () => {
  const p = await player(), flying = { source: 'telemetry', label: 'TRACKING' }
  await p.stand('hurston', 0)
  await p.stand('hurston', 5, flying)
  p.reportHere('pvp')
  const km = p.state().areas[0].km
  assert(Math.hypot(km[0] - 1000.1 * Math.cos(0.35), km[1] - 1000.1 * Math.sin(0.35), km[2]) < 1, 'where /showlocation was, not the 5 km after it')
  await p.stand('hurston', 300, flying)
  p.reportHere('griefing')
  assert.equal(p.state().areas.length, 1, 'too far from it by now')
  assert.equal(p.state().waiting.kind, 'griefing')
  p.stop()
})
test('a death with no /showlocation before it is placed on the map by the player', async () => {
  const p = await player(service()), flying = { source: 'telemetry', label: 'TRACKING' }
  const at = await p.stand('hurston', 0, flying)
  p.onDied(at)
  p.onDeath('Some_Pilot', at)
  assert.equal(p.state().areas.length, 0)
  assert.match(p.state().note.text, /Some_Pilot.*right-click the map/)
  p.onSeen('Some_Pilot', Date.now())
  assert.equal(p.state().sighting.handle, 'Some_Pilot', 'still warned about them')
  await p.stand('hurston', 900)
  p.reportHere('pvp')
  assert.deepEqual([p.state().areas.length, p.state().waiting], [0, null], 'waking up somewhere else is not where it happened')
  p.reportAt('pvp', { system: 'stanton', body: 'hurston', km: [1000, 0, 0] })
  assert.deepEqual([p.state().areas[0].killer, p.state().areas[0].typed], ['Some_Pilot', undefined])
  assert.deepEqual(p.state().kills.length, 1)
  p.stop()
})
test('reports that 0.3.0 left unsent stay on this computer', async () => {
  const s = service(), p = await player(s)
  s.down = true
  await p.stand('hurston', 0)
  p.reportHere('pvp')
  await settle()
  const key = 'sc-nav-danger-v1', old = JSON.parse(p.store.get(key))
  assert.deepEqual([old.own[0].sent, old.own[0].from], [false, 'showlocation'])
  assert.equal(p.load().useDanger.getState().own[0].sent, false, 'a new one is still sent later')
  delete old.own[0].from
  p.store.set(key, JSON.stringify(old))
  const [own] = p.load().useDanger.getState().own
  assert.equal(own.sent, undefined)
  p.stop()
})
test('each report says how its place was measured, and the service takes it', async () => {
  const s = service(), p = await player(s)
  await p.stand('hurston', 0)
  p.reportHere('pvp')
  p.reportAt('griefing', { system: 'stanton', body: 'aberdeen', km: [274, 0, 0] })
  await settle()
  assert.deepEqual(s.sent.map((b) => JSON.parse(b).report.from), ['showlocation', 'map'])
  assert.deepEqual([p.state().own.length, p.state().shared.areas.length], [0, 2])
  p.stop()
})
test('a spot picked on the map is reported there, wherever the player is', async () => {
  const p = await player()
  await p.stand('hurston', 0)
  p.reportAt('pvp', { system: 'stanton', body: 'aberdeen', km: [274, 0, 0] })
  assert.deepEqual([p.state().areas[0].body, p.state().areas[0].km], ['aberdeen', [274, 0, 0]])
  assert.equal(p.state().naming.kind, 'pvp', 'the attacker can be named')
  const station = p.getAllPlaces().find((b) => b.kind === 'lagrange')
  p.reportAt('griefing', { system: 'stanton', global: p.currentGlobalPosition(station), at: Date.now() })
  const last = p.state().areas.at(-1)
  assert.equal(last.body, null)
  assert(last.km.every((v, i) => Math.abs(v - station.position[i] / 1000) < 0.01))
  await p.stand('hurston', 300)
  assert.equal(p.state().alert, null, 'nobody is warned about a place far away')
  await p.undoReport()
  assert.equal(p.state().areas.length, 1)
  p.stop()
})
test('killed with no name in the log, the report key marks the place you died', async () => {
  const p = await player()
  await p.stand('hurston', 0)
  p.onDied(Date.now())
  await p.stand('hurston', 900)
  p.reportHere('griefing')
  assert(p.overlaps(p.state().areas[0], { ...p.state().areas[0], km: [1000.1 * Math.cos(0.35), 1000.1 * Math.sin(0.35), 0] }))
  p.stop()
})

test('players share reports: one answer makes an area yellow and a second removes it for everyone', async () => {
  const s = service()
  const [a, b, c] = await Promise.all([player(s), player(s), player(s)])
  const at = await a.stand('hurston', 0)
  a.onDeath('Some_Pilot', at)
  await settle()
  assert.equal(a.state().own.length, 0, 'handed over')
  assert.equal(a.state().areas.length, 1)
  await Promise.all([b.sync(), c.sync()])
  for (const p of [b, c]) { await p.stand('hurston', 20); assert.equal(p.state().alert.ask, true); assert.match(p.state().alert.who, /Some_Pilot, reported once/) }
  b.onSeen('Some_Pilot', Date.now())
  assert.equal(b.state().sighting.reports, 1)
  await b.answer(false)
  await a.sync()
  assert.equal(a.levelOf(a.state().areas[0]), 'yellow')
  await b.stand('hurston', 300); await b.stand('hurston', 20)
  await b.answer(false)
  await a.sync()
  assert.equal(a.state().areas.length, 1, 'one player cannot remove it alone')
  await c.answer(false)
  await Promise.all([a.sync(), b.sync()])
  for (const p of [a, b, c]) { assert.equal(p.state().areas.length, 0); assert.equal(p.state().offenders[0].reports, 1, 'the record stays'); p.stop() }
  assert(!s.sent.some((body) => body.includes('TestPilot')))
})
test('the warning and the heatmap turn off apart from each other, and a warning on screen goes at once', async () => {
  const remote = service()
  const [a, b] = [await player(remote), await player(remote)]
  await a.stand('hurston', 0); a.reportHere('pvp'); await settle()
  await b.sync()
  const set = b.useOverlayStore.getState().set
  set({ showDanger: false })
  await b.stand('hurston', 20)
  assert.ok(b.state().alert, 'the warning works without the heatmap')
  set({ showDanger: true, dangerAlerts: false })
  assert.equal(b.state().alert, null)
  await b.stand('hurston', 25)
  assert.equal(b.state().alert, null)
  assert.equal(b.state().areas.length, 1, 'the heatmap still has the area')
  a.stop(); b.stop()
})

test('a typed name is marked unconfirmed, and warns others only when two players agree', async () => {
  const s = service()
  const [a, b, c] = await Promise.all([player(s), player(s), player(s)])
  await a.stand('hurston', 0)
  a.reportHere('griefing')
  await settle()
  assert.equal(await a.nameAttacker('not a name!'), false)
  assert(a.state().naming, 'can be tried again')
  assert.equal(await a.nameAttacker(' bad_pilot '), true)
  assert.equal(a.state().naming, null)
  await b.sync()
  assert.deepEqual([b.state().areas[0].killer, b.state().areas[0].typed], ['bad_pilot', true])
  await b.stand('hurston', 20)
  assert.match(b.state().alert.who, /bad_pilot, named by 1 player, unconfirmed/)
  b.onSeen('Bad_Pilot', Date.now())
  assert.equal(b.state().sighting, null, 'one stranger is not enough')
  a.onSeen('Bad_Pilot', Date.now())
  assert.equal(a.state().sighting.reports, 0, 'your own word is enough for you')
  await c.stand('hurston', 400)
  c.reportHere('pvp')
  const named = c.nameAttacker('BAD_PILOT') // while the report is still on its way
  await named; await settle(); await b.sync()
  assert.equal(c.state().own.length, 0)
  assert.deepEqual(b.state().offenders.map((o) => [o.reports, o.typed]), [[0, 2]], 'capitals do not matter')
  b.onSeen('Bad_Pilot', Date.now())
  assert.deepEqual([b.state().sighting.reports, b.state().sighting.typed], [0, 2])
  c.onDeath('Bad_Pilot', await c.stand('hurston', 401))
  await settle(); await b.sync()
  assert.deepEqual(b.state().offenders.map((o) => [o.handle, o.reports, o.typed]), [['Bad_Pilot', 1, 1]], 'the log outranks typing')
  await a.undoReport(); await b.sync()
  assert.equal(b.state().offenders[0].typed, 0, 'taken back with its report')
  for (const p of [a, b, c]) p.stop()
})
test('a name can be added without the service, corrected once shared, and not by anyone else or too late', async () => {
  const p = await player()
  await p.stand('hurston', 0)
  p.reportHere('pvp')
  await p.nameAttacker('Bad_Pilot')
  assert.deepEqual(p.state().offenders.map((o) => [o.reports, o.typed]), [[0, 1]])
  assert.equal(p.load().useDanger.getState().areas[0].typed, true, 'kept after a restart')
  p.stop()
  const s = service(), id = () => crypto.randomUUID(), me = id(), report = { id: id(), kind: 'pvp', system: 'pyro', body: null, km: [1, 2, 3] }
  const post = async (to, body) => { const r = await s.fetch(SERVICE + to, { method: 'POST', body: JSON.stringify({ reporter: me, ...body }) }); return [r.status, await r.json()] }
  s.now = 1e12
  await post('/v1/reports', { report })
  assert.equal((await post('/v1/name', { id: report.id, killer: '<b>' }))[0], 400)
  assert.equal((await post('/v1/name', { id: report.id, killer: 'Someone', reporter: id() }))[0], 409)
  await post('/v1/name', { id: report.id, killer: 'Bad_Pilt' })
  const [, fixed] = await post('/v1/name', { id: report.id, killer: 'Bad_Pilot' })
  assert.deepEqual(fixed.offenders.map((o) => [o.handle, o.typed]), [['Bad_Pilot', 1]], 'the misspelling is gone')
  s.now += 31 * 60_000
  assert.equal((await post('/v1/name', { id: report.id, killer: 'Other' }))[0], 409)
  const logged = { ...report, id: id(), km: [900, 0, 0], killer: 'Log_Pilot' }
  await post('/v1/reports', { report: logged })
  assert.equal((await post('/v1/name', { id: logged.id, killer: 'Other' }))[0], 409, 'the log stands')
})
test('a report can be cancelled before anyone else sees it, and goes out when nobody does', async () => {
  const s = service()
  const a = await player(s)
  const posts = () => s.sent.length
  await a.stand('hurston', 0)
  a.reportHere('pvp')
  await quiet(); await a.sync()
  assert.equal(posts(), 0, 'held, also from the regular exchange')
  const [held] = a.useHolds.getState().items
  assert.deepEqual([held.text, held.shared, held.until - Date.now() > 9000], ['PvP report', true, true])
  a.cancelHold(held.id)
  await quiet(); await a.sync()
  assert.deepEqual([posts(), a.state().areas.length, a.state().naming, a.useHolds.getState().items.length], [0, 0, null, 0])
  a.reportHere('griefing')
  assert.equal(a.state().areas.length, 1, 'a cancelled report does not count as a repeat')
  await a.nameAttacker('Bad_Pilot')
  await settle()
  assert.equal(posts(), 1, 'the name goes along with it')
  assert.deepEqual([a.state().areas[0].kind, a.state().areas[0].killer, a.state().areas[0].typed], ['griefing', 'Bad_Pilot', true])
  a.onDeath('Some_Pilot', await a.stand('hurston', 400))
  assert.match(a.useHolds.getState().items[0].text, /on Some_Pilot/)
  a.cancelHold(a.useHolds.getState().items[0].id)
  await quiet()
  assert.deepEqual([posts(), a.state().offenders.length], [1, 1], 'nobody is blamed for a cancelled one')
  a.stop()
})
test('cancelling works while a report waits for a position, and while it is on its way', async () => {
  const s = service()
  const [a, b] = [await player(s), await player(s)]
  a.reportHere('pvp')
  const [wait] = a.useHolds.getState().items
  assert.equal(wait.waiting, true)
  assert.equal(a.cancellable([wait], true), undefined, 'a question on screen keeps its key')
  assert.equal(a.cancellable([wait], false), wait)
  a.cancelHold(wait.id)
  await a.stand('hurston', 0)
  assert.equal(a.state().areas.length, 0)
  a.reportHere('pvp')
  const { id } = a.state().naming
  a.releaseAll()
  await a.undoReport(id)
  await quiet(); await b.sync()
  assert.equal(s.sent.length, 2, 'it had left, so it is taken back')
  assert.deepEqual([a.state().areas.length, b.state().areas.length], [0, 0])
  a.stop(); b.stop()
})
test('a report made offline is sent later, and turning sharing off keeps it here', async () => {
  const s = service()
  const [a, b] = await Promise.all([player(s), player(s)])
  s.down = true
  await a.stand('hurston', 0)
  a.reportHere('pvp')
  await settle()
  assert.equal(a.state().areas.length, 1)
  s.down = false
  await a.sync(); await b.sync()
  assert.equal(b.state().areas.length, 1)
  await a.undoReport(); await b.sync()
  assert.equal(b.state().areas.length, 0)
  b.useOverlayStore.getState().set({ shareReports: false })
  await b.stand('hurston', 0)
  b.reportHere('pvp')
  await settle(); await b.sync(); await a.sync()
  assert.equal(b.state().areas.length, 1)
  assert.equal(a.state().areas.length, 0)
  a.stop(); b.stop()
})
test('the service refuses nonsense and floods, forgets old areas, and counts a victim once a day', async () => {
  const s = service()
  const id = () => crypto.randomUUID()
  const post = (to, body) => s.fetch(SERVICE + to, { method: 'POST', body: JSON.stringify(body) })
  const report = (over = {}) => ({ id: id(), kind: 'pvp', system: 'stanton', body: 'hurston', km: [1000, 0, 0], ...over })
  const reporter = id()
  for (const bad of [{ kind: 'x' }, { system: 'sol' }, { km: [1, 2] }, { km: [1, 2, null] }, { killer: "x'; DROP TABLE areas" }, { id: '1' }, { body: '<b>' }]) assert.equal((await post('/v1/reports', { reporter, report: report(bad) })).status, 400, JSON.stringify(bad))
  assert.equal((await post('/v1/reports', { reporter: 'me', report: report() })).status, 400)
  assert.equal((await post('/v1/answers', { reporter, ids: [], present: true })).status, 400)
  s.now = 1e12
  const statuses = []
  for (let i = 0; i < 22; i++) statuses.push((await post('/v1/reports', { reporter, report: report({ km: [1000, i * 60, 0], killer: 'Some_Pilot' }) })).status)
  assert.equal(statuses.filter((v) => v === 200).length, 20)
  assert.equal(statuses.at(-1), 429)
  const get = async () => (await s.fetch(SERVICE + '/v1/areas')).json()
  assert.equal((await get()).offenders[0].reports, 1)
  s.now += 25 * 3600_000
  const later = await get()
  assert.equal(later.areas.length, 0)
  assert.equal(later.offenders.length, 1)
  const mine = report()
  await post('/v1/reports', { reporter, report: mine })
  await post('/v1/undo', { reporter: id(), id: mine.id })
  assert.equal((await get()).areas.length, 1, 'only the reporter can take it back')
})

test('the shading is 50 km across the ground from the attack, and no more, on every world', async () => {
  const p = await player()
  for (const body of p.getBodies().filter((b) => b.kind === 'planet' || b.kind === 'moon')) {
    const km = [0.4, -0.5, 0.77].map((v) => v * body.radiusKm / Math.hypot(0.4, 0.5, 0.77))
    const { position, color, index } = p.patches([{ km, gone: 0 }], body.radiusKm)
    const centre = p.toGlobe(km)
    let far = 0
    for (let i = 0; i < position.length; i += 3) far = Math.max(far, Math.acos(Math.min(1, centre.x * position[i] + centre.y * position[i + 1] + centre.z * position[i + 2])) * body.radiusKm)
    assert(Math.abs(far - 50) < 0.1, `${body.id} ${far}`)
    assert.equal(color.at(-1), 0, 'fades to nothing')
    assert(Math.max(...index) < position.length / 3)
  }
  p.stop()
})

test('reports, warnings and names stay on their shard, and nobody is told which one', async () => {
  const s = service()
  const [a, near, far] = await Promise.all([player(s), player(s), player(s, OTHER)])
  a.onDeath('Some_Pilot', await a.stand('hurston', 0))
  await settle(); await Promise.all([near.sync(), far.sync()])
  assert.deepEqual([near.state().areas.length, near.state().offenders.length], [1, 1])
  assert.deepEqual([far.state().areas, far.state().offenders], [[], []])
  await far.stand('hurston', 10); far.onSeen('Some_Pilot', Date.now())
  assert.deepEqual([far.state().alert, far.state().sighting], [null, null])
  assert(!JSON.stringify(near.state().shared).includes(near.useShard.getState().code))
  assert(!s.sent.some((b) => b.includes(SHARD)), 'the name itself is never sent')
  await far.confirmShard(SHARD); await quiet()
  assert.equal(far.state().areas.length, 1, 'there after the player moved')
  await near.confirmShard(OTHER); await quiet()
  assert.equal(near.state().areas.length, 0)
  for (const p of [a, near, far]) p.stop()
})
test('a report waits until the player confirms the shard it was made on', async () => {
  const s = service(), p = await player(s, null)
  p.joined(SHARD)
  await p.stand('hurston', 0); p.reportHere('pvp'); await settle()
  assert.deepEqual([p.state().own.length, s.sent.length], [1, 0])
  p.joined(OTHER)
  await p.confirmShard(OTHER); await quiet()
  assert.equal(s.sent.length, 0, 'it was not made here')
  await p.confirmShard(SHARD); await quiet()
  assert.deepEqual([p.state().own.length, p.state().shared.areas.length], [0, 1])
  p.joined(OTHER)
  assert.equal(p.useShard.getState().code, null, 'joining another shard ends it')
  assert.equal(await p.confirmShard('shard 150'), false)
  p.stop()
})
test('copies of the app from before shards only get each other’s reports', async () => {
  const s = service(), p = await player(s), id = () => crypto.randomUUID()
  const old = (path, body) => s.fetch(SERVICE + path, body && { method: 'POST', body: JSON.stringify({ reporter: id(), ...body }) }).then((r) => r.json())
  await p.stand('hurston', 0); p.reportHere('pvp'); await settle()
  assert.deepEqual((await old('/v1/areas')).areas, [])
  const v = await old('/v1/reports', { report: { id: id(), kind: 'pvp', system: 'pyro', body: null, km: [1, 2, 3] } })
  assert.deepEqual([v.areas.length, v.separate], [1, undefined])
  await p.sync()
  assert.equal(p.state().areas.length, 1, 'only the own one')
  p.stop()
})
test('a database from before shards keeps its reports after the update', async () => {
  const sql = new DatabaseSync(':memory:')
  sql.exec(`CREATE TABLE areas (id TEXT PRIMARY KEY, reporter TEXT NOT NULL, kind TEXT NOT NULL, system TEXT NOT NULL, body TEXT, x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL, killer TEXT, typed INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, last_at INTEGER NOT NULL);
    CREATE TABLE kills (handle TEXT NOT NULL COLLATE NOCASE, reporter TEXT NOT NULL, day INTEGER NOT NULL, area TEXT NOT NULL, at INTEGER NOT NULL, typed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (handle, reporter, day));
    INSERT INTO kills VALUES ('Some_Pilot', 'r', 1, 'a', 2, 0)`)
  const sqlOf = (f) => fs.readFileSync(path.join(root, 'server', f), 'utf8')
  sql.exec(sqlOf('add-shards.sql')); sql.exec(sqlOf('schema.sql'))
  assert.deepEqual({ ...sql.prepare('SELECT handle, shard FROM kills').get() }, { handle: 'Some_Pilot', shard: '' })
  const fresh = new DatabaseSync(':memory:'); fresh.exec(sqlOf('schema.sql'))
  for (const t of ['areas', 'kills']) assert.deepEqual(sql.prepare(`SELECT name, "notnull", pk FROM pragma_table_info('${t}')`).all(), fresh.prepare(`SELECT name, "notnull", pk FROM pragma_table_info('${t}')`).all())
})
test('the shard is read from the game log, however long ago the player joined', async () => {
  const { GameLogWatcher } = run(await bundle("export * from './electron/services/gameLogWatcher'"))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shard-')), file = path.join(dir, 'Game.log')
  const join = (shard) => `<2026-12-28T22:34:58.834Z> [Notice] <Join PU> address[192.0.2.1] port[64369] shard[${shard}] locationId[562954248454145] [Team_GameServices][GIM][Matchmaking]\n`
  const filler = '<2026-12-28T22:35:00.000Z> [Trace] nothing\n'.repeat(60_000)
  fs.writeFileSync(file, join(OTHER) + join(SHARD) + filler)
  const seen = [], w = new GameLogWatcher()
  w.start(file, (e) => e.type === 'shard' && seen.push(e.shard))
  try {
    assert.deepEqual(seen, [SHARD])
    fs.appendFileSync(file, join(OTHER))
    for (let i = 0; i < 40 && seen.length < 2; i++) await quiet()
    fs.writeFileSync(file, 'new game\n')
    for (let i = 0; i < 40 && seen.length < 3; i++) await quiet()
    assert.deepEqual(seen, [SHARD, OTHER, null])
  } finally { w.stop(); fs.rmSync(dir, { recursive: true, force: true }) }
})
