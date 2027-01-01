// The field guide: contents, search, history, positions, what is checked on reading, and the backup file.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const { outputFiles } = await build({
  stdin: { contents: `export * as guide from './src/nav/guide'; export * as file from './src/nav/guideFile'; export * as stanton from './src/data/stanton'; export * as store from './src/store/guideStore'; export { fromTelemetry } from './src/store/markerStore'; export { useNavStore } from './src/store/navStore'; export { localKmToGlobal } from './src/nav/frames'; export { GameLogWatcher } from './electron/services/gameLogWatcher'`, resolveDir: root, loader: 'ts' },
  define: { 'import.meta.env': '{"VITE_REPORT_URL":""}' }, alias: { '@': root + 'src' }, loader: { '.css': 'empty' }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error',
})
const saved = new Map()
const localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v), removeItem: (k) => void saved.delete(k) }
globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(root + 'public/data/systems/stanton.json', 'utf8')) })
const mod = { exports: {} }
new Function('module', 'exports', 'require', 'localStorage', 'window', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url), localStorage, { localStorage })
const { guide, file, stanton, store, fromTelemetry, useNavStore, localKmToGlobal, GameLogWatcher } = mod.exports
await stanton.loadSystemDump('stanton')

const AT = Date.UTC(2026, 11, 29)
const daymar = stanton.getBody('daymar')
const sighting = (more = {}) => ({ id: 's1', at: AT, build: '5.0.205.51942', environment: '', note: '', ...more })
const entry = (more = {}) => ({ id: 'e1', system: 'stanton', world: { id: 'daymar', name: 'Daymar' }, category: 'geology', title: 'Red arch', kind: 'Arch', text: 'Taller than a Cutlass', sightings: [sighting()], photos: [], createdAt: AT, changedAt: AT, ...more })
const spot = (by, more = {}) => ({ frame: 'ground', body: 'daymar', km: [daymar.radiusKm, 0, 0], at: AT, by, ...more })
const visited = { key: 'stanton/yela', system: 'stanton', id: 'yela', name: 'Yela', visits: 2, lastAt: AT }

