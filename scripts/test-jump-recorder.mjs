import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { buildSync } from 'esbuild'

const { outputFiles } = buildSync({
  stdin: { contents: "export * from './electron/services/jumpRecorder'; export * from './electron/services/telemetry'", resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'cjs', write: false,
})
const m = {}
new Function('module', 'require', outputFiles[0].text)(m, createRequire(import.meta.url))
const { JumpRecorder, outline, decodeFrame, records } = m.exports

const vi = (n) => { const o = []; while (n > 127) { o.push((n % 128) | 128); n = Math.floor(n / 128) } return Buffer.from([...o, n]) }
const msg = (id, ...p) => { const b = Buffer.concat(p); return Buffer.concat([vi(id * 8 + 2), vi(b.length), b]) }
const str = (id, s) => msg(id, Buffer.from(s))
const int = (id, n) => Buffer.concat([vi(id * 8), vi(n)])
const real = (id, n) => { const b = Buffer.alloc(4); b.writeFloatLE(n); return Buffer.concat([vi(id * 8 + 5), b]) }
const wire = (seq, names, { extra = [] } = {}) => Buffer.concat([
  msg(1, int(1, seq)), msg(2, str(1, 'SomePlayer'), int(2, 893600)),
  msg(3, msg(2, str(1, 'MISC Prospector'), int(4, 1), msg(8, msg(3, real(1, 120.5))), ...extra)),
  msg(6, msg(1, msg(2, real(1, 98))), msg(2, int(1, 3), str(4, 'SomePlayer'), msg(6, ...names.map((n) => msg(1, str(1, n.replace(' ', 'Solar')), str(2, n)))))),
])

const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-jump-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return path.join(dir, 'jumps')
}
const saved = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [])
const read = (dir, n = 0) => fs.readFileSync(path.join(dir, saved(dir)[n]), 'utf8').trim().split('\n').map((l) => JSON.parse(l))

test('unknown fields are kept, and players, money and vitals are not', () => {
  const o = outline(wire(1, ['Pyro System'], { extra: [msg(14, int(1, 2), str(2, 'Pyro-Stanton Tunnel'))] }))
  assert.equal(o['3.2.1'], 'MISC Prospector')
  assert.equal(o['3.2.14.1'], 2)
  assert.equal(o['3.2.14.2'], 'Pyro-Stanton Tunnel')
  assert.equal(o['3.2.8.3.1'], 120.5)
  assert.equal(o['6.2.6.1.2'], 'Pyro System')
  assert.equal(o['6.2.4'], 'text(10)')
  assert(!JSON.stringify(o).includes('SomePlayer') && !JSON.stringify(o).includes('893600'))
  assert(!Object.keys(o).some((k) => k.startsWith('2') || k.startsWith('6.1.')))
})

test('a trip between systems is saved with its approach, and nothing else is', (t) => {
  const dir = temp(t)
  let now = 1_800_000_000_000
  const start = now
  const rec = new JumpRecorder(dir, () => now)
  const fly = (seconds, names, options) => {
    for (let i = 0; i < seconds * 10; i++, now += 100) { const b = wire(i, names, options); rec.frame(b, decodeFrame(b)) }
  }
  const stamp = (at = now) => `<${new Date(at).toISOString()}> [Notice] `
  fly(1200, ['Pyro System', 'Pyro'])
  // Old lines read when the log is first opened are not a jump.
  rec.line(stamp(now - 3_600_000) + 'MISC_Prospector has a jump drive in state Transiting')
  assert.deepEqual(saved(dir), [])
  rec.line(stamp() + 'MISC_Prospector has a jump drive in state Transiting')
  rec.line(stamp() + 'Something about cargo')
  fly(75, [], { extra: [msg(14, int(1, 3))] })
  fly(44, ['Stanton System', 'Stanton'])
  assert.deepEqual(saved(dir), [])
  fly(3, ['Stanton System', 'Stanton'])
  assert.equal(saved(dir).length, 1)
  const [head, ...lines] = read(dir)
  assert.match(head.reason, /Jump drive running, PyroSolarSystem to StantonSolarSystem/)
  assert(Math.abs(head.start - (start + 1_200_000 - 360_000)) < 1000, 'six minutes of approach')
  assert.equal(lines.filter((l) => l.log).length, 1)
  const inside = lines.find((l) => l['3.2.14.1'] === 3)
  assert(Math.abs(inside.at - 360) < 1 && inside.gone.includes('6.2.6.1#0.2'), 'what changed on going in stands out')
  assert(fs.statSync(path.join(dir, saved(dir)[0])).size < 2e6)
  fly(900, ['Stanton System', 'Stanton'])
  assert.equal(saved(dir).length, 1)
})

test('quitting just after a jump still saves it, only ten are kept, and other files are left alone', (t) => {
  const dir = temp(t)
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'mine')
  let now = 1_800_000_000_000
  const rec = new JumpRecorder(dir, () => now)
  rec.save()
  assert.deepEqual(saved(dir), ['notes.txt'])
  for (let i = 0; i < 13; i++) {
    const b = wire(i, [i % 2 ? 'Pyro System' : 'Stanton System'])
    now += 5000
    rec.frame(b, decodeFrame(b))
    rec.save()
  }
  assert.equal(saved(dir).filter((n) => n.startsWith('jump-')).length, 10)
  assert(saved(dir).includes('notes.txt'))
})

test('a failing recorder never breaks the live feed', (t) => {
  t.mock.method(console, 'error', () => {})
  let seen = 0
  const b = wire(1, ['Pyro System'])
  const head = Buffer.alloc(5)
  head.writeUInt32BE(b.length, 1)
  records(() => seen++, () => { throw Error('disk') })(Buffer.concat([head, b, head, b]))
  assert.equal(seen, 2)
})
