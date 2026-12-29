import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const names = ['nav/cave', 'nav/frames', 'data/stanton', 'store/caveStore', 'store/navStore', 'store/dangerStore', 'store/markerStore']
const { outputFiles } = await build({
  stdin: { contents: names.map((n) => `export * from './src/${n}'`).join('\n'), resolveDir: root, loader: 'ts' }, define: { 'import.meta.env': '{"VITE_REPORT_URL":""}' },
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', alias: { '@': path.join(root, 'src') }, logLevel: 'error',
})
const saved = new Map()
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) }
globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(path.join(root, 'public/data/systems/stanton.json'), 'utf8')) })
// Enough of IndexedDB to see what is written.
const disk = { maps: new Map(), pictures: new Map() }
globalThis.indexedDB = { open: () => {
  const ask = {}
  const store = (name) => ({ put: (v) => { disk[name].set(v.id, structuredClone(v)); return {} }, delete: (id) => { disk[name].delete(id); return {} }, get: (id) => ({ result: disk[name].get(id) }), getAll: () => ({ result: [...disk[name].values()] }), getAllKeys: () => ({ result: [...disk[name].keys()] }) })
  ask.result = { transaction: () => { const work = { objectStore: store }; setTimeout(() => work.oncomplete?.()); return work } }
  setTimeout(() => ask.onsuccess())
  return ask
} }
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports
await m.loadSystemDump('stanton')
const wait = () => new Promise((ok) => setTimeout(ok, 20))
const near = (a, b, by = 0.01) => assert(Math.hypot(...a.map((v, i) => v - b[i])) < by, `${a} is not ${b}`)

/** A map from short notes: points by name, links as [from, to, distance, bearing, rise]. */
function cave(nodes, links, extra = {}) {
  const map = m.newCave('Test', 1)
  map.nodes = nodes.map(([id, kind = 'point', x = 0, y = 0, z = 0]) => ({ ...m.makeNode(kind, id, 0, x, y, z, 1), id }))
  map.links = links.map(([a, b, distance = null, bearing = null, rise = 0, more = {}], i) => ({ ...m.makeLink(a, b, 'passage', i + 1), id: `${a}-${b}`, distance, bearing, rise, ...more }))
  return Object.assign(map, extra)
}

test('distances and directions put points where they belong, up and down included', () => {
  const map = cave([['in', 'entrance'], ['a'], ['b'], ['pit']], [['in', 'a', 100, 90], ['a', 'b', 50, 0, 30], ['b', 'pit', 40, null, -40]])
  const s = m.solve(map)
  near(s.at.get('a'), [100, 0, 0])
  near(s.at.get('b'), [100, 40, 30])
  near(s.at.get('pit'), [100, 40, -10])
  assert.deepEqual([...s.sure.values()], ['measured', 'measured', 'measured', 'measured'])
  assert(Math.abs(s.offM.get('pit') - 19) < 0.01)
  assert.equal(s.north, null)
})
test('a point only counts as measured with an unbroken chain of measurements', () => {
  const map = cave([['in', 'entrance'], ['a', 'point', 10, 10], ['b', 'point', 5, 5], ['c']], [['in', 'a', 30], ['a', 'b', 10, 90], ['in', 'c', 20, 180]])
  const s = m.solve(map)
  assert.deepEqual([...s.sure.entries()].filter(([, v]) => v === 'sketched').map(([k]) => k), ['a', 'b'])
  // It still keeps its distance to the drawn point.
  near(s.at.get('b'), [20, 10, 0])
  assert.equal(m.solve(cave([['in', 'entrance'], ['a']], [['in', 'a']])).sure.get('in'), 'sketched', 'a mere drawing has nothing measured')
})
test('a way round that does not add up is reported and shared out', () => {
  const square = (last) => cave([['in', 'entrance'], ['a'], ['b'], ['c']], [['in', 'a', 100, 0], ['a', 'b', 100, 90], ['b', 'c', 100, 180], ['c', 'in', last, 270]])
  const good = m.solve(square(100))
  assert(good.loops.length === 1 && good.loops[0].gapM < 0.001 && Math.abs(good.loops[0].lengthM - 400) < 0.01)
  const bad = m.solve(square(80))
  assert(Math.abs(bad.loops[0].gapM - 20) < 0.01)
  near(bad.at.get('in'), [0, 0, 0])
  // No single leg carries the whole error.
  const [b, c] = ['b', 'c'].map((id) => bad.at.get(id))
  const miss = [Math.hypot(b[0] - c[0], b[1] - c[1]) - 100, Math.hypot(...c) - 80]
  assert(miss.every((v) => Math.abs(v) < 10), `${miss}`)
  const once = m.settled(square(80)), twice = m.settled(once)
  once.nodes.forEach((n, i) => near([n.x, n.y, n.z], [twice.nodes[i].x, twice.nodes[i].y, twice.nodes[i].z], 1e-4))
})

