import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const { outputFiles } = await build({
  stdin: { contents: ['data/stanton', 'nav/flight', 'nav/flightLab', 'nav/telemetry', 'nav/frames', 'store/flightLog'].map((n) => `export * from './src/${n}'`).join('\n'), resolveDir: root },
  packages: 'external', bundle: true, platform: 'node', format: 'cjs', write: false,
})
const mod = { exports: {} }
new Function('module', 'require', outputFiles[0].text)(mod, createRequire(import.meta.url))
const m = mod.exports
global.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(root + 'public/data/systems/stanton.json', 'utf8')) })
await m.loadSystemDump('stanton')

const START = Date.UTC(2026, 11, 29)
const world = m.getBody('daymar') ?? m.getBodies().find((b) => b.kind === 'moon' && b.rotationSpeedHours)
const metres = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
const frame = (at, flight, more = {}) => ({
  at, gameAt: at - START, sequence: at - START, actor: true, died: false, reset: false, ship: 'Test Ship', hull: 1, locations: [{ id: '', name: world.name }],
  flight: flight && { speed: 0, hydrogen: 0.5, quantum: 0.5, radar: 3000, climb: 0, density: 0, heading: 90, landed: false, coupled: true, altitude: 3000, ...flight }, ...more,
})
/** Flies level for a while, with fixes at these seconds, while the wind pushes it `slip` metres north every second. */
function fly({ seconds = 60, fixes = [0, 30, 60], slip = 3, speed = 100 } = {}) {
  const samples = []
  let at = [world.radiusKm + 3, 0, 0], fix
  for (let i = 0; i <= seconds * 10; i++) {
    const now = START + i * 100
    if (i) { at = m.advance(at, { heading: 90, speed, climb: 0, landed: false }, 0.1); at = [at[0], at[1], at[2] + slip / 10000] }
    if (fixes.includes(i / 10)) { const [x, y, z] = m.localKmToGlobal(at, world, now); fix = { x, y, z, source: 'clipboard', at: now } }
    samples.push({ frame: frame(now, { speed }), fix, truth: at })
  }
  return samples
}

