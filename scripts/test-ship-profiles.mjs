import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const root = fileURLToPath(new URL('..', import.meta.url))
const { outputFiles } = await build({
  stdin: { contents: ["export * from './src/nav/shipProfile'", "export * from './src/store/shipStore'", "export { useOverlayStore } from './src/store/overlayStore'", "export { BrakeCueView, about } from './src/components/BrakeCue'", "export { ShipProfiles } from './src/components/ShipProfiles'", "export { decodeFrame } from './electron/services/telemetry'"].join('\n'), resolveDir: root },
  jsx: 'automatic', loader: { '.css': 'empty' }, packages: 'external', bundle: true, platform: 'node', format: 'cjs', write: false,
})
const kept = new Map()
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) }
globalThis.window = { localStorage: globalThis.localStorage, matchMedia: () => ({ matches: false }), addEventListener() {} }
function boot() {
  const mod = { exports: {} }
  new Function('module', 'require', outputFiles[0].text)(mod, createRequire(import.meta.url))
  return mod.exports
}
const m = boot()

/** A ship that flies as told, sending 20 frames a second. */
function pilot(learn, more = {}) {
  let t = 1000, v = 0, fuel = 1
  const send = (flight = {}, over = {}) => {
    t += 50
    learn({ at: t + Math.random() * 30, gameAt: t, sequence: t, actor: true, vehicle: 1, ship: 'Test Ship', shipClass: 'TEST_Ship', hull: 1, thrusterLamp: 1, modeReady: true, master: 1, locations: [], reset: false,
      flight: { speed: v, climb: 0, density: 0, heading: 0, radar: -1, hydrogen: fuel, quantum: 1, landed: false, coupled: true, boost: false, ...flight }, ...more, ...over })
  }
  return {
    send,
    hold: (s, flight, over) => { for (let i = 0; i < s * 20; i++) send(flight, over) },
    /** Changes speed at `rate` metres a second squared, after easing in as the thrusters do. */
    to(speed, rate, flight, over) {
      for (let k = 1; Math.abs(v - speed) > 1e-6; k++) {
        const step = Math.min(1, k / 6) * rate * 0.05
        v = v < speed ? Math.min(speed, v + step) : Math.max(speed, v - step)
        fuel -= 0.00001
        send(typeof flight === 'function' ? flight(v) : flight, over)
      }
    },
  }
}
function fresh(more) {
  const profile = m.newProfile('TEST_Ship', 'Test Ship')
  const learner = new m.ShipLearner(() => profile, () => {})
  return { profile, learner, ...pilot((f) => learner.add(f, 'daymar'), more) }
}
const stops = (s, rates, top = 500, flight, over) => { for (const r of rates) { s.to(top, 40, flight, over); s.hold(3, flight, over); s.to(0, r, flight, over); s.hold(1, flight, over) } }
const SPACE = m.rateKey('brake', 'space')

