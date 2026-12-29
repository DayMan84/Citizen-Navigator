import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (file) => JSON.parse(readFileSync(path.join(root, 'public/data', file), 'utf8'))
const names = ['nav/routePlan', 'nav/frames', 'nav/liveNav', 'nav/qtRoute', 'nav/spaceNav', 'data/stanton', 'data/ships', 'store/routeStore', 'store/navStore', 'store/dangerStore', 'store/overlayStore', 'hooks/useTelemetry']
const { outputFiles } = await build({
  stdin: { contents: names.map((n) => `export * from './src/${n}'`).join('\n'), resolveDir: root, loader: 'ts' }, define: { 'import.meta.env': '{"VITE_REPORT_URL":""}' },
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', alias: { '@': path.join(root, 'src') },
})
const saved = new Map()
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) }
globalThis.fetch = async (url) => ({ ok: true, json: async () => read(/ships/.test(url) ? 'ships.json' : /ores/.test(url) ? 'ores.json' : 'systems/stanton.json') })
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports
await m.loadSystemDump('stanton')
await m.loadFigures()

const { ships } = read('ships.json'), { ores } = read('ores.json')
// Worlds turn, so routes differ with the time of day. The clock only moves when a test moves it.
const TIMES = ['2026-12-29T11:23:00Z', '2026-12-29T00:00:00Z', '2026-12-29T17:40:00Z', '2026-12-30T04:22:00Z'].map(Date.parse)
const T = TIMES[0]
let clock = T
Date.now = () => clock
/** The same test at several times of day. */
const timed = (name, run) => { for (const t of TIMES) test(`${name}, ${new Date(t).toISOString().slice(0, 16)}`, () => { clock = t; return run() }) }
const place = (name) => m.getAllPlaces().find((p) => p.name === name) ?? assert.fail(name)
const at = (p, t = T) => m.currentGlobalPosition(p, t)
const gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
const stop = (p, extra) => ({ id: p.id, name: p.name, place: p, position: at(p), ...extra })
const TITAN = (fuel = 1) => m.driveFor(ships, 'AEGS_Avenger_Titan', fuel)
const input = (from, stops, extra = {}) => ({ from: Array.isArray(from) ? from : at(from), stops: stops.map((s) => (s.position && s.place ? s : stop(s))), system: 'stanton', now: T, drive: TITAN(), areas: [], ores, ...extra })
const plan = (i, mode, mix = m.DEFAULT_MIX) => m.planRoutes(i, mode, mix)[0]
let n = 0
const danger = (global, extra = {}) => ({ id: `a${++n}`, kind: 'pvp', system: 'stanton', body: null, km: global.map((v) => v / 1000), at: clock, lastAt: clock, gone: 0, ...extra })
const everus = place('Everus Harbor'), babbage = place('New Babbage'), hurston = place('Hurston')

/** A point on the longest leg. */
const along = (hops, from, f) => {
  const ends = [from, ...hops.map((h) => h.position)]
  const i = hops.map((_, k) => gap(ends[k], ends[k + 1])).reduce((best, v, k, all) => (v > all[best] ? k : best), 0)
  return ends[i].map((v, k) => v + (ends[i + 1][k] - v) * f)
}

