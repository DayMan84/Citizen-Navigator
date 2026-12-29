import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: `export * from './src/nav/survey'; export { latLonOf, surfaceDistanceM } from './src/nav/frames'; export { toGlobe } from './src/nav/globeView'; export { SphereGeometry } from 'three'`, resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', alias: { '@': path.join(root, 'src') },
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports
const close = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what ?? ''} ${a} is not ${b}`)
const spots = [[0, 0], [45.5, -34.95], [-40.94, 9.86], [80, 179.9], [-89, -120], [35.3, 45]].map(([lat, lon]) => ({ lat, lon }))
const id = () => crypto.randomUUID()

test('a place keeps its position on the way to the flat map and back', () => {
  for (const p of spots) {
    const q = m.latLonOf(m.groundKm(p, 1000))
    close(q.lat, p.lat, 1e-9); close(q.lon, p.lon, 1e-9); close(q.radiusKm, 1000, 1e-9)
  }
})

test('OM-3 is at longitude 0 and OM-5 at 90 degrees west, as in the rest of the app', () => {
  m.groundKm({ lat: 0, lon: 0 }, 1).forEach((v, i) => close(v, [0, 1, 0][i], 1e-12))
  m.groundKm({ lat: 0, lon: -90 }, 1).forEach((v, i) => close(v, [1, 0, 0][i], 1e-12))
})

test('distances, circles and areas are those of the sphere', () => {
  for (const a of spots) for (const b of spots) {
    close(m.angleBetween(a, b) * 1000, m.surfaceDistanceM(m.groundKm(a, 1), m.groundKm(b, 1), 1000) / 1000, 1e-6)
    const way = m.greatCircle(a, b, 0.05)
    close(way.slice(1).reduce((s, p, i) => s + m.angleBetween(way[i], p), 0), m.angleBetween(a, b), 1e-6)
  }
  for (const a of spots) for (const p of m.groundCircle(a, 0.05)) close(m.angleBetween(a, p), 0.05, 1e-9)
  const eighth = 4 * Math.PI * 1e6 / 8
  close(m.groundArea([{ lat: 0, lon: 0 }, { lat: 0, lon: 90 }, { lat: 90, lon: 0 }], 1000), eighth, 1)
  // Across the date line, and round a pole.
  close(m.groundArea([{ lat: 0, lon: 135 }, { lat: 0, lon: -135 }, { lat: 90, lon: 0 }], 1000), eighth, 1)
  const cap = 2 * Math.PI * (1 - Math.cos(0.2)) * 1e6
  close(m.groundArea(m.groundCircle({ lat: 88, lon: 20 }, 0.2, 360).slice(0, -1), 1000), cap, cap * 1e-3)
})

const seen = (p, h, which) => {
  const at = m.groundKm(p, 1000 + h)
  return [[0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0]].map((d, i) => (which(i, at) ? Math.round(Math.hypot(...d.map((v, k) => v * 1440 - at[k])) * 10) / 10 : null))
}
test('three orbital markers above the horizon give the place, whatever the height of the ground', () => {
  // A player can only read the nearer marker of each pair.
  const up = (i, at) => at[[2, 1, 0][Math.floor(i / 2)]] * (i % 2 ? -1 : 1) > 0
  let worst = 0
  for (let lat = -85; lat <= 85; lat += 10) for (let lon = -175; lon < 180; lon += 10) for (const h of [0, 4]) {
    const fix = m.fixFromMarkers(seen({ lat, lon }, h, up), 1440, 1000)
    assert.ok(fix, `${lat} ${lon} ${h}`)
    const miss = m.angleBetween(fix.spot, { lat, lon }) * 1000
    worst = Math.max(worst, miss)
    assert.ok(miss <= fix.accuracyKm * 2 + 0.05, `missed by ${miss} km at ${lat} ${lon} ${h}, said ${fix.accuracyKm}`)
  }
  console.log(`largest miss ${worst.toFixed(2)} km`)
})

test('wrong or missing distances give no place', () => {
  const d = seen({ lat: 30, lon: 20 }, 0, () => true)
  assert.ok(m.fixFromMarkers(d, 1440, 1000))
  assert.equal(m.fixFromMarkers([d[0], null, d[2], null, null, null], 1440, 1000), null)
  assert.equal(m.fixFromMarkers([d[0] * 2, null, d[2], null, null, d[5]], 1440, 1000), null)
})

const paint = (extra) => ({ id: id(), at: 1, radiusKm: 60, path: [10, 20], kind: 'biome', biome: 'snow', ...extra })
test('a brush covers the same ground at the equator, near the poles and across the seam', () => {
  const want = 2 * Math.PI * (1 - Math.cos(0.06)) * 1e6
  for (const p of [[0, 0], [60, 90], [-75, -20], [89.5, 10], [5, 90], [-30, -90]]) {
   for (const [blend, share, spare] of [[0, 1, 0.04], [0.15, 0.925 ** 2, 0.09]]) {
    const r = new m.SurveyRaster(1000)
    r.apply(paint({ path: p, blend }))
    let got = 0
    r.kinds.forEach((k, i) => { if (k && r.rgba[i * 4 + 3] > 127) got += Math.cos((((Math.floor(i / r.width) + 0.5) / r.height) - 0.5) * Math.PI) * (2 * Math.PI / r.width) * (Math.PI / r.height) * 1e6 })
    // A blended edge wanders to both sides of the line in the middle of the blend.
    close(got / want, share, spare, p.join())
    assert.equal(r.biomeAt({ lat: p[0], lon: p[1] }), 'snow')
   }
  }
})

test('painted cells sit where three.js draws them on the globe', () => {
  const g = new m.SphereGeometry(1, 64, 32), pos = g.attributes.position, uv = g.attributes.uv
  const r = new m.SurveyRaster(1000)
  const at = { lat: 33.75, lon: 45 }, dir = m.toGlobe(m.groundKm(at, 1))
  let best = -1, most = -1
  for (let i = 0; i < pos.count; i++) { const d = pos.getX(i) * dir.x + pos.getY(i) * dir.y + pos.getZ(i) * dir.z; if (d > most) { most = d; best = i } }
  close(most, 1, 1e-6)
  r.apply(paint({ path: [at.lat, at.lon] }))
  assert.equal(r.kinds[Math.floor(uv.getY(best) * r.height) * r.width + Math.floor(uv.getX(best) * r.width)] > 0, true)
})

test('terrain adds up by stroke, and going over a spot twice in one stroke counts once', () => {
  const r = new m.SurveyRaster(1000), at = { lat: 10, lon: 20 }
  const raise = (metres, op = 'raise', path = [10, 20]) => r.apply({ id: id(), at: 1, radiusKm: 100, path, kind: 'height', op, metres })
  raise(500, 'raise', [10, 20, 10, 21, 10, 20])
  close(r.metresAt(at), 500, 10)
  raise(-200)
  close(r.metresAt(at), 300, 10)
  raise(1200, 'level')
  close(r.metresAt(at), 1200, 10)
  raise(0, 'level')
  close(r.metresAt(at), 0, 10)
})

test('a long pull of the brush leaves an even ridge, also over the seam and the pole', () => {
  for (const [a, b] of [[{ lat: 5, lon: 40 }, { lat: 30, lon: 130 }], [{ lat: 80, lon: 0 }, { lat: 80, lon: 175 }]]) {
    const r = new m.SurveyRaster(1000)
    r.apply({ id: id(), at: 1, radiusKm: 80, path: [a.lat, a.lon, b.lat, b.lon], kind: 'height', op: 'raise', metres: 1000 })
    for (const p of m.greatCircle(a, b, 0.004)) assert.ok(r.metresAt(p) > 985, `${p.lat} ${p.lon} ${r.metresAt(p)}`)
  }
  const big = new m.SurveyRaster(1000), at = performance.now()
  big.apply({ id: id(), at: 1, radiusKm: 600, path: [0, 0, 20, 60], kind: 'height', op: 'raise', metres: 1000 })
  console.log(`largest brush ${(performance.now() - at).toFixed(0)} ms`)
})

test('taking a stroke back leaves everything as it was', () => {
  const r = new m.SurveyRaster(1000)
  r.apply(paint({ path: [10, 170, 12, -170] }))
  r.apply({ id: id(), at: 1, radiusKm: 90, path: [10, 178], kind: 'height', op: 'raise', metres: 900 })
  const before = [r.rgba, r.kinds, r.metres, r.half].map((a) => a.slice())
  for (const s of [paint({ biome: 'desert', path: [11, 179, 13, -178] }), paint({ biome: null, path: [10, 175] }), { id: id(), at: 1, radiusKm: 90, path: [11, 179], kind: 'height', op: 'level', metres: -50 }]) {
    r.revert(r.apply(s))
    ;[r.rgba, r.kinds, r.metres, r.half].forEach((a, i) => assert.deepEqual(a, before[i]))
  }
})

test('only well-formed strokes are read from a file', () => {
  const good = paint()
  assert.deepEqual(m.readStroke({ ...good, extra: '<b>' }), good)
  for (const bad of [null, {}, paint({ biome: 'lava' }), paint({ path: [1] }), paint({ path: [91, 0] }), paint({ path: [NaN, 0] }), paint({ radiusKm: 0 }), paint({ id: '../x' }), paint({ kind: 'height', op: 'raise', metres: 1e9 })]) assert.equal(m.readStroke(bad), null)
})

const raster = (strokes) => { const r = new m.SurveyRaster(1000); strokes.forEach((s) => r.apply(s)); return r }
test('one point worked out exactly agrees with the painted layers', () => {
  const strokes = [
    paint({ radiusKm: 150, blend: 0.5, path: [10, 20, 14, 28, 3, 40] }), paint({ biome: 'desert', radiusKm: 90, blend: 0, path: [12, 26] }),
    { id: id(), at: 1, radiusKm: 200, path: [8, 24, 8, 34], kind: 'height', op: 'raise', metres: 900, blend: 0.6 },
    { id: id(), at: 1, radiusKm: 80, path: [8, 30], kind: 'height', op: 'level', metres: -300 }, paint({ biome: null, radiusKm: 50, path: [5, 36] }),
  ]
  const r = raster(strokes)
  let same = 0, all = 0
  for (let row = 540; row < 640; row += 3) for (let col = 0; col < 2048; col += 3) {
    const p = { lat: ((row + 0.5) / 1024) * 180 - 90, lon: ((col + 0.5) / 2048) * 360 - 270 }, q = m.surveyAt(strokes, p, 1000)
    close(q.metres, r.metresAt(p), 0.5, `${p.lat} ${p.lon}`)
    all++
    if (q.biome === r.biomeAt(p)) same++
  }
  assert.ok(same / all > 0.999, `${same} of ${all}`)
})

test('blending sets how far a brush fades, and strokes from before it look the same', () => {
  for (const d of [0, 0.2, 0.5, 0.8, 0.84, 0.9, 0.97]) {
    close(m.brushShare(d, 'height'), (1 - d * d) ** 2, 1e-12)
    const t = Math.min(1, (1 - d) / 0.15)
    close(m.brushShare(d, 'biome'), t * t * (3 - 2 * t), 1e-12)
    assert.equal(m.brushShare(d, 'biome', 0), 1)
  }
  close(m.brushShare(0.5, 'biome', 1), 0.5, 1e-12)
  assert.equal(m.brushShare(0.59, 'biome', 0.4), 1)
  assert.equal(m.brushShare(1, 'height', 0), 0)
})

test('ten metre brushes are placed to the centimetre', () => {
  const at = { lat: 34.123456, lon: -77.654321 }, mPerDeg = (Math.PI / 180) * 1e6
  const line = paint({ radiusKm: 0.005, blend: 0, path: [at.lat, at.lon, at.lat + 100 / mPerDeg, at.lon] })
  const off = (north, east) => m.surveyAt([line], { lat: at.lat + north / mPerDeg, lon: at.lon + east / mPerDeg / Math.cos(at.lat * Math.PI / 180) }, 1000).biome
  assert.equal(off(50, 4.98), 'snow'); assert.equal(off(50, 5.02), null)
  assert.equal(off(-4.98, 0), 'snow'); assert.equal(off(-5.02, 0), null)
  assert.equal(off(104.98, 0), 'snow'); assert.equal(off(105.02, 0), null)
  // The path itself is saved to a millionth of a degree.
  assert.ok(1e-6 * mPerDeg < 0.02)
})

test('a thin line still shows from far away, but faintly', () => {
  const r = raster([paint({ radiusKm: 0.5, blend: 0, path: [0, 0, 0, 30] })])
  const alpha = r.rgba.reduce((most, v, i) => (i % 4 === 3 ? Math.max(most, v) : most), 0)
  assert.ok(alpha > 40 && alpha < 90, `${alpha}`)
})

test('a flat patch of ground has east to the right and north up', () => {
  for (const c of spots) {
    const f = m.patchAt(c), step = 0.001
    const e = m.onPatch(f, m.groundKm({ lat: c.lat, lon: c.lon + step }, 1)), n = m.onPatch(f, m.groundKm({ lat: c.lat + step, lon: c.lon }, 1))
    close(e[0], Math.cos(c.lat * Math.PI / 180) * step * Math.PI / 180, 1e-9); close(n[0], 0, 1e-9)
    close(n[1], step * Math.PI / 180, 1e-9)
  }
})

test('objects are found where they are drawn, and bad ones are refused', () => {
  const o = { id: id(), at: 1, kind: 'building', lat: 40, lon: 60, long: 40, wide: 20, turn: 90 }, d = 180 / Math.PI / 1e6
  assert.deepEqual(m.readObject({ ...o, extra: 1 }), o)
  // Turned to the east, its length runs east to west.
  assert.notEqual(m.onObject(o, { lat: 40, lon: 60 + (19 * d) / Math.cos(40 * Math.PI / 180) }, 1000), null)
  assert.equal(m.onObject(o, { lat: 40 + 11 * d, lon: 60 }, 1000), null)
  assert.notEqual(m.onObject(o, { lat: 40 + 11 * d, lon: 60 }, 1000, 2), null)
  for (const bad of [null, { ...o, kind: 'dragon' }, { ...o, long: 1e6 }, { ...o, wide: 0 }, { ...o, lat: 91 }, { ...o, turn: NaN }, { ...o, id: '"' }]) assert.equal(m.readObject(bad), null)
  assert.equal(m.readStroke(paint({ blend: 2 })), null)
  assert.deepEqual(m.readStroke(paint({ blend: 0.3 })).blend, 0.3)
})

test('a tight sculpt bend blends both shoulders without a sharp fold', () => {
  const path = [-4, -1.5]
  for (const [lat, lon] of [[2, -1.5], [3, -1], [3.5, 0], [3, 1], [2, 1.5], [-4, 1.5]]) {
    const start = { lat: path.at(-2), lon: path.at(-1) }
    for (const p of m.sculptPoints(start, { lat, lon }, 0.18 * 0.05, 4000, true)) path.push(p.lat, p.lon)
  }
  const stroke = { ...m.terrainBrush('raise', 500, 0, 50, 1), path, at: 1, id: id() }
  const old = { ...stroke }
  delete old.form
  const sample = (s, lon, lat = 0) => m.surveyAt([s], { lat, lon }, 1000).metres
  // Compare the jump between left and right slopes at the old nearest-segment seam.
  const crease = s => Math.abs(sample(s, -0.01) + sample(s, 0.01) - 2 * sample(s, 0))
  assert.ok(crease(stroke) < 0.05 * crease(old))
  assert.deepEqual(m.readStroke(stroke), stroke)
  for (const bad of [{ flow: 'yes' }, { flow: true }, { form: { rough: 2, hollow: 0 } }, { form: { rough: 0 } }, { form: {} }, { form: null }, { wear: 3 }, { profile: 'crater' }, { op: 'level' }]) assert.equal(m.readStroke({ ...stroke, ...bad }), null)
  const raster = new m.SurveyRaster(1000, 1024)
  raster.apply(stroke)
  for (let k = -10; k <= 10; k++) {
    const lon = (k + 0.5) * 360 / 1024, lat = 0.5 * 360 / 1024
    const h = sample(stroke, lon, lat)
    assert.ok(h >= -60 && h <= 580, `${h}`)
    // The cells leave out gullies that are too fine for them.
    close(raster.metresAt({ lat, lon }), h, 60)
  }
})

test('a landform is soft all round, runs out at its ends, and can sink on one side', () => {
  const path = [0, -8]
  for (const p of m.sculptPoints({ lat: 0, lon: -8 }, { lat: 0, lon: 8 }, 0.18 * 0.05, 4000, true)) path.push(p.lat, p.lon)
  const made = (mode, rough, left) => ({ ...m.terrainBrush(mode, 1000, 0, 50, 1, undefined, rough, left), path, at: 1, id: id() })
  const at = (s, lat, lon = 0) => m.surveyAt([s], { lat, lon }, 1000).metres
  const plain = made('raise', 0)
  close(at(plain, 0), 1000, 30)
  assert.ok(at(plain, 0.7) < 950 && at(plain, 1.4) < 600 && at(plain, 2.8) < 5, 'no flat top, and no edge')
  assert.ok(at(plain, 0, -8) < 400 && at(plain, 0, 8) < 400)
  close(at(plain, 1), at(plain, -1), 1)
  // Drawn to the east, so the right is south.
  const right = made('scarp', 0), left = made('scarp', 0, true)
  assert.ok(at(right, -1.5) < -100 && at(right, 1.4) > 200)
  close(at(left, 1.5), at(right, -1.5), 2)
  const cut = made('raise', 1), along = Array.from({ length: 60 }, (_, i) => at(cut, 1.2, i / 20) - at(plain, 1.2, i / 20))
  assert.ok(Math.max(...along) - Math.min(...along) > 150, 'gullies')
  assert.equal(at({ ...cut, id: id() }, 1.2, 1), at(cut, 1.2, 1), 'the same every time')
  // A click has its whole height, and painting in steps ends in the same place as painting at once.
  close(at({ ...plain, path: [0, 0] }, 0), 1000, 1e-6)
})

test('levelling wears down the relief of the map, restoring brings it back, and older strokes leave it alone', () => {
  const r = new m.SurveyRaster(1000), here = { lat: 5, lon: 5 }
  const go = (mode) => ({ ...m.terrainBrush(mode, 200, 0, 90, 0.5), path: [5, 5], at: 1, id: id() })
  const { wear: _, ...old } = go('flatten')
  r.apply(old)
  assert.equal(r.reliefAt(here), 1)
  const level = go('flatten'), patch = r.apply(level)
  close(r.reliefAt(here), 0, 0.01)
  close(m.surveyAt([old, level], here, 1000).worn, 1, 0.01)
  r.apply(go('restore'))
  close(r.reliefAt(here), 1, 0.01)
  const again = new m.SurveyRaster(1000)
  again.revert(again.apply(level))
  assert.ok(again.worn.every((v) => !v) && again.half.every((v) => !v))
  assert.ok(patch.worn.every((v) => v === 0), 'what was there before')
  assert.ok(new m.SurveyRaster(1000).apply(go('raise')).cells.length > 100)
})

test('blend fades the colours into each other, and a rough edge can take its place', () => {
  const tones = (rough, over = []) => {
    const r = new m.SurveyRaster(1000)
    for (const s of [...over, paint({ biome: 'grass', radiusKm: 300, blend: 0.8, ...(rough === undefined ? {} : { rough }) })]) r.apply(s)
    return { r, seen: new Set(Array.from({ length: r.kinds.length }, (_, i) => r.rgba.slice(i * 4, i * 4 + 4).join())).size }
  }
  assert.ok(tones().seen > 50 && tones(0).seen > 50)
  assert.equal(tones(1).seen, 2)
  // Each cell still has one kind of ground, also where there is little paint, and that is not read as painted.
  const { r } = tones(0)
  let thin = 0
  for (let i = 0; i < r.kinds.length; i++) { assert.equal(r.kinds[i] > 0, r.rgba[i * 4 + 3] > 0); if (r.kinds[i] && r.rgba[i * 4 + 3] < 128) thin++ }
  assert.ok(thin > 100)
  const both = tones(0, [paint({ biome: 'desert', radiusKm: 600, blend: 0 })])
  assert.equal(new Set(both.r.kinds).size, 3)
  assert.equal(m.readStroke(paint({ rough: 2 })), null)
  assert.equal(m.readStroke(paint({ rough: 0.2 })).rough, 0.2)
})

test('painted cells hold one kind of ground each, with a rough edge that is the same every time', () => {
  const once = new m.SurveyRaster(1000), again = new m.SurveyRaster(1000)
  const grass = paint({ biome: 'grass', radiusKm: 300, blend: 0.4, rough: 1 }), water = paint({ biome: 'water', radiusKm: 120, blend: 0.4 })
  for (const r of [once, again]) { r.apply(grass); r.apply(water) }
  assert.deepEqual(once.rgba, again.rgba); assert.deepEqual(once.shift, again.shift)
  const seen = new Set()
  for (let i = 0; i < once.rgba.length; i += 4) seen.add(once.rgba.slice(i, i + 4).join())
  // Bare ground, grass and water, and nothing in between.
  assert.equal(seen.size, 3)
  // Water is counted softly, so that a shore knows how far it is.
  let wet = 0, shore = 0
  for (let i = 2; i < once.shift.length; i += 4) { if (once.shift[i] === 255) wet++; else if (once.shift[i]) shore++ }
  assert.ok(wet > 1000 && shore > 100, `${wet} ${shore}`)
  // The map read at a point agrees with the painted layer, but for cells that the edge runs through.
  let same = 0, all = 0
  for (let lat = -12; lat <= 32; lat += 0.7) for (let lon = -4; lon <= 44; lon += 0.7) { all++; if ((m.surveyAt([grass, water], { lat, lon }, 1000).biome) === once.biomeAt({ lat, lon })) same++ }
  assert.ok(same / all > 0.97, `${same} of ${all}`)
})

test('paint follows terrain that was there before it, and stays put when the terrain comes later', () => {
  const R = 1000, hill = { id: id(), at: 0, kind: 'height', op: 'raise', profile: 'soft', metres: 3000, radiusKm: 60, blend: 1, path: [0, 8] }
  const paint = (biome, land) => ({ id: id(), at: 0, kind: 'biome', biome, radiusKm: 200, blend: 0.1, path: [0, 0, 0, 1], ...(land ? { land } : {}) })
  const top = { lat: 0, lon: 8 }, flat = { lat: 0, lon: -8 }
  const see = (strokes, p) => { const r = new m.SurveyRaster(R); strokes.forEach((s) => r.apply(s)); assert.equal(r.biomeAt(p), m.surveyAt(strokes, p, R).biome, 'layers and exact sum'); return r.biomeAt(p) }
  for (const biome of ['water', 'forest', 'swamp', 'grass']) {
    assert.equal(see([hill, paint(biome, [0, 0])], top), null, `${biome} does not climb`)
    assert.equal(see([hill, paint(biome, [0, 0])], flat), biome)
    assert.equal(see([hill, paint(biome, [3000, 3000])], top), biome, `${biome} painted at that height stays`)
    assert.equal(see([hill, paint(biome)], top), biome, 'without the wish')
    assert.equal(see([paint(biome, [0, 0]), hill], top), biome, 'the hill came later')
  }
  assert.equal(see([hill, paint('snow', [3000, 3000])], top), 'snow')
  assert.equal(see([hill, paint('snow', [3000, 3000])], flat), null, 'snow stays high')
  assert.equal(see([hill, paint('rock', [0, 0])], top), 'rock')
  const good = paint('water', [0, -12])
  assert.deepEqual(m.readStroke(good), good)
  for (const land of [[0], [0, 1, 2], [0, NaN], [0, 1e6], 'low', null]) assert.equal(m.readStroke({ ...good, land }), null)
})
