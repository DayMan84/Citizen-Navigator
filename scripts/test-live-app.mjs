// Two copies of the app's session logic, window and main process together, connected on this PC.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const bundle = async (contents) => (await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, define: { 'import.meta.env': '{"VITE_REPORT_URL":""}' }, logLevel: 'error', bundle: true, write: false, format: 'cjs', platform: 'node', loader: { '.css': 'empty' }, alias: { '@': path.join(root, 'src') } })).outputFiles[0].text
const windowCode = await bundle(`export * from './src/store/liveStore'; export * as ops from './src/store/opsStore'; export { useNavStore } from './src/store/navStore'; export { useDanger } from './src/store/dangerStore'; export * from './src/data/stanton'; export { localKmToGlobal } from './src/nav/frames'`)
const mainCode = await bundle(`export * from './electron/services/live'; export { RouterError } from './electron/services/router'`)
const load = (code, extra = {}) => { const mod = { exports: {} }; new Function('module', 'exports', 'require', ...Object.keys(extra), code)(mod, mod.exports, createRequire(import.meta.url), ...Object.values(extra)); return mod.exports }
const { createLive, RouterError } = load(mainCode)
const until = async (what, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = what(); if (v) return v; if (Date.now() > end) throw new Error('waited too long: ' + what); await new Promise((r) => setTimeout(r, 10)) } }

const running = []
test.afterEach(async () => { for (const l of running.splice(0)) await l.stop() })
async function app(callsign, router) {
  const store = new Map(), said = []
  let cb = () => {}
  const live = createLive((e) => cb(structuredClone(e)), router)
  running.push(live)
  const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) }
  const scNav = { live: (o) => { said.push(structuredClone(o)); return live.order(structuredClone(o)) }, onLive: (f) => { cb = f; return () => {} } }
  const m = load(windowCode, { localStorage, window: { localStorage, scNav }, fetch: async (url) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, 'public', String(url).split('?')[0]), 'utf8')) }) })
  await m.loadSystemDump('stanton')
  m.useNavStore.setState({ ready: true })
  m.startLive()
  m.setCallsign(callsign)
  const player = (source, km, label) => { const at = Date.now(), [x, y, z] = m.localKmToGlobal(km, m.getBody('daymar'), at); m.useNavStore.setState({ player: { x, y, z, at, source, label } }) }
  return { ...m, store, said, player, live, s: () => m.useLive.getState(), plan: () => m.ops.openPlan(), note: () => m.useDanger.getState().note?.text }
}
async function pair() {
  const host = await app('Boss'), guest = await app('Scout')
  host.ops.newPlan(); host.ops.change({ name: 'Moon' }); host.ops.addMember(); host.ops.changeMember(host.plan().members[0].id, { callsign: 'Scout', role: 'Scout' })
  await host.hostSession('here', '127.0.0.1')
  assert.equal(host.s().phase, 'in', host.s().problem)
  await guest.joinSession(host.s().code)
  const w = await until(() => host.s().waiting[0])
  assert.match(host.note(), /Scout wants to join/)
  host.approve(w.id, true)
  await until(() => guest.s().phase === 'in' && guest.plan()?.name === 'Moon' && guest.s().crew.length === 2)
  return { host, guest, seen: () => host.s().crew.find((f) => f.callsign === 'Scout') }
}
const R = 295

