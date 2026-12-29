// Lining screenshots up with a world, and turning traced outlines into painted ground.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: `export * from './src/nav/survey'; export * from './src/nav/photoFit'; export * from './src/nav/trace'; export { workOf } from './src/nav/surveyPack'`, resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', alias: { '@': path.join(root, 'src') },
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports
const R = 295, W = 3840, H = 2160

let seed = 5
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
const unit = (v) => v.map((q) => q / Math.hypot(...v))
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
/** A camera above a place that looks at another one, tilted sideways. Written apart from the app's own sums. */
function camera(over, km, target, fov, tilt = 0) {
  const at = m.groundKm(over, 1 + km / R), ahead = unit(m.groundKm(target, 1).map((v, i) => v - at[i]))
  const side = unit(cross(ahead, at)), down = cross(ahead, side), c = Math.cos(tilt), s = Math.sin(tilt)
  const right = side.map((v, i) => v * c + down[i] * s), below = down.map((v, i) => v * c - side[i] * s), zoom = 1 / Math.tan((fov * Math.PI) / 360)
  return (p) => {
    const g = m.groundKm(p, 1), d = g.map((v, i) => v - at[i]), z = dot(d, ahead)
    if (z <= 0 || dot(g, at) <= 1) return null
    const x = 0.5 + (zoom * dot(d, right)) / z / 2, y = 0.5 + ((zoom * dot(d, below)) / z / 2) * (W / H)
    return x > 0.02 && x < 0.98 && y > 0.02 && y < 0.98 ? { x, y } : null
  }
}
/** Landmarks in view, spread out, each marked up to `off` pixels wrong. */
function landmarks(view, near, reach, count, off = 0, gap = 0.1) {
  const out = []
  for (let i = 0; i < 20000 && out.length < count; i++) {
    const at = { lat: near.lat + (random() - 0.5) * 2 * reach, lon: near.lon + (random() - 0.5) * 2 * reach / Math.cos(near.lat / 57.3) }, spot = Math.abs(at.lat) < 90 && view(at)
    if (spot && out.every((o) => Math.hypot(o.spot.x - spot.x, o.spot.y - spot.y) > gap)) out.push({ at, spot: { x: spot.x + ((random() - 0.5) * 2 * off) / W, y: spot.y + ((random() - 0.5) * 2 * off) / H } })
  }
  assert.equal(out.length, count)
  return out
}
const shot = { kind: 'shot', width: W, height: H, fov: 80 }
const views = [
  ['from orbit', { lat: 20, lon: 40 }, 600, { lat: 22, lon: 45 }, 40, 0.3],
  ['across the date line', { lat: -30, lon: 178 }, 250, { lat: -28, lon: -176 }, 30, -1],
  ['over the pole', { lat: 88, lon: 0 }, 300, { lat: 85, lon: 90 }, 30, 2.5],
  ['from an aircraft', { lat: 5, lon: -60 }, 12, { lat: 6.5, lon: -60 }, 3, 0.05],
]

test('three landmarks are enough to find the camera', () => {
  for (const [name, over, km, target, reach, tilt] of views) for (let k = 0; k < 6; k++) {
    const view = camera(over, km, target, 80, tilt), pairs = landmarks(view, target, reach, 3)
    const first = m.alignPhoto(pairs, shot)
    assert.notEqual(typeof first, 'string', `${name}: ${first}`)
    // Three landmarks can fit several cameras. One of them has to be the right one.
    const off = Array.from({ length: first.choices }, (_, choice) => { const { fit } = m.alignPhoto(pairs, { ...shot, choice }); return Math.abs(fit.height * R - km) })
    assert.ok(Math.min(...off) < km * 1e-3, `${name}: ${off}`)
    assert.equal(first.left.length, 0)
    assert.equal(m.trust(first).checked, false)
  }
})

test('more landmarks leave one answer, and say how good it is', () => {
  for (const [name, over, km, target, reach, tilt] of views) for (let k = 0; k < 6; k++) {
    const view = camera(over, km, target, 80, tilt), pairs = landmarks(view, target, reach, 5, 3), c = m.alignPhoto(pairs, shot)
    assert.equal(c.choices, 1)
    const { off, checked } = m.trust(c)
    assert.ok(checked)
    let worst = 0
    for (const { at, spot } of landmarks(view, target, reach * 0.6, 4)) worst = Math.max(worst, m.angleBetween(m.onGround(c.fit, spot), at))
    assert.ok(worst < off * 6 + 1e-9, `${name}: ${worst * R} km, said ${off * R} km`)
    assert.ok(off * R < km * 0.1, `${name}: ${off * R}`)
  }
})