test('worlds with entries come first, and visited worlds without any are listed too', () => {
  const pages = guide.contents([entry({ photos: [{ id: 'p1', caption: '' }] }), entry({ id: 'e2', category: 'flora' }), entry({ id: 'e3', world: null })], { worlds: { 'stanton/yela': visited } })
  assert.deepEqual(pages.map((p) => [p.name, p.entries.length, p.categories, p.visits, p.cover]), [['Daymar', 2, 2, 0, 'p1'], ['Open space', 1, 1, 0, undefined], ['Yela', 0, 0, 2, undefined]])
})
test('search looks through everything the player wrote', () => {
  const list = [entry(), entry({ id: 'e2', title: 'Blue moss', category: 'flora', sightings: [sighting({ environment: 'Heavy fog' })] })]
  const ids = (...q) => guide.search(list, ...q).map((e) => e.id)
  assert.deepEqual(ids('daymar'), ['e2', 'e1'])
  assert.deepEqual(ids('fog MOSS'), ['e2'])
  assert.deepEqual(ids('fog red'), [])
  assert.deepEqual(ids('', 'geology'), ['e1'])
})
test('places of the journal without an entry are offered', () => {
  const place = (id, world) => ({ key: `stanton/${id}`, system: 'stanton', id, name: id, world, firstAt: AT, lastAt: AT, visits: 1 })
  const places = { a: place('a', 'Daymar'), b: place('b', 'Daymar'), c: place('c', 'Yela') }
  assert.deepEqual(guide.unwritten([entry({ place: { key: 'stanton/a', name: 'a' } })], { places }, { system: 'stanton', id: 'daymar', name: 'Daymar' }).map((p) => p.id), ['b'])
})
test('the history says when something is gone or not checked in this version', () => {
  assert.equal(guide.standing(entry(), '5.0.999.1'), null, 'a small update is the same version')
  assert.deepEqual(guide.standing(entry(), '5.1.1.1'), { unchecked: '5.0' })
  assert.equal(guide.standing(entry(), null), null)
  assert.ok(guide.standing(entry({ sightings: [sighting(), sighting({ id: 's2', at: AT + 1, gone: true })] }), '5.0.1.1').gone)
})
test('a position on the ground turns with its world, and one that is not known is not drawn', () => {
  const later = AT + 3_600_000, mark = guide.markAt(spot('map'), later)
  assert.deepEqual(mark.localKm, [daymar.radiusKm, 0, 0])
  mark.position.forEach((v, i) => assert(Math.abs(v - localKmToGlobal([daymar.radiusKm, 0, 0], daymar, later)[i]) < 1))
  assert.equal(guide.markAt(spot('map', { body: 'nowhere' }), AT), null)
  assert.match(guide.coordinates(spot('map')), /^-?\d+\.\d{4}° \/ -?\d+\.\d{4}°$/)
  assert.match(guide.coordinates({ frame: 'space', body: null, km: [1, 2, 3], at: AT, by: 'map' }), /^XYZ/)
})
test('a position from telemetry is marked, so that it can’t go to other players', () => {
  const mark = (by) => { const s = sighting({ spot: spot(by) }); return store.markOf(entry({ sightings: [s] }), s) }
  assert.equal(fromTelemetry(mark('estimate')), true)
  for (const by of ['showlocation', 'map', 'place']) assert.equal(fromTelemetry(mark(by)), false)
})
test('where the player is comes only from a fresh fix or a tracked position', () => {
  const [x, y, z] = localKmToGlobal([daymar.radiusKm, 0, 0], daymar, AT)
  const by = (source, label, age = 0) => { useNavStore.setState({ ready: true, player: { x, y, z, at: AT, source, label } }); return store.here(AT + age)?.by }
  assert.equal(by('clipboard'), 'showlocation')
  assert.equal(by('clipboard', undefined, 6 * 60_000), undefined)
  assert.equal(by('telemetry', 'TRACKING'), 'estimate')
  for (const [source, label] of [['clipboard', 'LAST KNOWN'], ['telemetry', 'QUANTUM'], ['telemetry', 'APPROXIMATE'], ['manual'], ['log']]) assert.equal(by(source, label), undefined, source + label)
})
test('damaged entries are refused', () => {
  assert.equal(guide.isEntry(entry()), true)
  for (const bad of [{ title: '' }, { category: 'toString' }, { sightings: [] }, { photos: [{ id: '../x', caption: '' }] }, { system: 'sol' }, { world: { id: '' } }, { sightings: [sighting(), sighting({ at: AT - 1 })] }, { sightings: [sighting({ spot: { km: [1] } })] }]) assert.equal(guide.isEntry(entry(bad)), false, JSON.stringify(bad))
  assert.equal(guide.isEntry(null), false)
  assert.match(guide.problemOf(entry({ title: ' ' }), AT), /name/)
  assert.match(guide.problemOf(entry({ sightings: [sighting({ at: AT + 1e6 })] }), AT), /future/)
})

