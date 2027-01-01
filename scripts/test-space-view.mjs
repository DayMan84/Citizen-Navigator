import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: ['nav/spaceNav', 'nav/frames', 'nav/liveNav', 'nav/telemetry', 'nav/station', 'nav/dropOut', 'nav/landmarks', 'nav/qtRoute', 'data/gameCodes', 'data/stanton'].map((n) => `export * from './src/${n}'`).join('\n'), resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', alias: { '@': path.join(root, 'src') },
})
globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(path.join(root, 'public/data/systems/stanton.json'), 'utf8')) })
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports
await m.loadSystemDump('stanton')

const T = Date.UTC(2026, 0, 1)
const world = m.getBodies().find((b) => b.name === 'Hurston')
const R = world.radiusKm
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k)
const size = (v) => Math.hypot(...v)
const unit = (v) => v.map((n) => n / size(v))
const angle = (a, b) => (Math.acos(Math.min(1, a.reduce((s, v, i) => s + v * b[i], 0) / size(a) / size(b))) * 180) / Math.PI
const ship = (flight = {}, at = T) => ({ at, gameAt: at, sequence: at, actor: true, vehicle: 1, ship: 'x', locations: [], flight: { speed: 200, climb: 0, heading: 0, density: 0, coupled: true, landed: false, ...flight } })

test('the marker sits where the pilot sees the waypoint: right, left, above, below and behind', () => {
  const here = m.localKmToGlobal([R + 200, 0, 0], world, T)
  // East over the equator with wings level: north is left, south is right, the sky is up.
  const course = m.compassCourse(here, world, { heading: 90, speed: 200, climb: 0 }, T)
  const seen = (km) => m.skyPoint(unit(add(m.localKmToGlobal([R + 200 + km[0], km[1], km[2]], world, T), here, -1)), course)
  assert(size(Object.values(seen([0, 50, 0])).slice(0, 2)) < 1e-3)
  assert(seen([0, 50, 10]).x < -0.05 && seen([0, 50, -10]).x > 0.05)
  assert(seen([10, 50, 0]).y < -0.05 && seen([-10, 50, 0]).y > 0.05)
  assert(seen([0, -50, 1]).behind && !seen([0, 50, 1]).behind)
  // Climbing puts a waypoint level with the ship below the middle.
  const climbing = m.compassCourse(here, world, { heading: 90, speed: 200, climb: 100 }, T)
  const p = m.skyPoint(unit(add(m.localKmToGlobal([R + 200, 50, 0], world, T), here, -1)), climbing)
  assert(p.y > 0.2 && Math.abs(p.x) < 1e-3)
})
test('a course matches how the tracker moves the ship, on any heading and climb', () => {
  const local = [310, -420, 850].map((v) => (v * (R + 150)) / Math.hypot(310, 420, 850))
  const here = m.localKmToGlobal(local, world, T)
  for (const heading of [0, 70, 200, 315]) for (const climb of [-190, -60, 0, 120]) {
    const flight = { heading, speed: 200, climb, landed: false }
    const moved = m.localKmToGlobal(m.advance(local, flight, 1), world, T)
    const c = m.compassCourse(here, world, flight, T)
    assert(angle(add(moved, here, -1), c.forward) < 0.1, `${heading} ${climb}`)
    for (const [a, b] of [[c.right, c.up], [c.up, c.forward], [c.right, c.forward]]) assert(Math.abs(angle(a, b) - 90) < 1e-4)
  }
  assert.equal(m.compassCourse(here, world, { heading: 0, speed: 1, climb: 0 }, T), null)
})

