// Players' missing locations: sending, approval by the owner only, and placing them on the map.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { build } from 'esbuild'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SERVICE = 'https://places.test'
const KEY = 'k'.repeat(43)
async function bundle(contents, define = {}) {
  const r = await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, define, logLevel: 'error', bundle: true, write: false, format: 'cjs', platform: 'node', alias: { '@': path.join(root, 'src') } })
  return r.outputFiles[0].text
}
function run(code, localStorage, fetch, window = {}) {
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', 'localStorage', 'fetch', 'window', code)(mod, mod.exports, createRequire(import.meta.url), localStorage, fetch, { ...window, localStorage })
  return mod.exports
}
const [appCode, serverCode] = await Promise.all([
  bundle(`export * from './src/store/placeStore'; export { useNavStore } from './src/store/navStore'; export { useSystemStore } from './src/store/systemStore'
    export * from './src/data/stanton'; export { localKmToGlobal } from './src/nav/frames'; export { poiFilterKey } from './src/map/poiFilters'`, { 'import.meta.env': JSON.stringify({ VITE_REPORT_URL: SERVICE }) }),
  bundle("export * from './server/api'; export * from './server/places'"),
])
const server = run(serverCode)

function service() {
  const sql = new DatabaseSync(':memory:')
  sql.exec(fs.readFileSync(path.join(root, 'server/schema.sql'), 'utf8'))
  const statement = (text, values = []) => ({ bind: (...v) => statement(text, v), all: async () => ({ results: sql.prepare(text).all(...values) }) })
  const db = { prepare: (text) => statement(text), batch: async (list) => { for (const s of list) await s.all() } }
  const s = { sql, down: false, now: undefined, key: KEY }
  s.fetch = async (url, init) => {
    if (s.down) throw new TypeError('offline')
    return server.handle(new Request(url, init), db, s.now, s.key)
  }
  s.review = async (step, key = KEY) => {
    const r = await s.fetch(`${SERVICE}/v1/places/review`, { method: 'POST', body: JSON.stringify(step), headers: key === null ? {} : { authorization: `Bearer ${key}` } })
    return { status: r.status, body: await r.json() }
  }
  return s
}
async function player(s, { owner = false, system = 'stanton' } = {}) {
  const store = new Map()
  const local = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) }
  const load = () => run(appCode, local, async (url, init) => String(url).startsWith('/data')
    ? { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, 'public', String(url).split('?')[0]), 'utf8')) } : s.fetch(url, init),
  owner ? { scNav: { canReview: async () => true, review: s.review } } : {})
  const m = load()
  m.useSystemStore.setState({ systemId: system })
  await m.loadSystemDump(system)
  m.useNavStore.setState({ ready: true })
  return {
    ...m, load, state: () => m.usePlaces.getState(), hint: () => m.useNavStore.getState().hint,
    stand(id, km, source = 'clipboard', label) {
      const body = m.getBody(id), at = Date.now()
      const [x, y, z] = m.localKmToGlobal(km, body, at)
      m.useNavStore.setState({ player: { x, y, z, at, source, label } })
    },
  }
}
const ground = (m, id, lon = 0.4, up = 0.05) => { const r = m.getBody(id).radiusKm + up; return [r * Math.cos(lon), r * Math.sin(lon), 0] }
const near = (a, b, km = 0.001) => assert(Math.hypot(...a.map((v, i) => v - b[i])) < km, `${a} is not ${b}`)