test('a ship is known by its game code or its name, and never taken for a cousin', () => {
  assert.equal(m.findShip(ships, 'AEGS_Avenger_Titan').name, 'Avenger Titan')
  assert.equal(m.findShip(ships, 'Aegis Avenger Titan Renegade').name, 'Avenger Titan Renegade')
  assert.equal(m.findShip(ships, 'avenger titan').name, 'Avenger Titan')
  assert.equal(m.findShip(ships, undefined), undefined)
  assert.equal(m.driveFor(ships, 'Something Else', 1).from, 'typical')
  const own = m.driveFor(ships, 'AEGS_Avenger_Titan', 0.5, { speed: 3e8, fullM: 1e11 })
  assert.deepEqual([own.from, own.speed, own.rangeM], ['measured', 3e8, 5e10])
})
test('a longer jump always takes longer, with no step where the two sums meet', () => {
  const d = TITAN(), full = d.speed * d.loss
  assert(Math.abs(m.jumpS(full - 1, d) - m.jumpS(full + 1, d)) < 0.01)
  let last = 0
  for (let x = 1e5; x < 1e11; x *= 1.3) { const s = m.jumpS(x, d); assert(s > last); last = s }
})
test('every leg of every route can be flown: no world in the way, and it ends where it should', () => {
  for (const [a, b] of [['Everus Harbor', 'New Babbage'], ['Lorville', 'Orison'], ['Port Tressler', 'Shubin Mining Facility SAL-2'], ['Baijini Point', 'Yela'], ['New Babbage', 'Wikelo Emporium Dasi Station']]) {
    const i = input(place(a), [place(b)])
    for (const mode of m.MODES) {
      const r = plan(i, mode)
      let from = i.from
      for (const h of r.hops) {
        const hit = h.kind === 'jump' && !h.drop && m.getBodies().find((w) => ['planet', 'moon'].includes(w.kind) && w.id !== h.id && gap(from, w.position) > w.radiusKm * 1100 && gap(h.position, w.position) > w.radiusKm * 1100 && (() => {
          const d = h.position.map((v, k) => v - from[k]), t = Math.max(0, Math.min(1, d.reduce((s, v, k) => s + v * (w.position[k] - from[k]), 0) / d.reduce((s, v) => s + v * v, 0)))
          return gap(from.map((v, k) => v + d[k] * t), w.position) < w.radiusKm * 1000
        })())
        assert(!hit, `${a} to ${b}, ${mode}: ${hit?.name} blocks ${h.name}`)
        from = h.position
      }
      assert.equal(r.hops.at(-1).id, place(b).id)
      assert(Number.isFinite(r.seconds) && r.seconds > 0)
    }
  }
})
test('a planet right at the start of a long jump is in the way', () => {
  const from = at(place('Hurston')), out = [...from], far = [...from]
  out[0] += 1.15e6
  far[0] -= 4e10
  assert.equal(m.firstObstruction(out, far)?.name, 'Hurston')
  far[0] += 8e10
  assert.equal(m.firstObstruction(out, far), null)
})
test('no preference beats another at its own game', () => {
  // On the longest jump of the fastest route, and right where the trip starts.
  const areas = [danger(along(plan(input(everus, [babbage]), 'fastest').hops, at(everus), 0.5)), danger(at(everus))]
  const i = input(everus, [babbage], { areas })
  const by = Object.fromEntries(['fastest', 'efficient', 'cautious', 'stealth'].map((x) => [x, plan(i, x)]))
  for (const r of Object.values(by)) {
    assert(by.fastest.seconds <= r.seconds + 1e-6)
    assert(by.efficient.jumpM <= r.jumpM + 5e8)
    assert(by.cautious.risk <= r.risk + 1e-6)
    assert(by.stealth.busy <= r.busy + 1e-6)
  }
  // The one in the middle of the direct line can be avoided. The one where the trip starts can't.
  assert.deepEqual(by.fastest.areas.length, 2)
  assert.deepEqual(by.cautious.areas, [areas[1].id])
  assert(by.cautious.seconds > by.fastest.seconds)
})
test('danger counts most where a jump ends, less in passing or once it is old or quiet', () => {
  const a = [0, 0, 1e10], b = [1e10, 0, 1e10], mid = [5e9, 0, 1e10]
  const risk = (area, kind = 'jump') => m.legRisk({ from: a, to: b, kind }, m.placeAreas([area], 'stanton', T)).risk
  assert.equal(risk(danger(b)), 1)
  assert(risk(danger(mid)) > 0 && risk(danger(mid)) < 0.5)
  assert.equal(risk(danger(mid), 'fly'), 1)
  assert(risk(danger(b, { lastAt: T - 20 * 3600_000 })) < 0.7)
  assert(risk(danger(b, { gone: 1 })) < 0.5)
  assert.equal(risk(danger([5e9, 1e8, 1e10])), 0)
  assert.equal(risk(danger(b, { system: 'pyro' })), 0)
  assert.equal(risk(danger(b, { lastAt: T - 25 * 3600_000 })), 0)
  assert.deepEqual([0, 0.2, 0.5, 1].map(m.riskLevel), ['none', 'low', 'moderate', 'high'])
})
test('the player\'s own stops stay, in order', () => {
  const i = input(everus, [stop(place('Yela'), { stop: 'waypoint' }), stop(place('Daymar'), { stop: 'waypoint' }), babbage])
  for (const mode of m.MODES) {
    const ids = plan(i, mode).hops.map((h) => h.id)
    const order = [place('Yela').id, place('Daymar').id, babbage.id].map((id) => ids.indexOf(id))
    assert(order.every((v, k) => v >= 0 && (!k || v > order[k - 1])), mode)
  }
})
test('explorers and miners get a stop for a detour that is not absurd', () => {
  const i = input(everus, [babbage]), fast = plan(i, 'fastest')
  const sights = plan(i, 'explorer'), rocks = plan(i, 'mining')
  assert(sights.hops.some((h) => h.stop === 'sight') && rocks.hops.some((h) => h.stop === 'ore'))
  for (const r of [sights, rocks]) assert(r.seconds <= fast.seconds * 1.6 + 421)
  const one = plan({ ...i, ore: 'Agricium' }, 'mining').hops.find((h) => h.stop === 'ore')
  assert.match(one.note, /^Agricium/)
  assert(!plan({ ...i, seen: new Set(sights.hops.map((h) => h.id)) }, 'explorer').hops.some((h) => h.stop && sights.hops.some((s) => s.stop && s.id === h.id)))
})
test('daylight says how long to wait, and is light on arrival', () => {
  let waited = 0
  for (let h = 0; h < 12; h++) {
    const now = T + h * 3600_000
    const r = plan({ ...input(at(everus, now), [{ ...stop(babbage), position: at(babbage, now) }]), now }, 'daylight')
    assert(r.sun.up && r.sun.changeS > 600, `${h}`)
    if (r.waitS) waited++
  }
  assert(waited > 0 && waited < 12, `${waited}`)
  assert.equal(plan(input(babbage, [everus]), 'daylight').sun, null)
})
test('a tank that is too empty gets a stop at a pump that it can reach', () => {
  const far = place('Shubin Mining Facility SAL-2'), from = place('Port Tressler')
  const full = plan(input(from, [far]), 'fastest')
  assert(!full.dry && !full.hops.some((h) => h.stop === 'fuel'))
  const low = plan(input(from, [far], { drive: TITAN(0.4) }), 'fastest')
  assert(!low.dry && low.hops.some((h) => h.stop === 'fuel'))
  assert(plan(input(from, [far], { drive: TITAN(0) }), 'fastest').hops[0].stop === 'fuel' || plan(input(from, [far], { drive: TITAN(0) }), 'fastest').dry)
})
test('a place in open space far from any marker is passed by a jump that is left early', () => {
  const a = at(everus), b = place('microTech').position, goal = a.map((v, k) => v + (b[k] - v) * 0.45 + (k === 2 ? 2e7 : 0))
  const r = plan(input(everus, [{ id: 'pin:x', name: 'Wreck', position: goal, place: { id: 'pin:x', name: 'Wreck', kind: 'poi', position: goal } }]), 'fastest')
  assert(r.hops.at(-1).drop && r.flyM < 1e9, JSON.stringify(r.hops.map((h) => [h.name, h.drop])))
})

