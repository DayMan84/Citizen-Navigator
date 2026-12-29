import assert from 'node:assert/strict'
import { build } from 'esbuild'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { addListed } from './build-ores.mjs'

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
const [app, server, watcher] = await Promise.all([
  bundle(`export * from './src/store/oreFindStore'; export * from './src/store/holdStore'; export * from './src/store/sharedOreStore'; export * from './src/nav/findHeat'; export * from './server/ores'
    export { useNavStore } from './src/store/navStore'; export { useOverlayStore } from './src/store/overlayStore'; export { useSystemStore } from './src/store/systemStore'
    export { loadSystemDump, getBody } from './src/data/stanton'; export { localKmToGlobal } from './src/nav/frames'; export { useDanger } from './src/store/dangerStore'`,
  { 'import.meta.env': JSON.stringify({ VITE_REPORT_URL: SERVICE }) }),
  bundle("export * from './server/api'"), bundle("export * from './electron/services/gameLogWatcher'"),
])

function service() {
  const sql = new DatabaseSync(':memory:')
  sql.exec(fs.readFileSync(path.join(root, 'server/schema.sql'), 'utf8'))
  const statement = (text, values = []) => ({ bind: (...v) => statement(text, v), all: async () => ({ results: sql.prepare(text).all(...values) }) })
  const db = { prepare: (text) => statement(text), batch: async (list) => { for (const s of list) await s.all() } }
  const { handle } = run(server)
  const s = { sql, down: false, now: undefined, asked: [], bodies: [] }
  s.fetch = async (url, init) => {
    s.asked.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`)
    if (init?.body) s.bodies.push(init.body)
    if (s.down) throw new TypeError('offline')
    return handle(new Request(url, init), db, s.now)
  }
  /** Lets the next request make the list again. */
  s.stale = () => sql.exec('UPDATE ore_map SET built = 0')
  return s
}
const quiet = () => new Promise((r) => setTimeout(r, 60))
/** Every copy of the app in a test, so that settling also ends the time to cancel. */
const copies = []
const settle = () => { copies.forEach((m) => m.releaseAll()); return quiet() }
async function player(remote, system = 'stanton') {
  const store = new Map()
  const local = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) }
  const load = () => run(app, local, async (url, init) => String(url).startsWith('/data')
    ? { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, 'public', String(url).split('?')[0]), 'utf8')) } : remote.fetch(url, init))
  const m = load()
  copies.push(m)
  await m.loadSystemDump(system)
  if (system !== 'stanton') m.useSystemStore.setState({ systemId: system })
  m.useOverlayStore.getState().set({ ore: 'Quantainium', oreMap: true })
  const stop = m.startSharedOres()
  await settle()
  return {
    ...m, stop, load, finds: () => m.useOreFinds.getState().finds, note: () => m.useOreFinds.getState().note?.text,
    map: () => m.useSharedOres.getState().map,
    async log(id, lon, lat = 10, ore) {
      if (ore) m.useOverlayStore.getState().set({ ore })
      const body = m.getBody(id), r = body.radiusKm + 0.1, at = Date.now()
      const [o, l] = [lon, lat].map((d) => (d * Math.PI) / 180)
      const [x, y, z] = m.localKmToGlobal([r * Math.cos(l) * Math.cos(o), r * Math.cos(l) * Math.sin(o), r * Math.sin(l)], body, at)
      m.useNavStore.getState().setPlayer({ x, y, z, at, source: 'clipboard' })
      await m.logOre()
      await settle()
    },
  }
}

test('each find says how its place was measured, and a full batch still fits', async () => {
  const s = service(), a = await player(s)
  await a.log('aberdeen', 20)
  await a.logOreAt('Quantainium', { bodyId: 'aberdeen', localKm: [-274, 0, 0], at: Date.now(), accuracyM: 10 })
  await settle()
  assert.deepEqual(s.bodies.flatMap((b) => JSON.parse(b).finds ?? []).map((f) => f.from), ['showlocation', 'map'])
  assert(a.finds().every((f) => typeof f.sent === 'number'))
  a.stop()
  const { ores } = JSON.parse(fs.readFileSync(path.join(root, 'public/data/ores.json'), 'utf8'))
  const longest = (list) => list.sort((x, y) => y.length - x.length)[0]
  const km = -1234.1234567890123
  const find = () => ({ id: crypto.randomUUID(), ore: longest(ores.map((o) => o.name)), system: 'stanton', body: longest(ores.flatMap((o) => o.places.map((p) => p.id))), km: [km, km, km], at: Date.now(), turns: false, patch: '5.0', from: 'showlocation' })
  const answer = await s.fetch(`${SERVICE}/v1/ores`, { method: 'POST', body: JSON.stringify({ finds: Array.from({ length: a.BATCH }, find), reporter: crypto.randomUUID() }) })
  assert.equal(answer.status, 200)
})
test('a find reaches other players, and nobody counts twice', async () => {
  const s = service()
  const a = await player(s)
  await a.log('aberdeen', 20)
  assert.equal(typeof a.finds()[0].sent, 'number')
  assert.equal(a.finds()[0].patch, '5.0', 'from the ore data until the log gives it')
  s.stale()
  const b = await player(s)
  const [cell] = b.map().cells
  assert.deepEqual([cell.body, cell.ore, cell.players], ['aberdeen', 'Quantainium', 1])
  assert.deepEqual(b.mergeSpots([], b.map().cells, b.map().built, '5.0').map((p) => [p.weight, p.mine]), [[1, false]])
  assert.deepEqual(a.mergeSpots(a.finds(), b.map().cells, b.map().built, '5.0').map((p) => p.mine), [true], 'only my own dot for my own find')
  await b.log('aberdeen', 20.2)
  s.stale()
  const c = await player(s)
  assert.equal(c.map().cells[0].players, 2)
  assert.deepEqual(b.mergeSpots(b.finds(), c.map().cells, c.map().built, '5.1').map((p) => [p.weight, p.mine]), [[0.5, false], [1, true]], 'finds from an earlier patch are fainter')
  for (const p of [a, b, c]) p.stop()
})
test('the list is fetched only with an ore on the map, and rarely', async () => {
  const s = service()
  const a = await player(s)
  const gets = () => s.asked.filter((q) => q.startsWith('GET')).length
  assert.equal(gets(), 1)
  for (let i = 0; i < 3; i++) await a.syncOres()
  a.useOverlayStore.getState().set({ oreMap: false }); a.useOverlayStore.getState().set({ oreMap: true })
  await settle()
  assert.equal(gets(), 1)
  a.stop()
})
test('offline finds are sent later, and finds stay here with sharing off', async () => {
  const s = service()
  const a = await player(s)
  s.down = true
  await a.log('aberdeen', 20)
  assert.equal(a.finds()[0].sent, false)
  s.down = false
  await a.syncOres()
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM ore_finds').get().n, 1)
  a.useOverlayStore.getState().set({ shareOres: false })
  await a.log('aberdeen', 90)
  a.useOverlayStore.getState().set({ shareOres: true })
  await a.syncOres()
  assert.equal(a.finds()[1].sent, undefined)
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM ore_finds').get().n, 1)
  a.stop()
})
test('taking a find back removes it for everyone, also after being offline', async () => {
  const s = service()
  const a = await player(s)
  await a.log('aberdeen', 20)
  s.down = true
  a.undoFind()
  await settle()
  const kept = a.load()
  assert.equal(kept.useSharedOres.getState().gone.length, 1, 'remembered over a restart')
  s.down = false
  await a.syncOres()
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM ore_finds').get().n, 0)
  assert.equal(a.useSharedOres.getState().gone.length, 0)
  a.stop()
})
test('a find can be cancelled, undone or cleared before it is sent', async () => {
  const s = service()
  const a = await player(s)
  const at = () => a.useNavStore.getState().player
  await a.log('aberdeen', 20)
  const posts = () => s.asked.filter((q) => q.startsWith('POST')).length
  assert.equal(posts(), 1)
  const body = a.getBody('aberdeen')
  const pick = (x) => a.logOreAt('Quantainium', { bodyId: 'aberdeen', localKm: [x, 0, 80], at: Date.now(), accuracyM: 10 })
  for (const back of [() => a.cancelHold(a.useHolds.getState().items[0].id), () => a.undoFind()]) {
    await pick(-body.radiusKm)
    assert.equal(a.finds().length, 2)
    await quiet(); await a.syncOres()
    back()
    await quiet(); await a.syncOres()
    assert.deepEqual([posts(), a.finds().length, a.useHolds.getState().items.length], [1, 1, 0])
  }
  await pick(-body.radiusKm)
  a.clearFinds('Quantainium')
  await settle()
  assert.equal(s.asked.filter((q) => q === 'POST /v1/ores').length, 1, 'only the first was ever sent')
  const old = { ...at(), at: Date.now() - 60_000 }
  a.useNavStore.getState().setPlayer({ ...at(), source: 'telemetry', label: 'QUANTUM' })
  a.useNavStore.getState().setPlayer(old)
  await a.logOre()
  const [wait] = a.useHolds.getState().items
  assert.equal(wait.waiting, true)
  a.cancelHold(wait.id)
  assert.equal(a.useOreFinds.getState().waiting, null)
  a.stop()
})
test('Nyx I takes finds, which wait off the map until its turning is known', async () => {
  const s = service()
  const a = await player(s, 'nyx')
  await a.log('nyx-i', 20, 10, 'Gold')
  assert.match(a.note(), /Gold logged/)
  assert.equal(a.finds()[0].turns, false)
  s.stale()
  const b = await player(s, 'nyx')
  assert.equal(b.map().cells.length, 0)
  assert.deepEqual(b.map().unplaced, [{ system: 'nyx', body: 'nyx-i', ore: 'Gold', players: 1 }])
  await b.log('nyx-i', 30, 10, 'Stileron')
  assert.match(b.note(), /no Stileron on Nyx I/, 'the wiki lists what is there')
  a.stop(); b.stop()
})
test('a find picked on the map is placed, also on Nyx I, and only where the ore can be', async () => {
  const s = service()
  const a = await player(s, 'nyx')
  const pick = (km, over = {}) => ({ bodyId: 'nyx-i', localKm: km, at: Date.now(), accuracyM: 400, ...over })
  await a.logOreAt('Gold', pick([600, 0, 800]))
  await settle()
  assert.deepEqual([a.finds()[0].turns, a.finds()[0].localKm], [true, [600, 0, 800]])
  assert.equal(a.useOverlayStore.getState().ore, 'Gold', 'the map shows what was logged')
  await a.logOreAt('Gold', pick([600.2, 0, 800]))
  assert.match(a.note(), /already logged/, 'two clicks closer than a pixel are the same spot')
  await a.logOreAt('Stileron', pick([0, 600, 800]))
  assert.match(a.note(), /no Stileron on Nyx I/)
  assert.equal(a.finds().length, 1)
  s.stale()
  const b = await player(s, 'nyx')
  assert.deepEqual(b.map().cells.map((c) => [c.body, c.ore, c.km]), [['nyx-i', 'Gold', [600, 0, 800]]])
  a.stop(); b.stop()
})
test('the service checks finds, limits floods and leaves PvP reports alone', async () => {
  const s = service()
  const m = await player(s)
  const id = () => crypto.randomUUID()
  s.now = 1.8e12
  const find = (over = {}) => ({ id: id(), ore: 'Tin', system: 'stanton', body: 'arial', km: [300, 10, 20], at: s.now, turns: true, patch: '5.0', ...over })
  const post = (to, body) => s.fetch(SERVICE + to, { method: 'POST', body: JSON.stringify(body) })
  const reporter = id()
  for (const bad of [{ id: '1' }, { ore: '<b>' }, { ore: 5 }, { system: 'sol' }, { body: "x'--" }, { km: [1, 2] }, { km: [0, 0, 0] }, { km: [1e6, 0, 0] }, { patch: 'x' }, { turns: 1 }, { at: 0 }, { at: s.now + 1e9 }]) {
    assert.equal((await post('/v1/ores', { reporter, finds: [find(bad)] })).status, 400, JSON.stringify(bad))
  }
  assert.equal((await post('/v1/ores', { reporter: 'me', finds: [find()] })).status, 400)
  assert.equal((await post('/v1/ores', { reporter, finds: [] })).status, 400)
  // The same place over and over is one find.
  for (let i = 0; i < 4; i++) assert.equal((await post('/v1/ores', { reporter, finds: Array.from({ length: 25 }, () => find()) })).status, 200)
  assert.equal(s.sql.prepare('SELECT COUNT(*) n FROM ore_finds').get().n, 1)
  const spread = (n) => Array.from({ length: 25 }, (_, i) => { const a = ((n * 25 + i) / 125) * 2 * Math.PI; return find({ km: [300 * Math.cos(a), 300 * Math.sin(a), 0] }) })
  const other = id()
  const statuses = []
  for (let n = 0; n < 5; n++) statuses.push((await post('/v1/ores', { reporter: other, finds: spread(n) })).status)
  assert.deepEqual(statuses, [200, 200, 200, 200, 429])
  const mine = find({ km: [0, 0, 300] })
  await post('/v1/ores', { reporter, finds: [mine] })
  const count = () => s.sql.prepare('SELECT COUNT(*) n FROM ore_finds').get().n
  const before = count()
  await post('/v1/ores/undo', { reporter: other, ids: [mine.id] })
  assert.equal(count(), before, 'only the finder can take it back')
  await post('/v1/ores/undo', { reporter, ids: [mine.id] })
  assert.equal(count(), before - 1)
  assert.equal((await s.fetch(SERVICE + '/v1/areas')).status, 200)
  assert.equal((await post('/v1/reports', { reporter, report: { id: id(), kind: 'pvp', system: 'stanton', body: 'arial', km: [300, 0, 0] } })).status, 200)
  assert.equal((await s.fetch(SERVICE + '/v1/oresx')).status, 404)
  // A list is not made again within half an hour, and finds end after 180 days.
  const get = async () => m.readMap(await (await s.fetch(SERVICE + '/v1/ores')).json())
  s.now += 31 * 60_000
  const first = await get()
  assert(first.cells.length > 50)
  await post('/v1/ores', { reporter, finds: [find({ km: [0, 0, -300], at: s.now })] })
  assert.equal((await get()).built, first.built)
  s.now += 31 * 60_000
  assert.equal((await get()).cells.length, first.cells.length + 1)
  s.now += 181 * 24 * 3600_000
  await post('/v1/ores', { reporter, finds: [find({ at: s.now })] })
  assert.equal((await get()).cells.length, 1)
  m.stop()
})
test('cells are about the same size everywhere and a place is always in one', async () => {
  const m = run(app, { getItem: () => null, setItem() {} }, async () => { throw new Error('offline') })
  const mids = new Map()
  for (let i = 0; i < 200_000; i++) {
    const z = Math.random() * 2 - 1, a = Math.random() * 2 * Math.PI, f = Math.sqrt(1 - z * z)
    const cell = m.cellOf([f * Math.cos(a), f * Math.sin(a), z])
    mids.set(cell, (mids.get(cell) ?? 0) + 1)
  }
  const expected = (4 * Math.PI) / 0.025 ** 2
  assert(Math.abs(mids.size / expected - 1) < 0.05, `${mids.size} cells, ${expected} expected`)
  assert.equal(m.cellOf([1, 1e-9, 0.2]).split(':')[0], m.cellOf([1, -1e-9, 0.2]).split(':')[0])
  for (const km of [[0, 0, 5], [0, 0, -5], [-5, 0, 0], [-5, -0, 0]]) assert.match(m.cellOf(km), /^-?\d+:\d+$/)
})
test('the wiki list fills in a world without rocks, and leaves the others alone', () => {
  const ores = [{ name: 'Gold', places: [{ id: 'arial', system: 'stanton', share: 5 }] }, { name: 'Savrilium', places: [] }, { name: 'Hadanite', places: [] }]
  const description = 'A world.\n\nPotential Ship Mineables:\nGold\nSavrillium\n\nPotential Hand Mineables:\nHadanite\n\nPotential Harvestables:\nPlague'
  addListed(ores, [{ id: 'nyx-i', name: 'Nyx I', system: 'nyx', description }, { id: 'arial', name: 'Arial', system: 'stanton', description }, { id: 'x', name: 'X', system: 'nyx' }])
  assert.deepEqual(ores.map((o) => o.places.filter((p) => p.listed).map((p) => `${p.id} ${p.method}`)), [['nyx-i ship'], ['nyx-i ship'], ['nyx-i hand']])
  assert.equal(ores[0].places.length, 2)
})
test('the game log gives the patch, also when its start is long past', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ore-log-'))
  const file = path.join(dir, 'Game.log')
  fs.writeFileSync(file, '<2026-12-21T21:32:38.727Z> FileVersion: 5.0.205.33738\n' + 'x\n'.repeat(200_000))
  const w = new (run(watcher).GameLogWatcher)()
  const seen = []
  w.start(file, (e) => seen.push(e))
  w.stop()
  assert.deepEqual(seen.filter((e) => e.type === 'patch').map((e) => e.patch), ['5.0'])
  fs.rmSync(dir, { recursive: true })
})
