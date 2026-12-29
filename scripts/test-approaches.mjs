import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const { outputFiles } = await build({
  stdin: { contents: [...['data/stanton', 'nav/flight', 'nav/flightLab', 'nav/telemetry', 'nav/frames', 'nav/approach', 'nav/approachGuide', 'store/approachStore', 'store/measuredStore', 'store/markerStore', 'store/navStore', 'components/CardSlot', 'components/BrakeCue', 'nav/globeView'].map((n) => `export * from './src/${n}'`), "export { adviceFor, ApproachView } from './src/components/ApproachView'", "export { renderToStaticMarkup } from 'react-dom/server'", "export { createElement } from 'react'"].join('\n'), resolveDir: root },
  packages: 'external', jsx: 'automatic', bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.css': 'empty' },
})
const mod = { exports: {} }
new Function('module', 'require', outputFiles[0].text)(mod, createRequire(import.meta.url))
const m = mod.exports
global.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(root + 'public/data/systems/stanton.json', 'utf8')) })
await m.loadSystemDump('stanton')

const START = Date.UTC(2026, 11, 29)
const world = m.getBody('daymar') ?? m.getBodies().find((b) => b.kind === 'moon' && b.rotationSpeedHours)
const near = (a, b, slack, what) => assert(Math.abs(a - b) <= slack, `${what ?? ''} ${a} is not within ${slack} of ${b}`)
const siteKm = [0.6, -0.5, 0.62].map((v, _, all) => (v / Math.hypot(...all)) * (world.radiusKm + 0.4))
const site = { frame: 'ground', body: world.id, km: siteKm }
const straight = (plan = {}, more = {}) => m.straightApproach({ name: 'Test pad', system: 'stanton', site, siteFrom: 'fix', siteHeight: true, ...more }, { ...m.DEFAULT_PLAN, course: 60, slope: 8, length: 6000, hover: 40, ...plan })
const craft = (o, i, more = {}) => ({ at: START + i * 200, global: m.localKmToGlobal(m.positionAt(site, o), world, START + i * 200), drift: 0, ...more })

/** A landing as the game would report it: down a slope on heading 60, a stop over the pad, then straight down. */
function landing({ fixes = [0, 'parked'], slip = 0, circle = false, radar = (o) => o.u + 25 } = {}) {
  const samples = []
  let fix, t = START
  const step = (o, speed, climb, landed = false, mark) => {
    const global = m.localKmToGlobal(m.positionAt(site, o), world, t)
    if (mark) fix = { x: global[0], y: global[1], z: global[2], source: 'clipboard', at: t }
    const slid = slip * Math.min(1, samples.length / 500)
    samples.push({ fix, frame: { at: t, gameAt: t - START, sequence: t, actor: true, ship: 'Secret Ship', hull: 1, locations: [{ id: '', name: world.name }],
      flight: { speed, climb, heading: 60 + slid, altitude: 900 + o.u, radar: Math.max(0, radar(o)), landed, coupled: true, hydrogen: 1, quantum: 1, density: 0, g: 0 } } })
    t += 100
  }
  const along = (d, u) => ({ e: -Math.sin(Math.PI / 3) * d, n: -Math.cos(Math.PI / 3) * d, u })
  if (circle) for (let i = 0; i < 300; i++) step(along(1000 + i * 10, 1500), 100, 0)
  for (let i = 0, d = 6000; d > 0; i++) {
    const v = Math.max(8, Math.sqrt(2 * 1.4 * d))
    step(along(d, 40 + d * Math.tan((8 * Math.PI) / 180)), v / Math.cos((8 * Math.PI) / 180), -v * Math.tan((8 * Math.PI) / 180), false, fixes.includes(i))
    d -= v * 0.1
  }
  for (let u = 40; u > 0; u -= 0.3) step(along(0, u), 3, -3)
  for (let i = 0; i < 300; i++) step(along(0, 0), 0, 0, true, fixes.includes('parked') && i === 200)
  return m.labFlight(samples, 'stanton')
}

