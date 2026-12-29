// Live sessions between a host and members, all on this PC. The router here is a pretend one.
import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import tls from 'node:tls'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { memory, pretendRouter } from './pretend-router.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const built = await build({
  stdin: { contents: `export * from './electron/services/liveSession'; export * from './electron/services/router'; export * from './server/live'`, resolveDir: root, loader: 'ts' },
  logLevel: 'error', bundle: true, write: false, format: 'cjs', platform: 'node',
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const { Host, Guest, LIVE, readInvite, writeInvite, isInside, openRouter, closeLeftovers, gatewayAt, readFromMember, readFromHost } = mod.exports

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const plan = (name = 'Secret moon survey') => ({ id: id(1), name, briefing: '', startsAt: null, members: [], points: [], sectors: [], zone: null, formation: null, savedAt: 1 })
const fix = (x = 1, ageMs = 0) => ({ system: 'stanton', body: 'daymar', km: [x, 2, 3], ageMs })
const until = async (what, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = what(); if (v) return v; if (Date.now() > end) throw new Error('waited too long: ' + what); await new Promise((r) => setTimeout(r, 10)) } }

const open = []
test.afterEach(() => { for (const o of open.splice(0)) (o.end ?? o.stop).call(o) })
async function hosting() {
  const h = { view: null, finds: [], ended: false }
  h.host = new Host('Boss', plan(), { changed: (v) => { h.view = v }, find: (p) => h.finds.push(p), ended: () => { h.ended = true } })
  open.push(h.host)
  await h.host.listen(0, '127.0.0.1')
  h.code = writeInvite({ address: '127.0.0.1', port: h.host.port, secret: h.host.secret })
  return h
}
async function joining(code, name = 'Scout', wait = 50) {
  const g = { state: '', why: undefined, plan: null, crew: [], you: '' }
  g.guest = new Guest(typeof code === 'string' ? readInvite(code) : code, name, { state: (s, why) => { g.state = s; g.why = why }, in: (you, endsAt) => { g.you = you; g.endsAt = endsAt }, plan: (p) => { g.plan = p }, crew: (c) => { g.crew = c } }, wait)
  open.push(g.guest)
  await g.guest.start()
  return g
}
async function approved(h, name) {
  const g = await joining(h.code, name)
  const w = await until(() => h.view.waiting.find((v) => v.callsign === name))
  h.host.approve(w.id, true)
  await until(() => g.state === 'in' && g.plan && g.crew.length)
  return g
}