test('only /showlocation positions are shared, and only while the player wants it', async () => {
  const { host, guest, seen } = await pair()
  const fixes = () => guest.said.filter((o) => o.do === 'say' && o.m.t === 'fix' && o.m.fix)
  guest.player('clipboard', [R, 0, 0])
  assert.equal(fixes().length, 0, 'private by default')
  guest.setSharing(true)
  assert.equal(fixes().length, 0, 'turning it on does not send an earlier position')
  for (const [source, label] of [['telemetry', 'FIXED'], ['telemetry', 'QUANTUM'], ['log', 'Lorville'], ['manual', 'x']]) guest.player(source, [0, R, 0], label)
  assert.equal(fixes().length, 0, 'telemetry, log and guessed positions never leave')
  guest.player('clipboard', [0, R, 0])
  const f = await until(() => seen().fix)
  assert.equal(f.body, 'daymar')
  assert(Math.abs(f.km[1] - R) < 0.1)
  assert.deepEqual(Object.keys(fixes()[0].m.fix).sort(), ['ageMs', 'body', 'km', 'system'])
  assert.equal(host.markOfFriend(seen()).containerName, 'Daymar')
  host.goToFriend(seen(), true)
  assert.equal(host.useNavStore.getState().destination.name, 'Scout')
  guest.setSharing(false)
  await until(() => !seen().fix)
  guest.player('clipboard', [R, 0, 0])
  await new Promise((r) => setTimeout(r, 100))
  assert(!seen().fix)
  host.leaveSession()
  assert.equal(host.useNavStore.getState().destination, null, 'no route to where someone was')
})
test('plan changes, finds, roles and calls for help reach the others', async () => {
  const { host, guest, seen } = await pair()
  guest.ops.iAm(guest.plan().members[0].id)
  await until(() => seen().as === host.plan().members[0].id)
  guest.setStatus('Need help')
  await until(() => /Scout needs help/.test(host.note() ?? ''))
  host.ops.addPoint('rally', { system: 'stanton', body: 'daymar', km: [R, 0, 0] }, 'Camp')
  await until(() => guest.plan().points.length === 1)
  assert.match(guest.note(), /New rally point: Camp/)
  guest.ops.change({ name: 'Mine now' })
  assert.equal(guest.plan().name, 'Moon', 'only the host changes the plan')
  guest.ops.addPoint('deposit', { system: 'stanton', body: 'daymar', km: [0, R, 0] }, 'Quantanium')
  await until(() => guest.plan().points.length === 2)
  assert.deepEqual([host.plan().points[1].name, host.plan().points[1].note], ['Quantanium', 'From Scout'])
})
test('after the session everyone keeps the plan and nothing about the others', async () => {
  const { host, guest } = await pair()
  guest.setSharing(true); guest.player('clipboard', [0, R, 0])
  await until(() => guest.s().crew.some((f) => f.fix))
  host.leaveSession()
  await until(() => guest.s().phase === 'off')
  assert.equal(guest.s().problem, 'The host ended the session.')
  assert.deepEqual([guest.s().crew, guest.s().sharing, host.s().crew, host.s().code], [[], false, [], ''])
  assert.equal(guest.plan().name, 'Moon')
  assert.equal(guest.ops.useOps.getState().live, null)
  for (const a of [host, guest]) { const kept = [...a.store.values()].join(); for (const word of ['ageMs', '127.0.0.1', 'crew']) assert(!kept.includes(word), word) }
})
test('problems with codes and routers are explained', async () => {
  const a = await app('Boss', async () => { throw new RouterError('shared') })
  await a.joinSession('hello')
  assert.deepEqual([a.s().phase, /not an invite code/.test(a.s().problem)], ['off', true])
  a.ops.newPlan()
  await a.hostSession('auto')
  assert.deepEqual([a.s().phase, /shares one address/.test(a.s().problem)], ['off', true])
  await a.hostSession('hand', '192.168.1.5', 47200)
  assert.match(a.s().problem, /can’t be used/)
  let closed = 0
  const b = await app('Boss', async (port) => ({ local: '127.0.0.1', address: '203.0.113.7', port, close: async () => { closed++ } }))
  b.ops.newPlan()
  await b.hostSession('auto')
  assert.equal(b.s().phase, 'in')
  assert(b.live.open)
  b.ops.deletePlan(b.plan().id)
  await until(() => closed === 1)
  assert.equal(b.s().phase, 'off', 'deleting the plan ends its session')
})
