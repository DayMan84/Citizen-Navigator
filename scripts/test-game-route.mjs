import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
async function load(contents) {
  const { outputFiles } = await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', alias: { '@': path.join(root, 'src') } })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
  return mod.exports
}
let system = 'pyro'
globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(path.join(root, `public/data/systems/${system}.json`), 'utf8')) })
const m = await load(['nav/gameRoute', 'nav/telemetry', 'nav/frames', 'data/stanton', 'data/gameCodes', 'store/navStore'].map((n) => `export * from './src/${n}'`).join('\n'))
const { GameLogWatcher } = await load("export * from './electron/services/gameLogWatcher'")
const use = async (id) => { system = id; await m.loadSystemDump(id) }
const place = (name) => m.getAllPlaces().find((p) => p.name === name)
const size = (v) => Math.hypot(...v), minus = (a, b) => a.map((v, i) => v - b[i])

const T = Date.now(), SHIP = 'RSI_Test_Ship_77'
/** Reads lines as the game writes them, and returns what the app is told. */
function log(lines, w = new GameLogWatcher()) {
  const seen = []
  w.onEvent = (e) => seen.push(e)
  for (const text of lines) w.parseLine(`<${new Date().toISOString()}> [Notice] ${text} [Team_CGP4][QuantumTravel]`)
  w.flushPending()
  w.stop()
  return seen.filter((e) => e.type.startsWith('route'))
}
const nav = (text) => `<Calculate Route> [ItemNavigation][CL][1] | NOT AUTH | ${SHIP}[77]|CSCItemNavigation::${text}`
const pick = (id, start, fuel, ...extra) => [nav(`OnPlayerSelectedQuantumTarget|Player has selected point ${id} as their destination, routing locally`),
  nav(`CalculateRoute|Projected Start Location is ${start} for route to destination ${id}`), ...extra.map(nav), nav(`CalculateRoute|Successfully calculated route to ${id} fuel estimate ${fuel}`)]
const round = (from, to) => `ProcessNextNodeForRouteRecursive|Found obsruction while routing from ${from} to ${to} Routing around Obstructing Entity 5`

