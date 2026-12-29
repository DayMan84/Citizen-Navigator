// The discovery journal: what it records from telemetry and /showlocation, the fog's grid, expeditions and the backup file.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const { outputFiles } = await build({
  stdin: { contents: ['data/stanton', 'nav/journal', 'nav/ground', 'nav/expedition', 'nav/frames', 'nav/sun'].map((n) => `export * as ${n.split('/')[1]} from './src/${n}'`).join('\n'), resolveDir: root },
  packages: 'external', bundle: true, platform: 'node', format: 'cjs', write: false,
})
const mod = { exports: {} }
new Function('module', 'require', outputFiles[0].text)(mod, createRequire(import.meta.url))
const { stanton, journal: jr, ground, expedition: ex, frames, sun } = mod.exports
globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(root + 'public/data/systems/stanton.json', 'utf8')) })
await stanton.loadSystemDump('stanton')

const START = Date.UTC(2026, 11, 29)
const daymar = stanton.getBody('daymar'), hurston = stanton.getBody('hurston')
const names = (...list) => [{ id: '', name: 'Stanton System' }, ...list.map((name) => ({ id: '', name }))]
const frame = (t, flight, more = {}) => ({
  at: START + t, gameAt: t, sequence: t, actor: true, died: false, reset: false, ship: 'Test Ship', vehicle: 1, locations: names('Daymar'),
  flight: flight && { speed: 0, radar: 500, climb: 0, altitude: 800, heading: 90, landed: false, ...flight }, ...more,
})
const fresh = () => { const j = jr.newJournal(START); return { j, r: new jr.Recorder(j) } }
/** Frames every 200 ms from `from` to `to`, in milliseconds. */
const run = (r, from, to, flight, more) => { for (let t = from; t < to; t += 200) r.frame('stanton', frame(t, typeof flight === 'function' ? flight(t) : flight, more)) }
const at = (km, t, body = daymar) => ({ global: frames.localKmToGlobal(km, body, START + t), at: START + t })
const near = (a, b, by) => assert(Math.abs(a - b) <= by, `${a} is not ${b}`)