test('an invite code holds the address, port and secret, and survives being retyped', () => {
  const secret = Uint8Array.from([0, 255, 1, 2, 3, 4, 5, 6, 7, 8])
  for (const [address, port] of [['203.0.113.7', 47200], ['1.0.0.1', 1], ['223.255.255.255', 65535]]) {
    const code = writeInvite({ address, port, secret })
    assert.equal(code.replaceAll('-', '').length, 26)
    for (const text of [code, code.toLowerCase(), ` ${code.replaceAll('-', ' ')}\n`, code.replaceAll('0', 'O').replaceAll('1', 'l')]) assert.deepEqual(readInvite(text), { address, port, secret })
  }
  for (const bad of ['', 'ABC', 'U'.repeat(26), 'Z'.repeat(26), '0'.repeat(26), '0'.repeat(27)]) assert.equal(readInvite(bad), null)
  for (const a of ['192.168.1.2', '10.0.0.1', '172.20.0.1', '100.72.1.1', '127.0.0.1']) assert(isInside(a), a)
  for (const a of ['203.0.113.7', '100.128.0.1', '172.32.0.1', '8.8.8.8']) assert(!isInside(a), a)
})
test('nobody sees anything before the host lets them in', async () => {
  const h = await hosting()
  const g = await joining(h.code)
  await until(() => g.state === 'waiting')
  await new Promise((r) => setTimeout(r, 100))
  assert.deepEqual([g.plan, g.crew], [null, []])
  assert.deepEqual(h.view.crew.map((p) => p.callsign), ['Boss'])
  h.host.approve(h.view.waiting[0].id, false)
  await until(() => g.state === 'over')
  assert.equal(g.why, 'refused')
  assert.equal(h.view.waiting.length, 0)
})
test('positions, statuses, finds and plan changes reach everyone', async () => {
  const h = await hosting(), a = await approved(h, 'Alpha'), b = await approved(h, 'Bravo')
  assert.equal(b.plan.name, 'Secret moon survey')
  assert(b.crew.every((p) => p.fix === null), 'nobody shares a position by default')
  a.guest.say({ t: 'me', as: id(5), status: 'Need help' })
  a.guest.say({ t: 'fix', fix: fix(1) })
  a.guest.say({ t: 'fix', fix: fix(9) })
  const seen = await until(() => b.crew.find((p) => p.callsign === 'Alpha' && p.before))
  assert.deepEqual([seen.fix.km[0], seen.before.km[0], seen.status, seen.as], [9, 1, 'Need help', id(5)])
  a.guest.say({ t: 'fix', fix: null })
  await until(() => b.crew.find((p) => p.callsign === 'Alpha' && !p.fix && !p.before))
  h.host.say({ t: 'fix', fix: fix(4) })
  await until(() => a.crew.find((p) => p.host && p.fix?.km[0] === 4))
  a.guest.say({ t: 'find', point: { id: id(7), kind: 'deposit', name: 'Quantanium', note: '', system: 'stanton', body: 'daymar', km: [1, 2, 3] } })
  await until(() => h.finds.length === 1)
  h.host.setPlan(plan('New name'))
  await until(() => a.plan.name === 'New name' && b.plan.name === 'New name')
})
test('old positions disappear', async () => {
  const h = await hosting(), a = await approved(h, 'Alpha')
  a.guest.say({ t: 'fix', fix: fix(1, LIVE.positionMs - 300) })
  await until(() => h.view.crew.some((p) => p.fix))
  await new Promise((r) => setTimeout(r, 400))
  h.host.lock(true)
  assert(h.view.crew.every((p) => !p.fix))
})
test('the connection carries nothing readable, and a wrong secret gets nothing', async () => {
  const h = await hosting()
  const heard = []
  const tap = net.createServer((c) => { const up = net.connect(h.host.port, '127.0.0.1'); for (const [from, to] of [[c, up], [up, c]]) { from.on('data', (d) => { heard.push(d); to.write(d) }); from.on('error', () => {}); from.on('close', () => to.destroy()) } })
  await new Promise((r) => tap.listen(0, '127.0.0.1', r))
  const g = await joining({ address: '127.0.0.1', port: tap.address().port, secret: h.host.secret }, 'Hidden-Name')
  h.host.approve((await until(() => h.view.waiting[0])).id, true)
  await until(() => g.plan)
  g.guest.say({ t: 'fix', fix: fix(123456) })
  await until(() => g.crew.some((p) => p.fix))
  const all = Buffer.concat(heard)
  assert(all.length > 500)
  for (const word of ['Hidden-Name', 'Secret moon', 'daymar', 'join', '123456', 'Boss']) assert(!all.includes(word), word)
  assert(!all.includes(Buffer.from(h.host.secret)), 'the secret itself is never sent')
  tap.close()

  const wrong = await joining({ ...readInvite(h.code), secret: new Uint8Array(10) }, 'Spy')
  await until(() => wrong.state === 'over')
  assert.equal(wrong.why, 'code')
  assert(!h.view.waiting.length && !h.view.crew.some((p) => p.callsign === 'Spy'))
  // Without the shared secret, or without encryption at all, there is no way in.
  for (const connect of [() => tls.connect({ port: h.host.port, host: '127.0.0.1', rejectUnauthorized: false }), () => { const s = net.connect(h.host.port, '127.0.0.1'); s.write('{"t":"join","v":1,"callsign":"Spy"}\n'); return s }]) {
    const s = connect(); let got = ''
    s.on('data', (d) => { got += d.toString('latin1') })
    await new Promise((r) => { s.on('error', () => {}); s.on('close', r) })
    assert(!got.includes('"t"'))
  }
  assert.equal(h.view.waiting.length, 0)
})
test('a member can’t be fooled by a host without the secret', async () => {
  const fake = new Host('Fake', plan(), { changed() {}, find() {}, ended() {} })
  open.push(fake)
  await fake.listen(0, '127.0.0.1')
  const g = await joining({ address: '127.0.0.1', port: fake.port, secret: new Uint8Array(10).fill(7) })
  await until(() => g.state === 'over')
  assert.deepEqual([g.why, g.plan], ['code', null])
})
test('lock, remove and end', async () => {
  const h = await hosting(), a = await approved(h, 'Alpha'), b = await approved(h, 'Bravo')
  h.host.lock(true)
  const late = await joining(h.code, 'Late')
  await until(() => late.state === 'over')
  assert.equal(late.why, 'locked')
  h.host.remove(h.view.crew.find((p) => p.callsign === 'Alpha').id)
  await until(() => a.state === 'over')
  assert.equal(a.why, 'removed')
  await until(() => !b.crew.some((p) => p.callsign === 'Alpha'))
  h.host.end()
  await until(() => b.state === 'over')
  assert.deepEqual([b.why, h.ended], ['ended', true])
  const after = await joining(h.code, 'After')
  await until(() => after.state === 'over')
  assert.equal(after.why, 'unreachable')
})
test('a dropped member comes back without asking, even when the session is locked', async () => {
  const h = await hosting()
  let links = []
  const relay = net.createServer((c) => { const up = net.connect(h.host.port, '127.0.0.1'); links.push(c, up); c.pipe(up).pipe(c); for (const s of [c, up]) s.on('error', () => {}) })
  await new Promise((r) => relay.listen(0, '127.0.0.1', r))
  const g = await joining({ address: '127.0.0.1', port: relay.address().port, secret: h.host.secret }, 'Alpha')
  h.host.approve((await until(() => h.view.waiting[0])).id, true)
  await until(() => g.state === 'in')
  g.guest.say({ t: 'me', as: null, status: 'Busy' })
  await until(() => h.view.crew.some((p) => p.status === 'Busy'))
  h.host.lock(true)
  const you = g.you
  links.forEach((s) => s.destroy()); links = []
  await until(() => g.state === 'back')
  await until(() => g.state === 'in')
  assert.equal(g.you, you)
  await until(() => h.view.crew.length === 2 && h.view.crew.every((p) => p.here))
  relay.close()
})
test('members can’t send what they shouldn’t', () => {
  const point = { id: id(7), kind: 'hazard', name: 'x', note: '', system: 'stanton', body: null, km: [1, 2, 3] }
  assert(readFromMember({ t: 'find', point }))
  const bad = [null, 1, {}, { t: 'crew' }, { t: 'join', v: 1, callsign: '' }, { t: 'join', v: 1, callsign: 'A', pass: 'x' }, { t: 'find', point: { ...point, kind: 'rally' } }, { t: 'me', as: 'x', status: 'Ready' }, { t: 'me', as: null, status: 'Drunk' },
    { t: 'fix', fix: fix(1, -1) }, { t: 'fix', fix: fix(1, LIVE.positionMs + 1) }, { t: 'fix', fix: { ...fix(), km: [1, 2] } }, { t: 'fix' }]
  for (const v of bad) assert.equal(readFromMember(v), null, JSON.stringify(v))
  const got = readFromMember({ t: 'fix', fix: { ...fix(), heading: 90, ship: 'Cutlass', speed: 1 } })
  assert.deepEqual(Object.keys(got.fix).sort(), ['ageMs', 'body', 'km', 'system'], 'no heading, ship or speed gets through')
  assert.equal(readFromHost({ t: 'crew', crew: Array(41).fill({}) }), null)
  assert.equal(readFromHost({ t: 'plan', plan: {} }), null)
})
const never = () => new AbortController().signal
test('the router opens and closes one port, and tells when it can’t', async () => {
  const r = await pretendRouter({ forever: true }), notes = memory(), look = () => gatewayAt(r.url)
  const opened = await openRouter(50123, 3600, notes, never(), look)
  assert.deepEqual([opened.address, opened.local, r.leases], ['203.0.113.7', '127.0.0.1', ['3600', '0']])
  assert.deepEqual([...r.maps], [['50123', { client: '127.0.0.1', port: '50123', protocol: 'TCP', name: 'Citizen Navigator' }]])
  assert.deepEqual(notes.list.map((l) => l.port), [50123])
  await opened.close()
  assert.deepEqual([r.maps.size, notes.list], [0, []])
  r.outside = '100.70.1.1'
  await assert.rejects(openRouter(1, 1, notes, never(), look), (e) => e.problem === 'shared')
  r.outside = '203.0.113.7'; r.refuse = '718'
  await assert.rejects(openRouter(1, 1, notes, never(), look), (e) => e.problem === 'refused')
  await assert.rejects(openRouter(1, 1, notes, never(), async () => null), (e) => e.problem === 'none')
  assert.deepEqual(notes.list, [])
  assert.equal(await gatewayAt('http://8.8.8.8/desc.xml'), null, 'never asks a site on the internet')
  r.close()
})
test('a router that opens the port without answering in time gets it closed again', async () => {
  const r = await pretendRouter(), notes = memory()
  r.slow = 5000
  await assert.rejects(openRouter(50124, 3600, notes, never(), () => gatewayAt(r.url)), (e) => e.problem === 'refused')
  assert.deepEqual([r.maps.size, notes.list], [0, []], 'seen a moment later and closed')
  r.slow = 11_000
  await assert.rejects(openRouter(50127, 3600, notes, never(), () => gatewayAt(r.url)), (e) => e.problem === 'refused')
  assert.equal(notes.list.length, 1, 'remembered')
  await until(() => r.maps.size === 1)
  await closeLeftovers(notes, () => gatewayAt(r.url), () => false)
  assert.deepEqual([r.maps.size, notes.list], [0, []])
  r.close()
})
test('ports left open by a crash are closed at the next start, and nobody else’s', async () => {
  const r = await pretendRouter({ forever: true }), look = () => gatewayAt(r.url), notes = memory()
  await openRouter(50125, 3600, notes, never(), look)
  let looked = 0
  await closeLeftovers(memory(), async () => { looked++; return null })
  assert.equal(looked, 0, 'no search for a router without a reason')
  await closeLeftovers(notes, look, () => true)
  assert.equal(r.maps.size, 1, 'another copy of the app is still using it')
  await closeLeftovers(notes, async () => null, () => false)
  assert.equal(notes.list.length, 1, 'tried again later when no router answers')
  r.id = 'uuid:hotel'
  await closeLeftovers(notes, look, () => false)
  assert.equal(notes.list.length, 1, 'kept while on another network')
  r.id = 'uuid:router-1'
  await closeLeftovers(notes, look, () => false)
  assert.deepEqual([r.maps.size, notes.list], [0, []])
  notes.list = [{ port: 50126, local: '127.0.0.1', router: r.id, pid: 1 }]
  r.maps.set('50126', { client: '127.0.0.1', port: '50126', protocol: 'TCP', name: 'Some game' })
  await closeLeftovers(notes, look, () => false)
  assert.deepEqual([r.maps.size, notes.list], [1, []])
  r.close()
})