test('one braking promises nothing, and more of them raise the confidence', () => {
  const s = fresh()
  const levels = []
  for (let n = 0; n < 6; n++) { stops(s, [50]); levels.push(m.wayFor(s.profile, SPACE, 500)?.level ?? null) }
  assert.deepEqual(levels, [null, 'rough', 'fair', 'fair', 'good', 'good'])
  const e = m.wayFor(s.profile, SPACE, 500)
  assert(Math.abs(e.metres - 2500) < 200, `${e.metres} m`)
  assert(Math.abs(e.seconds - 10) < 1, `${e.seconds} s`)
  assert(e.most >= e.metres * 1.09, 'even a good estimate leaves room')
})
test('gentle braking does not teach a long way as normal, but keeps the estimate careful', () => {
  const s = fresh()
  stops(s, [50, 50, 50, 12, 14, 50, 10])
  const e = m.wayFor(s.profile, SPACE, 500)
  assert(e.metres < 2900, `${e.metres}`)
  assert.equal(e.level, 'rough')
  assert(e.most > 6000, `${e.most}`)
})
test('a speed never braked from gives no number', () => {
  const s = fresh()
  stops(s, [50, 50, 50, 50, 50], 200)
  assert(m.wayFor(s.profile, SPACE, 200))
  assert.equal(m.wayFor(s.profile, SPACE, 900), null)
  assert.equal(m.wayFor(s.profile, m.rateKey('brake', 'thick'), 200), null, 'nothing is assumed about air')
  assert.equal(m.wayFor(undefined, SPACE, 200), null)
  assert.equal(m.wayFor(s.profile, SPACE, 5000), null)
})
test('space, air and boost are learned apart', () => {
  const s = fresh()
  stops(s, [40, 40])
  stops(s, [80, 80], 500, { density: 1.2, altitude: 900, radar: 900 })
  stops(s, [120, 120], 500, { boost: true })
  const way = (key) => m.wayFor(s.profile, key, 500).metres
  assert(way(SPACE) > 1.7 * way(m.rateKey('brake', 'thick')))
  assert(way(m.rateKey('brake', 'thick')) > 1.3 * way(m.rateKey('brake', 'space', true)))
  assert(Math.abs(s.profile.top.space - 500) < 1)
})
test('damage, jumps, mode changes, hits, cars and holes teach nothing', () => {
  const bad = {
    hull: [{}, { hull: 0.5 }], thrusters: [{}, { thrusterLamp: 6 }], jump: [{}, { qt: { state: 4 } }], mode: [{}, { modeReady: false }],
    car: [{}, { vehicle: 2 }], dive: [{ altitude: 5000, radar: 4000, climb: -300 }, {}],
  }
  for (const [name, [flight, over]] of Object.entries(bad)) {
    const s = fresh()
    stops(s, [50, 50, 50], 500, flight, over)
    assert.deepEqual(s.profile.rates, {}, name)
  }
  const hit = fresh()
  hit.to(300, 40); hit.hold(3)
  hit.to(150, 50); hit.to(140, 50, {}, { hull: 0.95 }); hit.to(0, 50, {}, { hull: 0.95 })
  assert.equal(hit.profile.rates[SPACE], undefined, 'the run with the hit is dropped')
  const crash = fresh()
  crash.to(300, 40); crash.hold(3); crash.to(0, 9000)
  assert.equal(crash.profile.rates[SPACE], undefined)
})
test('a ship with new parts is learned again', () => {
  const s = fresh()
  stops(s, Array(14).fill(30))
  stops(s, Array(12).fill(60))
  const e = m.wayFor(s.profile, SPACE, 500)
  assert(Math.abs(e.metres - 2083) < 200, `${e.metres}`)
  assert(Object.values(s.profile.rates[SPACE]).every((l) => l.length <= 12))
})
test('drops, landings, hydrogen and quantum range', () => {
  const s = fresh()
  const down = (v) => ({ altitude: 3000, radar: 2000, climb: -v })
  stops(s, [15, 15, 15], 120, down)
  const e = m.wayFor(s.profile, m.rateKey('brake', 'down:daymar'), 120)
  assert(Math.abs(e.metres - 480) < 60, `${e.metres}`)
  assert.equal(s.profile.rates[m.rateKey('brake', 'space')], undefined, 'a drop is not level braking')
  s.to(60, 10, { altitude: 500, radar: 150 })
  s.to(2, 10, { altitude: 400, radar: 50, climb: -2 })
  s.hold(2, { altitude: 350, radar: 1, climb: -1.8 })
  s.hold(1, { altitude: 350, radar: 0, climb: 0, speed: 0, landed: true })
  assert.deepEqual(s.profile.landings, [{ sink: 1.8, speed: 60 }])
  assert(s.profile.hydrogen > 0 && s.profile.seconds > 50)
  for (let i = 0; i <= 100; i++) s.send({ quantum: 1 - i * 0.002, speed: 1e6 }, { qt: { state: 4, remaining: 2e10 - i * 1e8 } })
  s.send({}, { qt: { state: 2 } })
  assert.equal(s.profile.quantum.length, 1)
  assert(Math.abs(s.profile.quantum[0] - 5e10) < 1e8)
})

