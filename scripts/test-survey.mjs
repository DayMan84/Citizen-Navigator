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
    const r = new m.SurveyRaster(1000)
    r.apply(paint({ path: p }))
    let got = 0
    r.kinds.forEach((k, i) => { if (k) got += Math.cos((((Math.floor(i / r.width) + 0.5) / r.height) - 0.5) * Math.PI) * (2 * Math.PI / r.width) * (Math.PI / r.height) * 1e6 })
    // The soft edge counts as painted down to half strength.
    close(got / want, 0.925 ** 2, 0.04, p.join())
    assert.equal(r.biomeAt({ lat: p[0], lon: p[1] }), 'snow')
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