test('offsets from the touchdown go there and back, and follow the curve of the world', () => {
  for (const o of [{ e: 0, n: 0, u: 0 }, { e: 1200, n: -800, u: 300 }, { e: -15000, n: 9000, u: 4000 }]) {
    const back = m.offsetFrom(site, m.positionAt(site, o))
    for (const k of ['e', 'n', 'u']) near(back[k], o[k], 0.01, k)
  }
  near(m.surfaceBearingDeg(siteKm, m.positionAt(site, { e: 500, n: 500, u: 0 })), 45, 0.1)
  near(m.surfaceDistanceM(siteKm, m.positionAt(site, { e: 0, n: 9000, u: 0 }), Math.hypot(...siteKm)), 9000, 1)
})
test('a straight approach comes in on its heading and slope, and slows down on the way', () => {
  const a = straight()
  near(m.courseOf(a.gates[0], m.TOUCHDOWN), 60, 0.01)
  near((Math.atan2(a.gates[0].u - 40, 6000) * 180) / Math.PI, 8, 0.01)
  const speeds = m.speedsOf(a)
  assert(speeds.every((v, i) => !i || v < speeds[i - 1]), speeds.join())
  near(speeds[0], a.plan.speed, 0.01); near(speeds[4], 8, 0.01); near(speeds[5], 3, 0.01)
})
test('flown perfectly, the needles stay in the middle through every gate to the pad', () => {
  const a = straight(), guide = new m.ApproachGuide(a)
  const gates = new Set(), phases = []
  let i = 0, left = Infinity
  const path = [...a.gates, m.TOUCHDOWN]
  for (let g = 0; g < path.length - 1; g++) for (let k = 0; k < 1; k += 0.05) {
    const [p, q] = [path[g], path[g + 1]]
    const o = Object.fromEntries(['e', 'n', 'u'].map((x) => [x, p[x] + (q[x] - p[x]) * k]))
    const s = guide.update(craft(o, i++, { speed: 40, heading: 60, climb: -5, radar: 100, altitude: 900 + o.u }))
    if (phases.at(-1) !== s.phase) phases.push(s.phase)
    if (s.gate) gates.add(s.gate)
    near(s.toGo, m.lengths(a)[g] - m.reach(p, q) * k, 15, 'to go')
    if (s.right != null) near(s.right, 0, 0.5, 'right')
    if (s.above != null) near(s.above, 0, 2, 'above')
    if (s.heading != null && s.phase === 'final') near(s.heading, 60, 1, 'heading') // North turns a little over six kilometres.
    assert(s.toGo <= left + 0.5, `gets closer: ${left} to ${s.toGo}, ${s.phase} ${g} ${k}`); left = s.toGo
    assert(!s.unstable && s.near)
  }
  assert.deepEqual(phases, ['final', 'down'])
  assert.deepEqual([...gates], [2, 3, 4, 5])
  assert.equal(guide.update(craft(m.TOUCHDOWN, i, { landed: true, speed: 0 })).phase, 'landed')
})
test('being off the path is shown with the right sign, and the heading leads back', () => {
  const guide = new m.ApproachGuide(straight())
  const mid = { e: -Math.sin(Math.PI / 3) * 3000, n: -Math.cos(Math.PI / 3) * 3000, u: 40 + 3000 * Math.tan((8 * Math.PI) / 180) }
  // Flying 60 degrees, right is 150 degrees.
  const beside = { e: mid.e + Math.sin((150 * Math.PI) / 180) * 80, n: mid.n + Math.cos((150 * Math.PI) / 180) * 80, u: mid.u + 50 }
  const s = guide.update(craft(beside, 0, { speed: 80, heading: 60 }))
  near(s.right, 80, 1); near(s.above, 50, 2)
  assert(s.heading < 58 && s.heading > 30, `heads left: ${s.heading}`)
  assert.equal(m.adviceFor(s).text, 'LEFT 80 m · DOWN 50 m')
  // The gates are then to the left and lower down.
  assert(s.ahead[0].x < 0 && s.ahead[0].y < 0 && s.ahead[0].z > 0)
  assert.equal(guide.update(craft(beside, 1, { speed: 80, heading: 60, drift: 400 })).rough, true)
})
test('from far away it leads to the first gate, also from the wrong side', () => {
  const guide = new m.ApproachGuide(straight())
  const s = guide.update(craft({ e: 4000, n: 30_000, u: 5000 }, 0, { speed: 200, heading: 180 }))
  assert.equal(s.phase, 'join'); assert.equal(s.near, false); assert.equal(s.gate, 1)
  near(s.heading, m.surfaceBearingDeg(m.positionAt(site, { e: 4000, n: 30_000, u: 0 }), m.positionAt(site, straight().gates[0])), 0.5)
})
test('too far off close in means going around, and climbing away starts the missed approach', () => {
  const a = straight(), guide = new m.ApproachGuide(a)
  const at = (d, side, u) => ({ e: -Math.sin(Math.PI / 3) * d + Math.cos(Math.PI / 3) * side, n: -Math.cos(Math.PI / 3) * d - Math.sin(Math.PI / 3) * side, u })
  let i = 0, s
  for (let d = 1500; d > 900; d -= 50) s = guide.update(craft(at(d, 0, 40 + d * 0.14), i++, { speed: 50, heading: 60, climb: -7 }))
  for (let n = 0; n < 12; n++) s = guide.update(craft(at(850 - n * 5, 60, 150), i++, { speed: 50, heading: 60, climb: -7 }))
  assert(s.unstable); assert.equal(m.adviceFor(s).text, 'GO AROUND')
  for (let u = 150; u < 300; u += 10) s = guide.update(craft(at(700, 60, u), i++, { speed: 50, heading: 60, climb: 20 }))
  assert.equal(s.phase, 'missed'); assert.equal(s.heading, 60)
  assert.equal(m.adviceFor(s).text, 'CLIMB TO 500 m · HDG 060°')
  for (let u = 300; u < 520; u += 10) s = guide.update(craft(at(700, 60, u), i++, { speed: 50, heading: 60, climb: 20 }))
  assert.equal(s.phase, 'join')
})
test('levelling off early after a missed approach brings the gates back', () => {
  const guide = new m.ApproachGuide(straight()), at = (d, u, side = 0) => ({ e: -Math.sin(Math.PI / 3) * d + Math.cos(Math.PI / 3) * side, n: -Math.cos(Math.PI / 3) * d - Math.sin(Math.PI / 3) * side, u })
  let i = 0, s
  const fly = (o, climb) => (s = guide.update(craft(o, i++, { speed: 50, heading: 60, climb })))
  for (let d = 1500; d > 900; d -= 50) fly(at(d, 40 + d * 0.14), -7)
  for (let u = 170; u < 260; u += 2) fly(at(800, u), 10)
  assert.equal(s.phase, 'missed')
  // Five updates a second. A short pause in the climb changes nothing.
  for (let n = 0; n < 40; n++) fly(at(800, 258, 600), 0)
  for (let u = 260; u < 290; u += 2) fly(at(800, u, 600), 10)
  for (let n = 0; n < 40; n++) fly(at(800, 288, 600), 0)
  assert.equal(s.phase, 'missed')
  // Level, but bumpy.
  for (let n = 0; n < 20; n++) fly(at(800, 288 + (n % 2) * 3, 600), n % 2 ? 4 : -4)
  assert.equal(s.phase, 'join'); assert.equal(s.gate, 1); assert.equal(s.ahead.length, 5)
  for (let d = 6500; d > 4000; d -= 10) fly(at(d, 40 + d * Math.tan((8 * Math.PI) / 180)), -7)
  assert.equal(s.phase, 'final', 'and the next try is guided again')
})
test('the touchdown is no low clearance, but a ridge before the pad is', () => {
  const plain = m.approachFromFlight(landing({ radar: (o) => o.u + 2 }), { name: 'Plain' })
  assert(plain.own.clear.some((n) => n != null))
  assert(plain.own.clear.every((n) => n == null || n >= 40), plain.own.clear.join())
  const shown = (a) => { const guide = new m.ApproachGuide(a), out = []; for (let d = 5900, i = 0; d > 0; d -= 10) { const s = guide.update(craft({ e: -Math.sin(Math.PI / 3) * d, n: -Math.cos(Math.PI / 3) * d, u: 40 + d * Math.tan((8 * Math.PI) / 180) }, i++, { altitude: 940 + d * Math.tan((8 * Math.PI) / 180) })); if (s.clear != null) out.push(s.clear) } return Math.min(...out) }
  assert(shown(plain) >= 30, 'no warning on the card')
  const ridge = (o) => { const d = Math.hypot(o.e, o.n); return d > 150 && d < 400 ? 12 : o.u + 2 }
  const high = m.approachFromFlight(landing({ radar: ridge }), { name: 'Ridge' })
  assert.equal(Math.min(...high.own.clear.filter((n) => n != null)), 12)
  assert(shown(high) < 30, 'the card warns')
  // Down over the pad, but with something taller than it right beside.
  const wall = m.approachFromFlight(landing({ radar: (o) => (o.u > 20 && o.u < 30 ? 5 : o.u + 2) }), { name: 'Wall' })
  assert.equal(Math.min(...wall.own.clear.filter((n) => n != null)), 5)
})
test('a recorded landing gives the way that was flown', () => {
  const f = landing()
  const a = m.approachFromFlight(f, { name: 'Mine' })
  assert.equal(a.siteFrom, 'fix')
  const off = m.offsetFrom(a.site, siteKm)
  assert(Math.hypot(off.e, off.n, off.u) < 0.1)
  near(a.plan.course, 60, 1); near(a.plan.slope, 8, 1); near(a.plan.length, 6000, 200)
  assert(a.gates.length >= 3 && a.gates.length <= m.MAX_GATES, String(a.gates.length))
  assert.equal(a.gates[0].from, 'fix')
  const ideal = new m.ApproachGuide(straight())
  a.gates.forEach((g, i) => { const s = ideal.update(craft(g, i)); if (s.right != null) near(s.right, 0, 30, `gate ${i + 1}`); if (s.above != null) near(s.above, 0, 20, `gate ${i + 1} height`) })
  assert.equal(a.own.ship, 'Secret Ship'); assert.equal(a.own.altitude, 900)
  assert(a.own.clear.every((n) => n == null || n >= 40), a.own.clear.join())
  assert(m.speedsOf(a)[0] > 100)
  assert.deepEqual(m.parseApproach(JSON.parse(JSON.stringify(a))), a)
})
test('drift on the way in is taken out by the reading on the pad', () => {
  const f = landing({ slip: 6 })
  const a = m.approachFromFlight(f, { name: 'Mine' })
  const ideal = new m.ApproachGuide(straight())
  for (const g of a.gates.filter((g) => Math.hypot(g.e, g.n) < 1500)) { const s = ideal.update(craft(g, 0)); if (s.right != null) near(s.right, 0, 90) }
  assert(m.lengths(a)[0] > 5000)
})
test('an earlier circle is not part of the approach', () => {
  const a = m.approachFromFlight(landing({ circle: true, fixes: [0, 'parked'] }), { name: 'Mine' })
  near(a.plan.length, 6000, 250)
})
test('without a good position on the pad it asks for one', () => {
  assert.throws(() => m.approachFromFlight(landing({ fixes: [] }), { name: 'x' }), /showlocation while parked/)
  assert.throws(() => m.approachFromFlight({ ...landing(), events: [] }, { name: 'x' }), /No landing/)
})
test('nothing from telemetry is in a shared approach', () => {
  const one = m.approachFromFlight(landing(), { name: 'Mine' })
  const copy = m.shareable(one)
  assert.equal(typeof copy, 'object')
  assert(!('own' in copy) && copy.gates.every((g) => g.from === 'fix') && copy.siteFrom === 'fix')
  assert(!JSON.stringify(copy).includes('Secret'))
  assert.equal(copy.at % (24 * 3600_000), 0)
  // The numbers are worked out again from what is left.
  near(copy.plan.course, 60, 1)
  assert.notEqual(copy.plan.speed, one.plan.speed)
  m.parseApproach(copy)
  assert.match(m.shareable({ ...one, gates: one.gates.map((g) => ({ ...g, from: 'estimate' })) }), /at least once on the way in/)
  assert.match(m.shareable(straight({}, { siteFrom: 'estimate' })), /estimate/)
  assert.equal(typeof m.shareable(straight()), 'object')
})
test('a touchdown clicked on the globe uses the height over the ground', () => {
  const guide = new m.ApproachGuide(straight({}, { siteHeight: false }))
  const o = { e: -Math.sin(Math.PI / 3) * 3000, n: -Math.cos(Math.PI / 3) * 3000, u: 2000 }
  const s = guide.update(craft(o, 0, { heading: 60, radar: 500 }))
  assert(s.overGround); assert.equal(s.height, 500)
  assert.equal(new m.ApproachGuide(straight({}, { siteHeight: false })).update(craft(o, 0, {})).above, null)
})
test('in open space the same guidance works without a compass', () => {
  const spot = { frame: 'space', body: null, km: world.position.map((v, i) => v / 1000 + (i ? 0 : 20_000)) }
  const a = m.straightApproach({ name: 'Station', system: 'stanton', site: spot, siteFrom: 'map', siteHeight: true }, { ...m.DEFAULT_PLAN, course: 90, slope: 10, length: 4000, hover: 20 })
  const s = new m.ApproachGuide(a).update({ at: START, drift: 0, global: m.positionAt(spot, { e: -2000, n: 30, u: 20 + 2000 * Math.tan(Math.PI / 18) }).map((v) => v * 1000) })
  assert.equal(s.phase, 'final'); assert.equal(s.heading, null)
  near(s.right, -30, 1); assert(s.ahead[0].z > 0)
})
test('worlds with unknown rotation, damaged and newer files are refused', () => {
  assert.match(m.unusable({ ...site, frame: 'unturned' }), /turns/)
  const copy = () => JSON.parse(JSON.stringify(straight()))
  for (const spoil of [(a) => { a.gates = [] }, (a) => { a.gates[0].e = 'x' }, (a) => { a.site.km = [1] }, (a) => { a.missed = null }, (a) => { a.name = ' ' }, (a) => { a.system = 'terra' }, (a) => { a.plan.slope = null }, (a) => { a.site.frame = 'unturned' }]) {
    const a = copy(); spoil(a)
    assert.throws(() => m.parseApproach(a), /damaged/)
  }
  assert.throws(() => m.parseApproach({ ...copy(), version: 9 }), /newer/)
  assert.throws(() => m.parseApproach({}), /not a saved approach/)
  assert(!('extra' in m.parseApproach({ ...copy(), extra: 1 })))
})
test('the card draws every phase without broken numbers', () => {
  const guide = new m.ApproachGuide(straight())
  const g = straight().gates
  const cases = [craft({ e: -9000, n: -9000, u: 3000 }, 0, { heading: 200 }), craft(g[1], 1, { heading: 60 }), craft({ e: 5, n: 5, u: 20 }, 2, { heading: 60 }), craft(m.TOUCHDOWN, 3, { landed: true })]
  for (const c of cases) {
    const html = m.renderToStaticMarkup(m.createElement(m.ApproachView, { g: guide.update(c), speed: 60 }))
    assert(!/NaN|Infinity|undefined/.test(html), html.match(/.{40}(NaN|Infinity|undefined).{20}/)?.[0])
  }
})