test('a destination that is only a number in the log gets its name from the way round a world', async () => {
  await use('pyro')
  const [e] = log(pick(4001, 'Pyro IV', 2020503.75, round('Pyro IV', 'Pyro-Stanton Jump Point')))
  assert.deepEqual([e.place, e.name, e.start, e.fuel, e.picked], ['4001', 'Pyro-Stanton Jump Point', 'Pyro IV', 2020503.75, true])
  assert.equal(m.routePlace(e, null, T).id, 'jump-stanton')
})
test('the log names worlds by number while the game loads', async () => {
  const w = new GameLogWatcher()
  const names = { pyro1: 'Pyro I', pyro2: 'Monox', pyro5: 'Pyro V', pyro5a: 'Ignis', pyro5f: 'Vuur', pyro6: 'Terminus' }
  const codes = Object.keys(names)
  log(codes.map((c, i) => `<Planet Update Branch Inputs> Planet '${c}' (entity ${900 + i}) first update: tech type 0`), w)
  codes.forEach((c, i) => assert.equal(m.routePlace(log(pick(900 + i, 'Pyro', 5), w)[0], null, T)?.name, names[c]))
  for (const [code, name] of Object.entries({ RR_P6_LEO: 'Ruin Station', RR_P3_LEO: 'Orbituary', LOC_RR_P2_L4: 'Checkmate', rs_ext_pyro6_l5: 'Megumi Refueling', RR_JP_PyroStanton: 'Stanton Gateway' })) assert.equal(m.placeFromCode(code)?.name, name)
  for (const code of ['Pyro2_Outpost_col_m_scrp_indy_001', 'pyro9', 'pyro1a', 'nyx1']) assert.equal(m.placeFromCode(code), undefined, code)
})
test('without a name, the fuel estimate tells how far it is and so which place it is', async () => {
  await use('pyro')
  const at = (name) => m.currentGlobalPosition(place(name), T)
  const route = (from, to, id, units = 22) => log(pick(id, from, (units * 1e-6 * size(minus(at(to), at(from)))).toFixed(6)))[0]
  // A ship never seen before gives nothing away.
  const first = route('Monox', 'Terminus', 1, 35)
  assert.equal(m.routePlace(first, null, T), undefined)
  m.routeSet(first, undefined, null, T)
  // The jump says where it went, and from then on the ship is known.
  m.routeJump(place('Terminus'))
  const again = (from, to, id) => route(from, to, id, 35)
  for (const name of ['Pyro I', 'Bloom', 'Terminus', 'Stanton Jump Point', 'Nyx Jump Point', 'Checkmate']) {
    assert.equal(m.routePlace(again('Pyro IV', name, 2), null, T)?.name, name)
  }
  // From open space it takes the position, and a length that fits nothing names nothing.
  const open = { ...again('Pyro IV', 'Bloom', 3), start: 'Pyro' }
  assert.equal(m.routePlace(open, null, T), undefined)
  assert.equal(m.routePlace(open, at('Pyro IV'), T).name, 'Bloom')
  assert.equal(m.routePlace({ ...open, fuel: open.fuel * 1.01, start: 'Pyro IV' }, null, T), undefined)
  // The usual drives are tried for a ship that has not jumped yet.
  assert.equal(m.routePlace({ ...route('Pyro IV', 'Nyx Jump Point', 5), ship: 'new' }, null, T)?.id, 'jump-nyx')
  // Another drive in the same ship no longer fits.
  assert.equal(m.routePlace(route('Pyro IV', 'Bloom', 4, 21), null, T), undefined)
})
test('a number stands for the same place once the ship has been there', async () => {
  await use('pyro')
  const route = log(pick(7007, 'Pyro', 20000))[0], goal = place("Sacren's Plot")
  m.routeSet(route, undefined, null, T)
  m.routeJump(goal)
  assert.equal(m.routePlace(route, null, T), undefined)
  m.routeDone()
  assert.equal(m.routePlace(route, null, T), goal)
})
test('a new destination without a name takes the old one off, and never the own route', async () => {
  await use('pyro')
  const s = () => m.useNavStore.getState()
  s().setGameRoute([place('Bloom')], true)
  assert.deepEqual([s().lead, s().destination.name], ['game', 'Bloom'])
  s().setGameUnknown()
  assert.deepEqual([s().destination, s().gameUnknown], [null, true])
  s().setGameRoute([place('Terminus')], true)
  assert.deepEqual([s().destination.name, s().gameUnknown], ['Terminus', false])
  s().setDestinationFromPlace(place('Monox'))
  s().setGameUnknown()
  assert.equal(s().destination.name, 'Monox')
})
test('cancelling the route in the star map clears it', () => {
  const seen = log([...pick(1, 'Monox', 5)]), w = new GameLogWatcher()
  assert.deepEqual(seen.map((e) => e.type), ['route-destination'])
  log(pick(1, 'Monox', 5), w)
  assert.deepEqual(log(['<CMapDisplayStarMap::CancelQuantumRoute> We are requesting a cancellation of the quantum route'], w).map((e) => e.type), ['route-cleared'])
})
test('a jump keeps its name and its place on the map when the game freezes or leaves the name out', async () => {
  await use('pyro')
  const goal = place('Stanton Jump Point'), target = { id: '', name: 'Pyro-Stanton Jump Point' }, end = m.currentGlobalPosition(goal, T)
  const from = m.currentGlobalPosition(place('Pyro IV'), T).map((v, i) => v + [0, 0, 2e6][i]), far = size(minus(end, from))
  const jump = new m.JumpTarget(), tracker = new m.Tracker()
  const step = (ms, share, named, state = 4) => {
    const at = T + ms, qt = { state, calibration: 0, spool: 0, target: named ? target : undefined, remaining: state === 4 ? far * (1 - share) : undefined }
    qt.target = jump.update(qt, at)
    return tracker.update({ at, gameAt: at, sequence: ms, actor: true, vehicle: 1, ship: 'x', locations: [], qt, flight: { speed: 0, climb: 0, heading: 0, density: 0, coupled: true, landed: false } },
      ms ? null : { x: from[0], y: from[1], z: from[2], at, source: 'clipboard' }, m.resolve(qt.target))
  }
  step(0, 0, true, 1)
  for (let i = 1; i <= 10; i++) assert.equal(step(i * 200, (i - 1) / 100, true).confidence, 'QUANTUM')
  // The game stands still for five seconds and then sends no name any more.
  tracker.lose(T + 2000)
  const back = step(7000, 0.5, false)
  assert.equal(back.confidence, 'QUANTUM')
  assert(Math.abs(size(minus(back.pos, from)) - far / 2) < 1e4)
  // A new jump is not the old one.
  assert.equal(new m.JumpTarget().update({ state: 4, remaining: 5e7 }, T), undefined)
  step(7200, 0, false, 1)
  assert.equal(jump.update({ state: 4, remaining: 5e7 }, T + 7400), undefined)
})
test('a jump the game never names is called after the route from the log', async () => {
  await use('pyro')
  const goal = place('Stanton Jump Point'), [route] = log(pick(4001, 'Pyro IV', 2020503.75, round('Pyro IV', 'Pyro-Stanton Jump Point')))
  m.routeSet(route, goal, null, T)
  const jump = new m.JumpTarget()
  assert.equal(jump.update({ state: 4, remaining: 9.1e10 }, T)?.id, goal.id)
  assert.equal(jump.update({ state: 4, remaining: 1e6 }, T + 200)?.id, goal.id)
  // Further than the whole route is some other jump.
  assert.equal(new m.JumpTarget().update({ state: 4, remaining: 2e11 }, T), undefined)
})