test('how wide the camera sees can be worked out from five landmarks', () => {
  const [, over, km, target, reach, tilt] = views[0]
  for (const fov of [50, 73, 110]) {
    const c = m.alignPhoto(landmarks(camera(over, km, target, fov, tilt), target, reach, 5), { ...shot, fov: null })
    assert.ok(Math.abs(c.fit.fov - fov) < 0.1, `${c.fit.fov}`)
  }
  assert.match(m.alignPhoto(landmarks(camera(over, km, target, 80), target, reach, 4), { ...shot, fov: null }), /^1 more landmark needed/)
})

test('a landmark on the wrong place shows', () => {
  const [, over, km, target, reach, tilt] = views[0], pairs = landmarks(camera(over, km, target, 80, tilt), target, reach, 6)
  const good = m.trust(m.alignPhoto(pairs, shot)).off
  pairs[2] = { ...pairs[2], at: { lat: pairs[2].at.lat + 6, lon: pairs[2].at.lon } }
  const bad = m.alignPhoto(pairs, shot)
  assert.ok(m.trust(bad).off > good * 5)
  assert.equal(bad.suspect, 2)
  assert.equal(m.alignPhoto(pairs.filter((_, i) => i !== 2), shot).suspect, null)
})

test('a map seen from above is turned, moved and scaled', () => {
  const mid = { lat: 48, lon: -100 }, { east, north, up } = m.patchAt(mid), c = Math.cos(0.7) * 4, s = Math.sin(0.7) * 4
  const view = (p) => { const g = m.groundKm(p, 1), x = dot(g, east), y = -dot(g, north); return dot(g, up) > 0.2 ? { x: 0.45 + (c * x - s * y) / 2, y: 0.5 + ((s * x + c * y) / 2) * (W / H) } : null }
  const pairs = [[47, -101], [49, -97], [51, -103], [46, -98]].map(([lat, lon]) => ({ at: { lat, lon }, spot: view({ lat, lon }) }))
  const found = m.alignPhoto(pairs, { ...shot, kind: 'map' })
  assert.ok(m.trust(found).off * R < 0.6, `${m.trust(found).off * R}`)
  for (const p of [{ lat: 48.3, lon: -99 }, { lat: 47, lon: -102 }]) assert.ok(m.angleBetween(m.onGround(found.fit, view(p)), p) * R < 0.3)
})

test('the ground and the picture lead back to each other, and the sky to nothing', () => {
  const [, over, km, target, reach, tilt] = views[3], view = camera(over, km, target, 80, tilt), { fit } = m.alignPhoto(landmarks(view, target, reach, 5), shot)
  for (const { at } of landmarks(view, target, reach, 5)) assert.ok(m.angleBetween(m.onGround(fit, m.inPhoto(fit, at)), at) < 1e-9)
  assert.equal(m.inPhoto(fit, { lat: -5, lon: 120 }), null)
  const sky = m.alignPhoto(landmarks(camera({ lat: 3, lon: 0 }, 900, { lat: 0, lon: 0 }, 110), { lat: 0, lon: 0 }, 30, 5, 0, 0.02), { ...shot, fov: 110 })
  assert.equal(m.onGround(sky.fit, { x: 0.01, y: 0.01 }), null)
})

test('landmarks that make no sense are refused', () => {
  const spot = (x, y) => ({ x, y }), p = (lat, lon) => ({ lat, lon })
  assert.match(m.alignPhoto([{ spot: spot(0.2, 0.2), at: p(0, 0) }], shot), /2 more/)
  assert.match(m.alignPhoto([{ spot: spot(0.2, 0.2), at: p(0, 0) }, { spot: spot(0.8, 0.2), at: p(0, 0) }, { spot: spot(0.5, 0.8), at: p(5, 5) }], shot), /same place/)
  // Mirrored, as when two landmarks were swapped.
  assert.equal(typeof m.alignPhoto([{ spot: spot(0.2, 0.5), at: p(0, 10) }, { spot: spot(0.8, 0.5), at: p(0, 170) }, { spot: spot(0.5, 0.2), at: p(0, -100) }], shot), 'string')
})

const stroke = (s) => m.readStroke({ ...s, id: crypto.randomUUID(), at: 1 })
/** Shares of places on which the fill and the wanted shape agree. */
function agreement(strokes, wanted, at, reach) {
  let both = 0, either = 0
  for (let i = 0; i < 6000; i++) {
    const p = { lat: at.lat + (random() - 0.5) * 2 * reach, lon: at.lon + ((random() - 0.5) * 2 * reach) / Math.cos(at.lat / 57.3) }
    const got = m.surveyAt(strokes, p, R).biome === 'water', want = wanted(p)
    both += got && want; either += got || want
  }
  return both / either
}
test('a filled area has no gaps in its middle', () => {
  // From narrow to wide, so that every change of brush is met.
  for (const wide of [4, 6, 8, 9, 11, 14, 20, 30, 45]) {
    const points = [[0, 0], [0, 20], [wide / 5, 20], [wide / 5, 0]].map(([lat, lon]) => ({ lat, lon })), strokes = m.planTrace({ ...plan, shape: 'area', points }, R).map(stroke)
    for (let lat = 0.25; lat < wide / 5 - 0.2; lat += 0.05) {
      const got = m.surveyAt(strokes, { lat, lon: 10.3 }, R)
      assert.equal(got.biome, 'water', `${wide} ${lat}`)
      if (got.cover !== undefined) assert.ok(got.cover > 0.97, `${wide} ${lat}: ${got.cover}`)
    }
  }
})

