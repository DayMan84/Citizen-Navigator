import assert from 'node:assert/strict'
import { build } from 'esbuild'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/map/shipIcons'; export * from './src/nav/frames'", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': path.join(root, 'src') },
})
const mod = { exports: {} }
new Function('module', 'exports', outputFiles[0].text)(mod, mod.exports)
const { SHIP_ICONS, markerIcon, pointAhead, globalToLocalKm, localKmToGlobal } = mod.exports

test('every icon fits its box and is the same on both sides', () => {
  for (const [id, { parts, details }] of Object.entries(SHIP_ICONS)) {
    const points = [...parts, ...details].flatMap((p) => p.slice(1, -1).split('L').map((q) => q.split(' ').map(Number)))
    assert(points.flat().every((n) => Number.isFinite(n) && Math.abs(n) <= 20), id)
    assert(Math.max(...points.map((p) => Math.abs(p[1]))) >= 19, id)
    const set = new Set(points.map(([x, y]) => `${x} ${y}`))
    for (const [x, y] of points) assert(set.has(`${-x} ${y}`), `${id} ${x} ${y}`)
  }
})
test('the point ahead lies along the heading', () => {
  const body = { id: 'x', kind: 'moon', position: [5e6, 1e6, 2e6], radiusKm: 100 }
  const at = 1.7e12
  const angles = ([x, y, z]) => [Math.atan2(y, x), Math.asin(z / Math.hypot(x, y, z))]
  const here = [60, 50, 40]
  const [lon, lat] = angles(here)
  for (const [heading, east, north] of [[0, 0, 1], [90, 1, 0], [180, 0, -1], [270, -1, 0]]) {
    const [lon2, lat2] = angles(globalToLocalKm(pointAhead(localKmToGlobal(here, body, at), body, heading, at), body, at))
    assert.equal(Math.sign(Math.round((lon2 - lon) * 1e3)) + 0, east, `east ${heading}`)
    assert.equal(Math.sign(Math.round((lat2 - lat) * 1e3)) + 0, north, `north ${heading}`)
  }
  assert.equal(pointAhead(localKmToGlobal([0, 0, 100], body, at), body, 0, at), null)
})
test('the marker follows the ship, the vehicle and walking', () => {
  const ship = (name, vehicle = 1) => markerIcon('auto', { actor: true, vehicle, ship: name })
  assert.deepEqual(
    ['Aegis Gladius', 'Aegis Avenger Titan', 'Drake Cutlass Black', 'MISC Prospector', 'RSI Constellation Mk IV Andromeda', 'Crusader C2 Hercules', 'Anvil Arrow', 'MISC Hull C', 'Anvil Carrack', 'Something New', undefined].map((n) => ship(n)),
    ['gladius', 'avenger', 'cutlass', 'prospector', 'constellation', 'hercules', 'fighter', 'freighter', 'capital', 'ship', 'ship'])
  assert.equal(ship('Greycat ROC', 2), 'rover')
  assert.equal(markerIcon('auto', { actor: true, locomotion: 1 }), 'person')
  assert.equal(markerIcon('auto', { actor: true, locomotion: 3 }), null)
  assert.equal(markerIcon('auto', undefined), null)
  assert.equal(markerIcon('cutlass', undefined), 'cutlass')
  for (const bad of ['arrow', 'toString', 'gone']) assert.equal(markerIcon(bad, { actor: true, vehicle: 1 }), null)
})
