import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/nav/photo'; export { sunAt } from './src/nav/sun'; export { getBodies } from './src/data/stanton'; export { groundKm } from './src/nav/survey'; export { surfaceBearingDeg, surfaceDistanceM } from './src/nav/frames'; export { parsePlans } from './src/photo/plans'", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': root + 'src' },
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports
const load = (system) => { m.getBodies().splice(0, Infinity, ...JSON.parse(readFileSync(`${root}public/data/systems/${system}.json`)).bodies); return (id) => m.getBodies().find((b) => b.id === id) }
const at = Date.UTC(2026, 11, 29, 21)
const spots = [[0, 0], [35, 120], [-50, -70], [12, 179]]

test('sun height and direction agree with the flight card', () => {
  const body = load('stanton')
  for (const id of ['daymar', 'hurston', 'microtech']) for (const [lat, lon] of spots) {
    const world = body(id), km = m.groundKm({ lat, lon }, world.radiusKm + 0.3), sun = m.sunAt(km, world, at), s = m.sunSight(km, world, at)
    assert(Math.abs(s.el - sun.elevationDeg) < 0.02, `${id} ${s.el} ${sun.elevationDeg}`)
    if (Math.abs(s.el) < 85) assert(Math.abs(m.wrap(s.az - sun.bearingDeg)) < 0.1, `${id} ${s.az} ${sun.bearingDeg}`)
  }
})
test('a day is one turn, in order, and its sunrise and sunset match the info panel', () => {
  const body = load('stanton')
  for (const id of ['daymar', 'aberdeen', 'microtech']) for (const [lat, lon] of spots) {
    const world = body(id), km = m.groundKm({ lat, lon }, world.radiusKm), day = m.dayAround(km, world, at), sun = m.sunAt(km, world, at)
    assert(day.from <= at && day.to > at)
    assert.equal(day.stretches[0].from, day.from); assert.equal(day.stretches.at(-1).to, day.to)
    day.stretches.forEach((s, i) => { if (i) assert(Math.abs(s.from - day.stretches[i - 1].to) < 500) })
    assert(day.sunrise < day.noon && day.noon < day.sunset)
    const next = m.again(sun.up ? day.sunset : day.sunrise, world, at)
    assert(Math.abs((next - at) / 1000 - sun.changeS) < 3, `${id} ${lat} ${(next - at) / 1000} ${sun.changeS}`)
    assert(Math.abs(m.sunAt(km, world, day.noon).clock - 12) < 0.05)
    const kinds = day.stretches.map((s) => s.light)
    assert.deepEqual(kinds, ['night', 'blue', 'golden', 'day', 'golden', 'blue', 'night'])
  }
})
test('every moment has the same light one turn later', () => {
  const world = load('stanton')('daymar'), km = m.groundKm({ lat: 20, lon: 40 }, world.radiusKm)
  const a = m.sunSight(km, world, at), b = m.sunSight(km, world, at + 50 * m.turnMs(world))
  assert(Math.abs(a.el - b.el) < 1e-4 && Math.abs(m.wrap(a.az - b.az)) < 1e-4)
  const next = m.again(at - 3.4 * m.turnMs(world), world, at)
  assert(next >= at && next < at + m.turnMs(world))
})
test('near the poles the sun can stay up or down', () => {
  const world = load('stanton')('hurston')
  const north = m.dayAround(m.groundKm({ lat: 88, lon: 0 }, 1000), world, at), south = m.dayAround(m.groundKm({ lat: -88, lon: 0 }, 1000), world, at)
  assert.equal(north.sunset, null); assert.equal(north.daylight, m.turnMs(world))
  assert.equal(south.sunrise, null); assert.equal(south.daylight, 0)
})
test('worlds rise and set on the horizon, and Crusader is large over Daymar', () => {
  const body = load('stanton'), world = body('daymar'), turn = m.turnMs(world)
  let crossed = 0
  for (const [lat, lon] of spots) {
    const km = m.groundKm({ lat, lon }, world.radiusKm), list = m.risers(km, world, at, at + turn)
    assert.equal(list[0].id, 'crusader'); assert(list[0].size > 4 && list[0].size < 12, `${list[0].size}`)
    for (const r of list) for (const t of [r.rise, r.set]) {
      if (t == null) continue
      crossed++
      assert(Math.abs(m.sight(km, world, body(r.id).position, t).el + r.size) < 0.05, r.id)
    }
  }
  assert(crossed > 6)
})
test('someone told to stand against the light has the sun behind the subject', () => {
  const world = load('stanton')('daymar'), subject = m.groundKm({ lat: -14, lon: 60 }, world.radiusKm)
  for (const style of ['back', 'side', 'front']) for (const way of [1, 5, 20]) {
    const list = m.stands(subject, world, at, style, way, 900)
    assert.equal(list.length, style === 'side' ? 4 : 2)
    for (const s of list) {
      const sun = m.sunSight(s.km, world, s.t)
      assert(s.t >= at && s.t < at + m.turnMs(world))
      assert(Math.abs(m.surfaceDistanceM(s.km, subject, world.radiusKm) / 1000 - way) < 0.01)
      assert.equal(m.lightFrom(sun.az, s.bearing), style)
      if (style === 'back') assert(Math.abs(m.wrap(sun.az - s.bearing)) < 0.1, `${m.wrap(sun.az - s.bearing)}`)
      assert(Math.abs(sun.el - s.sunEl) < 0.05, `${sun.el} ${s.sunEl}`)
    }
  }
})
test('the curve of a small moon hides a far subject', () => {
  assert.equal(m.hiddenM(0.5, 295), 0)
  assert(m.hiddenM(20, 295) > 550 && m.hiddenM(20, 295) < 700)
  assert.equal(m.topDeg(300, 20, 295), 0)
  assert(m.topDeg(900, 5, 295) > 9)
  assert.equal(m.topDeg(null, 5, 295), null)
})
test('the sun is found behind a subject, and the same bearing gives the same moment', () => {
  const world = load('stanton')('daymar'), km = m.groundKm({ lat: 10, lon: 30 }, world.radiusKm), day = m.dayAround(km, world, at)
  const t = day.sunset - 6 * 60_000, sun = m.sunSight(km, world, t)
  const found = m.alignments(km, world, day.from, day.to, sun.az).filter((a) => a.what === 'The sun' && a.kind === 'behind')
  assert(found.some((a) => Math.abs(a.t - t) < 2000))
})
test('what is not known is said', () => {
  const nyx = load('nyx')
  assert.equal(m.turning(nyx('nyx-ii')), null)
  assert(m.gapsOf(nyx('nyx-ii'), null)[0].stops)
  assert.equal(m.turning(nyx('delamar')), null)
  const one = m.turning(nyx('nyx-i'))
  assert.equal(one.timed, false)
  assert(m.gapsOf(nyx('nyx-i'), null)[0].stops)
  const day = m.dayAround(m.groundKm({ lat: 30, lon: 0 }, 1000), one.body, at)
  assert(day.daylight > 0.4 * m.turnMs(one.body) && day.daylight < 0.6 * m.turnMs(one.body))
  const pyro = load('pyro')
  assert.equal(m.turning(pyro('fuego')), null)
  assert.match(m.gapsOf(pyro('vuur'), null)[0].title, /disagree/)
  assert.equal(m.turning(load('stanton')('crusader')), null)
  assert(m.gapsOf(m.getBodies().find((b) => b.id === 'daymar'), null).some((g) => /Terrain/.test(g.title)))
})
test('saved plans survive a round trip, and damaged ones are left out', () => {
  const plan = { id: 'a', name: 'Ridge', system: 'stanton', bodyId: 'daymar', spot: { km: [1, 2, 3], name: '' }, subject: null, heightM: null, bearing: 12, lens: 40, at, leadMin: 10, note: '', createdAt: at }
  assert.deepEqual(m.parsePlans(JSON.stringify([plan])), [plan])
  assert.deepEqual(m.parsePlans(JSON.stringify([{ ...plan, spot: { km: [1, null, 3] } }, { ...plan, bearing: 'x' }, null, { ...plan, system: 'sol' }])), [])
  assert.deepEqual(m.parsePlans('nonsense'), [])
})
