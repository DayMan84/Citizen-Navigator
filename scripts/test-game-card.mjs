import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: {
    contents: "export * from './src/nav/globeView'; export * from './src/nav/miniZoom'; export { advance } from './src/nav/telemetry'; export { surfaceBearingDeg } from './src/nav/frames'; export { Vector3 } from 'three'",
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': path.join(root, 'src') },
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports
const at = [310, -420, 850]

test('flying a compass heading moves the arrow the way it points, and reads back as that heading', () => {
  for (const heading of [0, 45, 90, 180, 270, 333]) {
    const next = m.advance(at, { heading, speed: 200, climb: 0, landed: false }, 5)
    const view = m.globeView(m.toGlobe(at), 1e5)
    const a = m.toCard(view, m.toGlobe(at))
    const b = m.toCard(view, m.toGlobe(next))
    const drawn = (Math.atan2(b.x - a.x, a.y - b.y) * 180 / Math.PI + 360) % 360
    const apart = (x) => Math.abs((x - heading + 540) % 360 - 180)
    assert(apart(drawn) < 0.5, `${heading} drawn as ${drawn}`)
    assert(apart(m.headingOf(at, next.map((v, i) => (v - at[i]) * 200))) < 0.5)
    assert(apart(m.surfaceBearingDeg(at, next)) < 0.5)
  }
})
test('player and destination always share the disc, from landing to the far side', () => {
  const player = m.toGlobe(at)
  const side = new m.Vector3(0, 1, 0).cross(player).normalize()
  for (const degrees of [0, 0.0001, 0.01, 1, 20, 90, 150, 180]) {
    const target = player.clone().applyAxisAngle(side, degrees * Math.PI / 180)
    const { centre, scale } = m.frameFor(player, target, 1000)
    const view = m.globeView(centre, scale)
    for (const p of [player, target]) {
      const c = m.toCard(view, p)
      if (degrees < 170) assert(c.front, String(degrees))
      if (c.front) assert(Math.hypot(c.x - m.DISC.x, c.y - m.DISC.y) <= m.DISC.r, String(degrees))
    }
    assert(scale >= m.DISC.r - 1 && scale <= m.DISC.r * 1000)
  }
  assert.equal(m.frameFor(player, null, 1000).scale, m.DISC.r - 1)
})

test('a trail of any length fits the disc and is big enough to see', () => {
  const player = m.toGlobe(at)
  const side = new m.Vector3(0, 1, 0).cross(player).normalize()
  for (const km of [0.2, 3, 12, 80, 600]) {
    const start = player.clone().applyAxisAngle(side, km / 1000)
    const c = m.toCard(m.globeView(player, m.trailScale(player, [start, player], 1000)), start)
    const drawn = Math.hypot(c.x - m.DISC.x, c.y - m.DISC.y)
    assert(drawn <= m.DISC.r, `${km} km drawn ${drawn}`)
    if (km >= 3) assert(drawn > 40, `${km} km drawn ${drawn}`)
  }
  assert.equal(m.trailScale(player, [], 1000), m.DISC.r - 1)
})

test('map heading turns the ground, and the arrow keeps its true direction on it', () => {
  const player = m.toGlobe(at)
  const north = m.globeView(player, 1e5)
  assert.equal(m.cardTurn('north', 70, north, player, null), 0)
  assert.equal(m.cardTurn('free', 70, north, player, null), 0)
  assert.equal(m.cardTurn('player', 70, north, player, null), 70)
  assert.equal(m.cardTurn('player', null, north, player, null), 0)
  for (const heading of [0, 70, 200, 315]) {
    const next = m.toGlobe(m.advance(at, { heading, speed: 200, climb: 0, landed: false }, 5))
    // Player north: flying ahead always moves straight up the card.
    const view = m.globeView(player, 1e5, m.cardTurn('player', heading, north, player, null))
    const a = m.toCard(view, player), b = m.toCard(view, next)
    assert(b.y < a.y && Math.abs(b.x - a.x) < Math.abs(b.y - a.y) * 0.01, String(heading))
    // Face waypoint: the destination is straight up.
    const facing = m.globeView(player, 1e5, m.cardTurn('waypoint', 10, north, player, next))
    const c = m.toCard(facing, next)
    assert(c.y < a.y && Math.abs(c.x - m.DISC.x) < 0.01)
  }
})
test('ground paths keep separate stretches and hide the far side', () => {
  const v = (x, y, z) => new m.Vector3(x, y, z).normalize()
  const view = m.globeView(v(0, 0, 1), 159)
  assert.equal(m.arcPath(view, []), '')
  assert.equal(m.arcPath(view, [v(0, 0, -1)]), '')
  assert.equal((m.arcPath(view, [v(-0.5, 0, 1), v(0.5, 0, 1)]).match(/M/g) ?? []).length, 1)
  // Round the back and in again on the other side: two visible pieces, no line across the disc.
  assert.equal((m.arcPath(view, [v(1, 0, 0.5), v(0.2, 0, -1), v(-1, 0, 0.5)]).match(/M/g) ?? []).length, 2)
})

test('height zoom tracks radar height on planets and moons with safe fallback and limits', () => {
  for (const radius of [250, 1000, 7450]) {
    const scale = h => m.heightScale(h, radius)
    for (const missing of [undefined, -1, NaN, Infinity]) assert.equal(scale(missing), null)
    assert.ok(scale(0) > scale(500) && scale(500) > scale(5000))
    assert.ok(Math.abs(m.DISC.r * radius / scale(500) - 3.5) < 1e-6)
    assert.equal(scale(1e8), m.DISC.r - 1)
    assert.equal(m.stepScale(scale(0), radius, true), scale(0))
    assert.equal(m.stepScale(scale(1e8), radius, false), scale(1e8))
    assert.equal(m.stepScale(m.stepScale(300, radius, true), radius, false), 300)
  }
})

test('zoomed-in waypoints retain their bearing at the edge of the mini map', () => {
  const { x, y, r } = m.DISC
  assert.equal(m.discGoal(null), null)
  assert.equal(m.discGoal({ x, y, front: false }), null)
  assert.equal(m.discGoal({ x, y, front: true }).edge, false)
  for (const front of [true, false]) {
    const edge = m.discGoal({ x: x + 900, y: y - 1200, front })
    assert.equal(edge.edge, true)
    assert.ok(Math.hypot(edge.x - x, edge.y - y) < r)
    assert.ok(Math.abs((edge.x - x) / (edge.y - y) + 0.75) < 1e-6)
  }
})

/** Flies for a while with radar read five times a second, and gives the zoom on every frame. */
function zooming(seconds, radarAt, { steadied = true } = {}) {
  const radius = 529.5, whole = m.DISC.r - 1
  const steady = new m.SteadyHeight()
  let goal = m.heightScale(radarAt(0.6), radius), radar
  const glide = new m.Glide(goal), out = []
  for (let ms = 0; ms < seconds * 1000; ms += 10) {
    if (ms % 200 === 0) {
      radar = radarAt(ms / 1000)
      const height = steadied ? steady.update(radar, ms) ?? undefined : radar
      const wanted = m.heightScale(height, radius) ?? whole
      goal = steadied ? m.settledGoal(goal, wanted) : wanted
    }
    // The zoom before this was a plain ease towards the latest reading.
    if (steadied) glide.step(goal, 10, 2.5)
    else glide.scale *= Math.exp(Math.log(goal / glide.scale) * (1 - Math.exp(-10 / 115)))
    out.push(glide.scale)
  }
  // Times the zoom turned round by more than you could overlook.
  let turns = 0, way = 0, edge = out[0]
  for (const v of out) {
    const moved = Math.log(v / edge)
    if (Math.sign(moved) === way || !way) { if (way || Math.abs(moved) > 0.03) { way = Math.sign(moved); edge = v } }
    else if (Math.abs(moved) > 0.03) { turns++; way = -way; edge = v }
  }
  return { out, turns }
}
const rough = (t) => 160 * Math.sin(t * 2.1) + 90 * Math.sin(t * 5.3 + 1) + 60 * Math.sin(t * 9.7)
test('height zoom holds still over rough ground and through missed readings', () => {
  const level = (t) => ((Math.round(t * 5) + 11) % 23 < 2 ? -1 : 1200 + rough(t))
  const before = zooming(60, level, { steadied: false }), now = zooming(60, level)
  assert(before.turns > 50, String(before.turns))
  assert(now.turns <= 4, String(now.turns))
  assert(Math.max(...now.out) / Math.min(...now.out) < 1.25)
})
test('descending is one smooth zoom in that ends at the right range', () => {
  const down = (t) => ((Math.round(t * 5) + 9) % 19 === 0 ? undefined : Math.max(100, 12000 - 200 * t) + rough(t) / 4)
  const { out, turns } = zooming(75, down)
  assert.equal(turns, 0)
  assert(Math.abs(Math.log(out.at(-1) / m.heightScale(100, 529.5))) < 0.15)
  // No step from one frame to the next that could be seen as a jump.
  for (let i = 1; i < out.length; i++) assert(Math.abs(Math.log(out[i] / out[i - 1])) < 0.012)
})
test('a long gap in the radar lets go of the height, and a zoom never overshoots', () => {
  const steady = new m.SteadyHeight()
  assert(Math.abs(steady.update(500, 0) - 500) < 1e-6)
  assert(Math.abs(steady.update(undefined, 4000) - 500) < 1e-6)
  assert.equal(steady.update(-1, 6000), null)
  const glide = new m.Glide(100)
  let there = false
  for (let i = 0; i < 1000 && !there; i++) { there = glide.step(800, 16, 2.5); assert(glide.scale <= 800.0001) }
  assert(there && glide.scale === 800)
})
test('the zoom takes the same time at any frame rate', () => {
  const after = (ms) => { const g = new m.Glide(100); for (let t = 0; t < 1200; t += ms) g.step(800, ms, 2.5); return g.scale }
  for (const ms of [10, 40, 100, 200]) assert(Math.abs(after(ms) / after(5) - 1) < 1e-6, String(ms))
})