const daymar = m.getBody('daymar')
/** The turning-frame spot this far east, north and up of a start. */
function spotAt(start, [e, n, u]) {
  const r = Math.hypot(...start), flat = Math.hypot(start[0], start[1])
  const up = start.map((v) => v / r), east = [-start[1] / flat, start[0] / flat, 0]
  const north = [up[1] * east[2] - up[2] * east[1], up[2] * east[0] - up[0] * east[2], up[0] * east[1] - up[1] * east[0]]
  return start.map((v, i) => v + (east[i] * e + north[i] * n + up[i] * u) / 1000)
}
const start = [180, -140, 185].map((v, _, a) => (v / Math.hypot(...a)) * daymar.radiusKm)
const fix = (km, at = 1, body = 'daymar') => ({ source: 'showlocation', system: 'stanton', body, km, at })

test('a second confirmed point shows where north is, and gives the rest estimated coordinates', () => {
  // The player drew with the way in at the top, which is really 70 degrees.
  const map = cave([['in', 'entrance'], ['a'], ['b'], ['loose', 'point', 3, 3]], [['in', 'a', 100, 0], ['a', 'b', 50, 90]])
  assert.equal(m.solve(map).north, null)
  const rad = Math.PI / 180, world = ([x, y]) => [x * Math.cos(70 * rad) + y * Math.sin(70 * rad), y * Math.cos(70 * rad) - x * Math.sin(70 * rad), 0]
  map.nodes[0].fix = fix(start)
  assert.equal(m.estimateKm(map, m.solve(map), 'b'), null, 'one point says nothing about direction')
  map.nodes[1].fix = fix(spotAt(start, world([0, 100])), 9e6)
  const s = m.solve(map)
  assert(Math.abs(s.north - 290) < 0.1, `${s.north}`)
  near(s.at.get('a'), [0, 100, 0], 0.05)
  assert.deepEqual(['in', 'a', 'b', 'loose'].map((id) => s.sure.get(id)), ['confirmed', 'confirmed', 'measured', 'sketched'])
  const guess = m.estimateKm(map, s, 'b')
  assert(guess.body === 'daymar')
  near(guess.km, spotAt(start, world([50, 100])), 0.0002)
  assert.equal(m.estimateKm(map, s, 'loose'), null)
  assert.equal(m.estimateKm(map, s, 'a'), null, 'a confirmed point needs no estimate')
})
test('with a compass one confirmed point is enough, and a measurement that disagrees with confirmed points shows', () => {
  const map = cave([['in', 'entrance'], ['a'], ['b']], [['in', 'a', 100, 45], ['a', 'b', 50, 90]], { compass: true })
  map.nodes[0].fix = fix(start)
  near(m.estimateKm(map, m.solve(map), 'b').km, spotAt(start, [50 + 100 * Math.SQRT1_2, 100 * Math.SQRT1_2, 0]), 1e-6)
  map.nodes[2].fix = fix(spotAt(start, [100 * Math.SQRT1_2 + 50, 100 * Math.SQRT1_2 + 30, 0]))
  const s = m.solve(map)
  assert.equal(s.loops.length, 1)
  assert(Math.abs(s.loops[0].gapM - 30) < 0.1)
})
test('readings at different times are not compared where the map does not know how the world turns', () => {
  const still = m.getBodies().find((b) => ['planet', 'moon'].includes(b.kind) && !b.rotationSpeedHours)
  const map = cave([['in', 'entrance'], ['a']], [['in', 'a', 100, 0]], { compass: true })
  map.nodes[0].fix = fix(start, 1, still?.id ?? 'unknown-world')
  map.nodes[1].fix = fix(spotAt(start, [500, 0, 0]), 2, still?.id ?? 'unknown-world')
  near(m.solve(map).at.get('a'), [0, 100, 0])
})