test('a world counts after six seconds, and not while a jump passes it', () => {
  const { j, r } = fresh()
  run(r, 0, 5000, { speed: 100 })
  assert.deepEqual(Object.keys(j.worlds), [])
  run(r, 5000, 8000, { speed: 100 })
  assert.deepEqual(Object.keys(j.worlds), ['stanton/daymar'])
  run(r, 8000, 28000, { speed: 100 }, { locations: names('Hurston'), qt: { state: 4, remaining: 5e9 } })
  assert.equal(j.worlds['stanton/hurston'], undefined)
})
test('coming back after a while is another visit', () => {
  const { j, r } = fresh()
  run(r, 0, 10_000, { speed: 100 })
  run(r, 900_000, 910_000, { speed: 100 })
  assert.equal(j.worlds['stanton/daymar'].visits, 2)
  assert.equal(j.worlds['stanton/daymar'].firstAt, START + 6000)
})
test('distance and flight time add up, and a hole in the telemetry adds nothing', () => {
  const { j, r } = fresh()
  run(r, 0, 100_000, { speed: 100 })
  near(j.totals.flownM, 10_000, 50)
  run(r, 130_000, 140_000, { speed: 100 })
  near(j.totals.flownM, 11_000, 80)
  near(j.totals.flightMs, 110_000, 600)
  run(r, 140_000, 150_000, { speed: 10 }, { vehicle: 2 })
  near(j.totals.drivenM, 100, 5)
  near(j.totals.flownM, 11_000, 80)
})
test('quantum travel is counted apart, from the distance left', () => {
  const { j, r } = fresh()
  run(r, 0, 2000, { speed: 100 })
  for (let t = 2000; t < 62_000; t += 200) r.frame('stanton', frame(t, { speed: 2e8 }, { qt: { state: 4, remaining: 3e10 - (t - 2000) * 5e5 } }))
  run(r, 62_000, 64_000, { speed: 100 })
  near(j.totals.quantumM, 3e10, 2e8)
  assert.equal(j.totals.jumps, 1)
  assert(j.totals.flownM < 1000)
  near(j.totals.farthest.quantumM, 3e10, 2e8)
})
test('landings count when seen, and records of flights are kept', () => {
  const { j, r } = fresh()
  run(r, 0, 3000, { landed: true, radar: 0 })
  assert.equal(j.totals.landings, 0, 'being parked at the start is no landing')
  run(r, 3000, 123_000, { speed: 100 })
  run(r, 123_000, 126_000, { landed: true })
  assert.equal(j.totals.landings, 1)
  assert.equal(j.worlds['stanton/daymar'].landings, 1)
  near(j.totals.longest.ms, 120_000, 500)
  assert.equal(j.totals.longest.to, 'Daymar')
  run(r, 126_000, 196_000, { speed: 1000 })
  run(r, 196_000, 199_000, { landed: true })
  near(j.totals.farthest.flownM, 70_000, 500)
  near(j.totals.longest.ms, 120_000, 500)
})
test('ground heights need three readings that agree, and no station in orbit', () => {
  const { j, r } = fresh()
  run(r, 0, 8000, { altitude: 800, radar: 500 })
  r.frame('stanton', frame(8000, { altitude: 9000, radar: 100 }))
  run(r, 8200, 10_000, { altitude: 100, radar: 400 })
  run(r, 10_000, 12_000, { altitude: 90_000, radar: 300 })
  const w = j.worlds['stanton/daymar']
  assert.equal(w.high.m, 300)
  assert.equal(w.low.m, -300)
})
test('mapped places, and ones the map does not have', () => {
  const { j, r } = fresh()
  const site = stanton.getBodyPois('daymar').find((p) => p.kind === 'poi' && p.localKm && /^[\w ]{4,}$/.test(p.name) && stanton.getBodyPois('daymar').filter((o) => o.name === p.name).length === 1)
  run(r, 0, 8000, undefined, { locations: names('Daymar', site.name) })
  run(r, 8000, 16_000, undefined, { locations: names('Daymar', 'Forgotten Hollow') })
  run(r, 16_000, 24_000, undefined, { locations: names('Daymar', '<= PLACEHOLDER =>') })
  run(r, 24_000, 32_000, undefined, { locations: names('Hurston', 'Lorville', 'Some Room In Lorville') })
  // Names that several worlds use: the one here is meant, and if that is not clear either, it is still no discovery.
  const all = stanton.getAllPlaces().filter((p) => p.kind === 'poi' && p.containerId), of = (p) => all.filter((o) => o.name === p.name)
  const twin = all.find((p) => p.containerId === 'hurston' && of(p).length > 1 && of(p).filter((o) => o.containerId === 'hurston').length === 1)
  const crowd = all.find((p) => of(p).filter((o) => o.containerId === p.containerId).length > 1)
  if (twin) { run(r, 32_000, 40_000, undefined, { locations: names('Hurston', twin.name) }); assert(j.places['stanton/' + twin.id]) }
  if (crowd) run(r, 40_000, 48_000, undefined, { locations: names(crowd.containerName, crowd.name) })
  assert(twin || crowd)
  const list = Object.values(j.places)
  assert(list.some((p) => p.name === site.name && (p.id === site.id)))
  assert(list.some((p) => p.name === 'Lorville'))
  assert.deepEqual(list.filter((p) => !p.id).map((p) => [p.key, p.name, p.world]), [['stanton/?forgottenhollow', 'Forgotten Hollow', 'Daymar']])
})
test('only /showlocation gives an unmapped place a position', () => {
  const { j, r } = fresh()
  const km = [0, 0, daymar.radiusKm]
  run(r, 0, 8000, undefined, { locations: names('Daymar', 'Forgotten Hollow') })
  const place = j.places['stanton/?forgottenhollow']
  r.position('stanton', { ...at(km, 7900), by: 'estimate', drift: 5 })
  assert.equal(place.fix, undefined)
  r.position('stanton', { ...at(km, 7900), by: 'fix' })
  assert.equal(place.fix.spot.body, 'daymar')
  near(place.fix.spot.km[2], daymar.radiusKm, 0.001)
})
test('without telemetry, /showlocation finds the world, places close by and ground', () => {
  const { j, r } = fresh()
  const site = stanton.getBodyPois('daymar').find((p) => p.kind === 'poi' && p.localKm && Math.abs(Math.hypot(...p.localKm) / daymar.radiusKm - 1) < 0.01)
  r.position('stanton', { ...at(site.localKm, 0), by: 'fix' })
  assert(j.places['stanton/' + site.id])
  assert(j.worlds['stanton/daymar'].km2 > 10)
  assert.equal(j.totals.flownM, 0)
})
test('explored ground: only low down, only with a good position', () => {
  const { j, r } = fresh()
  r.position('stanton', { ...at([daymar.radiusKm + 1, 0, 0], 0), by: 'fix' })
  const first = j.worlds['stanton/daymar'].km2
  r.position('stanton', { ...at([0, daymar.radiusKm + 1, 0], 1000), by: 'estimate', drift: 9000 })
  r.position('stanton', { ...at([0, daymar.radiusKm + 8.5, 0], 2000), by: 'estimate', drift: 10 }, 60_000)
  assert.equal(j.worlds['stanton/daymar'].km2, first)
  r.position('stanton', { ...at([0, daymar.radiusKm + 1, 0], 3000), by: 'estimate', drift: 10 })
  assert(j.worlds['stanton/daymar'].km2 > first)
})
test('the grid has the right size and shape everywhere, also at the poles', () => {
  const R = 300
  for (const p of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0.3, -0.5, 0.81], [0.01, 0, 1], [0, 0, -1]]) {
    const cells = ground.newCells(), l = Math.hypot(...p), reach = 60 / R
    const gained = ground.markCells(cells, p.map((v) => (v / l) * R), reach)
    near(gained, (1 - Math.cos(reach)) / 2, 0.0008)
    near(ground.shareOf(cells), gained, 1e-9)
    assert.equal(ground.markCells(cells, p.map((v) => (v / l) * R), reach), 0)
  }
  const all = ground.newCells().fill(255)
  near(ground.shareOf(all), 1, 1e-9)
})
test('the fog lies where the globe puts the ground', async () => {
  // three.js: a point at u, v of a picture is at (-cos(2πu) sinθ, cosθ, sin(2πu) sinθ), and the globe puts body x, y, z at x, z, -y.
  for (const km of [[0.6, 0.3, 0.74], [-0.2, 0.9, -0.38], [-0.7, -0.7, 0.1]]) {
    const i = ground.cellAt(km), u = ((i % 512) + 0.5) / 512, v = (Math.floor(i / 512) + 0.5) / 256
    const flat = Math.sin((1 - v) * Math.PI), l = Math.hypot(...km)
    const globe = [-Math.cos(2 * Math.PI * u) * flat, Math.cos((1 - v) * Math.PI), Math.sin(2 * Math.PI * u) * flat]
    near(globe[0], km[0] / l, 0.02); near(globe[1], km[2] / l, 0.02); near(globe[2], -km[1] / l, 0.02)
  }
  const mine = ground.newCells(), shared = ground.newCells()
  ground.markCells(mine, [1, 0, 0], 0.001); ground.markCells(shared, [0, 1, 0], 0.001)
  const px = ground.fogPixels(mine, shared), a = (km) => px.slice(ground.cellAt(km) * 4, ground.cellAt(km) * 4 + 4)
  assert.equal(a([1, 0, 0])[3], 0)
  // Nothing of the ground shows through, and ground of a shared map looks different.
  assert.equal(a([0, 1, 0])[3], 255); assert.equal(a([0, 0, 1])[3], 255)
  assert(a([0, 1, 0])[1] > a([0, 0, 1])[1] + 30)
})
test('the fog hides places until the player has been there or picked them', () => {
  const { j, r } = fresh()
  const lorville = stanton.getBody('hurston__lorville'), other = stanton.getBodyPois('hurston').find((p) => p.kind === 'poi')
  const open = (p, system = 'stanton', own = []) => jr.inTheOpen(p, false, { journal: j, system, own: new Set(own) })
  assert(open(hurston) && open(daymar) && !open(lorville) && !open(other))
  run(r, 0, 8000, undefined, { locations: names('Hurston', 'Lorville') })
  assert(open(lorville) && !open(other) && !open(lorville, 'pyro'))
  assert(open(other, 'stanton', [other.id]))
})
test('in space, the fog leaves what the map of the game shows', () => {
  const { j } = fresh()
  const open = (p) => jr.inTheOpen(p, true, { journal: j, system: 'stanton', own: new Set() })
  const named = (name) => stanton.getAllPlaces().find((p) => p.name === name)
  for (const name of ['Everus Harbor', 'Port Tressler', 'ARC-L1', 'Pyro Jump Point', 'Pyro Gateway', 'Comm Array ST1-92']) assert(open(named(name)), name)
  for (const name of ['Orbital ShipGraveyard 1-1', 'Mining Base #SAG-2UN', 'Vivere OLP', 'XenoThreat Procyon Cloud (Old)']) assert(!open(named(name)), name)
})
test('without automatic discovery a visit is recorded, but the player puts the place on the map', () => {
  const { j, r } = fresh()
  const key = 'stanton/hurston__lorville', at = { locations: names('Hurston', 'Lorville') }
  r.auto = false
  run(r, 0, 8000, undefined, at)
  assert(j.places[key] && !jr.discovered(key, j) && r.changed.has('marks'))
  j.marks = { ...j.marks, [key]: true }
  run(r, 8000, 30_000, undefined, at)
  assert(jr.discovered(key, j))
  // What was discovered before stays so, and a visit with it switched on discovers what was not.
  const two = fresh()
  run(two.r, 0, 8000, undefined, at)
  two.r.auto = false
  run(two.r, 8000, 30_000, undefined, at)
  assert(jr.discovered(key, two.j))
  two.j.marks = { [key]: false }
  two.r.auto = true
  run(two.r, 30_000, 50_000, undefined, at)
  assert(jr.discovered(key, two.j))
  assert.deepEqual(jr.parseJournal(jr.journalFile(j, [])).journal.marks, j.marks)
  const old = JSON.parse(jr.journalFile(j, []))
  delete old.marks
  assert.deepEqual(jr.parseJournal(JSON.stringify(old)).journal.marks, {})
  assert.throws(() => jr.parseJournal(JSON.stringify({ ...old, marks: { [key]: 'yes' } })), /damaged/)
})
test('strokes of a shared map cover their path, and rubbed out ones nothing', () => {
  const s = { id: 'a', at: 0, radiusKm: 20, path: [0, 0, 0, 40], kind: 'height', op: 'raise', metres: 10 }
  const cells = ground.strokeCells([s], 300)
  // Shown latitude 0 and longitude 20.
  const a = (20 * Math.PI) / 180
  assert(ground.hasCell(cells, ground.cellAt([-Math.sin(a), Math.cos(a), 0])))
  near(ground.areaKm2(ground.shareOf(cells), 300), 40 * ((40 * Math.PI) / 180) * 300 + Math.PI * 400, 900)
  assert.equal(ground.shareOf(ground.strokeCells([{ ...s, kind: 'biome', biome: null }], 300)), 0)
})
test('a sunrise and a sunset count once each in a day on the ground', () => {
  const { j, r } = fresh()
  const km = [daymar.radiusKm, 0, 0], day = daymar.rotationSpeedHours * 3600_000
  let up = 0, before
  for (let t = 0; t <= day; t += 10_000) {
    const now = sun.sunAt(km, daymar, START + t).up
    if (before != null && before !== now) up++
    before = now
    r.position('stanton', { ...at(km, t), by: 'fix' })
  }
  assert.equal(up, 2)
  assert.deepEqual([j.totals.sunrises, j.totals.sunsets], [1, 1])
})
test('landing on the other side of a world is no sunrise', () => {
  const { j, r } = fresh()
  for (let t = 0; t < 600_000; t += 10_000) r.position('stanton', { ...at([Math.floor(t / 60_000) % 2 ? daymar.radiusKm : -daymar.radiusKm, 0, 0], t), by: 'fix' })
  assert.deepEqual([j.totals.sunrises, j.totals.sunsets], [0, 0])
})
test('a gas giant has no ground, and a start picked on the map is not a visit', () => {
  const { j, r } = fresh()
  const crusader = stanton.getBody('crusader')
  r.position('stanton', { ...at([crusader.radiusKm, 0, 0], 0, crusader), by: 'fix' })
  assert.equal(j.worlds['stanton/crusader'].cells, undefined)
  assert.equal(j.worlds['stanton/hurston'], undefined)
  assert(hurston)
})

