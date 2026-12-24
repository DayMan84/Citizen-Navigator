import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'
import { buildSync } from 'esbuild'

const { outputFiles } = buildSync({
  stdin: { contents: "export * from './electron/services/updater'; export * from './electron/services/updateSwap'", resolveDir: path.resolve(import.meta.dirname, '..'), loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs',
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const { Updater, isNewer, readRelease, SWAP_SCRIPT, REPO } = mod.exports
const windows = { skip: process.platform !== 'win32' }
const TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')

const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc nav's update-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
  return dir
}
const write = (dir, files) => { for (const [name, text] of Object.entries(files)) { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) } }
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8')
const release = (version, zip, more = {}) => ({
  tag_name: `v${version}`, body: 'New things', assets: [{
    name: `Citizen-Navigator-v${version}-win-x64.zip`, size: zip.length, digest: 'sha256:' + createHash('sha256').update(zip).digest('hex'),
    browser_download_url: `https://github.com/${REPO}/releases/download/v${version}/Citizen-Navigator-v${version}-win-x64.zip`, ...more,
  }],
})
/** Stands in for GitHub. */
const github = (json, zip) => async (url) => (String(url).startsWith('https://api.github.com/') ? (json ? Response.json(json) : new Response('', { status: 404 })) : new Response(zip))
const make = (o) => { const seen = []; const u = new Updater({ version: '0.2.0', folder: null, report: 'none', send: (s) => seen.push(s.status), quit() { seen.push('quit') }, ...o }); return { u, seen } }

test('only a later version number counts as newer', () => {
  assert(isNewer('0.2.1', '0.2.0') && isNewer('v0.10.0', '0.9.9') && isNewer('1.0.0', '0.99.99'))
  for (const v of ['0.2.0', '0.1.9', 'v0.2.0', '', 'latest', '0.3', '0.3.0-beta', '9.9.9; rm']) assert(!isNewer(v, '0.2.0'), v)
})
test('a file is only offered from this repository, with a checksum and a sane size', () => {
  const zip = Buffer.from('zip')
  assert(readRelease(release('0.3.0', zip)).file)
  for (const bad of [{ browser_download_url: 'https://github.com/someone/else/releases/download/v0.3.0/x.zip' }, { digest: null }, { digest: 'sha256:12' }, { size: 0 }, { size: 9e12 }, { name: 'other.zip' }]) {
    assert.equal(readRelease(release('0.3.0', zip, bad)).file, undefined, JSON.stringify(bad))
  }
  for (const bad of [null, {}, { ...release('0.3.0', zip), draft: true }, { ...release('0.3.0', zip), prerelease: true }]) assert.equal(readRelease(bad), null)
})
test('the check says what it found, and a copy run from source is never replaced', async () => {
  const zip = Buffer.from('zip')
  assert.equal((await make({ fetch: github(null) }).u.check()).status, 'current')
  assert.equal((await make({ fetch: github(release('0.2.0', zip)) }).u.check()).status, 'current')
  assert.match((await make({ fetch: async () => { throw Error('offline') } }).u.check()).message, /offline/)
  const { u, seen } = make({ fetch: github(release('0.3.0', zip), zip) })
  const found = await u.check()
  assert.deepEqual([found.status, found.version, found.canInstall, found.current], ['available', '0.3.0', false, '0.2.0'])
  await u.install()
  assert(!seen.includes('downloading') && !seen.includes('quit'))
})
test('a download that does not match its checksum changes nothing', async (t) => {
  const folder = temp(t)
  write(folder, { 'Citizen-Navigator.exe': 'old' })
  const zip = Buffer.from('the real file')
  for (const got of [Buffer.from('another  file'), Buffer.from('short'), Buffer.from('far too long to be the file')]) {
    const { u, seen } = make({ folder, fetch: github(release('0.3.0', zip), got) })
    await u.check()
    const end = await u.install()
    assert.equal(end.status, 'available')
    assert.match(end.message, /not installed/)
    assert(!seen.includes('quit'))
    assert.deepEqual(fs.readdirSync(folder), ['Citizen-Navigator.exe'])
  }
})

const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
/** The app itself is stood in for by a harmless Windows program that ends at once. */
const EXE = fs.existsSync(TAR) ? fs.readFileSync(path.join(path.dirname(TAR), 'whoami.exe')) : ''
function swap(dir) {
  const script = path.join(dir, 'swap.ps1')
  fs.writeFileSync(script, SWAP_SCRIPT)
  execFileSync(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-AppId', '0', '-Target', path.join(dir, 'app'), '-Source', path.join(dir, 'app', '.update', 'new', 'v'),
    '-Work', path.join(dir, 'app', '.update'), '-Exe', 'Citizen-Navigator.exe', '-Report', path.join(dir, 'failed.txt')], { windowsHide: true, stdio: 'ignore' })
}
test('the swap replaces the app and leaves other files alone', windows, (t) => {
  const dir = temp(t)
  write(dir, {
    'app/Citizen-Navigator.exe': EXE, 'app/resources/app/main.js': 'old', 'app/resources/app/gone.js': 'old', 'app/my notes.txt': 'mine',
    'app/.update/new/v/Citizen-Navigator.exe': EXE, 'app/.update/new/v/resources/app/main.js': 'new', 'app/.update/new/v/added.txt': 'new',
  })
  swap(dir)
  const app = path.join(dir, 'app')
  assert.deepEqual([read(app, 'resources/app/main.js'), read(app, 'added.txt'), read(app, 'my notes.txt')], ['new', 'new', 'mine'])
  assert(!fs.existsSync(path.join(app, 'resources/app/gone.js')) && !fs.existsSync(path.join(dir, 'failed.txt')))
})
test('a swap that fails half way puts the old version back and says why', windows, async (t) => {
  const dir = temp(t)
  write(dir, {
    'app/Citizen-Navigator.exe': EXE, 'app/a.txt': 'old a', 'app/z.txt': 'old z',
    'app/.update/new/v/Citizen-Navigator.exe': EXE, 'app/.update/new/v/a.txt': 'new a', 'app/.update/new/v/z.txt': 'new z',
  })
  // Something in the way of the last file, which can never move.
  write(dir, { 'app/.update/old/z.txt': 'in the way' })
  swap(dir)
  const app = path.join(dir, 'app')
  assert.deepEqual([read(app, 'a.txt'), read(app, 'z.txt')], ['old a', 'old z'])
  assert(fs.existsSync(path.join(app, 'Citizen-Navigator.exe')) && read(dir, 'failed.txt').length > 5)
  const { u } = make({ folder: app, report: path.join(dir, 'failed.txt') })
  assert(await u.tidy())
  assert(!fs.existsSync(path.join(app, '.update')))
  assert.equal(await u.tidy(), null)
})

test('the swap really starts, and outlives the app that started it', windows, async (t) => {
  const dir = temp(t)
  write(dir, { 'updater.cjs': outputFiles[0].text, 'after.ps1': 'param($AppId, $To)\n(Get-Process -Id $AppId -ErrorAction SilentlyContinue) | Wait-Process\n[IO.File]::WriteAllText($To, "ran")' })
  const app = "require('./updater.cjs').runAfterwards(process.argv[1], ['-AppId', String(process.pid), '-To', process.argv[2]]).then(() => process.exit(0))"
  await new Promise((done, fail) => execFile(process.execPath, ['-e', app, path.join(dir, 'after.ps1'), path.join(dir, 'ran.txt')], { cwd: dir }, (e) => (e ? fail(e) : done())))
  for (let i = 0; i < 100 && !fs.existsSync(path.join(dir, 'ran.txt')); i++) await new Promise((r) => setTimeout(r, 100))
  assert.equal(read(dir, 'ran.txt'), 'ran')
})
