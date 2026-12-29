// Painted maps shared between players: packing, approval by the owner only, versions, and what is drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const KEY = 'k'.repeat(43), SERVICE = 'https://maps.test'
const load = async (contents, args = {}) => {
  const r = await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, define: { 'import.meta.url': '"file:///app.js"', 'import.meta.env': JSON.stringify({ VITE_REPORT_URL: SERVICE }) }, logLevel: 'error', bundle: true, write: false, format: 'cjs', platform: 'node', alias: { '@': path.join(root, 'src') } })
  return (values = args) => {
    const mod = { exports: {} }
    new Function('module', 'exports', 'require', ...Object.keys(values), r.outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url), ...Object.values(values))
    return mod.exports
  }
}
const [server, app] = await Promise.all([
  load("export * from './server/api'").then((f) => f()),
  load(`export * from './src/store/sharedMaps'; export * from './src/store/surveyStore'; export * from './src/nav/surveyPack'; export { paintAll } from './src/nav/surveyWork'; export * from './src/data/worldTones'; export { BIOMES } from './src/data/biomes'; export { tonesOf } from './src/map/groundMaterials'; export { runJob, trimPatches } from './src/nav/surveyAside'; export { SurveyRaster, surveyAt, groundCircle, brushShare, readStroke, greatCircle } from './src/nav/survey'; export { BIOME_GROUPS, BIOME_IDS } from './src/data/biomes'; export { WORLD_GROUND, LANDFORMS, groundOf } from './src/data/worldGround'
    export { useNavStore } from './src/store/navStore'; export { useSystemStore } from './src/store/systemStore'; export * from './src/data/stanton'`),
])