const goals = (...list) => list.map((o, i) => ({ id: String(i), ...o }))
test('an expedition counts from its start, ticks off objectives and ends by itself', () => {
  const { j, r } = fresh()
  run(r, 0, 100_000, { speed: 100 })
  const from = ex.snapshot(j)
  let e = { id: 'e', name: 'Test', createdAt: START, startedAt: START + 100_000, from, objectives: goals({ type: 'distance', amount: 5 }, { type: 'land', key: 'stanton/daymar', name: 'Daymar' }, { type: 'custom', text: 'Take a picture' }) }
  assert.equal(ex.advanceExpedition(e, j, START + 100_000), e)
  run(r, 100_000, 160_000, { speed: 100 })
  e = ex.advanceExpedition(e, j, START + 160_000)
  assert.deepEqual(e.objectives.map((o) => !!o.doneAt), [true, false, false])
  run(r, 160_000, 163_000, { landed: true })
  e = ex.advanceExpedition(e, j, START + 163_000)
  assert.deepEqual(e.objectives.map((o) => !!o.doneAt), [true, true, false])
  assert.equal(e.endedAt, undefined)
  e = ex.advanceExpedition({ ...e, objectives: e.objectives.map((o) => ({ ...o, doneAt: o.doneAt ?? START + 164_000 })) }, j, START + 164_000)
  assert.equal(e.endedAt, START + 164_000)
  near(ex.gained(e, ex.snapshot(j)).metres, 6000, 60)
  run(r, 164_000, 200_000, { speed: 100 })
  near(ex.gained(e, ex.snapshot(j)).metres, 6000, 60)
  const all = ex.record([e], ex.snapshot(j))
  assert.deepEqual([all.finished, all.done, all.objectives, all.quickestMs], [1, 3, 3, 64_000])
  assert(ex.isExpedition(JSON.parse(JSON.stringify(e))))
})
test('ground and visits before the start do not count', () => {
  const { j, r } = fresh()
  r.position('stanton', { ...at([daymar.radiusKm, 0, 0], 0), by: 'fix' })
  const e = { id: 'e', name: 'T', createdAt: START, startedAt: START + 1000, from: ex.snapshot(j), objectives: goals({ type: 'ground', key: 'stanton/daymar', name: 'Daymar', amount: 10 }, { type: 'world', key: 'stanton/daymar', name: 'Daymar' }) }
  assert.deepEqual(e.objectives.map((o) => ex.progress(o, e, j).have), [0, 0])
  r.position('stanton', { ...at([0, daymar.radiusKm, 0], 2000), by: 'fix' })
  assert(e.objectives.every((o) => { const p = ex.progress(o, e, j); return p.have >= p.want }))
})
test('a backup comes back the same, and damaged ones are refused', () => {
  const { j, r } = fresh()
  run(r, 0, 100_000, { speed: 100 })
  r.position('stanton', { ...at([daymar.radiusKm, 0, 0], 99_000), by: 'fix' })
  const file = jr.journalFile(j, [])
  assert.deepEqual(jr.parseJournal(file).journal, JSON.parse(JSON.stringify(j), (k, v) => (k === 'cells' ? j.worlds['stanton/daymar'].cells : v)))
  assert.throws(() => jr.parseJournal('{'), /not a journal/)
  const spoil = (step) => { const v = JSON.parse(file); step(v); return JSON.stringify(v) }
  assert.throws(() => jr.parseJournal(spoil((v) => { v.version = 2 })), /newer/)
  for (const step of [(v) => { v.totals.flownM = 'far' }, (v) => { v.worlds[0].cells = 'AAAA' }, (v) => { v.worlds[0].key = 'stanton/other' }, (v) => { v.worlds[0].high = { m: null, at: 1 } }]) assert.throws(() => jr.parseJournal(spoil(step)), /damaged/)
})
test('changed entries are named, so that only those are saved', () => {
  const { r } = fresh()
  run(r, 0, 8000, { speed: 100 })
  assert.deepEqual([...r.changed].sort(), ['totals', 'w:stanton/daymar'])
})
