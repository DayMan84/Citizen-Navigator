import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const { outputFiles } = await build({
  stdin: { contents: "export { atlas } from './src/map/atlas'; export * from './src/map/surfaceLayers'; export { thinPlaces } from './src/map/detailRange'", resolveDir: process.cwd() },
  packages: 'external', bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic', loader: { '.css': 'empty' },
})
const mod = {}
new Function('module', 'require', outputFiles[0].text)(mod, require)
const { biomeAt, biomeGrid, BIOMES, thinPlaces } = mod.exports

const read = (path) => JSON.parse(fs.readFileSync(new URL(`../public/data/${path}`, import.meta.url), 'utf8'))
const surface = read('surface/nyx-i.json')
const places = read('systems/nyx.json').pois.filter((p) => p.containerId === 'nyx-i' && p.poiType)
const W = 2048
const H = 1024

test('every shape has a known biome and sensible corners', () => {
  assert.equal(new Set(surface.layers.map((l) => l.id)).size, surface.layers.length)
  for (const { id, biome, ring } of surface.layers) {
    assert(BIOMES.includes(biome), `${id}: ${biome}`)
    assert(ring.length >= 3, id)
    for (const [lon, lat] of ring) assert(Math.abs(lon) <= 360 && Math.abs(lat) <= 90, `${id}: ${lon}, ${lat}`)
  }
})

test('every place on Nyx I stands on land', () => {
  const grid = biomeGrid(surface.layers, W, H)
  const wet = places.filter((p) => {
    const [x, y, z] = p.localKm
    const lon = (Math.atan2(y, x) * 180) / Math.PI
    const lat = (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI
    return biomeAt(grid, W, H, lon, lat) === 0
  })
  assert.deepEqual(wet.map((p) => p.name), [])
  assert.equal(places.length, 1009)
})

test('north is up, later shapes win, and a shape may cross the edge of the map', () => {
  const grid = biomeGrid([
    { id: 'a', biome: 'forest', ring: [[170, 10], [190, 10], [190, 40], [170, 40]] },
    { id: 'b', biome: 'snow', ring: [[175, 30], [185, 30], [185, 40], [175, 40]] },
  ], 360, 180)
  const at = (lon, lat) => BIOMES[biomeAt(grid, 360, 180, lon, lat)]
  assert.equal(at(172.5, 20.5), 'forest')
  assert.equal(at(-172.5, 20.5), 'forest')
  assert.equal(at(-177.5, 35.5), 'snow')
  assert.equal(at(172.5, -20.5), 'water')
  assert.equal(at(0.5, 20.5), 'water')
})

test('far out, a crowded world shows its settlements, and up close everything', () => {
  const far = thinPlaces(places, places.length, false)
  assert.equal(far.length, 99)
  assert(far.every((p) => p.qtMarker))
  assert.equal(thinPlaces(places, places.length, true).length, places.length)
  // A place a player added stays, and a filter that hides the settlements hides nothing else.
  const own = { name: 'Mine', fromPlayers: true }
  assert(thinPlaces([...places, own], places.length, false).includes(own))
  const caves = places.filter((p) => p.poiType === 'Cave')
  assert.equal(thinPlaces(caves, places.length, false).length, caves.length)
  // No place may be far from the settlement that stands in for it.
  for (const p of places) assert(far.some((s) => Math.hypot(...s.localKm.map((v, i) => v - p.localKm[i])) < 20), p.name)
})

test('other worlds keep all their places', () => {
  for (const system of ['stanton', 'pyro']) {
    const byWorld = Map.groupBy(read(`systems/${system}.json`).pois, (p) => p.containerId)
    for (const [id, list] of byWorld) if (id) assert.equal(thinPlaces(list, list.length, false).length, list.length, id)
  }
})

test('atlas keeps the survey orientation and respects layer visibility', () => {
  const w = 256, sites = places.map(p => p.localKm)
  const common = { file: surface, sites, strength: 0 }
  const base = mod.exports.atlas({ ...common, strokes: [], biome: 1, height: 1 }, w)
  const stroke = { kind: 'biome', biome: 'lavaFlow', radiusKm: 180, blend: 0.3, path: [30, 0] }
  const raised = { kind: 'height', op: 'raise', metres: 3000, radiusKm: 200, path: [30, 0] }
  const hidden = mod.exports.atlas({ ...common, strokes: [stroke, raised], biome: 0, height: 0 }, w)
  assert.deepEqual(hidden, base)
  const painted = mod.exports.atlas({ ...common, strokes: [stroke], biome: 1, height: 1 }, w)
  const pixel = (x, y) => 4 * (y*w + x)
  const target = pixel(192, 42)
  assert.deepEqual([...painted.slice(target, target+4)], [230, 81, 33, 255])
  assert.equal(painted[pixel(64, 42)], base[pixel(64, 42)])
  const heightMap = (height) => mod.exports.atlas({ ...common, strength: 1, strokes: [raised], biome: 0, height }, w)
  assert.notDeepEqual(heightMap(1), heightMap(0))
  // Without generated bumps, only the raised ground has light and shadow.
  const only = (strokes, strength) => mod.exports.atlas({ ...common, strength, strokes, bumps: false, biome: 0, height: 1 }, w)
  assert.deepEqual(only([], 1), only([], 0))
  const lit = only([raised], 1), flat = only([raised], 0), changed = [...lit.keys()].filter((k) => lit[k] !== flat[k]).map((k) => (k >> 2) % w)
  assert.ok(changed.length > 20 && changed.every((x) => Math.abs(x - 192) < 30))
})