const known = fresh()
stops(known, Array(6).fill(50))
const at = (speed, flight = {}, over = {}) => ({ vehicle: 1, hull: 1, thrusterLamp: 1, flight: { speed, climb: 0, density: 0, radar: -1, landed: false, ...flight }, ...over })
const way = (metres, more = {}) => ({ metres, closing: 500, drift: 0, ...more })
const stage = (f, w, world) => m.brakeCue(known.profile, f, world, w)?.stage ?? null
test('the cue comes with room to spare, and only on the way there', () => {
  assert.equal(stage(at(500), way(20_000)), null)
  assert.equal(stage(at(500), way(6000)), 'soon')
  assert.equal(stage(at(500), way(3500)), 'now')
  assert.equal(stage(at(500), way(2000)), 'late')
  assert.equal(stage(at(500), way(3500, { closing: 100 })), null, 'flying past')
  assert.equal(stage(at(500), way(5000, { drift: 1400 })), 'now', 'a vague position calls earlier')
  assert.equal(stage(at(500), way(3500, { drift: 3000 })), null, 'a useless one does not call')
  assert.equal(stage(at(500), null), null)
  assert.equal(stage(at(500, {}, { hull: 0.6 }), way(3500)), null, 'a damaged ship is not the one that was learned')
  assert.equal(stage(at(500, { density: 1 }), way(3500)), null)
  assert.equal(stage(at(100, { altitude: 900, radar: 300, climb: -100 }), null, 'daymar'), null, 'no drop was learned')
})
test('a drop is judged by the ground below', () => {
  const s = fresh()
  stops(s, [10, 10, 10], 100, (v) => ({ altitude: 3000, radar: 2000, climb: -v }))
  const cue = (radar) => m.brakeCue(s.profile, at(100, { altitude: 3000, radar, climb: -100 }), 'daymar', null)
  assert.equal(cue(2500), null)
  assert.deepEqual([cue(700).stage, cue(700).ground], ['now', true])
  assert.equal(cue(300).stage, 'late')
})
test('closing speed needs a second of the same destination', () => {
  const c = new m.Closing()
  const got = []
  for (let i = 0; i < 8; i++) got.push(Math.round(c.update(i * 200, 'a', 10_000 - i * 100)))
  assert.deepEqual(got.slice(0, 4), [0, 0, 0, 0])
  assert.equal(got.at(-1), 500)
  assert.equal(c.update(1600, 'b', 50), 0)
})
test('the card always shows a range and how sure it is', () => {
  const cue = m.brakeCue(known.profile, at(500), undefined, way(3500))
  const text = renderToStaticMarkup(createElement(m.BrakeCueView, { cue })).replace(/<[^>]+>/g, '|')
  assert.match(text, /BEGIN DECELERATION/)
  assert.match(text, /Stop 2\.\d km–2\.\d km · to go 3\.5 km/)
  assert.match(text, /Good estimate · 6 earlier brakings/)
  assert.deepEqual([4837, 512, 47, 18_300].map(m.about), ['4.8 km', '510 m', '47 m', '18 km'])
})
test('profiles are kept, survive a restart, and can be turned off and forgotten', () => {
  const s = pilot(m.learnFrame)
  stops(s, [50, 50, 50])
  m.saveShips()
  const again = boot()
  assert(again.wayFor(again.useShips.getState().ships.TEST_Ship, SPACE, 500))
  assert.match(renderToStaticMarkup(createElement(again.ShipProfiles)), /Test Ship.*Stop in space, 400–0 m\/s/s)
  const rev = m.useShips.getState().rev
  m.useOverlayStore.getState().set({ learnShips: false })
  stops(s, [50])
  assert.equal(m.useShips.getState().rev, rev)
  m.forgetShip('TEST_Ship')
  assert.equal(kept.get('sc-nav-ships-v1'), '[]')
  kept.set('sc-nav-ships-v1', '[{"version":1,"id":"x","rates":{"a":null}}, 3]')
  assert.deepEqual(boot().useShips.getState().ships, {})
})
test('the new fields are read from the game', () => {
  const varint = (id, n) => [id * 8, n]
  const msg = (id, body) => [id * 8 + 2, body.length, ...body]
  const text = (id, s) => msg(id, [...Buffer.from(s)])
  const state = [...text(1, 'A'), ...text(2, 'B_C'), ...varint(4, 1), ...msg(7, varint(3, 5)), ...msg(8, msg(3, msg(5, varint(1, 1)))), ...msg(12, varint(1, 2))]
  const f = m.decodeFrame(Buffer.from([...msg(1, varint(1, 7)), ...msg(3, msg(2, state))]))
  assert.deepEqual([f.shipClass, f.thrusterLamp, f.flight.boost, f.modeReady, f.master], ['B_C', 5, true, false, 2])
})