test('the way back is the shortest recorded one, and never up a drop', () => {
  const links = [['in', 'a', 10, 0], ['a', 'b', 10, 90], ['b', 'c', 10, 0], ['a', 'far', 90, 0], ['far', 'c', 90, 90]]
  const map = cave([['in', 'entrance'], ['a'], ['b'], ['c'], ['far']], links)
  assert.deepEqual(m.wayBack(map, 'c').steps.map((s) => s.to), ['b', 'a', 'in'])
  assert.deepEqual(m.wayBack(map, 'c').steps.map((s) => s.bearing), [180, 270, 180])
  map.links[1].oneWay = true
  assert.deepEqual(m.wayBack(map, 'c').steps.map((s) => s.to), ['far', 'a', 'in'])
  map.links[3].oneWay = true
  assert.equal(m.wayBack(map, 'c'), null)
  map.nodes[4].kind = 'exit'
  assert.equal(m.wayBack(map, 'c').goal, 'far')
  assert.equal(m.wayBack(map, 'c', 'in'), null)
  assert.deepEqual([[0, 0], [0, 90], [0, 270], [350, 30], [90, 270], [10, null]].map(([a, b]) => m.turnWord(a, b)), ['straight on', 'right', 'left', 'slightly right', 'turn back', ''])
})
test('breadcrumbs branch where the player went back', () => {
  let map = m.newCave('Walk')
  for (let i = 0; i < 4; i++) map = m.dropCrumb(map, i + 1)
  const name = (id) => m.nodeOf(map, id).name
  assert.deepEqual(map.nodes.map((n) => n.name), ['Entrance', 'Crumb 1', 'Crumb 2', 'Crumb 3'])
  map = m.stepBack(m.stepBack(map))
  assert.equal(name(map.here), 'Crumb 1')
  map = m.dropCrumb(m.dropCrumb(map, 10), 11)
  assert.equal(name(map.here), 'Crumb 5')
  const rows = m.diagram(map)
  assert.deepEqual(rows.map((r) => [name(r.id), r.column, r.way]), [['Entrance', 0, true], ['Crumb 1', 0, true], ['Crumb 2', 1, false], ['Crumb 3', 1, false], ['Crumb 4', 0, true], ['Crumb 5', 0, true]])
  assert.equal(name(rows[4].parent), 'Crumb 1')
  // No two of them are drawn on the same spot.
  for (const a of map.nodes) for (const b of map.nodes) assert(a === b || Math.hypot(a.x - b.x, a.y - b.y) > 5)
  // A way round shows once, as a note.
  map = { ...map, links: [...map.links, m.makeLink(map.nodes[3].id, map.here)] }
  const after = m.diagram(map)
  assert.equal(after.length, 6)
  assert.equal(after.reduce((sum, r) => sum + r.joins.length, 0), 2)
  // Taking away the crumb the player is at puts them at the one before.
  assert.equal(name(m.removeNode(map, map.here).here), 'Crumb 4')
  while (m.stepBack(map).here !== map.here) map = m.stepBack(map)
  assert.equal(name(map.here), 'Entrance')
})
test('a large cave is worked out in a moment', () => {
  let map = m.newCave('Large')
  for (let i = 0; i < 1500; i++) map = { ...map, nodes: [...map.nodes, { ...m.makeNode(i ? 'point' : 'entrance', `${i}`, 0, 0, 0, 0, i), id: `n${i}` }], links: i ? [...map.links, { ...m.makeLink(`n${Math.floor(i * 0.9)}`, `n${i}`, 'passage', i), distance: 10, bearing: (i * 37) % 360 }] : [] }
  map.links.push({ ...m.makeLink('n0', 'n1499'), distance: 5, bearing: 0 })
  const from = performance.now()
  m.solve(map); m.diagram({ ...map, here: 'n1499' })
  assert(performance.now() - from < 1500, `${performance.now() - from}`)
})

test('a file brings back the map, but not where the player is or pictures that were not chosen', () => {
  const map = cave([['in', 'entrance'], ['a']], [['in', 'a', 12, 30, 2, { hazards: ['fall'], oneWay: true }]], { here: 'a', compass: true, note: 'Mind the drop' })
  map.nodes[0].fix = fix(start)
  map.strokes = [{ id: 's', kind: 'water', level: 0, points: [[0, 0], [3, 4]] }]
  map.pictures = [{ id: 'p', name: 'Sketch', kind: 'plan', node: null, level: 0, x: 0, y: 0, width: 20, ratio: 1, turn: 0, opacity: 0.5, visible: true }]
  const plain = m.fileText(m.settled(map))
  assert(!plain.includes('Sketch'))
  const { map: back } = m.parseFile(plain)
  assert.equal(back.here, null)
  assert.deepEqual({ ...back, here: 'a', pictures: map.pictures }, m.settled(map))
  const data = 'data:image/webp;base64,UklGRg=='
  assert.deepEqual(m.parseFile(m.fileText(map, [{ id: 'p', data }])).pictures, [{ id: 'p', data }])
})
test('a file from anyone is read with care', () => {
  assert.equal(m.parseFile('no'), null)
  assert.equal(m.parseFile('{"format":"citizen-navigator-cave","version":2}'), null)
  const map = cave([['in', 'entrance'], ['a']], [['in', 'a', 5, 0]])
  const wild = { ...map, extra: 1, levels: [{ id: 0, name: 'x'.repeat(500) }, { id: 0, name: 'again' }], nodes: [...map.nodes, map.nodes[0], { id: '../x', name: 'bad' }, { ...map.nodes[1], id: 'odd', kind: 'constructor', x: 1e99, hazards: ['fall', 'toString', 'fall'], fix: { source: 'telemetry', km: [1, 2, 3] } }], links: [...map.links, { ...map.links[0], id: 'ghost', b: 'nobody' }, { ...map.links[0], id: 'self', b: 'in' }],
    pictures: [{ id: 'p', kind: 'plan' }] }
  const { map: back, pictures } = m.parseFile(JSON.stringify({ format: m.FORMAT, version: 1, map: wild, pictures: [{ id: 'p', data: 'https://example.com/x.png' }] }))
  assert.deepEqual(back.nodes.map((v) => v.id), ['in', 'a', 'odd'])
  const odd = back.nodes[2]
  assert.deepEqual([odd.kind, odd.x, odd.hazards, odd.fix], ['point', m.MOST.reach, ['fall'], undefined])
  assert.deepEqual(back.links.map((l) => l.id), ['in-a'])
  assert(back.levels.length === 1 && back.levels[0].name.length === m.MOST.name && !('extra' in back))
  assert.deepEqual([pictures, back.pictures], [[], []])
})

