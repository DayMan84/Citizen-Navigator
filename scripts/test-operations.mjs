// Planned group operations: sectors, files, routes and alerts. Nothing here needs a service.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const built = await build({
  stdin: { contents: `export * from './src/store/opsStore'; export * from './server/ops'; export { useNavStore } from './src/store/navStore'; export { useSystemStore } from './src/store/systemStore'
    export { useDanger } from './src/store/dangerStore'; export * as markers from './src/store/markerStore'; export * from './src/data/stanton'; export { localKmToGlobal } from './src/nav/frames'; export { sectorEdges, zoneEdge, groundWay } from './src/map/operation'; export { pointInSpace } from './src/map/routeDraw'; export { Ray, Vector3 } from 'three'`, resolveDir: root, loader: 'ts' },
  define: { 'import.meta.env': '{"VITE_REPORT_URL":""}' }, logLevel: 'error', bundle: true, write: false, format: 'cjs', platform: 'node', loader: { '.css': 'empty' }, alias: { '@': path.join(root, 'src') },
})
const calls = []
async function app(store = new Map()) {
  const local = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) }
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', 'localStorage', 'fetch', 'window', built.outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url), local, async (url) => {
    if (!String(url).startsWith('/data')) calls.push(url)
    return { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, 'public', String(url).split('?')[0]), 'utf8')) }
  }, { localStorage: local })
  const m = mod.exports
  await m.loadSystemDump('stanton')
  m.useNavStore.setState({ ready: true })
  m.startOps()
  return { ...m, store, plan: () => m.openPlan(), note: () => m.useDanger.getState().note?.text,
    stand(id, km, more = {}) {
      const at = Date.now(), [x, y, z] = m.localKmToGlobal(km, m.getBody(id), at)
      m.useDanger.setState({ note: null })
      m.useNavStore.setState({ player: { x, y, z, at, source: 'clipboard', ...more } })
    } }
}
const area = (s) => (s.east - s.west) * (Math.sin(s.north * Math.PI / 180) - Math.sin(s.south * Math.PI / 180))

