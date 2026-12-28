import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { addNyx1, placeType } from './build-nyx1-places.mjs'

const dump = JSON.parse(fs.readFileSync(new URL('../public/data/systems/nyx.json', import.meta.url), 'utf8'))
const source = (places) => ({
  builds: { 'Nyx I': { Version: 'test' } },
  bodies: { 'Nyx I': { center: [1000, 2000, 0], radius_m: 1000000 } },
  places,
})
const place = { name: 'Test Farm', body: 'Nyx I', local: [0, 0, 1000500], qt: false, container: 'location_ht_a_agriculture_s_001', where: 'Here' }

test('a place keeps its position on the planet, and moves with the planet', () => {
  const out = addNyx1(dump, source([place]))
  const p = out.pois.find((x) => x.name === 'Test Farm')
  assert.deepEqual(p.localKm, [0, 0, 1000.5])
  assert.deepEqual(p.position, [1000, 2000, 1000500])
  assert.equal(p.poiType, 'Farm')
  const om = out.pois.find((x) => x.id === 'nyx-i__om-1')
  assert.deepEqual(om.position, [1000, 2000, om.localKm[2] * 1000])
})

test('other worlds are left alone, and a second run replaces the first', () => {
  const others = (d) => d.pois.filter((p) => p.containerId !== 'nyx-i')
  const once = addNyx1(dump, source([place]))
  assert.deepEqual(others(once), others(dump))
  assert.deepEqual(addNyx1(once, source([place])), once)
})

test('a place without a position, or of an unknown kind, stops the build', () => {
  assert.throws(() => addNyx1(dump, source([{ ...place, local: [1, 2] }])), /No position/)
  assert.throws(() => placeType('location_ht_a_mystery_s_001'), /Unknown kind/)
})