const s = () => m.useCaves.getState()
const player = (km, source, label = 'x') => { const at = Date.now(), [x, y, z] = m.localKmToGlobal(km, daymar, at); m.useNavStore.setState({ player: { x, y, z, at, source, label } }) }
test('the shortcut starts a map in the game, and only /showlocation confirms a breadcrumb', async () => {
  m.startCaves()
  await wait()
  m.crumbKey('back')
  assert.equal(s().maps.length, 0)
  player(start, 'telemetry')
  m.crumbKey('drop')
  const map = () => s().maps.find((v) => v.id === s().walkId)
  assert.deepEqual([map().nodes.length, map().nodes[0].fix, s().openId], [1, undefined, null], 'telemetry never gets into a map')
  player(spotAt(start, [10, 0, 0]), 'clipboard')
  m.crumbKey('drop')
  const { fix: got } = map().nodes[1]
  assert.equal(got.source, 'showlocation')
  near(got.km, spotAt(start, [10, 0, 0]), 1e-4)
  assert.match(m.useDanger.getState().note.text, /Crumb 1 \(confirmed\): 1 back to Entrance/)
  m.crumbKey('back')
  assert.equal(m.nodeOf(map(), map().here).name, 'Entrance')
  await wait()
  assert.equal(disk.maps.get(map().id).nodes.length, 2)
})
test('changes can be taken back, and typing counts as one', () => {
  m.startCave('Drawn')
  const map = () => s().maps.find((v) => v.id === s().openId)
  m.addPoint(0, 0)
  m.addPoint(10, 0)
  assert.deepEqual([map().nodes[0].kind, map().links.length], ['entrance', 1])
  m.addMeasured(map().nodes[1].id, { distance: 20, bearing: 90, rise: -5, kind: 'climb', to: 'chamber', level: 0 })
  assert.equal(map().nodes[2].name, 'Chamber 1')
  const id = map().nodes[2].id
  for (const name of ['H', 'Ha', 'Hall']) m.patchNode(id, { name }, 'name')
  m.undo()
  assert.equal(map().nodes[2].name, 'Chamber 1')
  m.redo()
  assert.equal(map().nodes[2].name, 'Hall')
  m.joinTo(map().nodes[0].id)
  assert.equal(map().links.length, 3)
  m.joinTo(id)
  assert.equal(map().links.length, 3, 'two points are joined once')
  m.removeChosen()
  assert.deepEqual([map().nodes.length, map().links.length, s().chosen], [2, 1, null])
  m.addLevel()
  assert(!m.levelInUse(map(), s().level))
  m.removeLevel(s().level)
  assert.deepEqual([map().levels.length, s().level], [1, 0])
  m.showCave(null)
})
test('a cave on the map gives its entrance a position, and its own map again next time', () => {
  const place = m.getAllPlaces().find((p) => p.poiType === 'Cave' && p.containerId === 'daymar' && p.localKm)
  assert(m.canMapInside(place) && !m.canMapInside(daymar))
  assert(!m.canMapInside({ ...place, source: 'Estimated · TRACKING' }))
  m.mapInside(place)
  const id = s().openId
  m.addPoint(0, 0)
  m.confirmPlace(s().chosen.id)
  const node = () => s().maps.find((v) => v.id === id).nodes[0]
  assert.equal(node().fix.source, 'map')
  near(node().fix.km, place.localKm, 1e-3)
  m.markOutside(node())
  near(m.useMarkers.getState().draft.localKm, place.localKm, 1e-3)
  m.showCave(null)
  m.mapInside(place)
  assert.equal(s().openId, id)
  m.removeCave(id)
  assert.equal(s().openId, null)
})
