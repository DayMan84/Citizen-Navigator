import assert from 'node:assert/strict'
import { build } from 'esbuild'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) }
globalThis.fetch = async (url) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, 'public', url.split('?')[0]), 'utf8')) })
const { outputFiles } = await build({
  stdin: {
    contents: `export * from './src/store/oreFindStore'; export * from './src/nav/findHeat'; export { toGlobe } from './src/nav/globeView'
      export { useNavStore } from './src/store/navStore'; export { useOverlayStore } from './src/store/overlayStore'
      export { loadSystemDump, getBody } from './src/data/stanton'; export { localKmToGlobal } from './src/nav/frames'; export { SphereGeometry } from 'three'`,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', alias: { '@': path.join(root, 'src') },
})
const load = () => {
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
  return mod.exports
}
const m = load()
await m.loadSystemDump('stanton')
const finds = () => m.useOreFinds.getState().finds
const note = () => m.useOreFinds.getState().note?.text
/** Stand somewhere on a world, `up` km above its surface. */
function stand(id, lon, lat, { up = 0.1, age = 0, source = 'clipboard', label } = {}) {
  const body = m.getBody(id), r = body.radiusKm + up, at = Date.now() - age
  const [o, l] = [lon, lat].map((d) => (d * Math.PI) / 180)
  const [x, y, z] = m.localKmToGlobal([r * Math.cos(l) * Math.cos(o), r * Math.cos(l) * Math.sin(o), r * Math.sin(l)], body, at)
  m.useNavStore.getState().setPlayer({ x, y, z, at, source, label })
}
/** Travelling ends what the last /showlocation was good for. */
const jump = () => stand('aberdeen', 0, 0, { up: 5000, source: 'telemetry', label: 'QUANTUM' })
const settle = () => new Promise((r) => setTimeout(r, 10))

test('the first press shows which ore, the next logs it where you stand', async () => {
  stand('aberdeen', 20, 10)
  m.useOverlayStore.getState().set({ ore: 'Quantainium', oreMap: false })
  await m.logOre()
  assert.equal(finds().length, 0)
  assert.match(note(), /Press again/)
  await m.logOre()
  assert.equal(finds().length, 1)
  assert.equal(finds()[0].bodyId, 'aberdeen')
  await m.logOre()
  assert.equal(finds().length, 1, 'the same rock counts once')
  stand('aberdeen', 21, 10)
  await m.logOre()
  assert.equal(finds().length, 2)
})
test('nothing is logged from a bad place or position', async () => {
  const before = finds().length
  stand('aberdeen', 50, 0, { up: 200 })
  await m.logOre()
  assert.match(note(), /close to the ground/)
  jump()
  for (const bad of [{ age: 25_000 }, { source: 'telemetry', label: 'APPROXIMATE' }, { source: 'telemetry', label: 'TRACKING' }, { source: 'telemetry', label: 'LAST KNOWN', age: 25_000 }, { source: 'telemetry', label: 'QUANTUM' }, { source: 'log' }]) {
    stand('aberdeen', 50, 0, bad)
    await m.logOre()
    assert.match(note(), /Waiting/, JSON.stringify(bad))
  }
  m.useOverlayStore.getState().set({ ore: 'Aluminum' })
  stand('cellin', 0, 0)
  await m.logOre()
  assert.match(note(), /no Aluminum on Cellin/)
  assert.equal(finds().length, before)
})
test('a press without a position is finished by the next /showlocation', async () => {
  const stop = m.startOreFinds()
  m.useOverlayStore.getState().set({ ore: 'Quantainium' })
  jump()
  stand('aberdeen', -60, 30, { age: 60_000 })
  await m.logOre()
  const before = finds().length
  stand('aberdeen', -60, 30)
  await settle()
  assert.equal(finds().length, before + 1)
  assert.equal(m.useOreFinds.getState().waiting, null)
  stand('aberdeen', -61, 30)
  await settle()
  assert.equal(finds().length, before + 1, 'one press, one find')
  stop()
})
test('a find is where /showlocation was, and one that 0.3.0 left unsent stays here', async () => {
  stand('aberdeen', -100, 5, { age: 5_000 })
  stand('aberdeen', -99, 5, { source: 'telemetry', label: 'TRACKING' })
  await m.logOre()
  const { localKm, shareable } = finds().at(-1)
  assert(Math.abs(Math.atan2(localKm[1], localKm[0]) * 180 / Math.PI + 100) < 0.001)
  assert.equal(shareable, true)
  const key = 'sc-nav-ore-finds-v1', kept = store.get(key)
  store.set(key, JSON.stringify([{ ...finds().at(-1), sent: false }, { ...finds().at(-1), sent: false, shareable: undefined }]))
  assert.deepEqual(load().useOreFinds.getState().finds.map((f) => f.sent), [false, undefined])
  store.set(key, kept)
})
test('stepping through ores stays on this world and mining type', async () => {
  const ores = JSON.parse(fs.readFileSync(path.join(root, 'public/data/ores.json'), 'utf8')).ores
  const here = ores.filter((o) => o.places.some((p) => p.id === 'aberdeen' && p.method === 'ship')).map((o) => o.name)
  const seen = new Set()
  for (const _ of here) { await m.nextOre(); seen.add(m.useOverlayStore.getState().ore) }
  assert.deepEqual([...seen].sort(), here.sort())
})
test('finds survive a restart, and can be undone and cleared', () => {
  const saved = finds()
  assert(saved.length >= 3)
  assert.deepEqual(load().useOreFinds.getState().finds, saved)
  m.undoFind()
  assert.deepEqual(finds(), saved.slice(0, -1))
  m.clearFinds('Quantainium')
  assert.equal(finds().length, 0)
  store.set('sc-nav-ore-finds-v1', '[{"ore":1},null,{"ore":"Tin","system":"stanton","bodyId":"arial","localKm":[1,2,3],"at":5}]')
  assert.equal(load().useOreFinds.getState().finds.length, 1, 'damaged entries are dropped')
})
test('heat sits where the find is on the sphere, and reddens as finds gather', () => {
  const sphere = new m.SphereGeometry(1, 64, 32), pos = sphere.attributes.position, uv = sphere.attributes.uv
  const { width, height } = m.HEAT_SIZE
  for (const km of [[200, 30, 80], [-150, 120, -90], [10, -230, 5], [0, 0, 250]]) {
    const spot = m.toGlobe(km), px = m.heatPixels([spot])
    for (let i = 0; i < pos.count; i++) {
      const angle = Math.acos(Math.min(1, pos.getX(i) * spot.x + pos.getY(i) * spot.y + pos.getZ(i) * spot.z))
      const at = (Math.min(height - 1, Math.floor(uv.getY(i) * height)) * width + Math.min(width - 1, Math.max(0, Math.floor(uv.getX(i) * width)))) * 4
      if (angle < 0.03) assert(px[at + 3] > 120, `${km} is shaded`)
      if (angle > 0.2) assert.equal(px[at + 3], 0, `${km} is clear at ${angle}`)
    }
  }
  const spot = m.toGlobe([200, 30, 80])
  const reddest = (n) => { const px = m.heatPixels(Array(n).fill(spot)); let r = -Infinity; for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 200) r = Math.max(r, px[i] - px[i + 2]); return r }
  assert(reddest(1) < 0 && reddest(m.HOT) > 150)
})