const nav = () => m.useNavStore.getState()
const fly = (p, label = 'TRACKING', source = 'telemetry') => { clock += 5000; const [x, y, z] = Array.isArray(p) ? p : at(p, clock); nav().setPlayer({ x, y, z, at: clock, source, label }) }
timed('the route picked is followed hop by hop, past the player\'s stops, and dropped when the goal changes', () => {
  nav().clearRoute()
  fly(everus)
  nav().setRouteFromPlaces([place('Yela'), babbage])
  const i = m.planInput(), r = m.planRoutes(i, 'explorer', m.DEFAULT_MIX)[0]
  m.follow(r, i)
  assert(nav().qtPlan.chosen)
  const targets = () => m.remainingTargets(nav().waypoints, nav().destination, nav().qtPlan).map((t) => t.id)
  assert.deepEqual(targets(), r.hops.map((h) => h.id))
  const yela = r.hops.findIndex((h) => h.id === place('Yela').id)
  fly(r.hops[0].id === place('Yela').id ? place('Yela') : m.getBody(r.hops[0].id))
  assert.deepEqual(targets(), r.hops.slice(1).map((h) => h.id))
  fly(place('Yela'))
  assert.deepEqual(targets(), r.hops.slice(yela + 1).map((h) => h.id))
  assert.equal(nav().waypoints.length, 0)
  // Losing the position does not lose the route.
  m.useNavStore.setState({ player: null, track: [], qtPlan: null })
  fly(place('Yela'))
  assert(nav().qtPlan.chosen)
  nav().setDestinationFromPlace(place('Orison'))
  assert(!nav().chosen && !nav().qtPlan.chosen)
})
test('the space view steers for the picked route and not for a drop-out of its own', () => {
  const a = at(everus), b = place('microTech').position, goal = a.map((v, k) => v + (b[k] - v) * 0.45 + (k === 2 ? 2e7 : 0))
  const via = place('Crusader')
  const legs = [{ id: via.id, name: via.name, place: via, position: via.position, role: 'qt', distanceM: 1e10 }, { id: 'pin', name: 'Pin', position: goal, role: 'destination', distanceM: 1e10 }]
  assert.equal(m.steerLeg(legs, a, T, true).leg.id, via.id)
  assert.notEqual(m.steerLeg(legs.slice(1), a, T, true).leg.id, 'pin')
})