test('only measured spots and map points can be shared, also from markers and from where the ship stands', () => {
  const now = Date.now(), at = (km, t = now) => { const [x, y, z] = m.localKmToGlobal(km, world, t); return { x, y, z, at: t } }
  const near10 = siteKm.map((v, i) => v + (i ? 0 : 0.01)), far = siteKm.map((v, i) => v + (i ? 0 : 0.2))
  const stand = (km, source, label) => m.useNavStore.setState({ ready: true, player: { ...at(km), source, label } })
  stand(siteKm, 'telemetry', 'TRACKING')
  assert.equal(m.siteHere().siteFrom, 'estimate')
  stand(siteKm, 'clipboard', 'FIXED')
  assert.equal(m.siteHere().siteFrom, 'fix')
  stand(near10, 'telemetry', 'TRACKING')
  const still = m.siteHere()
  assert.equal(still.siteFrom, 'fix', 'the reading still stands')
  near(Math.hypot(...still.site.km.map((v, i) => v - siteKm[i])), 0, 0.001, 'and it is the reading that is used')
  stand(far, 'telemetry', 'TRACKING')
  assert.equal(m.siteHere().siteFrom, 'estimate', 'moved on')

  const marker = (source, more) => ({ ...m.makePin(m.localKmToGlobal(siteKm, world, now), now, source, 'X', world), ...more })
  assert.equal(m.siteOfPlace(marker('/showlocation')).siteFrom, 'fix')
  assert.equal(m.siteOfPlace(marker('Estimated · TRACKING')).siteFrom, 'estimate')
  assert.equal(m.siteOfPlace(marker('Map location', { anchorId: 'pin:approach:1' })).siteFrom, 'estimate')
  assert.equal(m.siteOfPlace(marker('', { id: 'pin:crew:1' })), null, 'never where another player is')
  assert(m.fromTelemetry(m.approachPlace(straight({}, { siteFrom: 'estimate' }))), 'so it can not be the place of a report')
  assert(!m.fromTelemetry(m.approachPlace(straight())))
})
test('warnings leave the advice, needles and distance of an approach in sight', () => {
  const box = (el) => { const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((k) => Number(m.renderToStaticMarkup(el).match(new RegExp(`<rect[^>]* ${k}="([^"]+)"`))[1])); return { left: x, top: y, right: x + width, bottom: y + height } }
  const cue = box(m.createElement(m.BrakeCueView, { small: true, cue: { stage: 'late', away: 900, ground: false, stop: { metres: 1234, most: 1890, level: 'fair', runs: 4 } } }))
  const offer = box(m.createElement(m.CardSlot, { at: 'bottom', colour: 'red', title: 'SAFER ROUTE', lines: ['one', 'two', 'three'] }))
  const { x, y } = m.DISC
  for (const b of [cue, offer]) {
    assert(b.top >= y - 86 + 5, 'under the heading and speed')
    assert(b.bottom <= y + 95, 'over the side needle')
    assert(b.right <= x + 113, 'beside the height needle')
  }
  assert(cue.bottom < y - 20 && offer.top > y + 20, 'the middle stays free, and they never touch')
})