/** A pilot who only sees the marker: turns towards it, and never knows any coordinates. */
function fly(local, goalAt, minutes) {
  let heading = 200, pitch = 0, t = T, closest = Infinity
  const speed = 900
  for (; t < T + minutes * 60_000; t += 500) {
    const here = m.localKmToGlobal(local, world, t)
    const gap = add(goalAt(t), here, -1)
    closest = Math.min(closest, size(gap))
    if (closest < 1500) break
    const p = m.skyPoint(unit(gap), m.compassCourse(here, world, { heading, speed, climb: speed * Math.sin(pitch) }, t))
    const turn = (v) => Math.sign(v) * Math.min(3, 40 * Math.abs(v) ** 1.5)
    heading += turn(p.x)
    pitch = Math.max(-1.4, Math.min(1.4, pitch - turn(p.y) * Math.PI / 180))
    local = m.advance(local, { heading, speed, climb: speed * Math.sin(pitch), landed: false }, 0.5)
  }
  return closest
}
test('keeping the marker in the middle leads to a place on the ground, as the world turns', () => {
  const spots = m.getPois().filter((p) => p.containerId === world.id && p.localKm && m.isSurfaceOffset(p.localKm, world)).slice(0, 12)
  assert(spots.length > 5)
  for (const spot of spots) {
    const u = unit(spot.localKm), side = unit([-u[1], u[0], 0.3])
    const start = add(u.map((v) => v * (R + 180)), side, 160)
    const closest = fly(start, (t) => m.currentGlobalPosition(spot, t), 12)
    assert(closest < 1500, `${spot.name} missed by ${Math.round(closest)} m`)
  }
})
test('in open space the course comes from the real tracker, and is given up after a turn', () => {
  const start = [2e10, 1e10, 5e6], tracker = new m.Tracker()
  let pos = start, way = unit([3, -1, 0.5]), at = T
  const run = (seconds, turnTo) => {
    for (let i = 0; i < seconds * 5; i++) {
      if (turnTo && i === seconds * 2) way = unit(turnTo)
      at += 200
      pos = add(pos, way, 40)
      tracker.update(ship({}, at), null)
    }
    at += 1
    tracker.update(ship({}, at), { x: pos[0], y: pos[1], z: pos[2], at, source: 'clipboard' })
  }
  tracker.update(ship({}, at), { x: pos[0], y: pos[1], z: pos[2], at, source: 'clipboard' })
  assert.equal(tracker.spaceWay, undefined)
  run(20)
  assert(angle(tracker.spaceWay.dir, way) < 0.1)
  run(20, [-1, 2, 0])
  assert.equal(tracker.spaceWay, undefined, 'half the way was flown before the turn')
  run(20)
  assert(angle(tracker.spaceWay.dir, way) < 0.1)
  const course = m.lineCourse(tracker.spaceWay.dir, at, tracker.spaceWay.by)
  assert(size(add(course.forward, way, -1)) < 1e-3 && course.source === 'fixes')
  for (const pole of [[0, 0, 1], [0, 0, -1]]) assert(Math.abs(size(m.lineCourse(pole, at).right) - 1) < 1e-9)
})
test('without telemetry two readings give the course, over turning ground for a place on it', () => {
  const spot = m.getPois().find((p) => p.containerId === world.id && p.localKm && m.isSurfaceOffset(p.localKm, world))
  const a = [R + 100, 0, 0], b = [R + 98, 3, 1]
  const fixes = [m.trackPointFor(m.localKmToGlobal(a, world, T), T), m.trackPointFor(m.localKmToGlobal(b, world, T + 20_000), T + 20_000)]
  const course = m.fixCourse(fixes, spot, T + 20_000)
  assert(angle(course.forward, m.directionToGlobal(add(b, a, -1), world, T + 20_000)) < 0.01)
  assert.equal(m.fixCourse(fixes, spot, T + 120_000), null)
  assert.equal(m.fixCourse(fixes.slice(1), spot, T + 20_000), null)
})
test('a ship that hovers can line up with the waypoint by its compass', () => {
  const here = m.localKmToGlobal([R * 1.1, 0, 0], world, T), flight = { speed: 0, climb: 0, coupled: true }
  const east = m.directionToGlobal([0, 1, 0], world, T)
  assert.equal(m.compassCourse(here, world, { ...flight, heading: 90 }, T), null)
  const at = (heading) => m.skyPoint(east, m.compassCourse(here, world, { ...flight, heading }, T, true))
  assert(Math.abs(at(90).x) < 1e-6 && Math.abs(at(90).y) < 1e-6)
  assert(at(60).x > 0.1 && at(120).x < -0.1 && at(270).behind)
  // Which way a slow climb points means nothing.
  assert(Math.abs(angle(m.compassCourse(here, world, { speed: 1, climb: 1, heading: 90 }, T, true).forward, east)) < 0.01)
})
test('air or the ground nearby brings back the view from above, without flicker at the edge', () => {
  const here = m.localKmToGlobal([R + 120, 0, 0], world, T)
  const gate = new m.SkyGate(), see = (flight) => gate.update(ship(flight), world, here)
  assert.equal(see({ altitude: undefined }), false)
  assert.equal(see({ altitude: 120_000 }), false)
  assert.equal(see({ altitude: 90_000, density: 0.004 }), true)
  assert.equal(see({ altitude: 91_000, density: 0.001 }), true)
  assert.equal(see({ altitude: 99_000, density: 0 }), false)
  // A moon without air changes over close to the ground.
  const moon = m.getBodies().find((b) => b.name === 'Cellin'), low = new m.SkyGate()
  const over = (km) => low.update(ship({ altitude: km * 1000 }), moon, here)
  assert.deepEqual([over(40), over(7), over(8.5), over(12)], [false, true, true, false])
  // With no telemetry the position decides.
  const alone = new m.SkyGate()
  assert.equal(alone.update(undefined, world, here), false)
  assert.equal(alone.update(undefined, world, m.localKmToGlobal([R + 10, 0, 0], world, T)), true)
  assert(m.flying('space') && m.flying('flight') && m.flying(null) && !m.flying('landed') && !m.flying('foot-planet') && !m.flying('quantum'))
})
test('in a low orbit the way to a place on the ground stays on the map, with the direction flown', () => {
  const up = (km) => m.localKmToGlobal([R + km, 0, 0], world, T), gate = new m.SkyGate()
  const see = (km, flight, grounded = true) => gate.update(ship(flight), world, up(km), grounded)
  // At 45 km the game may already leave the altitude out.
  assert.deepEqual([see(45, { altitude: 45_000 }), see(45, { altitude: undefined }), see(300, { altitude: undefined })], [true, true, true])
  assert.equal(see(3 * R, { altitude: undefined }), false)
  // On the way to anywhere else it is open space, as before.
  assert.equal(new m.SkyGate().update(ship({ altitude: undefined }), world, up(45)), false)

  // Flying north, then east, along the line between two readings.
  for (const [to, heading] of [[[R + 45, 0, 10], 0], [[R + 45, 10, 0], 90]]) {
    const dir = add(m.localKmToGlobal(to, world, T), up(45), -1), way = { dir: dir.map((v) => v / size(dir)), at: T, by: 'fixes' }
    const turn = Math.abs(((m.wayHeading(up(45), world, way, T + 1000) - heading + 540) % 360) - 180)
    assert(turn < 0.5, String(turn))
    assert.equal(m.wayHeading(up(45), world, way, T + 60_000), null)
  }
})
/** Flies through open space by the clock, and returns what the tracker knows at the end. */
function coast(tracker, from, dir, { at, seconds, speed = 1000, g = 0, grow = 0 }) {
  let result, v = speed
  for (let t = 0; t <= seconds; t += 0.2) { v = speed + grow * t; result = tracker.update(ship({ speed: v, g, altitude: undefined }, at + t * 1000), null) }
  return { result, at: at + seconds * 1000, speed: v, pos: add(from, dir, seconds * (speed + v) / 2) }
}
test('in deep space the course holds for as long as nothing pushes the ship off it', () => {
  const tracker = new m.Tracker(), dir = unit([1, 2, 0.3]), from = [3e9, -2.7e10, -2.6e9]
  const fix = (pos, at, speed = 1000) => tracker.update(ship({ speed, g: 0, altitude: undefined }, at), { x: pos[0], y: pos[1], z: pos[2], at, source: 'clipboard' })
  fix(from, T)
  let leg = coast(tracker, from, dir, { at: T + 200, seconds: 9.8 })
  fix(add(from, dir, 10_000), T + 10_200)
  assert(angle(tracker.spaceWay.dir, dir) < 0.01)
  // Five minutes of coasting, longer than a course or a position used to last.
  leg = coast(tracker, leg.pos, dir, { at: T + 10_400, seconds: 300 })
  assert(leg.result.pos && leg.at - tracker.spaceWay.until < 1000)
  // Speeding up straight ahead keeps it too.
  leg = coast(tracker, leg.pos, dir, { at: leg.at + 200, seconds: 10, g: 2, grow: 2 * 9.81 })
  assert(tracker.spaceWay)
  // The same push without more speed is a turn.
  leg = coast(tracker, leg.pos, dir, { at: leg.at + 200, seconds: 10, g: 2, speed: leg.speed })
  assert.equal(tracker.spaceWay, undefined)
  assert(leg.result.pos, 'where the ship is stays good enough to point to other worlds')
})
test('a course held up to now is shown however old it is, and one that is only remembered is not', () => {
  const here = [2e10, 1e10, 5e6], goal = { id: 'g', name: 'Far', position: add(here, [0, 5e9, 0]), role: 'destination', distanceM: 5e9 }
  const steer = { leg: goal, goal, blocker: null, jump: [] }, course = m.lineCourse([0.2, 1, 0], T)
  assert.equal(m.spaceNav(here, steer, course, T + 60_000).course, null)
  assert(m.spaceNav(here, steer, { ...course, held: true }, T + 60_000).course)
})
test('a jump across the system from a world shows its line, also without a position before it', () => {
  const to = m.getAllPlaces().find((p) => p.name === 'Pyro Gateway'), moon = m.getBodies().find((b) => b.name === 'Wala'), tracker = new m.Tracker()
  const end = m.currentGlobalPosition(to, T), gap = add(end, moon.position, -1), far = size(gap), at = (locations, qt, ms) => tracker.update({ ...ship({ speed: 0 }, T + ms), locations, qt }, null, to)
  const near = [{ id: 'Stanton3b', name: 'Wala' }]
  at(near, undefined, 0)
  for (let i = 1; i <= 20; i++) at([], { state: 4, target: to.name, remaining: far * (1 - i / 20.001) }, i * 500)
  const out = at([], { state: 0 }, 10_500)
  assert(size(add(out.pos, end, -1)) < 1)
  assert.equal(tracker.spaceWay.by, 'jump')
  assert(angle(tracker.spaceWay.dir, gap) < 0.01)
})
test('a climb out of reach of the ground goes on in the direction it had', () => {
  const tracker = new m.Tracker(), start = m.localKmToGlobal([R + 40, 0, 0], world, T)
  const fly = (at, flight) => tracker.update(ship({ coupled: true, landed: false, speed: 1000, climb: 200, heading: 90, radar: 40_000, ...flight }, at), at === T ? { x: start[0], y: start[1], z: start[2], at: T, source: 'clipboard' } : null)
  let out
  for (let t = 0; t <= 5000; t += 100) out = fly(T + t, { altitude: 40_000 + t * 0.2 })
  const left = out.pos
  for (let t = 5100; t <= 35_000; t += 100) out = fly(T + t, { altitude: undefined, heading: 0 })
  assert.equal(out.confidence, 'ESTIMATED')
  assert(Math.abs(m.distanceMeters(left, out.pos) - 30_000) < 300, String(m.distanceMeters(left, out.pos)))
  assert(Math.abs(m.wayHeading(out.pos, world, tracker.spaceWay, T + 35_000) - 90) < 3)
  // Landed or decoupled, nothing says where it goes.
  const other = new m.Tracker()
  other.update(ship({ coupled: false, altitude: 40_000, speed: 1000, climb: 200, heading: 90 }, T), { x: start[0], y: start[1], z: start[2], at: T, source: 'clipboard' })
  other.update(ship({ coupled: false, altitude: undefined, speed: 1000 }, T + 100), null)
  assert.equal(other.spaceWay, undefined)
})
test('near the destination it is flown to directly, and a world in between is pointed out', () => {
  const spot = m.getPois().find((p) => p.containerId === world.id && p.localKm && m.isSurfaceOffset(p.localKm, world))
  const u = unit(spot.localKm)
  const leg = (place, role) => ({ id: place.id, name: place.name, place, position: place.position, role, distanceM: 1 })
  const om = m.getPois().find((p) => p.kind === 'orbital-marker' && p.containerId === world.id)
  const legs = [leg(om, 'approach'), leg(spot, 'destination')]
  const above = m.localKmToGlobal(u.map((v) => v * (R + 200)), world, T)
  const near = m.steerLeg(legs, above, T)
  assert.equal(near.leg.id, spot.id)
  assert(Math.abs(near.leg.distanceM - (R + 200 - size(spot.localKm)) * 1000) < 100, String(near.leg.distanceM))
  const behind = m.localKmToGlobal(u.map((v) => -v * (R + 200)), world, T)
  assert.equal(m.steerLeg(legs, behind, T).leg.id, om.id)
  assert.equal(m.steerLeg([legs[1]], behind, T).blocker?.id, world.id)
  // A stop the player added is never skipped.
  assert.equal(m.steerLeg([leg(om, 'waypoint'), legs[1]], above, T).leg.id, om.id)
  assert.equal(m.steerLeg([], above, T), null)
})
test('orbital markers turn with their world, so the distances to them always tell the same place', () => {
  const marks = [1, 2, 3, 4, 5, 6].map((n) => m.getPois().find((p) => p.containerId === world.id && p.name === `OM-${n}`))
  const spot = m.getPois().find((p) => p.containerId === world.id && p.localKm && m.isSurfaceOffset(p.localKm, world))
  const gaps = (t) => marks.map((om) => size(add(m.currentGlobalPosition(om, t), m.currentGlobalPosition(spot, t), -1)) / 1000)
  const real = marks.map((om) => size(add(om.localKm, spot.localKm, -1)))
  for (const hours of [0, 1, 2.3, 7]) gaps(T + hours * 3600_000).forEach((km, i) => assert(Math.abs(km - real[i]) < 0.01, `OM-${i + 1} after ${hours} h`))
  // A station keeps its place while the ground turns below it.
  const station = m.getPois().find((p) => p.containerId === world.id && p.kind !== 'orbital-marker' && p.localKm && !m.isSurfaceOffset(p.localKm, world))
  if (station) assert.deepEqual(m.currentGlobalPosition(station, T), m.currentGlobalPosition(station, T + 3600_000))
})
test('the quantum way to the far side of a world passes its markers one after the other, and never the one you are at', () => {
  const of = (name) => m.getPois().find((p) => p.containerId === world.id && p.name === name)
  const spot = { ...m.getPois().find((p) => p.containerId === world.id && p.localKm && m.isSurfaceOffset(p.localKm, world)), id: 'port', name: 'Port', qtMarker: true, localKm: [R * 0.98, R * 0.2, 0] }
  const way = (km) => m.planQtRoute(m.localKmToGlobal(km, world, T), spot, { atMs: T }).hops.slice(1).map((h) => h.name)
  assert.deepEqual(way([-R * 0.7, R * 0.72, 0]), ['OM-3', 'OM-5', 'Port'])
  assert.deepEqual(way(of('OM-3').localKm), ['OM-5', 'Port'])
  assert.deepEqual(way(of('OM-5').localKm), ['Port'])
})
test('the readout is honest: no course, no angle, and on course only when it is', () => {
  const here = [2e10, 1e10, 5e6]
  const goal = { id: 'g', name: 'Port Olisar', position: add(here, [0, 5e9, 0]), role: 'destination', distanceM: 5e9 }
  const steer = { leg: goal, goal, blocker: null, jump: [] }
  const none = m.spaceNav(here, steer, null, T)
  assert.deepEqual([none.off, none.onCourse, none.name, none.via], [null, false, 'Port Olisar', null])
  assert.equal(m.spaceNav(here, steer, m.lineCourse([0, 1, 0], T), T).onCourse, true)
  const off = m.spaceNav(here, steer, m.lineCourse([0.2, 1, 0], T), T)
  assert(Math.abs(off.off - 11.3) < 0.1 && !off.onCourse)
  // Close to a target its size is wide, but flying well off it is still off course.
  const close = { ...steer, leg: { ...goal, position: add(here, [0, 3e4, 0]) } }
  assert.equal(m.spaceNav(here, close, m.lineCourse([1, 1, 0], T), T).onCourse, false)
})