const report = (...areas) => m.useDanger.setState({ areas })
const middle = (a, b, f = 0.5) => at(a, Date.now()).map((v, k) => v + (at(b, Date.now())[k] - v) * f)
timed('a route that uses one marker twice keeps the stop in between', () => {
  nav().clearRoute()
  fly(everus)
  nav().setDestinationFromPlace(place('Shubin Mining Facility SAL-2'))
  const om = m.getBody('daymar__om-1'), sight = m.getBody('daymar__attritus-olp'), goal = nav().destination
  const hop = (p, extra) => ({ id: p.id, name: p.name, position: at(p, clock), role: 'qt', distanceFromPrev: 0, qtMarker: true, ...extra })
  const route = (...hops) => nav().chooseRoute({ ...nav().qtPlan, chosen: true, hops: [{ ...hop(everus), id: 'you', role: 'start' }, ...hops, hop(m.getBody(goal.id))] })
  const left = () => nav().qtPlan.hops.slice(1, -1).map((h) => h.id)
  route(hop(om), hop(sight, { stop: 'sight', role: 'waypoint' }), hop(om))
  fly(om)
  assert.deepEqual(left(), [sight.id, om.id])
  fly(om)
  assert.deepEqual(left(), [sight.id, om.id], 'still at the marker')
  fly(sight)
  assert.deepEqual(left(), [om.id])
  // Coming near a world does not tick off a stop on it.
  const daymar = place('Daymar')
  fly(om)
  route(hop(sight, { stop: 'sight', role: 'waypoint' }), hop(daymar))
  assert.deepEqual(left(), [sight.id, daymar.id])
})
timed('without auto-advance, the player ticks off their own stops', () => {
  nav().clearRoute()
  fly(everus)
  nav().setRouteFromPlaces([place('Yela'), babbage])
  const i = m.planInput()
  m.follow(plan(i, 'fastest'), i)
  m.useNavStore.setState({ autoAdvance: false })
  try {
    fly(place('Yela'))
    assert.equal(nav().waypoints.length, 1)
    assert(nav().qtPlan.chosen && nav().qtPlan.hops.some((h) => h.id === place('Yela').id))
  } finally { m.useNavStore.setState({ autoAdvance: true }) }
})
timed('new danger on the way brings a safer route, once, and only if it is on the way', () => {
  report()
  nav().clearRoute()
  const stopRouting = m.startRouting()
  try {
    const offer = () => m.useRoutes.getState().offer
    const here = at(everus, Date.now())
    const onWay = (f) => danger(along(nav().qtPlan.hops.slice(1), here, f))
    fly(everus)
    nav().setDestinationFromPlace(babbage)
    const old = onWay(0.5)
    nav().clearRoute()
    report(old)
    nav().setDestinationFromPlace(babbage)
    assert.equal(offer(), null, 'known when the route was set')
    report(old, danger(at(place('Yela'))))
    assert.equal(offer(), null, 'not on the way')
    const fresh = onWay(0.4)
    report(old, fresh)
    assert(offer().route, JSON.stringify(offer()))
    assert.deepEqual(offer().ids, [fresh.id])
    assert(m.answerOffer(true))
    assert(nav().chosen && nav().qtPlan.hops.length > 2)
    assert.equal(offer(), null)
    m.checkRoute()
    assert.equal(offer(), null, 'not asked twice')

    // Right at the destination there is no way round.
    nav().chooseRoute(null)
    report(old, fresh, danger(at(babbage, Date.now())))
    assert(!offer().route && /No safer/.test(offer().lines.join()))
    m.answerOffer(false)

    // Turned off, or changing by itself.
    m.useRoutes.setState({ reroute: 'off' })
    const next = onWay(0.6)
    report(old, next)
    assert.equal(offer(), null)
    m.useRoutes.setState({ reroute: 'auto' })
    m.checkRoute()
    assert(nav().chosen && offer().title === 'Route changed')
    m.answerOffer(true)
    // It goes when the report does.
    m.useRoutes.setState({ reroute: 'ask' })
    nav().chooseRoute(null)
    report(onWay(0.7))
    assert(offer())
    report()
    assert.equal(offer(), null)
  } finally { stopRouting() }
})
timed('in the middle of a jump, the new way starts where the jump ends', () => {
  report()
  nav().clearRoute()
  const stopRouting = m.startRouting(), yela = place('Yela')
  try {
    fly(everus)
    nav().setRouteFromPlaces([yela, babbage])
    m.useTelemetry.setState({ frame: { qt: { state: 4, target: { id: '', name: 'Yela' } } } })
    fly(middle(everus, yela, 0.3), 'QUANTUM')
    report(danger(middle(yela, babbage)))
    const { offer } = m.useRoutes.getState()
    assert(offer?.route, JSON.stringify(offer))
    m.answerOffer(true)
    assert.equal(nav().qtPlan.hops[1].id, yela.id)
    assert(nav().qtPlan.hops.length > 3)
    // Danger where this jump ends can only be pointed out.
    report(danger(at(yela, Date.now())))
    const news = m.useRoutes.getState().offer
    assert(!news.route && /jump leads there/.test(news.lines.join()))
  } finally { stopRouting(); m.useTelemetry.setState({ frame: undefined }) }
})
timed('with the switch on, a new destination gets the preferred route at once', () => {
  report()
  nav().clearRoute()
  m.useRoutes.setState({ always: true, prefer: 'explorer' })
  const stopRouting = m.startRouting()
  try {
    fly(everus)
    nav().setDestinationFromPlace(babbage)
    assert(nav().chosen?.hops.some((h) => h.stop === 'sight'))
  } finally { stopRouting(); m.useRoutes.setState({ always: false, prefer: 'fastest' }) }
})
