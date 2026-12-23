import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: {
    contents: "export * from './src/nav/globeView'; export { advance } from './src/nav/telemetry'; export { surfaceBearingDeg } from './src/nav/frames'; export { Vector3 } from 'three'",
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
