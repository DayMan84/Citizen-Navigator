import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { build } from 'esbuild'

const root = path.resolve(import.meta.dirname, '..')
const load = async (contents) => {
  const { outputFiles } = await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'cjs', external: ['electron'], alias: { '@': path.join(root, 'src') } })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
  return mod.exports
}
const { comboOf, onePress, watcherScript } = await load(`export * from './electron/services/gameKeys'`)

test('accelerators become the key codes of Windows', () => {
  const cases = {
    'CommandOrControl+Alt+F': [70, 3], 'CommandOrControl+Shift+N': [78, 5], 'CommandOrControl+Alt+PageUp': [33, 3], 'CommandOrControl+Alt+Home': [36, 3],
    F9: [120, 0], 'Shift+F24': [135, 4], 'Alt+numadd': [107, 2], 'Alt+num7': [103, 2], 'CommandOrControl+Plus': [187, 5], 'CommandOrControl+Shift+!': [49, 5],
    'CommandOrControl+-': [189, 1], 'Alt+Up': [38, 2], 'CommandOrControl+5': [53, 1],
  }
  for (const [accelerator, [key, mods]] of Object.entries(cases)) assert.deepEqual(comboOf(accelerator), { key, mods }, accelerator)
  for (const bad of ['', 'CommandOrControl+É', 'Hyper+F', 'F25', 'Alt+constructor']) assert.equal(comboOf(bad), null, bad)
})

test('every hotkey the app starts with can be watched', async () => {
  const text = (await import('node:fs')).readFileSync(path.join(root, 'electron/services/settings.ts'), 'utf8')
  const all = [...text.matchAll(/: '(CommandOrControl\+[^']+)'/g)].map((m) => m[1])
  assert(all.length >= 20)
  for (const accelerator of all) assert(comboOf(accelerator), accelerator)
})

test('a press that Windows and the helper both report counts once', () => {
  let at = 0
  const first = onePress(() => at)
  assert.equal(first('a', 'game'), true)
  at = 5
  assert.equal(first('a', 'windows'), false)
  // A held key: Windows repeats it.
  for (at = 500; at < 3000; at += 33) assert.equal(first('a', 'windows'), false)
  at = 10_000
  assert.equal(first('a', 'windows'), true)
  at = 10_010
  assert.equal(first('a', 'game'), false)
  assert.equal(first('b', 'game'), true, 'another hotkey is not held up')
  at = 10_200
  assert.equal(first('a', 'windows'), true, 'a quick second press')
})

test('the helper compiles, and takes nothing but numbers', { skip: process.platform !== 'win32' }, () => {
  const script = watcherScript([comboOf('CommandOrControl+Alt+F'), comboOf('F9')], 'StarCitizen')
  assert(script.endsWith("[ScNavKeys]::Run('StarCitizen', [int[]]@(70,120), [int[]]@(3,0))"))
  // Without its last line it only defines the class.
  const only = script.replace(/^\[ScNavKeys\]::Run.*$/m, '[ScNavKeys].Name')
  assert.equal(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', only], { encoding: 'utf8' }).trim(), 'ScNavKeys')
})

test('the player is told what is wrong with the hotkeys', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
  const { hotkeyTrouble } = await load(`export { hotkeyTrouble } from './src/store/hotkeyStore'`)
  assert.deepEqual(hotkeyTrouble({ taken: [], game: 'watching' }), [])
  assert.match(hotkeyTrouble({ taken: ['CommandOrControl+Alt+F'], game: 'idle' })[0], /^Ctrl\+Alt\+F may not work/)
  assert.match(hotkeyTrouble({ taken: [], game: 'admin' })[0], /administrator/)
})