const body = (name) => m.getBodies().find((b) => b.name === name)
const place = (name) => m.getAllPlaces().find((p) => p.name === name)
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Jumps from `from` towards `to` with half a second between frames, and returns where the tracker thinks it came out. */
function jump({ from, to, share = 1, known = true, blank = false }) {
  const tracker = new m.Tracker(), end = m.currentGlobalPosition(to, T)
  let at = T
  const total = size(add(end, from, -1)) - 8000
  const frame = (qt, flight = { speed: 0 }) => ({ ...ship(flight, at += 500), qt })
  if (known) tracker.update(ship({ speed: 0 }, at), { x: from[0], y: from[1], z: from[2], at, source: 'clipboard' })
  const steps = 60
  for (let i = 0; i <= steps * share; i++) tracker.update(frame({ state: 4, target: to.name, remaining: total * (1 - i / steps) }), null, to)
  if (blank) tracker.update(frame({ state: 4, target: to.name, remaining: undefined }), null, to)
  const result = tracker.update(frame({ state: 0 }), null)
  const run = total * Math.floor(steps * share) / steps
  return { tracker, result, truth: add(from, unit(add(end, from, -1)), run), total, frame }
}
test('a jump from a known place ends at a known place, flying a known way', () => {
  const from = [...world.position.slice(0, 2), world.position[2] + 5e7], to = place('CRU-L1') ?? body('Crusader')
  const { tracker, result, truth, frame } = jump({ from, to })
  assert.equal(result.confidence, 'ESTIMATED')
  assert.equal(tracker.measuredAt, T, 'arriving is no measurement')
  assert(size(add(result.pos, truth, -1)) < 5000)
  assert.equal(tracker.spaceWay.by, 'jump')
  assert(angle(tracker.spaceWay.dir, add(m.currentGlobalPosition(to, T), from, -1)) < 0.01)
  // It never claims to be measured, and goes stale as the ship flies on.
  let next
  for (let i = 0; i < 6; i++) next = tracker.update(frame(undefined, { speed: 200 }), null)
  assert(next.confidence !== 'FIXED' && next.pos)
})
test('a jump cut short is placed on its line, also when the distance goes blank first', () => {
  const from = [...world.position.slice(0, 2), world.position[2] + 5e7], to = body('microTech')
  for (const blank of [false, true]) {
    const { result, truth, total } = jump({ from, to, share: 0.5, blank })
    // Good to a few readings of the distance, or not claimed at all.
    if (result.pos) assert(size(add(result.pos, truth, -1)) < total / 20)
    else assert.equal(result.confidence, 'APPROXIMATE')
  }
})
test('from an unknown start, only arriving at a small place says where the player is', () => {
  const station = m.getAllPlaces().find((p) => p.kind === 'lagrange')
  const arrived = jump({ from: [1e10, 2e10, 0], to: station, known: false })
  assert(size(add(arrived.result.pos, m.currentGlobalPosition(station, T), -1)) < 20_000)
  assert.equal(arrived.tracker.spaceWay, undefined)
  assert.equal(jump({ from: [1e10, 2e10, 0], to: body('Crusader'), known: false }).result.pos, undefined)
  assert.equal(jump({ from: [1e10, 2e10, 0], to: station, known: false, share: 0.5 }).result.pos, undefined)
})
test('a jump to a place on the ground ends short of it, with the nose turned to it', () => {
  const to = m.getPois().find((p) => p.containerId === world.id && p.localKm && m.isSurfaceOffset(p.localKm, world)), r = size(to.localKm)
  const start = m.localKmToGlobal(to.localKm.map((v) => -v * (1 + 12 / R)), world, T)
  for (const known of [true, false]) for (const heading of [0, 95, 274]) {
    const arrive = (flight) => {
      const tracker = new m.Tracker()
      let at = T
      if (known) tracker.update(ship({ speed: 0, altitude: 12_000 }, at), { x: start[0], y: start[1], z: start[2], at, source: 'clipboard' })
      for (const remaining of [9e5, 4e5, 1e4]) tracker.update({ ...ship({ speed: 0 }, at += 500), qt: { state: 4, target: to.name, remaining } }, null, to)
      const result = tracker.update({ ...ship({ speed: 0, ...flight }, at += 500), qt: { state: 0 } }, null)
      return { ...result, km: m.globalToLocalKm(result.pos, world, at) }
    }
    const out = arrive({ heading, altitude: 13_000 })
    assert.equal(out.confidence, 'ESTIMATED')
    assert(Math.abs(size(add(out.km, to.localKm, -1)) - 25.3) < 0.2)
    assert(Math.abs(size(out.km) - R - 13) < 0.01)
    assert(Math.abs(((m.surfaceBearingDeg(out.km, to.localKm) - heading + 540) % 360) - 180) < 0.1)
    assert(out.drift <= 2000)
    // Where the game gives no height or heading, it may be anywhere around.
    assert(arrive({ heading: 0, altitude: undefined }).drift >= 25_000)
  }
})
test('over the map the place on the ground leads, and never a stop of the jump', () => {
  const spot = m.getPois().find((p) => p.containerId === world.id && p.localKm && m.isSurfaceOffset(p.localKm, world))
  const om = m.getPois().find((p) => p.containerId === world.id && p.kind === 'orbital-marker')
  const leg = (place, role) => ({ id: place.id, name: place.name, place, position: place.position, role })
  const at = (km) => m.localKmToGlobal(unit(spot.localKm).map((v) => -v * (R + km)), world, T)
  const stops = [leg(om, 'detour'), leg(spot, 'destination')]
  assert.equal(m.groundStop(stops, at(1)).id, spot.id)
  assert.equal(m.groundStop(stops, at(R)), null)
  assert.equal(m.groundStop(stops, null), null)
  assert.equal(m.groundStop([leg(om, 'destination')], at(1)), null)
})
test('a rising calibration shows the nose is on the quantum target, and a standing one does not', () => {
  const here = [2e10, 1e10, 5e6], to = body('Crusader'), tracker = new m.Tracker()
  tracker.update(ship({ speed: 0 }, T), { x: here[0], y: here[1], z: here[2], at: T, source: 'clipboard' })
  const step = (i, calibration) => tracker.update({ ...ship({ speed: 0 }, T + i * 200), qt: { state: 3, target: to.name, calibration } }, null, to)
  step(1, 0)
  step(2, 0)
  assert.equal(tracker.spaceWay, undefined)
  step(3, 5)
  assert.equal(tracker.spaceWay.by, 'aligned')
  assert(angle(tracker.spaceWay.dir, add(to.position, here, -1)) < 0.01)
  const { at } = tracker.spaceWay
  step(4, 5)
  assert.equal(tracker.spaceWay.at, at)
})