test('pictures have no way out of this computer', () => {
  const read = (f) => readFileSync(path.join(root, 'src', f), 'utf8')
  for (const f of ['store/photoDb.ts', 'store/photoStore.ts', 'components/PhotoTools.tsx']) assert.doesNotMatch(read(f), /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|surveyPack|reportService|exportSurvey/, f)
  // What makes the files and packages that players share doesn't know about pictures.
  for (const f of ['nav/surveyPack.ts', 'nav/survey.ts', 'store/surveyStore.ts', 'store/surveyDb.ts', 'nav/trace.ts']) assert.doesNotMatch(read(f), /photoStore|photoDb|photoFit/, f)
})
const plan = { biome: 'water', widthKm: 20, left: false, metres: 900, rough: 0.35 }

test('an area is filled up to its outline, with bays and narrow arms', () => {
  for (const at of [{ lat: 10, lon: 20 }, { lat: 62, lon: 179.5 }]) {
    const squeeze = Math.cos(at.lat / 57.3), star = Array.from({ length: 40 }, (_, i) => { const t = (i / 40) * Math.PI * 2, r = (i % 2 ? 5.4 : 4) + Math.sin(t * 3); return [r * Math.cos(t), r * Math.sin(t)] })
    const points = star.map(([x, y]) => ({ lat: at.lat + y, lon: m.wrapLon(at.lon + x / squeeze) }))
    const strokes = m.planTrace({ ...plan, shape: 'area', points }, R)
    assert.ok(Array.isArray(strokes), strokes)
    // Straight in degrees and straight on the ground differ by less than the edge of the paint here.
    const inside = (p) => { const x = m.wrapLon(p.lon - at.lon) * squeeze, y = p.lat - at.lat; let on = false; star.forEach((a, i) => { const b = star[(i + 39) % 40]; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) on = !on }); return on }
    const drawn = strokes.map(stroke)
    assert.ok(drawn.every(Boolean))
    const same = agreement(drawn, inside, at, 7)
    assert.ok(same > 0.95, `${at.lat}: ${same}`)
    assert.ok(drawn.length < 120 && m.workOf(drawn, R) < 1.5e7, `${drawn.length} strokes, ${m.workOf(drawn, R)}`)
  }
})

test('a coastline gets water on the side that was asked for', () => {
  const points = [[0, 0], [1, 2], [0, 4], [1, 6], [0, 8]].map(([lat, lon]) => ({ lat, lon }))
  const at = (strokes, lat, lon) => m.surveyAt(strokes.map(stroke), { lat, lon }, R).biome
  const south = m.planTrace({ ...plan, shape: 'shore', points }, R), north = m.planTrace({ ...plan, shape: 'shore', points, left: true }, R)
  for (const [lon, line] of [[1, 0.5], [2, 1], [4, 0], [5, 0.5]]) {
    assert.equal(at(south, line - 0.5, lon), 'water'); assert.equal(at(south, line + 0.4, lon), null)
    assert.equal(at(north, line + 0.5, lon), 'water'); assert.equal(at(north, line - 0.4, lon), null)
  }
  assert.equal(at(south, -8, 4), null)
  assert.equal(at(south, -0.5, -1), null)
})

test('a mountain range follows its line', () => {
  const points = [[0, 0], [3, 3], [2, 8]].map(([lat, lon]) => ({ lat, lon }))
  const strokes = m.planTrace({ ...plan, shape: 'range', points }, R).map(stroke)
  assert.equal(strokes.length, 1)
  assert.ok(m.surveyAt(strokes, { lat: 3, lon: 3 }, R).metres > 400)
  assert.equal(m.surveyAt(strokes, { lat: 6, lon: 3 }, R).metres, 0)
})

test('traces that can not be filled say why', () => {
  const p = (lat, lon) => ({ lat, lon })
  assert.match(m.planTrace({ ...plan, shape: 'area', points: [p(0, 0), p(1, 1)] }, R), /three points/)
  assert.match(m.planTrace({ ...plan, shape: 'area', points: [p(0, 0), p(0, 120), p(0, -120)] }, R), /too large/)
  assert.match(m.planTrace({ ...plan, shape: 'area', points: [p(0, 0), p(0, 1), p(0, 2)] }, R), /no width|narrow/)
  assert.match(m.planTrace({ ...plan, shape: 'range', widthKm: 0.01, points: [p(0, 0), p(0, 90)] }, R), /too long/)
})
