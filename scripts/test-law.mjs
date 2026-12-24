import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'
import { buildSync } from 'esbuild'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = buildSync({
  stdin: { contents: "export * from './src/nav/law'; export { decodeFrame } from './electron/services/telemetry'", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs',
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const { lawOf, armisticeOf, decodeFrame } = mod.exports
const here = [{ id: 'PyroSolarSystem', name: 'Pyro System' }]
const at = (name, more) => ({ actor: true, armistice: false, locations: here, jurisdiction: name == null ? undefined : { id: name, name }, ...more })

test('every jurisdiction the game log names gets its own emblem', () => {
  const got = ['UEE', 'Hurston Dynamics', 'microTech', 'Crusader Industries', 'ArcCorp', 'Klescher Rehabilitation', 'Rough & Ready', "People's Alliance", 'Ungoverned']
    .map((n) => lawOf(at(n)).emblem)
  assert.deepEqual(got, ['uee', 'hurston', 'microtech', 'crusader', 'arccorp', 'uee', 'local', 'local', 'none'])
  assert.equal(lawOf(at('Rough & Ready')).short, 'ROUGH & READY')
})
test('no jurisdiction means lawless only when the game says where you are', () => {
  assert.equal(lawOf(at(null)).emblem, 'none')
  for (const f of [undefined, at(null, { locations: [] }), at('UEE', { actor: false })]) assert.equal(lawOf(f), undefined)
})
test('weapons are only shown as allowed when that is known', () => {
  assert.equal(armisticeOf(at('UEE', { armistice: true })), true)
  assert.equal(armisticeOf(at(null)), false)
  for (const f of [undefined, at(null, { locations: [] })]) assert.equal(armisticeOf(f), undefined)
})
test('both come from the game’s own frames', () => {
  const vi = (n) => (n > 127 ? [(n % 128) | 128, ...vi(Math.floor(n / 128))] : [n])
  const msg = (id, ...p) => { const b = Buffer.concat(p); return Buffer.concat([Buffer.from([...vi(id * 8 + 2), ...vi(b.length)]), b]) }
  const text = (id, s) => msg(id, Buffer.from(s))
  const f = (...location) => decodeFrame(Buffer.concat([msg(1, Buffer.from([8, 1])), msg(6, msg(2, Buffer.from([8, 1]), msg(6, ...location)))]))
  const place = msg(1, text(1, 'a'), text(2, 'Stanton System'))
  const inside = f(place, msg(2, text(1, 'UEE'), text(2, 'UEE')), Buffer.from([24, 1]))
  assert.deepEqual([lawOf(inside).emblem, armisticeOf(inside)], ['uee', true])
  const out = f(place)
  assert.deepEqual([lawOf(out).emblem, armisticeOf(out)], ['none', false])
})