test('two landmarks lead to the waypoint however the ship is rolled', () => {
  let found = 0
  for (let i = 0; i < 40; i++) {
    const near = m.getBodies().filter((b) => ['planet', 'moon'].includes(b.kind))[i % 16]
    const here = add(near.position, unit([Math.sin(i), Math.cos(i * 2.3), Math.sin(i * 1.7) * 0.6]), near.radiusKm * 1000 * (3 + i % 7))
    const toward = unit([Math.cos(i * 3.1), Math.sin(i * 1.3), Math.cos(i * 0.7) * 0.5])
    const sights = m.sightsFrom(here), f = m.finder(toward, sights)
    if (!f) continue
    found++
    assert(!sights.some((s) => Math.abs(size(s.toward) - 1) > 1e-9))
    // Rebuild the direction from nothing but the two worlds and the two numbers given.
    const up = unit(cross(f.right.toward, f.left.toward)), along = cross(f.left.toward, up)
    const a = f.share * angle(f.left.toward, f.right.toward) * Math.PI / 180, b = f.above * Math.PI / 180
    const flat = add(f.left.toward.map((v) => v * Math.cos(a)), along, Math.sin(a))
    assert(angle(add(flat.map((v) => v * Math.cos(b)), up, Math.sin(b)), toward) < 0.01, String(i))
    // On the chart: waypoint in the middle, left on the left, right on the right, above really above.
    const l = m.skyPoint(f.left.toward, f.view), r = m.skyPoint(f.right.toward, f.view), c = m.skyPoint(toward, f.view)
    assert(Math.hypot(c.x, c.y) < 1e-3 && l.x < r.x && !l.behind && !r.behind)
    if (f.share > 0 && f.share < 1) assert(l.x < 0 && r.x > 0)
    if (Math.abs(f.above) > 5 && f.share > 0 && f.share < 1) assert(Math.sign(l.y + r.y) === Math.sign(f.above))
  }
  assert(found > 20, `${found}`)
})
test('a world hidden by another is no landmark', () => {
  const crusader = body('Crusader'), cellin = body('Cellin')
  const out = unit(add(crusader.position, cellin.position, -1))
  const here = add(crusader.position, out, crusader.radiusKm * 1500)
  const seen = m.sightsFrom(here).map((s) => s.name)
  assert(seen.includes('Crusader') && !seen.includes('Cellin'))
})
test('the finder shows only while the course is unknown or old', () => {
  const here = add(world.position, [0, 0, 1], R * 5000)
  const goal = { id: 'g', name: 'Pin', position: add(here, [3e10, 1e10, 0]), role: 'destination', distanceM: 3e10 }
  const steer = { leg: goal, goal, blocker: null, jump: [] }
  assert.equal(m.spaceNav(here, steer, m.lineCourse([1, 0, 0], T, 'jump'), T + 10_000).finder, null)
  const old = m.spaceNav(here, steer, m.lineCourse([1, 0, 0], T, 'jump'), T + 60_000)
  assert(old.finder && old.course === null && old.off === null)
})

