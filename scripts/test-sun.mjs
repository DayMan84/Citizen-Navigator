import assert from 'node:assert/strict'
import { build } from 'esbuild'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/nav/sun'; export { getBodies } from './src/data/stanton'; export { advance } from './src/nav/telemetry'", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': path.join(root, 'src') },
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports
const load = (system) => {
  const { bodies } = JSON.parse(fs.readFileSync(path.join(root, `public/data/systems/${system}.json`)))
  m.getBodies().splice(0, Infinity, ...bodies)
  return (id) => bodies.find((b) => b.id === id)
}
const at = Date.UTC(2026, 11, 22, 18)
const away = (a, b, turn) => Math.abs((((a - b + turn / 2) % turn) + turn) % turn - turn / 2)

test('local time and sun direction match VerseTime', () => {
  // [world, place, body-local km, local hour, sun azimuth] from VerseTime's formulas and data at the same moment.
  const known = {
    stanton: [
      ['hurston', 'Lorville', [-328.989, -752.435, 572.12], 16.129, 264.74],
      ['microtech', 'New Babbage', [520.723, 419.364, 743.655], 19.781, 293.08],
      ['arccorp', 'Area18', [-747.409, -116.734, -262.094], 6.197, 83.74],
    ],
    pyro: [['pyro-i', 'Rustville', [-195.852, -319.059, 170.82], 0.51, 17.94]],
  }
  for (const [system, places] of Object.entries(known)) {
    const body = load(system)
    for (const [world, name, km, hour, azimuth] of places) {
      const sun = m.sunAt(km, body(world), at)
      assert(away(sun.clock, hour, 24) < 0.05, `${name} ${sun.clock}`)
      assert(away(sun.bearingDeg, azimuth, 360) < 1, `${name} ${sun.bearingDeg}`)
    }
  }
})
test('sunrise and sunset countdowns land on the horizon', () => {
  const body = load('stanton')
  for (const id of ['hurston', 'aberdeen', 'microtech']) for (const km of [[900, 100, 300], [-500, 700, -200], [100, -900, 50]]) {
    const world = body(id), r = Math.hypot(...km)
    const spot = km.map((v) => v / r * (world.radiusKm + 1))
    const sun = m.sunAt(spot, world, at)
    assert(sun.changeS > 0 && sun.changeS < world.rotationSpeedHours * 3600)
    assert.equal(m.sunAt(spot, world, at + (sun.changeS - 5) * 1000).up, sun.up)
    assert.equal(m.sunAt(spot, world, at + (sun.changeS + 5) * 1000).up, !sun.up)
  }
})
test('flying toward the sun keeps the light longer than flying away', () => {
  const world = load('stanton')('aberdeen')
  const spot = [0, 1, 0].map((v) => v * (world.radiusKm + 1))
  let when = at
  while (!(m.sunAt(spot, world, when).phase === 'Afternoon')) when += 60000
  const sun = m.sunAt(spot, world, when)
  const parked = m.lightChangeS(spot, world, null, 0, when)
  const toward = m.lightChangeS(spot, world, sun.bearingDeg, 100, when) ?? Infinity
  const from = m.lightChangeS(spot, world, sun.bearingDeg + 180, 100, when)
  assert(from < parked && parked < toward, [from, parked, toward].join())
  // At night the marker leads to daylight sooner than waiting does.
  while (m.sunAt(spot, world, when).phase !== 'Night') when += 60000
  const night = m.sunAt(spot, world, when)
  assert(m.lightChangeS(spot, world, night.bearingDeg, 300, when) < night.changeS)
})
test('no time is claimed where the rotation is unknown', () => {
  assert.equal(m.sunAt([300, 0, 0], load('pyro')('fuego'), at), null)
  assert.equal(m.sunAt([1000, 0, 0], load('nyx')('nyx-i'), at), null)
  assert(m.formatClock(m.sunAt([400, 0, 0], load('pyro')('adir'), at)).startsWith('~'))
})