test('a place is seen by nobody else until the owner approves it, and then by everyone', async () => {
  const s = service()
  const [a, b, boss] = [await player(s), await player(s), await player(s, { owner: true })]
  const km = ground(a, 'hurston')
  a.stand('hurston', km)
  a.submitHere()
  assert.equal(a.state().draft.source, 'measured')
  assert.equal(a.submit({ name: '  Hidden\u202e \n Cave ', type: 'Cave', note: 'Behind the rock' }), null)
  await a.syncPlaces()
  assert.equal(a.state().mine[0].state, 'waiting')
  await b.syncPlaces(true)
  assert.equal(b.state().live.length, 0)
  assert.equal(b.findPlace('Hidden Cave').length, 0)
  const list = await (await s.fetch(`${SERVICE}/v1/places`)).text()
  assert(!list.includes('Hidden'), 'not in the public list')

  assert.equal(await boss.review({ action: 'list' }), true)
  const [w] = boss.state().toReview
  assert.equal(w.name, 'Hidden Cave', 'hidden characters are gone')
  assert(!boss.findPlace('Hidden Cave').length)
  boss.previewPlace(w)
  assert.equal(boss.findPlace('Hidden Cave').length, 1, 'only on the owner\'s map while deciding')
  await boss.review({ action: 'approve', id: w.id, name: 'Hidden Cave A', type: 'Cave', note: '' })
  assert.equal(boss.state().preview, null)
  await Promise.all([a.syncPlaces(true), b.syncPlaces(true)])
  assert.equal(a.state().mine[0].state, 'live')
  for (const p of [a, b, boss]) {
    const [place] = p.findPlace('Hidden Cave A')
    near(place.localKm, km)
    assert.equal(p.poiFilterKey(place), 'cave')
    assert(p.getBodyPois('hurston').some((o) => o.id === place.id))
    assert(!p.getAllPlaces().some((o) => o.id === place.id), 'names from the game never match it')
  }
  assert.equal(b.load().usePlaces.getState().live.length, 1, 'there at once after a restart')
  await boss.review({ action: 'remove', id: w.id })
  await b.syncPlaces(true)
  assert.equal(b.findPlace('Hidden Cave A').length, 0)
})
test('only the key can approve, and without a key in the service nobody can', async () => {
  const s = service()
  for (const key of [null, '', 'x', KEY.slice(1), `${KEY}k`, 'undefined']) assert.equal((await s.review({ action: 'list' }, key)).status, 403, String(key))
  assert.equal((await s.review({ action: 'list' })).status, 200)
  for (const key of ['', undefined, 'short']) { s.key = key; for (const given of ['', 'short', 'undefined', KEY]) assert.equal((await s.review({ action: 'list' }, given)).status, 403) }
  const p = await player(s)
  assert.equal(await p.review({ action: 'list' }), false)
})
test('the service refuses nonsense, limits what one copy can send, and only the sender can take a place back', async () => {
  const s = service(), id = () => crypto.randomUUID(), me = id()
  s.now = 1.8e12
  const place = (over = {}) => ({ id: id(), name: 'Cave', type: 'Cave', note: '', system: 'pyro', body: 'pyro-i', frame: 'ground', km: [1, 2, 3], source: 'measured', at: s.now, ...over })
  const post = async (to, body) => (await s.fetch(SERVICE + to, { method: 'POST', body: JSON.stringify({ reporter: me, ...body }) })).status
  for (const bad of [{ name: ' x ' }, { name: '...' }, { name: 'n'.repeat(61) }, { note: 'n'.repeat(301) }, { note: undefined }, { type: 'toString' }, { system: 'sol' }, { body: null }, { frame: 'space' }, { km: [1, 2] }, { km: [1e6, 0, 0] }, { source: 'x' }, { at: s.now + 1e8 }, { id: '1' }]) assert.equal(await post('/v1/places', { place: place(bad) }), 400, JSON.stringify(bad))
  const first = place()
  const statuses = [await post('/v1/places', { place: first })]
  for (let i = 0; i < 10; i++) statuses.push(await post('/v1/places', { place: place() }))
  assert.deepEqual(statuses.filter((v) => v !== 200), [429])
  assert.equal(await post('/v1/places', { place: first }), 200, 'sent twice is still one place')
  assert.equal(await post('/v1/places/undo', { id: first.id, reporter: id() }), 200)
  const waiting = async () => (await s.review({ action: 'list' })).body.places
  assert.equal((await waiting()).length, 10, 'nobody else can take it back')
  await post('/v1/places/undo', { id: first.id })
  assert.equal((await waiting()).length, 9)
  const [next] = await waiting()
  assert.equal(next.by, me.slice(0, 8), 'the owner never needs the whole number')
  await s.review({ action: 'approve', id: next.id, name: 'Kept', type: 'Cave', note: '' })
  await post('/v1/places/undo', { id: next.id })
  await s.review({ action: 'refuse-all', id: next.id })
  assert.deepEqual((await waiting()).map((p) => p.name), ['Kept'], 'approved places stay')
  assert.equal((await s.review({ action: 'approve', id: next.id, name: '', type: 'Cave', note: '' })).status, 400)
})
test('on a world with unknown rotation a measured place waits, and is placed once the rotation is known', async () => {
  const s = service(), p = await player(s, { system: 'nyx' })
  const world = p.getBodies().find((b) => b.kind === 'planet' && !b.rotationSpeedHours && b.shape !== 'asteroid')
  // Where the player really is, once the app learns how the world turns.
  const km = ground(p, world.id)
  Object.assign(world, { rotationSpeedHours: 2.48, rotationAdjustDeg: 77 })
  const at = Date.now(), [x, y, z] = p.localKmToGlobal(km, world, at)
  Object.assign(world, { rotationSpeedHours: undefined, rotationAdjustDeg: undefined })
  p.useNavStore.setState({ player: { x, y, z, at, source: 'clipboard' } })
  p.submitHere()
  p.submit({ name: 'Ship graveyard', type: 'Wreck', note: '' })
  const [mine] = p.state().mine
  assert.equal(mine.frame, 'unturned')
  assert.equal(p.toMap(mine), null)
  Object.assign(world, { rotationSpeedHours: 2.48, rotationAdjustDeg: 77 })
  near(p.toMap(mine).localKm, km)
  world.position = [world.position[0] + 5e8, ...world.position.slice(1)]
  assert.equal(p.toMap(mine), null, 'not shown in the wrong spot')
  // A click on the map is on the drawn ground already.
  p.submitSurface({ bodyId: world.id, localKm: km, at, accuracyM: 10 })
  assert.equal(p.state().draft.frame, 'ground')
})
test('it needs a real position, says when a place is already mapped, and sends later when offline', async () => {
  const s = service(), p = await player(s)
  for (const [source, label] of [['log'], ['manual'], ['telemetry', 'QUANTUM'], ['telemetry', 'LOST'], ['telemetry', 'TRACKING']]) { p.stand('hurston', ground(p, 'hurston'), source, label); p.submitHere(); assert.equal(p.state().draft, null) }
  p.stand('hurston', ground(p, 'hurston', 0.4))
  p.stand('hurston', ground(p, 'hurston', 0.5), 'telemetry', 'TRACKING')
  p.submitHere()
  near(p.state().draft.km, ground(p, 'hurston', 0.4))
  p.closeDraft()
  const known = p.getBodyPois('hurston').find((o) => o.poiType === 'Outpost' && o.localKm)
  p.stand('hurston', known.localKm.map((v) => v * 1.00001))
  p.submitHere()
  assert.equal(p.alreadyMapped({ ...p.state().draft, name: 'x', type: 'Cave', note: '' }).name, known.name)
  assert.match(p.submit({ name: ' ', type: 'Cave', note: '' }), /name/)
  s.down = true
  p.submit({ name: 'Offline cave', type: 'Cave', note: '' })
  // Sending tries twice.
  await p.syncPlaces()
  await p.syncPlaces()
  assert.equal(p.state().mine[0].state, 'unsent')
  s.down = false
  await p.syncPlaces()
  assert.equal(p.state().mine[0].state, 'waiting')
  await p.withdraw(p.state().mine[0].id)
  assert.equal((await s.review({ action: 'list' })).body.places.length, 0)
  p.useNavStore.setState({ player: { x: 3e10, y: 2e10, z: 1e9, at: Date.now(), source: 'clipboard' } })
  p.submitHere()
  assert.deepEqual([p.state().draft.frame, p.state().draft.body, p.state().draft.km], ['space', null, [3e7, 2e7, 1e6]])
})