test('drop-outs are only planned when they leave far less to fly than any marker', () => {
  const from = add(world.position, [0, 0, 1], R * 3000), markers = m.getQtMarkers()
  const mt = body('microTech'), line = add(mt.position, from, -1)
  // Just beside the line to microTech, far from everything.
  const goal = add(add(from, line, 0.45), unit([-line[1], line[0], 0]), 2e7)
  const plan = m.dropOutPlan(from, goal)
  assert(plan)
  const nearest = Math.min(...markers.map((p) => size(add(m.currentGlobalPosition(p), goal, -1))))
  assert(plan.leftM < nearest / 2, 'worth it')
  if (plan.beforeM != null) {
    const end = plan.to.position, dir = unit(add(end, from, -1))
    const out = add(end, dir, -plan.beforeM)
    assert(Math.abs(size(add(out, goal, -1)) - plan.leftM) < 1000)
    const left = m.dropOutIn(from, end, goal, 1e8)
    assert(Math.abs(left - size(add(out, from, -1)) / 1e8) < 0.1)
    assert.equal(m.dropOutIn(add(out, dir, 5e9), end, goal, 1e8), null, 'already past it')
  }
  // Beside a marker, jumping there is best.
  assert.equal(m.dropOutPlan(from, add(mt.position, [mt.radiusKm * 2000, 0, 0])), null)
  const pin = { id: 'pin', name: 'Wreck', position: goal, role: 'destination', distanceM: 1e10 }
  const steer = m.steerLeg([pin], from, T)
  assert.equal(steer.leg.id, plan.to.id)
  assert(steer.goal.id === 'pin' && steer.jump[0].startsWith('JUMP TO '))
})

