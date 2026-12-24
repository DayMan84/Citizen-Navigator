import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { buildSync } from 'esbuild'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = buildSync({
  stdin: { contents: "export * from './src/nav/wormhole'; export { Arrivals } from './src/nav/arrival'; export { rowsFor } from './src/nav/mode'", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': path.join(root, 'src') }, loader: { '.css': 'empty' }, logLevel: 'error',
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, () => ({}))
const { WormholeWatch, jumpPoint, Arrivals, rowsFor } = mod.exports
const STANTON = [{ id: 'StantonSolarSystem', name: 'Stanton System' }, { id: 'RR_JP_StantonPyro', name: 'Pyro Gateway' }]
const PYRO = [{ id: 'PyroSolarSystem', name: 'Pyro System' }, { id: 'RR_JP_PyroStanton', name: 'Stanton Gateway' }]
const STUCK = 1.0376

/** The recorded jump: waiting at the gate, in at 20 s, location changes at 100 s, fuel stops at 103 s, out at 115 s. */
function jump(at, { jolt = true } = {}) {
  const s = at / 1000
  const inside = s >= 20 && s < 115
  return {
    at, actor: true, vehicle: 1, died: false, reset: false, locomotion: 3, qt: { state: 2 }, locations: s < 100 ? STANTON : PYRO,
    flight: {
      speed: inside ? STUCK : s < 10 ? 200 - s * 19 : s < 20 ? STUCK : 1279 - (s - 115) * 100,
      quantum: 0.84 - 0.2 * Math.min(Math.max(s - 25, 0), 78) / 78, landed: false,
      g: jolt && s >= 20 && s < 24.5 ? 203.9 : inside ? 12 : 0.1,
    },
  }
}
function run(frame, to = 130_000) {
  const w = new WormholeWatch(), seen = []
  for (let at = 0; at <= to; at += 200) seen.push([at / 1000, w.update(frame(at))])
  const inside = seen.filter(([, x]) => x)
  return { first: inside[0]?.[0], last: inside.at(-1)?.[0], count: inside.length, got: inside[0]?.[1] }
}

test('a jump is noticed a second after going in, and lasts until the ship is really out', () => {
  const r = run(jump)
  assert.deepEqual(r.got, { to: 'Pyro', since: 20_000 })
  assert(r.first >= 20.8 && r.first <= 21.2 && r.last >= 114.6 && r.last < 115, JSON.stringify(r))
  assert.equal(r.count, Math.round((r.last - r.first) * 5) + 1)
})
test('without the jolt, the fuel going down gives it away', () => {
  const r = run((at) => jump(at, { jolt: false }))
  assert(r.first > 25 && r.first < 27 && r.last > 114, JSON.stringify(r))
})
test('nothing else looks like one', () => {
  const still = (change) => run((at) => { const f = jump(0); return { ...f, at, flight: { ...f.flight, speed: 0, quantum: 0.8, ...change.flight }, ...change.rest } })
  assert.equal(still({}).count, 0, 'waiting at the gate')
  assert.equal(run((at) => ({ ...jump(at), qt: { state: 4 } })).count, 0, 'quantum travel')
  assert.equal(run((at) => ({ ...jump(at), locations: [STANTON[0]] })).count, 0, 'far from any jump point')
  assert.equal(run((at) => { const f = jump(at); return { ...f, flight: { ...f.flight, speed: 100 + (at % 1000) / 100 } } }).count, 0, 'flying about')
  // A crash that leaves a high reading behind ends by itself, and does not come back.
  const crash = still({ flight: { g: 90 } })
  assert(crash.count > 0 && crash.last < 13, JSON.stringify(crash))
})
test('a short gap in the pilot’s readings is waited out, and losing the connection is not', () => {
  const w = new WormholeWatch()
  for (let at = 0; at <= 60_000; at += 200) w.update(jump(at))
  assert(w.update({ ...jump(61_000), vehicle: undefined, flight: undefined }) && w.update(undefined) && w.update(jump(62_000)))
  assert.equal(w.update(undefined, false), null)
})
test('jump points give the far side by either name', () => {
  const at = (id, name) => jumpPoint({ locations: [{ id: 'x', name: 'Pyro System' }, { id, name }] })?.to
  assert.deepEqual([at('RR_JP_PyroNyx', ''), at('', 'Nyx Gateway'), at('', 'Stanton Jump Point'), at('Stanton1', 'Hurston')], ['Nyx', 'Nyx', 'Stanton', undefined])
})
test('the title for the far side waits until the ship is out, then its usual delay', () => {
  const w = new WormholeWatch(), arrivals = new Arrivals(), shown = []
  for (let at = 0; at <= 140_000; at += 200) {
    const f = jump(at)
    const t = arrivals.update(f, 6000, Boolean(w.update(f)))
    if (t) shown.push([at / 1000, t.title])
  }
  assert.equal(shown.length, 1)
  assert(shown[0][0] >= 121 && shown[0][0] <= 121.4, JSON.stringify(shown))
  assert.match(shown[0][1], /Stanton Gateway/)
})
test('the readouts leave out the stuck speed and count the time inside', () => {
  const rows = rowsFor('wormhole', { frame: jump(60_000), heading: 0, speed: STUCK, height: { title: 'H', value: '1' }, distance: null, inside: 65.4 })
  assert.deepEqual(rows.map((r) => r.title), ['TIME INSIDE', 'QT FUEL', 'H2 FUEL', 'HULL'])
  assert.equal(rows[0].value, '1:05')
})