test('a world splits into parts of the same size, without gaps or overlaps', async () => {
  const m = await app()
  for (let n = 1; n <= 60; n++) {
    const parts = m.divide(n)
    assert.equal(parts.length, n)
    for (const p of parts) assert(Math.abs(area(p) - 720 / n) < 1e-6, `${n}: ${area(p)}`)
    for (let i = 0; i < 200; i++) {
      const z = 2 * ((i + 0.5) / 200) - 1, a = i * 2.399963, r = Math.sqrt(1 - z * z)
      assert.equal(parts.filter((p) => m.inSector(p, [r * Math.cos(a), r * Math.sin(a), z])).length, 1, `${n} sectors, point ${i}`)
    }
    for (const p of parts) assert(m.inSector(p, m.middleOf(p, 100)), `${n}: middle outside`)
  }
})
test('a plan survives a file, and the file holds nothing else', async () => {
  const m = await app()
  m.stand('hurston', [1000, 0, 0])
  m.newPlan()
  m.change({ name: 'Moon survey', briefing: 'Line one\nLine two\u202e', startsAt: 1.9e12, formation: { shape: 'Wedge', spacingM: 400 } })
  m.addMember(); m.addMember()
  const [boss, scout] = m.plan().members
  m.changeMember(boss.id, { callsign: 'Alpha' }); m.changeMember(scout.id, { callsign: 'Bravo', role: 'Surveyor', task: 'Sweep' })
  m.divideWorld(m.getBody('hurston'), 6)
  m.shareOut()
  assert.equal(m.plan().members[1].sectors.length, 6, 'surveyors get them all')
  m.iAm(scout.id)
  m.addPoint('rally', { system: 'stanton', body: 'hurston', km: [0, 1000, 0] })
  m.setZone({ system: 'stanton', body: 'hurston', km: [1000, 0, 0] })
  Object.assign(m.plan(), { reporter: 'secret', player: { x: 1 } }); Object.assign(m.plan().members[0], { position: [1, 2, 3], me: true })
  const text = m.writeFile(m.plan())
  for (const word of ['secret', 'player', 'position', 'reporter', '"me"', 'fix', 'track']) assert(!text.includes(word), word)
  const other = await app()
  assert.equal(other.importPlan(text), null)
  const got = other.plan()
  assert.equal(got.briefing, 'Line one\nLine two')
  assert.deepEqual([got.members.length, got.sectors.length, got.points.length, got.zone.radiusKm, got.formation.spacingM], [2, 6, 1, 50, 400])
  assert.deepEqual(other.useOps.getState().me, {}, 'who the sender is stays with them')
  const again = await app(m.store)
  assert.equal(again.plan().name, 'Moon survey', 'there after a restart')
  assert.equal(again.meIn(again.useOps.getState(), again.plan()).callsign, 'Bravo')
  const brief = m.briefingText(m.plan())
  for (const word of ['Moon survey', 'UTC', 'Alpha, Commander', 'Bravo, Surveyor · Sweep · Hurston 1', 'Rally point 1 (Hurston)', 'Wedge']) assert(brief.includes(word), word)
})
test('damaged or strange files are refused', async () => {
  const m = await app()
  m.newPlan(); m.addPoint('hazard', { system: 'pyro', body: null, km: [1, 2, 3] }); m.divideWorld(m.getBody('hurston'), 2); m.addMember()
  const good = JSON.parse(m.writeFile(m.plan()))
  const bad = [
    (f) => { f.kind = 'survey' }, (f) => { f.format = 3 }, (f) => { delete f.plan }, (f) => { f.plan.id = '../x' }, (f) => { f.plan.points[0].kind = 'constructor' }, (f) => { f.plan.points[0].km = [1, null, 2] },
    (f) => { f.plan.points[0].body = '<b>' }, (f) => { f.plan.points.push(f.plan.points[0]) }, (f) => { f.plan.points = Array(201).fill(f.plan.points[0]) }, (f) => { f.plan.sectors[0].north = 100 },
    (f) => { f.plan.sectors[0].east = 1e9 }, (f) => { f.plan.members[0].role = 'toString' }, (f) => { f.plan.members = [null] }, (f) => { f.plan.zone = {} }, (f) => { f.plan.formation = 'x' }, (f) => { delete f.plan.zone }, (f) => { f.plan.startsAt = '1' },
  ]
  for (const spoil of bad) { const f = structuredClone(good); spoil(f); assert.equal(typeof m.readFile(JSON.stringify(f)), 'string', spoil.toString()) }
  for (const text of ['', '[]', 'null', '{', 'x'.repeat(1_000_001)]) assert.equal(typeof m.importPlan(text), 'string')
  assert.equal(m.importPlan(JSON.stringify(good)), null)
})
test('a changed file for the same plan asks first', async () => {
  const m = await app()
  m.newPlan(); m.addMember()
  m.iAm(m.plan().members[0].id)
  const file = JSON.parse(m.writeFile(m.plan()))
  assert.equal(m.importPlan(JSON.stringify(file)), null)
  assert.equal(m.useOps.getState().incoming, null, 'the same file changes nothing')
  file.plan.name = 'Newer'
  m.importPlan(JSON.stringify(file))
  assert.equal(m.plan().name, 'New operation')
  m.settle('both')
  assert.deepEqual(m.useOps.getState().plans.map((p) => p.name), ['Newer (new)', 'New operation'])
  m.importPlan(JSON.stringify(file)); m.settle('replace')
  assert.equal(m.plan().name, 'Newer')
  assert(m.meIn(m.useOps.getState(), m.plan()), 'still the same person')
})
test('points and sectors can be routed to, and a route never leads to a removed one', async () => {
  const m = await app(), nav = () => m.useNavStore.getState()
  m.newPlan()
  for (const km of [[1000, 0, 0], [0, 1000, 0], [0, 0, 1000]]) m.addPoint('destination', { system: 'stanton', body: 'hurston', km })
  m.routeAll()
  assert.deepEqual([nav().waypoints.length, nav().destination.name], [2, 'Destination 3'])
  m.removePoint(m.plan().points[2].id)
  assert.equal(nav().destination, null)
  m.divideWorld(m.getBody('hurston'), 4)
  m.routeTo(m.plan().sectors[0])
  assert.equal(nav().destination.name, 'Hurston 1')
  m.divideWorld(m.getBody('hurston'), 2)
  assert.equal(nav().destination, null)
  m.goTo({ ...m.plan().points[0], system: 'pyro' })
  assert.match(nav().hint, /star system/)
  m.useSystemStore.setState({ systemId: 'pyro' })
  assert.equal(m.getBody(`pin:op:${m.plan().points[0].id}`), undefined, 'not on another system’s map')
  m.useSystemStore.setState({ systemId: 'stanton' })
  m.markers.markSurface({ bodyId: 'hurston', localKm: [1000, 0, 0], at: Date.now(), accuracyM: 5 })
  const pin = { ...m.markers.useMarkers.getState().draft, name: 'Mine' }
  m.markers.savePin(pin)
  assert.equal(m.getBody(pin.id).name, 'Mine', 'own markers still work')
})
const place = (km, name = '', body = 'hurston') => ({ spot: { system: 'stanton', body, km }, name })
test('drawing a line makes a route, and new destinations where there were none', async () => {
  const m = await app(), names = (r) => r.stops.map((id) => m.plan().points.find((p) => p.id === id).name)
  m.newPlan()
  m.addPoint('rally', { system: 'stanton', body: 'hurston', km: [1000, 0, 0] }, 'Camp')
  m.connect(place([1000, 0, 0]), place([0, 1000, 0]))
  assert.deepEqual(m.plan().points.map((p) => [p.name, p.kind]), [['Camp', 'rally'], ['Destination 1', 'destination']])
  assert.deepEqual(names(m.plan().routes[0]), ['Camp', 'Destination 1'])
  m.connect(place([0, 1000, 0]), place([5e6, 1, 2], 'Everus Harbor', null))
  assert.deepEqual(m.plan().routes.map(names), [['Camp', 'Destination 1', 'Everus Harbor']], 'the same route goes on')
  m.connect(place([1000, 0, 0]), place([0, 1000, 0]))
  assert.equal(m.plan().routes.length, 2, 'from elsewhere it is a new one')
  assert.equal(m.plan().points.length, 3, 'no point twice')
  m.drawOn(null)
  m.connect(place([0, 1000, 0]), place([1000, 0, 0]))
  assert.deepEqual(m.plan().routes.map((r) => r.name), ['Route 1', 'Route 2', 'Route 3'])
  const before = JSON.stringify(m.plan())
  m.connect(place([1000, 0, 0]), place([1000, 0, 0]))
  m.connect(place([7, 7, 7]), place([7, 7, 7]))
  assert.equal(JSON.stringify(m.plan()), before, 'back to the start changes nothing')
  m.followRoute(m.plan().routes[0])
  assert.deepEqual([...m.useNavStore.getState().waypoints, m.useNavStore.getState().destination].map((w) => w.name), ['Camp', 'Destination 1', 'Everus Harbor'])
  m.dropLastStop(m.plan().routes[0].id)
  assert.deepEqual(names(m.plan().routes[0]), ['Camp', 'Destination 1'])
  m.dropLastStop(m.plan().routes[0].id)
  assert.equal(m.plan().routes.length, 2)
  m.removePoint(m.plan().points[1].id)
  assert.deepEqual(m.plan().routes, [], 'one stop is no route')
  m.useOps.setState({ live: m.plan() })
  m.connect(place([1, 2, 3]), place([3, 2, 1]))
  assert.equal(m.plan().points.length, 2, 'only the host draws')
})
test('several people share a route, and the file keeps it', async () => {
  const m = await app()
  m.newPlan(); m.addMember(); m.addMember(); m.addMember()
  const [a, b, c] = m.plan().members
  m.changeMember(a.id, { callsign: 'Alpha' }); m.changeMember(b.id, { callsign: 'Bravo' })
  assert.equal(JSON.parse(m.writeFile(m.plan())).format, 1, 'older apps can open a plan without routes')
  m.connect(place([1000, 0, 0]), place([0, 1000, 0])); m.connect(place([1000, 0, 0]), place([0, 0, 1000]))
  const [one, two] = m.plan().routes
  for (const who of [a, b, c, a]) m.assignRoute(one.id, who.id, true)
  m.assignRoute(two.id, a.id, true)
  m.assignRoute(one.id, c.id, false)
  assert.deepEqual(m.plan().routes.map((r) => r.members.toSorted()), [[a.id, b.id].toSorted(), [a.id]])
  assert.match(m.briefingText(m.plan()), /Route 1: Destination 1, Destination 2 · Alpha, Bravo/)
  const file = m.writeFile(m.plan()), other = await app()
  assert.equal(JSON.parse(file).format, 2)
  assert.equal(other.importPlan(file), null)
  assert.deepEqual(other.plan().routes, m.plan().routes)
  const again = await app(m.store)
  assert.deepEqual(again.plan().routes, m.plan().routes, 'there after a restart')
  m.removeMember(b.id)
  assert.deepEqual(m.plan().routes.map((r) => r.members), [[a.id], [a.id]])
  const old = JSON.parse(file); old.format = 1; delete old.plan.routes
  assert.deepEqual(m.readFile(JSON.stringify(old)).routes, [], 'a plan from before routes still opens')
  for (const spoil of [(r) => { r.stops = 'x' }, (r) => { r.stops = Array(41).fill(r.stops[0]) }, (r) => { r.id = 1 }, (r) => { r.members = null }, (r) => { r.name = 5 }]) {
    const f = JSON.parse(file); spoil(f.plan.routes[0]); assert.equal(typeof m.readFile(JSON.stringify(f)), 'string', spoil.toString())
  }
  const odd = JSON.parse(file); odd.plan.routes[0].stops.push('nowhere', odd.plan.routes[0].stops[1]); odd.plan.routes[0].members.push('nobody')
  assert.deepEqual(m.readFile(JSON.stringify(odd)).routes[0], other.plan().routes[0])
})
test('a full plan still fits in a file', async () => {
  const m = await app(), id = () => crypto.randomUUID(), text = 'x'.repeat(300), name = 'n'.repeat(60)
  const points = Array.from({ length: m.MOST.points }, () => ({ id: id(), kind: 'destination', name, note: text, system: 'stanton', body: 'hurston', km: [123.456789012345, -123.456789012345, 123.456789012345] }))
  const sectors = m.divide(m.MOST.sectors).map((d) => ({ id: id(), name, system: 'stanton', body: 'hurston', ...d }))
  const members = Array.from({ length: m.MOST.members }, () => ({ id: id(), callsign: name, role: 'Surveyor', task: text, sectors: sectors.map((s) => s.id) }))
  const routes = Array.from({ length: m.MOST.routes }, (_, r) => ({ id: id(), name, stops: points.slice(r, r + m.MOST.stops).map((p) => p.id), members: members.map((v) => v.id) }))
  const file = m.writeFile({ id: id(), name, briefing: 'b'.repeat(4000), startsAt: 1, members, points, sectors, routes, zone: null, formation: null, savedAt: 1 })
  assert(file.length < m.MAX_FILE, String(file.length))
  assert.equal(m.readFile(file).routes[39].members.length, 100)
})
test('a route goes the short way over the ground, and lands in space where the pointer is', async () => {
  const m = await app()
  for (const [a, b] of [[[1000, 0, 0], [0, 1000, 0]], [[0, 0, 5], [0, 0, -5]], [[3, 0, 0], [-3, 0, 0]], [[1, 2, 3], [1, 2, 3.001]]]) {
    const way = m.groundWay(a, b)
    assert(way.length >= 3 && way.every((p) => Math.abs(Math.hypot(...p) - 1) < 1e-9))
    for (const [p, q] of [[way[0], a], [way.at(-1), b]]) assert(p.every((v, i) => Math.abs(v - q[i] / Math.hypot(...q)) < 1e-6), JSON.stringify([a, b]))
  }
  const v = (...n) => new m.Vector3(...n), ray = (from, to) => new m.Ray(from, to.clone().sub(from).normalize())
  const near = (p, q) => assert(p && p.distanceTo(q) < 1e-6, JSON.stringify(p))
  near(m.pointInSpace(ray(v(0, 50, 50), v(10, 0, -5)), v(0, 0, 0), v(0, -1, -1).normalize(), true), v(10, 0, -5))
  near(m.pointInSpace(ray(v(0, 0, 50), v(10, 3, 0)), v(0, 0, 0), v(0, 0, -1), true), v(10, 3, 0))
  near(m.pointInSpace(ray(v(0, 50, 50), v(10, 25, 25)), v(0, 25, 25), v(0, -1, -1).normalize(), false), v(10, 25, 25))
})
test('alerts come once, from this computer only', async () => {
  const m = await app(), R = m.getBody('hurston').radiusKm
  m.newPlan(); m.addMember(); m.iAm(m.plan().members[0].id)
  m.divideWorld(m.getBody('hurston'), 2); m.assign(m.plan().sectors[0].id, m.plan().members[0].id)
  m.setZone({ system: 'stanton', body: 'hurston', km: [0, -R, 0] }, 100)
  m.addPoint('hazard', { system: 'stanton', body: 'hurston', km: m.atDegrees(0, -85, R) }, 'Bandits')
  m.addPoint('rally', { system: 'stanton', body: 'hurston', km: m.atDegrees(0, -91, R) }, 'Camp')
  const at = (lon) => { m.stand('hurston', m.atDegrees(0, lon, R)); return m.note() }
  assert.match(at(-90) ?? '', /your sector/)
  assert.equal(at(-90.01), undefined)
  assert.match(at(-91), /Rally point: Camp/)
  assert.equal(at(-91), undefined, 'not twice')
  assert.match(at(-85), /Hazard nearby: Bandits/)
  assert.match(at(-60), /You left the area/)
  assert.equal(at(-59), undefined)
  assert.match(at(-90), /You are in the area/)
  m.stand('hurston', m.atDegrees(0, -85, R), { source: 'telemetry', label: 'QUANTUM' })
  assert.equal(m.note(), undefined, 'not from a poor position')
  assert.deepEqual(calls, [], 'nothing went to a service')
})
test('lines lie on the globe', async () => {
  const m = await app()
  for (const points of [m.sectorEdges(m.divide(12)), m.zoneEdge({ km: [0, 0, 1000], radiusKm: 100 }, 1000), m.zoneEdge({ km: [1000, 0, 0], radiusKm: 1e7 }, 1000)]) {
    assert(points.length && points.length % 6 === 0)
    for (let i = 0; i < points.length; i += 3) assert(Math.abs(Math.hypot(points[i], points[i + 1], points[i + 2]) - 1) < 1e-6)
  }
})