test("Game.log's codes turn into the right place or none, never the star", () => {
  const name = (code) => m.placeFromCode(code)?.name
  const want = {
    RR_ARC_LEO: /Baijini/, RR_CRU_LEO: /Seraphim/, LOC_RR_S2_L1: /CRU-L1/, RR_ARC_L3: /ARC-L3/, LOC_RR_S1_L5: /HUR-L5/,
    RR_JP_StantonTerra: /Terra Gateway/, Orison_LOC: /Orison/, Stanton2_Orison: /Orison/, Stanton4_NewBabbage: /New Babbage/,
    Stanton1_Lorville: /Lorville/, Stanton3_Area18: /Area ?18/, OOC_Stanton_2_Crusader: /^Crusader$/, OOC_Stanton_3b_Wala: /Wala/,
    Port_Tressler: /Port Tressler/,
  }
  for (const [code, re] of Object.entries(want)) assert.match(String(name(code)), re, code)
  for (const code of ['destination', 'Stanton3a_ASD_Delve_Facility_001', 'ab_mine_stanton3_sml_003', 'ab_collector_gas_Stanton2', 'OOC_Stanton', 'rs_ext_arc', 'RR_JP_PyroStanton']) {
    assert.equal(name(code), undefined, code)
  }
  assert(m.pinpoints(m.placeFromCode('RR_ARC_LEO')) && !m.pinpoints(body('Crusader')))
})
test('arriving and opening an inventory give a place from the log, but old lines do not', async () => {
  const { outputFiles: [file] } = await build({ entryPoints: [path.join(root, 'electron/services/gameLogWatcher.ts')], bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external' })
  const box = { exports: {} }
  new Function('module', 'exports', 'require', file.text)(box, box.exports, createRequire(import.meta.url))
  const watcher = new box.exports.GameLogWatcher(), seen = []
  watcher.onEvent = (e) => seen.push(e)
  const feed = (ms, rest) => watcher.parseLine(`<${new Date(Date.now() - ms).toISOString()}> [Notice] ${rest}`)
  const inventory = '<RequestLocationInventory> Player[someone] requested inventory for Location[RR_ARC_LEO] [Team_CoreGameplayFeatures][Inventory]'
  const arrived = '<Quantum Drive Arrived - Arrived at Final Destination> Quantum Drive has arrived at final destination'
  feed(1000, inventory)
  feed(1000, arrived)
  feed(600_000, inventory)
  feed(600_000, arrived)
  assert.deepEqual(seen.map((e) => [e.type, e.place]), [['location-hint', 'RR_ARC_LEO'], ['arrived', undefined]])
})

test('a stop that is still a jump away from the destination says to jump again, not to fly there', () => {
  const here = [6e10, 1e10, 5e6], leg = (id, off) => ({ id, name: id, position: add(here, off), role: id === 'goal' ? 'destination' : 'qt', distanceM: size(off) })
  const stop = leg('stop', [3e10, 0, 0])
  const says = (off) => m.steerLeg([stop, leg('goal', off)], here, T, true).jump
  assert.deepEqual(says([3e10, 5.45e10, 0]), ['JUMP TO STOP', 'THEN JUMP AGAIN'])
  assert.deepEqual(says([3e10, 379_000, 0]), ['JUMP TO STOP', 'THEN FLY 379 km'])
})
test('nothing points to a place that may be on any side of the ship', () => {
  // Straight after a jump to a station from an unknown place, the app only knows the ship is somewhere around it.
  const place = m.getAllPlaces().find((p) => p.name === 'Everus Harbor')
  const tracker = new m.Tracker()
  const qt = { state: 4, target: { id: '', name: place.name }, remaining: 4e5, spool: 0, calibration: 0 }
  tracker.update({ ...ship({ altitude: undefined }), qt }, null, place)
  const out = tracker.update({ ...ship({ altitude: undefined }, T + 200), qt: { state: 1, calibration: 0 } }, null)
  assert.equal(out.confidence, 'ESTIMATED')
  const leg = { id: place.id, name: place.name, place, position: place.position, role: 'destination', distanceM: 0 }
  const steer = { leg, goal: leg, blocker: null, jump: [] }
  const seen = m.spaceNav(out.pos, steer, null, T + 200, out.drift)
  assert(seen.near >= 20_000 && !seen.finder && !seen.course && seen.off === null)
  // Any other spot inside the rough area, also with a course.
  const course = m.lineCourse([1, 0, 0], T)
  assert(m.spaceNav(add(out.pos, [9000, 0, 0]), steer, course, T, 20_000).near)
  // Far enough away, or with a measured position, the marker points as before.
  assert.equal(m.spaceNav(add(out.pos, [30_000, 0, 0]), steer, course, T, 20_000).near, null)
  assert(m.spaceNav(add(out.pos, [9000, 0, 0]), steer, course, T).course)
})
