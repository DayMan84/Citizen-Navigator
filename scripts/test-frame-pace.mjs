import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  entryPoints: [path.join(root, 'src/map/framePace.ts')], external: ['react', '@react-three/fiber', 'three'],
  bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': path.join(root, 'src') },
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))

/** Frames drawn over two seconds on a screen of this refresh rate. */
function drawn(hz, moving) {
  const pace = new mod.exports.Pace()
  let n = 0
  for (let i = 0; i < hz * 2; i++) {
    const now = 1000 + (i * 1000) / hz
    if (moving) pace.stir(now)
    n += pace.due(now)
  }
  return n / 2
}
test('the map draws at a steady, modest rate on any screen', () => {
  for (const hz of [60, 75, 99, 120, 144, 165, 240]) {
    const quick = drawn(hz, true), calm = drawn(hz, false)
    assert(quick >= 48 && quick <= 76, `${hz} Hz moving: ${quick}`)
    assert(calm >= 24 && calm <= 34, `${hz} Hz resting: ${calm}`)
  }
})
test('it speeds up on the first movement and settles again after the last', () => {
  const pace = new mod.exports.Pace()
  assert(pace.due(1000))
  assert(!pace.due(1015))
  pace.stir(1016)
  assert(pace.due(1016) && pace.moving)
  assert(pace.due(1700) && !pace.due(1710))
  assert(!pace.due(1720))
  assert(pace.due(1740) && !pace.moving)
})
