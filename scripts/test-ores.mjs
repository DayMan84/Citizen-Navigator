import assert from 'node:assert/strict'
import { build } from 'esbuild'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import sharp from 'sharp'
import { oreTable } from './build-ores.mjs'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/data/ores'", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': path.join(root, 'src') },
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, 'public/data', f), 'utf8'))
const data = read('ores.json')

test('every world in the ore list is on our maps, and shares per world add up', () => {
  const totals = {}
  for (const system of ['stanton', 'pyro', 'nyx']) {
    const bodies = new Map(read(`systems/${system}.json`).bodies.map((b) => [b.id, b]))
    for (const o of data.ores) for (const p of o.places.filter((p) => p.system === system && p.world)) {
      assert(['planet', 'moon'].includes(bodies.get(p.id)?.kind), `${o.name} at ${p.id}`)
      assert(p.listed ? p.share === 0 : p.share > 0 && p.share <= 100)
      totals[`${p.id} ${p.method}`] = (totals[`${p.id} ${p.method}`] ?? 0) + p.share
    }
  }
  for (const [k, v] of Object.entries(totals)) assert(v < 101, `${k} adds up to ${v}`)
})
test('only rocks named after the ore count, and asteroid rocks do not count for a planet', () => {
  const rock = (key, label, share) => ({ key, label, group_name: 'SpaceShip_Mineables', relative_probability_max: share, quality_min: 1, quality_max: 2 })
  const at = (name, type, resources) => ({ name, type, system: 'Pyro System', resources })
  const [ore, ...rest] = oreTable([
    { name: 'Raw Ouratite', locations: [
      at('Terminus', 'Planet', [rock('Mine_AsteroidEpic_Ouratite', 'Ouratite', 0.1)]),
      at('Bloom', 'Planet', [rock('Mine_SurfaceUncommon_Tin', 'Tin', 0.5), rock('Mine_SurfaceEpic_Ouratite', 'Ouratite', 0.1)]),
      at('PYR1 L2', 'Asteroid', [rock('Mine_AsteroidEpic_Ouratite', 'Ouratite', 0.2)]),
    ] },
    { name: 'Tin (Ore)', locations: [at('Bloom', 'Planet', [rock('Mine_SurfaceEpic_Ouratite', 'Ouratite', 0.1)])] },
  ])
  assert.equal(rest.length, 0)
  assert.deepEqual(ore.places.map((p) => [p.id, p.share]), [['pyr1-l2', 20], ['bloom', 10]])
})
test('ore zones: known ores on their worlds, and masks that mark part of the ground', async () => {
  for (const [id, names] of Object.entries(m.ACIDIC_ABSENT)) {
    const there = m.oresAt(data.ores, 'stanton', id).map((p) => p.ore)
    for (const name of names) assert(there.includes(name), `${name} on ${id}`)
    const { data: px, info } = await sharp(path.join(root, 'public/data/ore-zones', `${id}.png`)).greyscale().raw().toBuffer({ resolveWithObject: true })
    assert.equal(info.width, info.height * 2)
    let marked = 0, all = 0
    for (let i = 0; i < px.length; i += info.channels) {
      const area = Math.sin(((Math.floor(i / info.channels / info.width) + 0.5) / info.height) * Math.PI)
      all += area
      marked += (area * px[i]) / 255
    }
    assert(marked / all > 0.25 && marked / all < 0.6, `${id} marks ${marked / all}`)
  }
  assert(m.hasOreZones('arial', 'Ouratite') && !m.hasOreZones('arial', 'Iron') && !m.hasOreZones('aberdeen', 'Ouratite'))
})
test('search and colours', () => {
  assert.deepEqual(m.findOres(data.ores, ' ourat').map((o) => o.name), ['Ouratite'])
  assert.deepEqual(m.findOres(data.ores, 'aluminium').map((o) => o.name), ['Aluminum'])
  assert.equal(m.findOres(data.ores, '').length, data.ores.length)
  assert.equal(m.heatColor(0), 'rgb(44, 91, 255)')
  assert.equal(m.heatColor(1), 'rgb(255, 72, 40)')
  assert(m.oresAt(data.ores, 'stanton', 'arial').some((p) => p.ore === 'Ouratite' && p.share === 10))
  assert.equal(m.oresAt(data.ores, 'pyro', 'arial').length, 0)
})
test('scanner signatures', async () => {
  const { pageSignatures, addSignatures } = await import('./build-ores.mjs')
  const page = '<h3>Stileron (Ore)</h3><p>Legendary Stileron Deposit</p><dt>Signature:</dt> <dd>3185</dd><p>Aluminium Deposit</p> Signature: 4285'
  assert.deepEqual(pageSignatures(page), { stileron: 3185, aluminum: 4285 })
  const ore = { name: 'Stileron', cluster: [2, 2], places: [{ id: 'a' }] }
  assert.deepEqual((await addSignatures([ore], async () => page))[0], { ...ore, signature: 3185 })
  await assert.rejects(addSignatures([ore, { name: 'Tin', places: [{ id: 'b' }] }], async (id) => (id === 'a' ? page : 'Stileron Signature: 4700')), /two signatures/)

  // The reading names the ore for ship mining, so no two may match, one rock or a cluster.
  const ship = data.ores.filter((o) => o.places[0].method === 'ship')
  const all = ship.flatMap((o) => [o.signature, ...m.clusterReadings(o).map((r) => r.reading)])
  assert(all.every((n) => n > 3000))
  assert.equal(new Set(ship.map((o) => o.signature)).size, ship.length)
  assert.deepEqual(m.clusterReadings(ship.find((o) => o.name === 'Stileron')), [{ rocks: 2, reading: 6370 }])
  assert(data.ores.filter((o) => o.places[0].method !== 'ship').every((o) => o.signature && m.clusterReadings(o).length === 0))
})
