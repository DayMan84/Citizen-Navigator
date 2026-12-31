import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import * as THREE from 'three'
import { pretendFlight } from './pretend-flight.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const names = ['data/stanton', 'nav/flight', 'nav/frames', 'nav/flightLab', 'replay/track', 'replay/cameras', 'replay/facets', 'replay/recap', 'replay/webm', 'replay/demo', 'replay/ships']
const { outputFiles } = await build({
  stdin: { contents: names.map((n) => `export * from './src/${n}'`).join('\n') + `\nexport { titleStep } from './src/replay/picture'`, resolveDir: root },
  packages: 'external', bundle: true, platform: 'node', format: 'cjs', write: false,
})
const mod = { exports: {} }
new Function('module', 'require', outputFiles[0].text)(mod, createRequire(import.meta.url))
const m = mod.exports
global.fetch = async () => ({ ok: true, json: async () => JSON.parse(readFileSync(root + 'public/data/systems/stanton.json', 'utf8')) })
await m.loadSystemDump('stanton')

const flight = m.demoFlight()
const track = m.trackOf(flight)
const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
const every = (step, check) => { for (let t = 0; t <= track.duration; t += step) check(t, m.poseAt(track, t)) }

test('the demonstration is a proper saved flight that ends on its outpost', () => {
  assert.equal(m.parseFlight(JSON.parse(JSON.stringify(flight))).id, m.DEMO_ID)
  const end = m.poseAt(track, track.duration), place = m.getBodyPois('hurston').find((p) => p.name === 'HDMS Edmond')
  assert(apart(m.globalToLocalKm(end.global, end.body, end.at), place.localKm) < 0.05)
})
test('measured, estimated and unknown times are told apart, and cover the whole flight', () => {
  let end = 0
  for (const s of track.spans) { assert.equal(s.from, end); assert(s.to > s.from); end = s.to }
  assert.equal(end, track.duration)
  assert(!track.spans.some((s) => s.kind === 'measured'), 'only a moment is measured, never a stretch')
  for (const fix of flight.fixes) assert.equal(m.poseAt(track, fix.t).certainty, 'measured')
  every(500, (t, p) => { if (p.certainty === 'measured') assert(flight.fixes.some((f) => Math.abs(f.t - t) <= m.FIX_SHOWN_MS)) })
  assert.equal(m.poseAt(track, 250_000).certainty, 'unknown')
  assert.equal(m.poseAt(track, 150_000).certainty, 'quantum')
  assert.equal(m.poseAt(track, 20_000).certainty, 'tracking')
})
test('the same moment always looks the same, whichever way it was reached', () => {
  const again = m.trackOf(structuredClone(flight))
  for (const t of [400_000, 90_500, 33_333, 250_000]) m.poseAt(again, t)
  every(7919, (t, p) => assert.deepEqual(m.poseAt(again, t), p))
})
test('the ship faces its compass heading and its way through space', () => {
  const p = m.poseAt(track, 45_000)
  const local = m.globalToLocalKm(p.global, p.body, p.at), ahead = m.globalToLocalKm(p.global.map((v, i) => v + p.forward[i] * 1000), p.body, p.at)
  const off = Math.abs(((m.surfaceBearingDeg(local, ahead) - m.readingAt(flight, 45_000, 'heading') + 540) % 360) - 180)
  assert(off < 1, `${off} degrees off`)
  const q = m.poseAt(track, 150_000)
  assert(m.dot(q.forward, m.unit(m.getBody('hurston').position.map((v, i) => v - q.global[i]))) > 0.999)
  every(1000, (t, x) => { assert(Math.abs(m.len(x.forward) - 1) < 1e-6 && Math.abs(m.len(x.up) - 1) < 1e-6, String(t)); assert(Math.abs(x.bank) < 0.8) })
})
test('a heading of 359 turns to 1 the short way', () => {
  const f = { ...flight, samples: [{ t: 0, heading: 359 }, { t: 1000, heading: 1 }] }
  assert(Math.abs(m.readingAt(f, 500, 'heading') % 360) < 1e-9)
  assert.equal(m.readingAt(f, 60_000, 'heading'), null)
})
test('the ground is where the radar says, and never above the ship', () => {
  every(500, (t, p) => {
    if (p.groundKm == null) return
    const r = m.len(p.global.map((v, i) => v - p.body.position[i])) / 1000
    assert(p.groundKm < r, `${t}`)
    if (p.height < 1000) assert(Math.abs((r - p.groundKm) * 1000 - p.height) < 90, `${t}: ${(r - p.groundKm) * 1000} against ${p.height}`)
  })
})
test('every camera sees the ship, and none is under the ground', () => {
  for (const kind of ['chase', 'orbit', 'ground', 'cockpit']) every(1700, (t, p) => {
    const s = m.shotOf(track, p, kind, 30, m.NO_AIM, t)
    assert([...s.eye, ...s.look, ...s.up, s.fov].every(Number.isFinite), `${kind} ${t}`)
    const look = m.unit(s.look.map((v, i) => v - s.eye[i]))
    if (s.kind !== 'cockpit') assert(m.dot(look, m.unit(s.eye.map((v) => -v))) > 0.75, `${kind} ${t} looks away`)
    if (p.groundKm != null && kind !== 'cockpit') {
      const r = m.len(p.global.map((v, i) => v + s.eye[i] - p.body.position[i])) / 1000
      assert(r > p.groundKm - 0.25, `${kind} ${t} is ${(p.groundKm - r) * 1000} m down`)
    }
  })
  assert.equal(m.shotOf(track, m.poseAt(track, 20_000), 'ground', 30, m.NO_AIM, 0).kind, 'ground')
  assert.equal(m.shotOf(track, m.poseAt(track, 150_000), 'ground', 30, m.NO_AIM, 0).kind, 'chase')
})
test('the ground camera stands still on the ground while a world turns', () => {
  const at = (t) => { const p = m.poseAt(track, t), s = m.shotOf(track, p, 'ground', 30, m.NO_AIM, 0); return m.globalToLocalKm(p.global.map((v, i) => v + s.eye[i]), p.body, p.at) }
  assert(apart(at(29_000), at(40_000)) < 1e-4)
})
test('the drawn ground is found to the centimetre', () => {
  for (const [across, down] of [[384, 192], [64, 64]]) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1, across, down), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
    for (let i = 0; i < 60; i++) {
      const dir = new THREE.Vector3(Math.sin(i * 7.1), Math.cos(i * 3.3) * 1.2, Math.sin(i * 1.7 + 1)).normalize()
      const hit = new THREE.Raycaster(new THREE.Vector3(), dir).intersectObject(ball)[0]
      assert(Math.abs(hit.distance - m.facetRadius(dir.toArray(), across, down)) < 1e-6, `${i}: ${hit.distance} ${m.facetRadius(dir.toArray(), across, down)}`)
    }
  }
})
test('graphs break where nothing was recorded, and leave out quantum travel', () => {
  const near = (list, t) => list[m.lastAt(list, t)]
  assert.equal(near(track.speed, 250_000).v, null)
  assert.equal(near(track.speed, 150_000).v, null)
  assert(near(track.speed, 60_000).v > 100)
  assert(near(track.altitude, 60_000).v != null)
})
test('damage in small steps is one mark', () => {
  const f = { ...flight, events: [], samples: [[0, 1], [1000, 0.9], [1500, 0.7], [9000, 0.7], [20_000, 0.5]].map(([t, hull]) => ({ t, hull })) }
  assert.deepEqual(m.trackOf(f).marks.map((x) => [x.t, x.detail]), [[1000, 'hull 100% to 70%'], [20_000, 'hull 70% to 50%']])
})
test('the recap is short, in order, shows nothing twice and has the big moments', () => {
  const film = m.recapOf(track)
  assert(film.length > 40_000 && film.length < 150_000, `${film.length}`)
  const inner = film.scenes.slice(1, -1)
  inner.forEach((s, i) => { assert(s.to > s.from); if (i) assert(s.from >= inner[i - 1].to - 1, `scene ${i}`) })
  const said = film.scenes.map((s) => `${s.title?.kicker ?? ''} ${s.title?.title ?? ''} ${s.caption ?? ''}`).join('\n')
  for (const word of ['FLIGHT RECAP', 'Takeoff', 'Quantum travel to Hurston', 'Damage', 'PLANET Hurston', 'END OF FLIGHT', 'Top speed']) assert(said.includes(word), `${word} is missing from\n${said}`)
  for (let ms = 0; ms < film.length; ms += 250) {
    const f = m.filmAt(film, ms)
    if (!m.legAt(track, f.t)) assert.notEqual(m.poseAt(track, f.t).certainty, 'unknown', `${ms}`)
  }
  assert.equal(m.filmAt(film, film.length).left, 0)
})
test('odd flights still play: only fixes, only instruments, or almost nothing', () => {
  const only = (part) => m.trackOf({ ...flight, fixes: [], samples: [], events: [], ...part })
  const fixes = only({ fixes: flight.fixes })
  assert.equal(m.poseAt(fixes, 60_000).certainty, 'unknown')
  assert(m.recapOf(fixes).scenes.length >= 2)
  const blind = only({ samples: flight.samples.map(({ est: _, ...s }) => s) })
  assert.equal(m.poseAt(blind, 5000), null)
  assert(m.recapOf(blind).length > 0)
  assert(m.recapOf(only({})).length > 0)
})
test('titles come and go with the timing of the title window', () => {
  assert.equal(m.titleStep(0, 'name'), 0)
  assert.equal(m.titleStep(2500, 'name'), 1)
  assert(m.titleStep(5400, 'kicker') < 0.7)
  assert.equal(m.titleStep(5500, 'kicker'), 0)
  assert.equal(m.titleStep(2500, 'name', true), 1)
})
test('ship names find a shape', () => {
  assert.equal(m.shapeOf('Drake Cutlass Black').id, 'cutlass')
  assert.equal(m.shapeOf('Drake Cyclone RC').id, 'rover')
  assert.equal(m.shapeOf(null).id, 'person')
  assert.equal(m.shapeOf(undefined).id, 'ship')
})
test('a film file has every picture, in clusters that its index points to', () => {
  const chunks = Array.from({ length: 200 }, (_, i) => ({ data: new Uint8Array([i, 1, 2]), ms: i * 33.333, key: i % 60 === 0 }))
  const file = Buffer.concat(m.webm(chunks, { width: 1920, height: 1080, codec: 'V_VP9', durationMs: 6666 }))
  const read = (from, to) => {
    const out = []
    for (let at = from; at < to;) {
      const idLength = Math.clz32(file[at]) - 23, id = file.readUIntBE(at, idLength)
      const size = Number(file.readBigUInt64BE(at + idLength) & 0xffffffffffffffn), start = at + idLength + 8
      out.push({ id, at, start, end: start + size }); at = start + size
      assert(at <= to, 'an element ends inside its parent')
    }
    return out
  }
  const [head, segment] = read(0, file.length)
  assert.equal(head.id, 0x1a45dfa3)
  assert.equal(segment.end, file.length)
  const parts = read(segment.start, segment.end), clusters = parts.filter((p) => p.id === 0x1f43b675)
  assert.equal(clusters.length, 4)
  assert.equal(clusters.flatMap((c) => read(c.start, c.end)).filter((b) => b.id === 0xa3).length, 200)
  const points = read(parts.at(-1).start, parts.at(-1).end).map((c) => { const [, where] = read(c.start, c.end); const [, pos] = read(where.start, where.end); return Number(file.readBigUInt64BE(pos.start)) + segment.start })
  assert.deepEqual(points, clusters.map((c) => c.at))
})
test('distance flown is kept apart from quantum travel', () => {
  const { flown, jumped } = m.distanceFlown(track)
  assert(flown > 50_000 && flown < 200_000, `${flown}`)
  assert(jumped > 31e9 && jumped < 33e9, `${jumped}`)
})
test('a pause is where nothing was recorded, and quantum travel is none', () => {
  assert.deepEqual(track.pauses, [{ from: 178_000, to: 372_000 }])
  assert.equal(m.lengthOf(194_000), '3 min 14 s')
  assert.equal(m.pauseAt(track, 150_000), null)
  const of = (part) => m.trackOf({ ...flight, startedAt: 0, endedAt: 60_000, fixes: [], samples: [], events: [], ...part }).pauses
  const every = (from, to, step, more) => Array.from({ length: (to - from) / step + 1 }, (_, i) => ({ t: from + i * step, ...more }))
  // Standing still, the recorder writes every ten seconds. That is no pause.
  assert.deepEqual(of({ samples: every(0, 60_000, 10_000, { speed: 0, landed: true }) }), [])
  assert.deepEqual(of({ samples: every(0, 60_000, 10_000, {}) }), [])
  // Instruments without a position: unknown, but recorded.
  assert.deepEqual(of({ samples: every(0, 60_000, 1000, { speed: 90 }) }), [])
  // A silence without a note, one in the middle of a jump, and the end.
  assert.deepEqual(of({ samples: [...every(0, 20_000, 1000, { speed: 90 }), ...every(30_000, 50_000, 1000, { speed: 90 })], events: [{ t: 10_000, type: 'jump-start', to: null }, { t: 40_000, type: 'jump-end' }] }), [{ from: 20_000, to: 30_000 }, { from: 50_000, to: 60_000 }])
  assert.deepEqual(of({ fixes: [0, 60_000].map((t) => ({ ...flight.fixes[0], t })) }), [{ from: 0, to: 60_000 }])
})

