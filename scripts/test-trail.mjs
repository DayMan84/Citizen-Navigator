import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/store/trailStore'; export { useNavStore } from './src/store/navStore'; export { useSystemStore } from './src/store/systemStore'; export { getBodies } from './src/data/stanton'; export { FIX_LIFE_S } from './src/nav/liveNav'", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': path.join(root, 'src') },
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const { useTrail, startTrail, useNavStore, useSystemStore, getBodies, FIX_LIFE_S } = mod.exports
getBodies().push({ id: 'world', name: 'World', kind: 'moon', radiusKm: 1000, position: [0, 0, 0] })
const go = (y, at, source = 'telemetry', label = 'TRACKING') => useNavStore.getState().setPlayer({ x: 1e6, y, z: 0, at, source, label })

test('the trail records movement once, and a dot for every /showlocation', () => {
  const stop = startTrail()
  go(0, 1000, 'clipboard')
  for (let i = 1; i <= 100; i++) go(i * 40, 1000 + i * 200)
  const { line, fixes } = useTrail.getState()
  assert.equal(fixes.length, 1)
  assert(line.length > 20 && line.length < 30, String(line.length))
  assert.deepEqual(line.map((p) => p.start).filter(Boolean), [true])
  go(4000, 22000, 'clipboard')
  go(4000, 82000, 'clipboard')
  assert.equal(useTrail.getState().fixes.length, 3)
  // Rough and old positions are not places you have been.
  const before = useTrail.getState().line.length
  go(9e4, 83000, 'telemetry', 'APPROXIMATE')
  go(9e4, 84000, 'log')
  go(9e4, 85000, 'telemetry', 'LAST KNOWN')
  assert.equal(useTrail.getState().line.length, before)
  // A long break starts a new stretch.
  go(9e4, 85000 + 16 * 60000, 'clipboard')
  assert.equal(useTrail.getState().line.at(-1).start, true)
  useSystemStore.getState().setSystem('pyro')
  assert.equal(useTrail.getState().line.length + useTrail.getState().fixes.length, 0)
  stop()
})
test('a fix outlives the slowest automatic /showlocation', () => assert(FIX_LIFE_S > 60))
