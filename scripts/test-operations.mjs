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
    export { useDanger } from './src/store/dangerStore'; export * as markers from './src/store/markerStore'; export * from './src/data/stanton'; export { localKmToGlobal } from './src/nav/frames'; export { sectorEdges, zoneEdge } from './src/map/operation'`, resolveDir: root, loader: 'ts' },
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
    (f) => { f.kind = 'survey' }, (f) => { f.format = 2 }, (f) => { delete f.plan }, (f) => { f.plan.id = '../x' }, (f) => { f.plan.points[0].kind = 'constructor' }, (f) => { f.plan.points[0].km = [1, null, 2] },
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