const jpeg = (n) => new Blob([Uint8Array.from({ length: 70_000 }, (_, i) => (i === 0 ? 0xff : i === 1 ? 0xd8 : (i * n) % 256))], { type: 'image/jpeg' })
const pictures = { p1: { full: jpeg(3), thumb: jpeg(5) }, p2: { full: jpeg(7), thumb: jpeg(9) } }
const list = [entry({ title: 'Árbol\n“rojo”', photos: [{ id: 'p1', caption: 'x' }] }), entry({ id: 'e2', photos: [{ id: 'p2', caption: '' }] })]
const make = () => file.guideFile(list, async (id) => pictures[id])
const all = (entries) => new Set(entries.flatMap((e) => e.photos.map((p) => p.id)))
test('a backup gives back the same entries and pictures, and reads only the pictures needed', async () => {
  const made = await make(), got = new Map()
  let entries
  await file.readGuideFile(made, (e) => all((entries = e)), async (p) => got.set(p.id, p))
  assert.deepEqual(entries, list)
  assert.deepEqual(new Uint8Array(await got.get('p2').full.arrayBuffer()), new Uint8Array(await pictures.p2.full.arrayBuffer()))
  const some = []
  await file.readGuideFile(made, () => new Set(['p1']), async (p) => some.push(p.id))
  assert.deepEqual(some, ['p1'])
})
test('a backup that is cut off, foreign or newer is refused', async () => {
  const made = await make(), text = await made.text()
  const read = (t) => file.readGuideFile(new Blob([t]), all, async () => {})
  await assert.rejects(read(text.slice(0, -100)), /damaged/)
  await assert.rejects(read(text.split('\n').slice(0, 4).join('\n')), /damaged/)
  await assert.rejects(read(text.split('\n').slice(0, 2).join('\n')), /damaged/)
  await assert.rejects(read(text.replace('"version":1', '"version":2')), /newer/)
  await assert.rejects(read('{}'), /not a field guide/)
  await assert.rejects(read(''), /not a field guide/)
  await assert.rejects(file.guideFile(list, async () => ({ full: null, thumb: null })), /can’t be read/)
})
test('the whole game build is read from the log', () => {
  const seen = [], w = new GameLogWatcher()
  w.onEvent = (e) => seen.push(e)
  w.parseLine('<2026-12-28T22:33:31.494Z> FileVersion: 5.0.205.51942')
  assert.deepEqual(seen.filter((e) => e.type === 'patch').map((e) => [e.patch, e.build]), [['5.0', '5.0.205.51942']])
})

test('only the ship the route was set in can clear it, not another ship loading in nearby', () => {
  const seen = [], w = new GameLogWatcher()
  w.onEvent = (e) => seen.push(e.type)
  const nav = (ship, text) => w.parseLine(`<2026-12-28T22:33:31.494Z> [Notice] <Nav> [ItemNavigation][CL][1] | ${ship}|CSCItemNavigation::${text} [QuantumTravel]`)
  const mine = 'NOT AUTH | ORIG_600i_1[1]', clear = 'PostInitialize::<lambda_1>::operator ()|FinalStop=-1'
  nav(mine, 'OnPlayerSelectedQuantumTarget|Player has selected point 42 as their destination, routing locally')
  w.flushPending()
  nav('NULL ENTITY', clear)
  nav('NOT AUTH | MRAI_Guardian_2[2]', clear)
  assert.deepEqual(seen, ['route-destination'])
  nav(mine, clear)
  assert.deepEqual(seen, ['route-destination', 'route-cleared'])
  w.stop()
})
test('choosing a destination in the game counts each time, and working the way out again does not', () => {
  const seen = [], w = new GameLogWatcher()
  w.onEvent = (e) => seen.push([e.place, e.picked])
  const line = (text, at = Date.now()) => w.parseLine(`<${new Date(at).toISOString()}> [Notice] <Nav> | NOT AUTH | ORIG_600i_1[1]|CSCItemNavigation::${text}`)
  const pick = (at) => { line('Player has selected point OOC_Stanton_2b_Daymar as their destination', at); w.flushPending() }
  pick(), pick()
  line('Successfully calculated route to OOC_Stanton_2b_Daymar')
  w.flushPending()
  const place = seen[0][0]
  assert.deepEqual(seen, [[place, true], [place, true]])
  line('Successfully calculated route to OOC_Stanton_1_Hurston')
  w.flushPending()
  // Chosen long before the app started.
  pick(Date.now() - 3600_000)
  assert.deepEqual(seen.slice(2).map((s) => s[1]), [false, false])
  w.stop()
})