function service() {
  const sql = new DatabaseSync(':memory:')
  sql.exec(fs.readFileSync(path.join(root, 'server/schema.sql'), 'utf8'))
  const statement = (text, values = []) => ({ bind: (...v) => statement(text, v), all: async () => ({ results: sql.prepare(text).all(...values) }) })
  // As on the real service, a batch is done whole or not at all.
  const batch = async (list) => { sql.exec('BEGIN'); try { for (const s of list) await s.all(); sql.exec('COMMIT') } catch (err) { sql.exec('ROLLBACK'); throw err } }
  const s = { sql, down: false, seen: [], now: undefined }
  s.fetch = async (url, init) => {
    if (s.down) throw new TypeError('offline')
    s.seen.push({ url: String(url), body: init?.body })
    return server.handle(new Request(url, init), { prepare: (t) => statement(t), batch }, s.now, KEY)
  }
  s.post = async (at, body, key) => { const r = await s.fetch(`${SERVICE}/v1/maps${at}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: key ? { authorization: `Bearer ${key}` } : {} }); return { status: r.status, body: await r.json() } }
  s.review = (step, key = KEY) => s.post('/review', step, key)
  s.get = async (at) => { const r = await s.fetch(`${SERVICE}/v1/maps${at}`); return { status: r.status, body: await r.json() } }
  return s
}
/** Just enough of the browser's database for the stores. */
function idb() {
  const all = {}
  const later = (o, v) => { queueMicrotask(() => { o.result = v; o.onsuccess?.() }); return o }
  const base = (name) => ({
    createObjectStore: (s, o) => { all[name][s] = { rows: new Map(), key: o?.keyPath } },
    transaction: () => { const t = { objectStore: (s) => { const { rows, key } = all[name][s]; return {
      getAll: () => later({}, structuredClone([...rows.values()])), get: (k) => later({}, structuredClone(rows.get(k))),
      put: (v, k) => { rows.set(key ? v[key] : k, structuredClone(v)); return later({}) }, delete: (k) => { rows.delete(k); return later({}) } } } }; setTimeout(() => t.oncomplete?.()); return t },
  })
  return { open: (name) => { const o = { result: base(name) }; const fresh = !all[name]; all[name] ??= {}; queueMicrotask(() => { if (fresh) o.onupgradeneeded(); o.onsuccess() }); return o } }
}
async function player(s, { owner = false, more = {} } = {}) {
  const store = new Map(), indexedDB = idb()
  const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) }
  const start = async () => {
    const m = app({ ...more, localStorage, indexedDB, window: { localStorage, ...(owner ? { scNav: { canReview: async () => true, review: (step, of) => { assert.equal(of, 'maps'); return s.review(step) } } } : {}) },
      fetch: async (url, init) => (String(url).startsWith('/data') ? { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, 'public', String(url).split('?')[0]), 'utf8')) } : s.fetch(url, init)) })
    m.useSystemStore.setState({ systemId: 'stanton' })
    await m.loadSystemDump('stanton')
    m.useNavStore.setState({ ready: true })
    await wait(20)
    m.stop = m.startSharedMaps()
    m.useSurvey.setState({ inView: 'hurston' })
    m.openSurvey()
    await wait(30)
    return m
  }
  return { m: await start(), start }
}
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
const until = async (test, why) => { for (let i = 0; i < 200; i++) { if (test()) return; await wait(10) } assert.fail(why) }
const paint = (m, at, more = {}) => { m.useSurvey.setState({ tool: 'biome', biome: 'snow', brushKm: 40, biomeBlend: 0.2, ...more }); m.startStroke(at); m.moveStroke({ lat: at.lat + 1, lon: at.lon + 1 }); m.endStroke() }
const raise = (m, at, metres) => paint(m, at, { tool: 'height', heightMode: 'raise', metres, heightBlend: 1 })
const looks = (m, at) => { const r = m.surveyLayer('hurston', true).raster; return [r.biomeAt(at), Math.round(r.metresAt(at))] }
const A = { lat: 10, lon: 20 }, B = { lat: -30, lon: 100 }

test('packing keeps a map as it is, and leaves out when it was painted', async () => {
  const m = app({ localStorage: { getItem: () => null, setItem() {} }, indexedDB: idb(), window: {}, fetch })
  const strokes = Array.from({ length: 400 }, (_, i) => ({ id: crypto.randomUUID(), at: 1e12 + i, radiusKm: 0.01, blend: 0.4, kind: 'biome', biome: 'forest', path: Array.from({ length: 80 }, (_, k) => Math.round((k % 2 ? 179.9999 - k * 1e-5 : 33 + k * 1.3e-5) * 1e6) / 1e6) }))
  const objects = [{ id: crypto.randomUUID(), at: 1e12, kind: 'wreck', lat: 1.234567, lon: -2.345678, long: 60, wide: 32, turn: 12 }]
  const data = await m.pack({ strokes, objects }), back = await m.unpack(data, 1000)
  assert.deepEqual(back.strokes.map((s) => ({ ...s, at: 0 })), strokes.map((s) => ({ ...s, at: 0 })))
  assert.deepEqual(back.objects, objects.map((o) => ({ ...o, at: 0 })))
  assert.ok(back.strokes.every((s) => s.at === 0))
})

test('strangers can not send what would stop the app', async () => {
  const m = app({ localStorage: { getItem: () => null, setItem() {} }, indexedDB: idb(), window: {}, fetch })
  const zip = (v) => gzipSync(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64')
  const good = { id: 'abcdefgh-1', radiusKm: 1, kind: 'biome', biome: 'snow', path: [1e6, 2e6] }
  assert.equal(await m.unpack('nonsense', 1000), null)
  assert.equal(await m.unpack(zip('{"strokes":['), 1000), null)
  assert.equal(await m.unpack(zip(' '.repeat(13e6)), 1000), null, 'unpacks to too much')
  assert.equal(await m.unpack(zip({ strokes: Array(20_001).fill(good) }), 1000), null, 'too many')
  assert.equal(await m.unpack(zip({ strokes: Array.from({ length: 3000 }, () => ({ ...good, radiusKm: 1500 })) }), 1000), null, 'too much work')
  const mixed = await m.unpack(zip({ strokes: [good, { ...good, biome: 'lava' }, { ...good, path: [95e6, 0] }, { ...good, path: ['1', 2] }, null], objects: [{ kind: 'dragon' }, null, 3] }), 1000)
  assert.equal(mixed.strokes.length, 1)
  assert.equal(mixed.objects.length, 0)
  assert.deepEqual(await m.unpack(zip(null), 1000), { strokes: [], objects: [] })
})

test('the limit on work is a matter of seconds', () => {
  const m = app({ localStorage: { getItem: () => null, setItem() {} }, indexedDB: idb(), window: {}, fetch })
  for (const [radiusKm, path, n] of [[1500, [0, 0], 8], [50, Array.from({ length: 80 }, (_, i) => (i % 2 ? i * 0.35 : 20)), 60], [30, Array.from({ length: 80 }, (_, i) => (i % 2 ? i * 4 : 88)), 20]]) {
    const strokes = Array.from({ length: n }, () => ({ id: 'abcdefgh', at: 0, radiusKm, kind: 'biome', biome: 'snow', path }))
    const r = new m.SurveyRaster(1000), t = performance.now()
    strokes.forEach((s) => r.apply(s))
    const all = ((performance.now() - t) / m.workOf(strokes, 1000)) * m.WORK_MAX
    console.log(`brush ${radiusKm} km: a full map takes ${(all / 1000).toFixed(1)} s`)
    assert.ok(all < 60_000)
  }
})

test('one huge stroke is painted with pauses, tells how far it is, and can be stopped', async () => {
  const m = app({ localStorage: { getItem: () => null, setItem() {} }, indexedDB: idb(), window: {}, fetch })
  const strokes = [{ id: 'abcdefgh', at: 0, radiusKm: 900, kind: 'biome', biome: 'snow', path: Array.from({ length: 16 }, (_, i) => (i % 2 ? i * 9 : i * 3)) }]
  const whole = new m.SurveyRaster(1000), parts = new m.SurveyRaster(1000), told = []
  strokes.forEach((s) => whole.apply(s))
  assert.equal(await m.paintAll(parts, strokes, (done) => told.push(done) > 0, 0), true)
  assert.deepEqual(parts.cells, whole.cells)
  assert.equal(told.length, 8)
  assert.ok(told.every((v, i) => v > (told[i - 1] ?? 0) && v <= 1 + 1e-9))
  assert.equal(await m.paintAll(new m.SurveyRaster(1000), strokes, (done) => done < 0.4, 0), false)
})

test('a large painting of your own is drawn aside, while you go on painting and undoing', async () => {
  const jobs = []
  class Worker {
    constructor() { jobs.push(this) }
    postMessage(job) { this.job = structuredClone(job) }
    terminate() { this.gone = true }
    // The worker's own code, run when the test wants it.
    async run() { const done = await this.m.runJob(this.job, (n) => this.gone || this.onmessage({ data: n })); if (!this.gone) this.onmessage({ data: done }); await wait(5) }
  }
  const { m } = await player(service(), { more: { Worker } })
  try {
    const last = () => Object.assign(jobs.at(-1), { m }), own = () => m.useSurvey.getState().strokes.hurston
    const right = (why) => {
      const r = new m.SurveyRaster(m.getBody('hurston').radiusKm, undefined, undefined, 'hurston'), now = m.surveyLayer('hurston').raster
      own().forEach((s) => r.apply(s))
      for (const k of ['rgba', 'kinds', 'shift', 'metres', 'half']) assert.ok(Buffer.from(now[k].buffer).equals(Buffer.from(r[k].buffer)), `${why}: ${k}`)
    }
    const big = Array.from({ length: 30 }, (_, i) => ({ id: `big-stroke-${i}`, at: i, kind: i % 3 ? 'biome' : 'height', ...(i % 3 ? { biome: ['forest', 'water'][i % 2] } : { op: 'raise', metres: 300 }), radiusKm: 300, blend: 0.4, path: [i - 20, i * 9, i - 10, i * 9 + 20] }))
    const file = { kind: 'citizen-navigator-survey', version: 2, system: 'stanton', body: 'hurston', strokes: big, objects: [] }
    paint(m, A); assert.equal(jobs.length, 0, 'small ones are painted at once'); right('small')
    const before = m.surveyLayer('hurston')
    m.importSurvey(JSON.stringify(file))
    assert.equal(jobs.length, 1)
    assert.equal(m.surveyLayer('hurston'), before, 'the old picture stays')
    paint(m, B); paint(m, A, { biome: 'ice' }); m.undoStroke()
    // It is done while the brush is down.
    m.useSurvey.setState({ tool: 'biome', biome: 'rock' }); m.startStroke(A)
    await last().run()
    assert.deepEqual(m.useSurvey.getState().drawing.hurston > 0, true)
    m.moveStroke(B); m.endStroke()
    assert.deepEqual(m.useSurvey.getState().drawing, {})
    right('after import'); assert.equal(jobs.length, 1)
    for (let i = 0; i < 12; i++) { m.undoStroke(); if (i % 4 === 0) right(`undo ${i}`) }
    assert.equal(jobs.length, 1, 'undo stays quick afterwards')
    // A stroke of the ones being painted is taken back, so that work is of no use.
    m.importSurvey(JSON.stringify({ ...file, strokes: big.map((s) => ({ ...s, id: `${s.id}-b` })) }))
    const old = last(); m.undoStroke()
    assert.ok(old.gone); assert.equal(jobs.length, 3)
    await last().run(); right('undone meanwhile')
    // A single huge stroke, taken back and put on again.
    m.importSurvey(JSON.stringify({ ...file, strokes: [{ ...big[1], id: 'huge-stroke', path: Array.from({ length: 60 }, (_, i) => (i % 2 ? i * 3 : i)) }] }))
    await last().run(); m.undoStroke(); right('huge undone')
    const n = jobs.length; m.redoStroke(); assert.equal(jobs.length, n + 1); assert.ok(last().job.strokes.length === 1)
    paint(m, B, { biome: 'snow' }); await last().run(); right('huge again')
    m.clearSurvey(); right('cleared')
    // Without a worker it still gets drawn.
    m.importSurvey(JSON.stringify({ ...file, strokes: big.map((s) => ({ ...s, id: `${s.id}-c` })) }))
    last().onerror({ preventDefault() {}, message: 'no worker' }); await wait(5); right('worker failed')
  } finally { m.stop() }
})

test('kept steps back stay within their memory', () => {
  const m = app({ localStorage: { getItem: () => null, setItem() {} }, indexedDB: idb(), window: {}, fetch }), of = (n) => ({ id: 'x', patch: { cells: { length: n } } })
  const trimmed = (list, most) => { m.trimPatches(list, most); return list.map((p) => p.patch.cells.length) }
  assert.deepEqual(trimmed([1, 2, 3].map(of), 2), [2, 3])
  assert.deepEqual(trimmed([3e6, 2e6, 1e6].map(of), 9), [2e6, 1e6])
  assert.deepEqual(trimmed([1, 9e6].map(of), 9), [9e6])
  assert.deepEqual(trimmed([], 9), [])
})

test('nobody sees a map before the owner approves it, and then everyone does', async () => {
  const s = service(), [a, b, boss] = await Promise.all([player(s), player(s), player(s, { owner: true })])
  paint(a.m, A)
  a.m.useSurvey.setState({ objectKind: 'pad' })
  const pad = a.m.placeObject(A)
  assert.equal(await a.m.submitMap('hurston', '  Snow \u202e field '), true)
  await until(() => a.m.useSharedMaps.getState().mine[0]?.state === 'waiting', 'sent')
  assert.equal(a.m.unsentOf('hurston').length, 0)
  await b.m.syncMaps(true)
  assert.deepEqual(looks(b.m, A), [null, 0])
  assert.equal((await s.get('/layer/1')).status, 404)

  await boss.m.reviewMap({ action: 'list' })
  const [layer] = boss.m.useSharedMaps.getState().waiting
  assert.equal(layer.note, 'Snow field'); assert.equal(layer.items, 2)
  await boss.m.previewMap(layer)
  await until(() => looks(boss.m, A)[0] === 'snow', 'the owner sees it first')
  assert.equal((await s.get('')).body.maps.length, 0)
  await boss.m.reviewMap({ action: 'approve', id: layer.id, note: 'Snow field' })
  await b.m.syncMaps(true)
  await until(() => looks(b.m, A)[0] === 'snow', 'everyone sees it')
  assert.deepEqual(b.m.surveyNow('hurston').objects.map((o) => [o.id, o.kind]), [[pad.id, 'pad']])
  assert.equal(b.m.useSurvey.getState().objects.hurston, undefined, 'it is not among their own edits')
  await a.m.syncMaps(true)
  assert.equal(a.m.useSharedMaps.getState().mine[0].state, 'live')
  // Switched off, it is gone again.
  b.m.setSharedOn(false)
  assert.deepEqual(looks(b.m, A), [null, 0])
  for (const p of [a, b, boss]) p.m.stop()
})

test('an approved edit is not counted twice on the map of the player who made it', async () => {
  const s = service(), a = await player(s)
  raise(a.m, A, 500)
  const before = looks(a.m, A)[1]
  assert.ok(before > 400)
  await a.m.submitMap('hurston', '')
  await until(() => a.m.useSharedMaps.getState().mine[0]?.state === 'waiting', 'sent')
  await s.review({ action: 'approve', id: a.m.useSharedMaps.getState().mine[0].id, note: '' })
  await a.m.syncMaps(true)
  await until(() => a.m.useSurvey.getState().shared.hurston, 'loaded')
  assert.equal(looks(a.m, A)[1], before)
  // New edits go on top, can be undone, and only they are new to share.
  raise(a.m, B, 200)
  assert.ok(looks(a.m, B)[1] > 150)
  assert.equal(a.m.unsentOf('hurston').length, 1)
  a.m.undoStroke()
  assert.equal(looks(a.m, B)[1], 0)
  assert.equal(looks(a.m, A)[1], before)
  a.m.stop()
})

test('older versions can be looked at by anyone, and brought back by the owner', async () => {
  const s = service(), a = await player(s), b = await player(s), boss = await player(s, { owner: true })
  for (const at of [A, B]) {
    paint(a.m, at)
    await a.m.submitMap('hurston', `Snow at ${at.lat}`)
    await until(() => a.m.useSharedMaps.getState().mine[0].state === 'waiting', 'sent')
    await boss.m.reviewMap({ action: 'approve', id: a.m.useSharedMaps.getState().mine[0].id, note: `Snow at ${at.lat}` })
  }
  await b.m.syncMaps(true)
  await until(() => looks(b.m, B)[0] === 'snow', 'both')
  await b.m.loadVersions('hurston')
  const list = b.m.useSharedMaps.getState().versions.hurston
  assert.deepEqual(list.map((v) => [v.n, v.why, v.note, v.layers]), [[2, 'added', 'Snow at -30', [1, 2]], [1, 'added', 'Snow at 10', [1]]])
  b.m.pinVersion('hurston', list[1])
  await until(() => looks(b.m, B)[0] === null, 'the older version')
  assert.equal(looks(b.m, A)[0], 'snow')
  // Only on that computer, and still there after a restart.
  assert.equal((await s.get('')).body.maps[0].n, 2)
  const again = await b.start()
  await until(() => looks(again, A)[0] === 'snow', 'after a restart')
  assert.equal(looks(again, B)[0], null)
  again.pinVersion('hurston', null)
  await until(() => looks(again, B)[0] === 'snow', 'the newest again')

  await boss.m.reviewMap({ action: 'revert', system: 'stanton', body: 'hurston', to: 1 })
  await again.syncMaps(true)
  await until(() => looks(again, B)[0] === null, 'reverted for everyone')
  await boss.m.reviewMap({ action: 'revert', system: 'stanton', body: 'hurston', to: 2 })
  await boss.m.reviewMap({ action: 'remove', system: 'stanton', body: 'hurston', layer: 1 })
  await again.syncMaps(true)
  await until(() => looks(again, B)[0] === 'snow' && looks(again, A)[0] === null, 'one part taken off')
  const all = (await s.get('/stanton/hurston')).body.versions
  assert.deepEqual(all.map((v) => [v.n, v.why, v.about, v.layers]), [[5, 'removed', 1, [2]], [4, 'reverted', 2, [1, 2]], [3, 'reverted', 1, [1]], [2, 'added', 2, [1, 2]], [1, 'added', 1, [1]]])
  // Each layer was fetched once by each copy of the app.
  await boss.m.reviewMap({ action: 'revert', system: 'stanton', body: 'hurston', to: 0 })
  assert.deepEqual((await s.get('')).body.maps[0].layers, [])
  for (const p of [a.m, b.m, again, boss.m]) p.stop()
})

const ID = () => crypto.randomUUID(), DATA = gzipSync('{}').toString('base64')
const send = (s, head = {}, data = DATA) => s.post('', `${JSON.stringify({ reporter: ID(), id: ID(), system: 'stanton', body: 'yela', note: '', items: 1, ...head })}\n${data}`)

test('only the owner can decide', async () => {
  const s = service(), id = ID()
  await send(s, { id })
  for (const key of [undefined, 'x'.repeat(43), '']) for (const step of [{ action: 'list' }, { action: 'look', id }, { action: 'approve', id, note: '' }, { action: 'revert', system: 'stanton', body: 'yela', to: 0 }]) assert.equal((await s.post('/review', step, key)).status, 403)
  assert.equal((await s.get('')).body.maps.length, 0)
  assert.equal((await s.review({ action: 'approve', id, note: 'x' })).status, 200)
  // Twice makes no second version, and an approved map can't be refused or taken back.
  await s.review({ action: 'approve', id, note: 'x' })
  await s.review({ action: 'refuse', id })
  assert.deepEqual((await s.get('')).body.maps.map((m) => [m.n, m.layers]), [[1, [1]]])
  assert.equal((await s.get('/layer/1')).body.data, DATA)
  for (const step of [{ action: 'burn' }, { action: 'approve', id: '1' }, { action: 'revert', system: 'stanton', body: "x' OR 1", to: 1 }]) assert.equal((await s.review(step)).status, 400)
  for (const step of [{ action: 'approve', id: ID(), note: '' }, { action: 'revert', system: 'stanton', body: 'yela', to: 9 }, { action: 'remove', system: 'stanton', body: 'yela', layer: 9 }]) assert.equal((await s.review(step)).status, 404)
})

test('bad, large and too many maps are turned down', async () => {
  const s = service()
  for (const head of [{ id: 'x' }, { reporter: 'x' }, { system: 'sol' }, { body: 'a b' }, { items: 0 }, { items: 1e9 }, { note: 'x'.repeat(201) }, { note: 3 }]) assert.equal((await send(s, head)).status, 400, JSON.stringify(head))
  assert.equal((await send(s, {}, '"}<script>')).status, 400)
  assert.equal((await send(s, {}, `H4sI${'A'.repeat(299_999)}`)).status, 413)
  assert.deepEqual((await send(s, {}, `H4sI${'A'.repeat(600_000)}`)).body, { error: 'Too large', max: 300_000 })
  assert.equal((await send(s, {}, `H4sI${'A'.repeat(299_996)}`)).status, 200)
  s.sql.exec('DELETE FROM maps')
  assert.equal((await s.post('', 'no line')).status, 400)
  const reporter = ID()
  for (let i = 0; i < 10; i++) assert.equal((await send(s, { reporter })).status, 200)
  assert.equal((await send(s, { reporter })).status, 429)
  for (let i = 0; i < 30; i++) assert.equal((await send(s)).status, 200)
  assert.equal((await send(s)).status, 429, 'the list is full')
  // Refusing one copy of the app's maps makes room, and keeps nothing of them but the answer.
  const id = s.sql.prepare('SELECT id FROM maps WHERE reporter = ?').get(reporter).id
  assert.equal((await s.review({ action: 'refuse-all', id })).body.waiting.length, 30)
  assert.equal(s.sql.prepare('SELECT SUM(LENGTH(data)) AS n FROM maps WHERE reporter = ?').get(reporter).n, 0)
  assert.equal((await s.post('/mine', { reporter })).body.maps.every((m) => m.state === 'refused'), true)
  s.sql.exec("UPDATE maps SET size = 299999999 WHERE id = (SELECT id FROM maps WHERE state = 'waiting' LIMIT 1)")
  assert.equal((await send(s)).status, 507)
})

test('a map waits for the service, is sent once, and can be taken back', async () => {
  const s = service(), a = await player(s)
  s.down = true
  paint(a.m, A)
  await a.m.submitMap('hurston', 'x')
  await wait(30)
  assert.equal(a.m.useSharedMaps.getState().mine[0].state, 'unsent')
  a.m.stop()
  s.down = false
  const m = await a.start()
  await until(() => m.useSharedMaps.getState().mine[0].state === 'waiting', 'sent after a restart')
  assert.equal(m.unsentOf('hurston').length, 0)
  await m.withdrawMap(m.useSharedMaps.getState().mine[0].id)
  assert.equal(s.sql.prepare('SELECT COUNT(*) AS n FROM maps').get().n, 0)
  assert.equal(m.unsentOf('hurston').length, 1)
  assert.ok(s.seen.every(({ body }) => !body || !/"at"/.test(body)), 'no times are sent')
  m.stop()
})

test('a map stays unsent while the service has no maps yet', async () => {
  const s = service(), real = s.fetch
  // What the service answered before it had maps.
  s.fetch = async (url, init) => new Response('{"error":"x"}', { status: init?.method === 'POST' ? 400 : 404 })
  const a = await player(s, { owner: true })
  assert.notEqual(a.m.useNavStore.getState().hint, 'Could not reach the service', 'no message nobody asked for')
  paint(a.m, A)
  await a.m.submitMap('hurston', 'x')
  await wait(50)
  assert.equal(a.m.useSharedMaps.getState().mine[0].state, 'unsent')
  s.fetch = real
  await a.m.syncMaps()
  assert.equal(a.m.useSharedMaps.getState().mine[0].state, 'waiting')
  a.m.stop()
})

test('more than fits is sent in parts', async () => {
  const s = service(), a = await player(s)
  const list = Array.from({ length: 6000 }, () => { let [lat, lon] = [Math.random() * 100 - 50, Math.random() * 300 - 150]; return { id: ID(), at: 1, radiusKm: 0.01, blend: 0.4, kind: 'biome', biome: 'snow', path: Array.from({ length: 80 }, (_, i) => Math.round((i % 2 ? (lon += Math.random() * 1e-4) : (lat += Math.random() * 1e-4)) * 1e6) / 1e6) } })
  a.m.useSurvey.setState({ strokes: { hurston: list } })
  await a.m.submitMap('hurston', 'big')
  const first = a.m.useSharedMaps.getState().mine[0]
  console.log(`${first.items} strokes of 40 points in one go`)
  assert.ok(first.items >= 1200 && first.items < 2500)
  assert.equal(a.m.unsentOf('hurston').length, 6000 - first.items)
  await until(() => a.m.useSharedMaps.getState().mine[0].state === 'waiting', 'sent')
  a.m.stop()
})

test('terrain brushes change only surveyed elevation, including after levelling to zero', async () => {
  const { m } = await player(service())
  try {
    paint(m, A, { biome: 'basalt' })
    const layer = m.surveyLayer('hurston')
    const version = layer.paint.version
    const stroke = (mode, levelM = 0) => {
      m.useSurvey.setState({ tool: 'height', heightMode: mode, levelM, heightBlend: 0 })
      assert.ok(m.startStroke(A))
      m.endStroke()
      assert.equal(layer.paint.version, version)
      assert.equal(layer.raster.biomeAt(A), 'basalt')
      return layer.raster.metresAt(A)
    }
    m.useSurvey.setState({ metres: 125 })
    assert.equal(stroke('level'), 0)
    assert.equal(stroke('raise'), 125)
    assert.equal(stroke('raise'), 250)
    assert.equal(stroke('lower'), 125)
    assert.equal(stroke('level', -300), -300)
    assert.equal(stroke('raise'), -175)
    assert.equal(stroke('restore'), 0)
    m.undoStroke()
    assert.equal(layer.raster.metresAt(A), -175)
    m.redoStroke()
    assert.equal(layer.raster.metresAt(A), 0)
    assert.equal(layer.paint.version, version)
    assert.ok(layer.relief.version > 1)
    const relief = layer.relief.version
    paint(m, A, { biome: 'ice' })
    assert.equal(layer.relief.version, relief)
    assert.equal(layer.raster.biomeAt(A), 'ice')
  } finally { m.stop() }
})

test('every biome appears once in the palette and survives map sharing', async () => {
  const m = app({ localStorage: { getItem: () => null, setItem() {} }, indexedDB: idb(), window: {}, fetch })
  assert.deepEqual(Object.values(m.BIOME_GROUPS).flat().sort(), [...m.BIOME_IDS].sort())
  assert.deepEqual(m.BIOME_IDS.slice(0, 8), ['water','swamp','forest','grass','desert','rock','tundra','snow'])
  const strokes = m.BIOME_IDS.map(biome => ({ kind: 'biome', biome, radiusKm: 5, path: [10, 20], id: crypto.randomUUID(), at: 0 }))
  const data = await m.pack({ strokes, objects: [] })
  assert.deepEqual((await m.unpack(data, 1000)).strokes, strokes)
})

test('sculpting samples local heights and replays crater rims and ridges after packing', async () => {
  const { m } = await player(service())
  try {
    const radius = m.getBody('hurston').radiusKm
    const strokes = () => m.surveyNow('hurston').strokes
    const height = (p) => m.surveyAt(strokes(), p, radius).metres
    const dab = (heightMode, at, to = at) => {
      m.useSurvey.setState({ tool: 'height', brushKm: 50, metres: 200, heightMode, heightBlend: 1 })
      assert.ok(m.startStroke(at))
      m.moveStroke(to)
      m.endStroke()
    }
    dab('raise', A)
    dab('smooth', A)
    assert.ok(height(A) > 100 && height(A) < 200)
    const h = height(A)
    dab('erode', A)
    assert.ok(height(A) < h && height(A) >= 0)
    const target = height(A), end = m.groundCircle(A, 100 / radius)[0]
    dab('flatten', A, end)
    assert.ok(Math.abs(height(end) - target) < 0.01)
    dab('crater', B)
    assert.equal(strokes().at(-1).path.length, 2)
    assert.ok(Math.abs(height(B) + 200) < 0.01)
    assert.ok(height(m.groundCircle(B, 30 / radius)[0]) > 40)
    assert.ok(m.surveyLayer('hurston').raster.metresAt(B) < -190)
    dab('ridge', { lat: 0, lon: 179 }, { lat: 0, lon: -179 })
    assert.ok(Math.abs(height({ lat: 0, lon: 180 }) - 200) < 10)
    const copy = await m.unpack(await m.pack({ strokes: strokes(), objects: [] }), radius)
    assert.deepEqual(copy.strokes.map(s => s.profile), strokes().map(s => s.profile))
    assert.equal(m.readStroke({ ...strokes()[0], profile: 'bad' }), null)
    assert.ok(m.brushShare(0.999, 'height', 1, 'soft') < 1e-7)
    assert.ok(m.brushShare(0.001, 'height', 1, 'soft') > 0.9999999)
    assert.equal(m.brushShare(0.5, 'height', 1, 'ridge'), 0.25)
  } finally { m.stop() }
})

test('layer protection keeps edits intact and suggested palettes are independent', async () => {
  const { m } = await player(service())
  try {
    paint(m, A)
    m.changeLayer('biome', { locked: true })
    m.undoStroke()
    m.clearSurvey()
    assert.equal(looks(m, A)[0], 'snow')
    assert.equal(m.startStroke(B), false)
    raise(m, B, 100)
    m.undoStroke()
    m.changeLayer('height', { visible: false })
    m.redoStroke()
    assert.equal(looks(m, B)[1], 0)
    m.changeLayer('height', { visible: true, opacity: 0.25 })
    m.redoStroke()
    assert.ok(looks(m, B)[1] > 90)
    m.changeLayer('object', { locked: true })
    m.placeObject(A)
    assert.equal(m.surveyNow('hurston').objects.length, 0)
    assert.ok(m.groundOf('yela').biomes.includes('ice'))
    assert.ok(m.groundOf('pyro-i').biomes.includes('basalt'))
    assert.ok(m.groundOf('delamar').biomes.includes('regolith'))
  } finally { m.stop() }
})

test('dragging sampled brushes follows the terrain and undoes the whole gesture', async () => {
  const { m } = await player(service())
  try {
    const radius = m.getBody('hurston').radiusKm
    const height = p => m.surveyAt(m.surveyNow('hurston').strokes, p, radius).metres
    const start = { lat: 0, lon: 176 }, end = { lat: 0, lon: -176 }
    const peak = { lat: 0, lon: 180 }
    m.useSurvey.setState({ tool: 'height', heightMode: 'raise', metres: 300, brushKm: 25 })
    assert.ok(m.startStroke(peak))
    m.endStroke()
    for (const heightMode of ['smooth', 'erode', 'crater']) {
      m.useSurvey.setState({ heightMode, brushKm: 30 })
      assert.ok(m.startStroke(start))
      m.moveStroke(end)
      m.endStroke()
      const lower = height(peak)
      assert.ok(lower < 295, heightMode + ' missed the peak at the seam')
      if (heightMode === 'crater') assert.ok(height(end) < -290)
      assert.equal(m.useSurvey.getState().past.length, 2)
      m.undoStroke()
      assert.ok(Math.abs(height(peak) - 300) < 0.01)
      assert.equal(m.surveyNow('hurston').strokes.length, 1)
      m.redoStroke()
      assert.equal(height(peak), lower)
      assert.ok(Math.abs(m.surveyLayer('hurston').raster.metresAt(peak) - lower) < 20)
      m.undoStroke()
    }
    // On ground without a height of its own, the brush still works on the relief of the map.
    m.useSurvey.setState({ heightMode: 'erode' })
    assert.ok(m.startStroke(A))
    m.endStroke()
    assert.equal(height(A), 0)
    assert.ok(Math.abs(m.surveyLayer('hurston').raster.reliefAt(A) - 0.75) < 0.01)
  } finally { m.stop() }
})

test('a map that is too large for the service is cut, and nothing of it is lost', async () => {
  const s = service(), real = s.fetch, a = await player(s), max = 3000
  // A service with a lower limit than this copy of the app.
  s.fetch = async (url, init) => (init?.method === 'POST' && String(url).endsWith('/v1/maps') && init.body.length - init.body.indexOf('\n') > max
    ? new Response(JSON.stringify({ error: 'Too large', max }), { status: 413 }) : real(url, init))
  for (let i = 0; i < 100; i++) paint(a.m, { lat: i / 4, lon: i / 2 })
  a.m.useSurvey.setState({ objectKind: 'pad' })
  a.m.placeObject(A)
  const ids = a.m.useSurvey.getState().strokes.hurston.map((v) => v.id)
  await a.m.submitMap('hurston', 'big')
  // Cleared at once: what was submitted still has to arrive.
  a.m.clearSurvey()
  await until(() => { const { mine } = a.m.useSharedMaps.getState(); return mine.length > 1 && mine.every((m) => m.state === 'waiting') }, 'all parts sent')
  const rows = s.sql.prepare('SELECT data, note, items FROM maps ORDER BY n').all(), back = await Promise.all(rows.map((r) => a.m.unpack(r.data, 1000)))
  assert.deepEqual(back.flatMap((p) => p.strokes.map((v) => v.id)), ids, 'in the order they were painted')
  assert.equal(back.flatMap((p) => p.objects).length, 1)
  assert.ok(rows.every((r) => r.note === 'big' && r.data.length <= max))
  a.m.stop()
})

test('every planet and moon has suggestions that exist, and Nyx I gets what its map shows', async () => {
  const { m } = await player(service())
  try {
    const { readFileSync } = await import('node:fs'), read = (f) => JSON.parse(readFileSync(new URL(`../public/data/${f}.json`, import.meta.url), 'utf8'))
    const worlds = ['stanton', 'pyro', 'nyx'].flatMap((s) => Object.values(read(`systems/${s}`).bodies)).filter((b) => b.kind === 'planet' || b.kind === 'moon')
    assert.deepEqual(worlds.map((b) => b.id).sort(), Object.keys(m.WORLD_GROUND).sort())
    for (const { id } of worlds) {
      const g = m.WORLD_GROUND[id]
      assert.ok(g.biomes.every((b) => m.BIOME_IDS.includes(b)) && g.land.every((l) => m.LANDFORMS[l]) && g.why, id)
    }
    assert.deepEqual([...new Set(read('surface/nyx-i').layers.map((l) => l.biome))].sort(), [...m.WORLD_GROUND['nyx-i'].biomes].sort())
  } finally { m.stop() }
})

test('worlds paint in their own colours, and Hurston has its six biomes', async () => {
  const { m } = await player(service())
  try {
    for (const [id, tones] of Object.entries(m.WORLD_TONES)) {
      assert.ok(Object.keys(tones).every((b) => m.WORLD_GROUND[id].biomes.includes(b)), id)
      assert.ok(Object.values(tones).every(([name, ...c]) => name && c.length === 3 && c.every((v) => /^#[\da-f]{6}$/.test(v))), id)
    }
    const names = m.WORLD_GROUND.hurston.biomes.map((b) => m.labelOn('hurston', b))
    assert.ok(['Acidic', 'Desert', 'Trash', 'Strip Mined', 'Savannah', 'Polluted Coast'].every((n) => names.includes(n)))
    assert.equal(m.labelOn('nyx-i', 'desert'), 'Desert')
    assert.equal(m.tonesOf('hurston').length, (m.BIOME_IDS.length * 3 + 3) * 3)
    // Only a world whose sea was measured has it at the end.
    assert.deepEqual(m.tonesOf('nyx-i').slice(-3), [0, 0, 0])
    assert.ok(m.tonesOf('hurston').slice(-3).every((v) => v > 0.3))
    assert.ok(m.tonesOf('hurston').every(Number.isFinite))
    assert.notDeepEqual(m.tonesOf('hurston'), m.tonesOf('nyx-i'))
  } finally { m.stop() }
})

test('varied colours look the same for everyone, and can be taken back', async () => {
  const s = service(), a = await player(s), b = await player(s, { owner: true })
  try {
    const { m } = a
    m.useSurvey.setState({ bodyId: 'hurston', tool: 'biome', biome: 'forest', brushKm: 300, biomeBlend: 0, varyHue: 0.8, varyLight: 1, varySize: 0.5 })
    const layer = m.surveyLayer('hurston', true)
    assert.ok(m.startStroke(A)); m.endStroke()
    const [stroke] = m.useSurvey.getState().strokes.hurston, seen = [...layer.raster.shift]
    assert.deepEqual(stroke.vary, { hue: 0.8, light: 1, sizeKm: 150 })
    assert.ok(new Set(seen).size > 50, 'many shades')
    assert.equal(looks(m, A)[0], 'forest', 'still the same biome')
    const back = await b.m.unpack(await m.pack({ strokes: [stroke], objects: [] }), 1000)
    const again = new b.m.SurveyRaster(layer.raster.radiusKm)
    again.apply(back.strokes[0])
    assert.deepEqual([...again.shift], seen)
    m.undoStroke()
    assert.ok(layer.raster.shift.every((v) => v === 0))
    for (const vary of [{ hue: 2, light: 0, sizeKm: 1 }, { hue: 0, light: 0, sizeKm: 0 }, { hue: 0, light: NaN, sizeKm: 1 }, null]) assert.equal(m.readStroke({ ...stroke, vary }), null)
  } finally { a.m.stop(); b.m.stop() }
})

test('a map says when it needs a newer app, and a crater never turns into a hill', async () => {
  const { m } = await player(service())
  try {
    const text = async (data) => JSON.parse(await new Response(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text())
    const zip = async (v) => Buffer.from(await new Response(new Blob([JSON.stringify(v)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()).toString('base64')
    const base = { at: 0, radiusKm: 5, blend: 1, path: [1, 2] }
    const old = { ...base, id: ID(), kind: 'biome', biome: 'snow' }, crater = { ...base, id: ID(), kind: 'height', op: 'raise', metres: 9, profile: 'crater', flow: true }
    assert.equal((await text(await m.pack({ strokes: [old], objects: [] }))).needs, undefined)
    const thing = (kind) => ({ id: ID(), at: 0, kind, lat: 1, lon: 2, long: 20, wide: 14, turn: 0 }), spire = thing('spire')
    assert.equal((await text(await m.pack({ strokes: [old], objects: [thing('rock')] }))).needs, undefined)
    assert.equal((await text(await m.pack({ strokes: [old], objects: [spire, thing('slab')] }))).needs, 6, 'older copies leave these out')
    assert.deepEqual((await m.unpack(await m.pack({ strokes: [], objects: [spire] }), 1000)).objects, [spire])
    const sent = await m.pack({ strokes: [old, crater], objects: [] }), raw = await text(sent)
    assert.equal(raw.needs, 2)
    assert.equal(raw.strokes[1].kind, undefined, 'older copies skip it')
    assert.deepEqual(await m.unpack(sent, 1000), { strokes: [old, crater], objects: [] })
    const follows = { ...old, id: ID(), land: [120] }
    assert.equal((await text(await m.pack({ strokes: [crater, follows], objects: [] }))).needs, 3, 'older copies paint over the ridges')
    assert.deepEqual(await m.unpack(await m.pack({ strokes: [follows], objects: [] }), 1000), { strokes: [follows], objects: [] })
    const later = await m.unpack(await zip({ ...raw, needs: 99, strokes: [...raw.strokes, { id: ID(), kind: 'magic' }] }), 1000)
    assert.equal(later.newer, true)
    assert.equal(later.strokes.length, 2)
    assert.equal(m.stack([later]).newer, true)
  } finally { m.stop() }
})