test('measured positions and estimates are kept apart, and a fix is kept once', () => {
  const f = m.labFlight(fly(), 'stanton')
  assert.deepEqual(f.fixes.map((x) => [x.t, x.source]), [[0, 'showlocation'], [30000, 'showlocation'], [60000, 'showlocation']])
  assert(f.samples.length > 50 && f.samples.length < 80, `${f.samples.length} samples of a steady minute`)
  assert(f.samples.filter((s) => s.est).every((s) => ['TRACKING', 'ESTIMATED'].includes(s.est.confidence) && s.est.drift > 0))
  assert(f.samples.some((s) => !s.est), 'right after a fix there is no estimate')
  assert(f.fixes.every((x) => x.spot.frame === 'ground' && x.spot.body === world.id))
})
test('what may leave the PC holds no telemetry', () => {
  const kept = m.measuredOnly(m.labFlight(fly(), 'stanton'))
  assert.deepEqual(Object.keys(kept).sort(), ['fixes', 'startedAt', 'system'])
  assert(!/speed|altitude|Test Ship|est/.test(JSON.stringify(kept)))
})
test('the route bends to the next fix, and stays marked as an estimate', () => {
  const data = fly()
  const f = m.labFlight(data, 'stanton')
  const route = m.routeOf(f)
  const off = (t) => { const p = m.routeAt(f, route, t); return metres(p.global, m.localKmToGlobal(data[t / 100].truth, world, START + t)) }
  const raw = f.samples.filter((s) => s.est && s.t < 30000).at(-1)
  assert(1000 * metres(raw.est.spot.km, data[Math.round(raw.t / 100)].truth) > 60, 'the plain estimate slips')
  for (let t = 2000; t < 60000; t += 1700) assert(off(t) < 12, `${t}: ${off(t)} m`)
  assert.equal(m.routeAt(f, route, 30000).by, 'fix')
  assert.equal(m.routeAt(f, route, 30100).by, 'estimate')
  assert.equal(route.filter((p) => p.by === 'fix').length, 3)
  assert(f.samples.find((s) => s.t === raw.t).est.spot === raw.est.spot, 'the flight itself is not changed')
})
test('a teleport is not smoothed over', () => {
  const data = fly()
  const moved = data.map((d) => (d.fix.at === START + 60000 ? { ...d, fix: { ...d.fix, z: d.fix.z + 90000 } } : d))
  const f = m.labFlight(moved, 'stanton')
  const p = m.routeOf(f).filter((x) => x.by === 'estimate').at(-1)
  assert(1000 * metres(p.spot.km, data[Math.round(p.t / 100)].truth) < 200)
})
test('a hole in the telemetry stays a hole', () => {
  const f = m.labFlight(fly().filter((d) => { const t = d.frame.at - START; return t < 10000 || t > 20000 }), 'stanton')
  assert(f.events.some((e) => e.type === 'gap' && e.ms > 9000))
  assert.equal(m.routeAt(f, m.routeOf(f), 15000), null)
})
test('landing, ship, place and jump become events, and parked time costs little', () => {
  const w = new m.FlightWriter('stanton', START)
  const lost = { confidence: 'LOST' }
  let t = START
  const go = (ms, flight, more) => { for (const end = t + ms; t < end; t += 100) w.add(frame(t, flight, more), lost, null) }
  go(2000, { speed: 20, radar: 50 })
  go(600_000, { speed: 0, radar: 2, landed: true })
  go(2000, { speed: 20, radar: 50 })
  go(3000, { speed: 0 }, { qt: { state: 4, target: { id: 'x', name: 'Hurston' } } })
  go(2000, undefined)
  const kinds = w.flight.events.map((e) => e.type)
  // The second one is leaving the ship.
  assert.deepEqual(kinds, ['ship', 'place', 'landing', 'takeoff', 'jump-start', 'ship', 'jump-end'])
  assert(w.flight.samples.length < 100, String(w.flight.samples.length))
  assert.equal(m.summarize(w.flight).landings, 1)
  assert.deepEqual(m.summarize(w.flight).ships, ['Test Ship'])
})
test('spots near worlds turn with them, and those in space do not', () => {
  const low = m.localKmToGlobal([world.radiusKm, 0, 0], world, START)
  const spot = m.spotOf(low, START)
  assert.equal(spot.frame, 'ground')
  assert(metres(m.spotGlobal(spot, START), low) < 0.05)
  assert(metres(m.spotGlobal(spot, START + 600_000), low) > 1000)
  const high = world.position.map((v, i) => v + (i ? 0 : world.radiusKm * 1500))
  assert.equal(m.spotOf(high, START).frame, 'space')
  assert(metres(m.spotGlobal(m.spotOf(high, START), START + 1e6), high) < 0.05)
})
test('a very long flight drops its start', () => {
  const w = new m.FlightWriter('stanton', START)
  for (let i = 0; i < 41_000; i++) w.add(frame(START + i * 1000, { speed: 100 }), { confidence: 'LOST' }, null)
  assert(w.flight.trimmed && w.flight.samples.length < 40_000)
  assert(w.flight.events.every((e) => e.t >= w.flight.samples[0].t))
})
test('damaged and newer files are refused', () => {
  const f = m.labFlight(fly(), 'stanton')
  const copy = () => JSON.parse(JSON.stringify(f))
  assert.deepEqual(m.parseFlight(copy()), copy())
  assert.throws(() => m.parseFlight({ version: 1, system: 'stanton', samples: [] }), /not a saved flight/)
  assert.throws(() => m.parseFlight({ ...copy(), version: 2 }), /newer/)
  for (const spoil of [(c) => { c.fixes[1].spot.km[0] = null }, (c) => { c.samples[3].speed = 'fast' }, (c) => { c.samples.reverse() }, (c) => { c.system = 'terra' }]) {
    const c = copy(); spoil(c)
    assert.throws(() => m.parseFlight(c), /damaged/)
  }
})
test('live frames start a new flight after a reset or a long silence', () => {
  const ended = []
  m.onFlightEnd.add((f) => ended.push(f))
  const log = (t, more) => m.logFrame('stanton', frame(START + t, { speed: 50 }, more), { confidence: 'LOST' }, null)
  for (let t = 0; t < 5000; t += 100) log(t)
  const first = m.currentFlight().id
  log(5000, { reset: true })
  assert.equal(ended.length, 1)
  assert.equal(ended[0].id, first)
  assert.equal(m.currentFlight().after, undefined)
  for (let t = 5100; t < 9000; t += 100) log(t)
  const second = m.currentFlight().id
  assert.notEqual(second, first)
  m.logFrame('pyro', frame(START + 9000, { speed: 50 }), { confidence: 'LOST' }, null)
  assert.equal(m.currentFlight().after, second)
  m.logFrame('pyro', frame(START + 9e6, { speed: 50 }), { confidence: 'LOST' }, null)
  assert.equal(m.currentFlight().after, undefined)
})