/** Metres between the replay and where the pretend ship really was, every ten seconds. */
function offBy(data, flown) {
  const tr = m.trackOf(flown), out = []
  for (let i = 0; i < data.length; i += 40) {
    const t = data[i].frame.at - flown.startedAt
    if (m.pauseAt(tr, t) || m.legAt(tr, t)) continue
    const p = m.poseAt(tr, t)
    out.push({ t, off: p ? apart(p.global, data[i].truth) : Infinity, certainty: p?.certainty, drift: p?.drift })
  }
  return { tr, out }
}
test('a flight without /showlocation moves from the first station to the last', () => {
  const data = pretendFlight(m, { short: true }), flown = m.labFlight(data, 'stanton')
  assert(flown.fixes.length === 0 && flown.samples.filter((s) => s.est?.confidence === 'TRACKING').length === 0, 'the recorder itself knew nearly nothing')
  const before = structuredClone(flown), { tr, out } = offBy(data, flown)
  assert.deepEqual(flown, before, 'the flight itself is not changed')
  assert(!out.some((p) => p.certainty === 'unknown'))
  assert(out.every((p) => p.off < 15_000), JSON.stringify(out.find((p) => p.off >= 15_000)))
  assert(out.every((p) => p.certainty === 'pieced' && p.drift > 0), 'and it says that it was worked out')
  // On the way to the landing the ship goes about as fast as its speed says.
  const a = m.poseAt(tr, 590_000), b = m.poseAt(tr, 592_000), speed = m.readingAt(flown, 591_000, 'speed')
  assert(speed > 100 && Math.abs(apart(a.global, b.global) / 2 - speed) < speed * 0.35, `${apart(a.global, b.global) / 2} m/s for ${speed}`)
  // A jump of under two seconds is a jump like any other.
  const hop = tr.legs.at(-1)
  for (let t = hop.from; t <= hop.to; t += 50) { const p = m.poseAt(tr, t); assert(!p.body || apart(p.global, p.body.position) > p.body.radiusKm * 1000, 'no jump goes through a moon') }
  assert(hop.to - hop.from < 2000 && m.poseAt(tr, (hop.from + hop.to) / 2).certainty === 'quantum')
})
test('a session of hours stays near the truth, with and without /showlocation', () => {
  for (const fixes of [[], [30, 200, 330, 900, 5000, 6100]]) {
    const data = pretendFlight(m, { fixes }), flown = m.labFlight(data, 'stanton'), { tr, out } = offBy(data, flown)
    assert(!out.some((p) => p.certainty === 'unknown'))
    assert(out.reduce((sum, p) => sum + p.off, 0) / out.length < 3000)
    let end = 0
    for (const s of tr.spans) { assert.equal(s.from, end); end = s.to }
    for (const f of flown.fixes) assert(apart(m.poseAt(tr, f.t).global, data.find((d) => d.frame.at === flown.startedAt + f.t).truth) < 1, 'a measured position is never moved')
    for (let i = 1; i < tr.route.length; i++) assert(tr.route[i].t > tr.route[i - 1].t)
    for (let t = 500; t < tr.duration; t += 500) if (!m.legAt(tr, t) && !m.legAt(tr, t - 500)) assert(apart(m.poseAt(tr, t).global, m.poseAt(tr, t - 500).global) < 3000, `it hops at ${t}`)
    assert(m.recapOf(tr).scenes.length > 4)
  }
})
test('long waits on a pad are known, and end where something happens', () => {
  const tr = m.trackOf(m.labFlight(pretendFlight(m, { short: true }), 'stanton'))
  assert.equal(tr.waits[0].from, 0)
  assert(tr.waits.some((w) => w.to === 210_000), 'the last one before takeoff')
  assert.equal(tr.waits.at(-1).to, tr.duration)
  assert(!tr.waits.some((w) => tr.legs.some((l) => l.from < w.to && l.to > w.from)))
})
test('in space the ship is seen from behind, whichever way it flies', () => {
  const flown = m.labFlight(pretendFlight(m, { short: true }), 'stanton'), tr = m.trackOf(flown)
  for (const t of [240_000, 400_000, 600_000, 670_000]) {
    const p = m.poseAt(tr, t), shot = m.shotOf(tr, p, 'chase', 30, m.NO_AIM, 0)
    assert(Math.abs(m.dot(p.up, p.forward)) < 0.01, `${t}`)
    assert(m.dot(m.unit(shot.eye), p.forward) < -0.8, `${t}: the camera is behind`)
  }
})
