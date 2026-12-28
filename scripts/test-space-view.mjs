import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: ['nav/spaceNav', 'nav/frames', 'nav/liveNav', 'nav/telemetry', 'nav/station', 'data/stanton'].map((n) => `export * from './src/${n}'`).join('\n'), resolveDir: root, loader: 'ts' },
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
  assert(angle(tracker.spaceWay, way) < 0.1)
  run(20, [-1, 2, 0])
  assert.equal(tracker.spaceWay, undefined, 'half the way was flown before the turn')
  run(20)
  assert(angle(tracker.spaceWay, way) < 0.1)
  const course = m.lineCourse(tracker.spaceWay, at)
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
test('the readout is honest: no course, no angle, and on course only when it is', () => {
  const here = [2e10, 1e10, 5e6]
  const goal = { id: 'g', name: 'Port Olisar', position: add(here, [0, 5e9, 0]), role: 'destination', distanceM: 5e9 }
  const steer = { leg: goal, blocker: null }
  const none = m.spaceNav(here, steer, goal, null, T)
  assert.deepEqual([none.off, none.onCourse, none.name, none.via], [null, false, 'Port Olisar', null])
  assert.equal(m.spaceNav(here, steer, goal, m.lineCourse([0, 1, 0], T), T).onCourse, true)
  const off = m.spaceNav(here, steer, goal, m.lineCourse([0.2, 1, 0], T), T)
  assert(Math.abs(off.off - 11.3) < 0.1 && !off.onCourse)
  // Close to a target its size is wide, but flying well off it is still off course.
  const close = { leg: { ...goal, position: add(here, [0, 3e4, 0]) }, blocker: null }
  assert.equal(m.spaceNav(here, close, goal, m.lineCourse([1, 1, 0], T), T).onCourse, false)
})
