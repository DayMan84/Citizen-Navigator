// Landing approaches for everyone: what is sent, approval by the owner only, votes for each ship size, and an older service.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { build } from 'esbuild'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SERVICE = 'https://approaches.test', KEY = 'k'.repeat(43)
async function bundle(contents, define = {}) {
  const r = await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, define, logLevel: 'error', bundle: true, write: false, format: 'cjs', platform: 'node', alias: { '@': path.join(root, 'src') } })
  return r.outputFiles[0].text
}
function run(code, localStorage, fetch, window = {}) {
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', 'localStorage', 'fetch', 'window', code)(mod, mod.exports, createRequire(import.meta.url), localStorage, fetch, { ...window, localStorage })
  return mod.exports
}
const [appCode, serverCode] = await Promise.all([
  bundle(['store/sharedApproachStore', 'store/approachStore', 'nav/approach', 'data/stanton'].map((n) => `export * from './src/${n}'`).join('\n')
    + "\nexport { useNavStore } from './src/store/navStore'; export { useSystemStore } from './src/store/systemStore'", { 'import.meta.env': JSON.stringify({ VITE_REPORT_URL: SERVICE }) }),
  bundle("export * from './server/api'; export * from './server/approaches'"),
])
const server = run(serverCode)

function service() {
  const sql = new DatabaseSync(':memory:')
  sql.exec(fs.readFileSync(path.join(root, 'server/schema.sql'), 'utf8'))
  const statement = (text, values = []) => ({ bind: (...v) => statement(text, v), all: async () => ({ results: sql.prepare(text).all(...values) }) })
  const db = { prepare: (text) => statement(text), batch: async (list) => { for (const s of list) await s.all() } }
  const s = { sql, down: false, old: false, now: undefined, key: KEY, sent: [] }
  s.fetch = async (url, init) => {
    if (s.down) throw new TypeError('offline')
    if (s.old) return new Response('{}', { status: 404 })
    if (init?.body) s.sent.push(init.body)
    return server.handle(new Request(url, init), db, s.now, s.key)
  }
  s.review = async (step, key = KEY) => {
    const r = await s.fetch(`${SERVICE}/v1/approaches/review`, { method: 'POST', body: JSON.stringify(step), headers: key === null ? {} : { authorization: `Bearer ${key}` } })
    return { status: r.status, body: await r.json() }
  }
  s.post = async (to, body) => (await s.fetch(`${SERVICE}/v1/approaches${to}`, { method: 'POST', body: JSON.stringify(body) })).status
  s.list = async (system = 'stanton') => (await (await s.fetch(`${SERVICE}/v1/approaches?system=${system}`)).json()).approaches
  return s
}
async function player(s, { owner = false } = {}) {
  const store = new Map()
  const local = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) }
  const load = () => run(appCode, local, async (url, init) => String(url).startsWith('/data')
    ? { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, 'public', String(url).split('?')[0]), 'utf8')) } : s.fetch(url, init),
  owner ? { scNav: { canReview: async () => true, review: (step, of) => { assert.equal(of, 'approaches'); return s.review(step) } } } : {})
  const m = load()
  m.useSystemStore.setState({ systemId: 'stanton' })
  await m.loadSystemDump('stanton')
  m.useNavStore.setState({ ready: true })
  return { ...m, load, store, state: () => m.useSharedApproaches.getState(), hint: () => m.useNavStore.getState().hint }
}
const site = { frame: 'ground', body: 'hurston', km: [1000, 100, 50] }
const PLAN = { course: 60, slope: 8, length: 6000, hover: 40, speed: 120 }
const straight = (m, more = {}) => m.straightApproach({ name: 'Pad 4', system: 'stanton', site, siteFrom: 'fix', siteHeight: true, ...more }, PLAN)
/** As recorded by the app: measured and tracked gates, and what the telemetry added. */
const recorded = (m) => ({
  ...straight(m), kind: 'recorded', at: 1.8e12 + 12_345,
  gates: [{ e: -5000, n: 0, u: 777, from: 'fix' }, { e: -2500, n: 3, u: 431, from: 'estimate' }, { e: 0, n: 0, u: 41, from: 'fix' }],
  plan: { ...PLAN, speed: 137 }, own: { ship: 'Secret Ship', altitude: 912, speeds: [137, 61, 8], clear: [333, 222, 20], drift: 4 },
})
const raw = (over = {}) => ({ id: crypto.randomUUID(), name: 'Pad', note: '', system: 'stanton', placeName: '', site, siteFrom: 'fix', siteHeight: true, kind: 'straight', plan: PLAN, gates: [], missed: { climb: 500, heading: 60 }, size: null, ...over })

test('an approach is seen by nobody else until the owner approves it, and then everyone can fly it', async () => {
  const s = service(), [a, b, boss] = [await player(s), await player(s), await player(s, { owner: true })]
  const own = straight(a, { name: ' Pad\u202e 4 ', size: 'large' })
  a.keepApproach(own)
  await a.syncApproaches()
  assert.equal(a.shareApproach(own), null)
  await a.syncApproaches()
  assert.equal(a.state().mine[0].state, 'waiting')
  assert(a.alreadySent(own, a.state().mine), 'the same one is not sent twice')
  assert(!a.alreadySent({ ...own, note: 'New' }, a.state().mine))
  await b.syncApproaches()
  assert.deepEqual(b.state().live.stanton, [])
  await boss.reviewApproach({ action: 'list' })
  const [w] = boss.state().toReview
  assert.equal(w.name, 'Pad 4', 'hidden characters are gone')
  boss.showShared(w)
  assert(boss.getBody(boss.placeIdOf(w.id)), 'the owner can look at it first')
  await boss.reviewApproach({ action: 'approve', id: w.id, name: 'Pad four', note: 'Mind the crane', size: 'large' })
  await Promise.all([a.syncApproaches(true), b.syncApproaches(true)])
  assert.equal(a.state().mine[0].state, 'live')
  const [got] = b.state().live.stanton
  assert.deepEqual([got.name, got.note], ['Pad four', 'Mind the crane'])
  b.flyShared(got)
  const flown = b.useApproaches.getState().list.find((v) => v.id === got.id)
  assert.equal(b.useApproaches.getState().active, got.id)
  assert.deepEqual([flown.gates, flown.site, flown.plan], [own.gates, own.site, own.plan])
  assert.equal(b.load().useSharedApproaches.getState().live.stanton.length, 1, 'there at once after a restart')
  await boss.reviewApproach({ action: 'remove', id: got.id })
  await Promise.all([a.syncApproaches(true), b.syncApproaches(true)])
  assert(b.isWithdrawn(got.id, 'stanton', b.state()), 'the copy says that it was taken down')
  assert.equal(a.state().mine[0].state, 'refused')
})
test('nothing from telemetry is sent, and the service turns it down if it is', async () => {
  const s = service(), a = await player(s), own = recorded(a)
  assert.equal(a.shareApproach(own), null)
  await a.syncApproaches(); await a.syncApproaches()
  assert.equal(a.state().mine[0].state, 'waiting')
  // The two random ids can hold any digits by chance. They have to be exactly what they should be, and are then left out.
  const first = JSON.parse(s.sent[0]), ids = [first.approach.id, first.reporter]
  assert.equal(ids[0], a.state().mine[0].id)
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  const words = ids.reduce((text, id) => text.replaceAll(`"${id}"`, '""'), s.sent.join() + s.sql.prepare('SELECT data FROM approaches').get().data)
  for (const secret of ['Secret Ship', 'estimate', 'own', '912', '431', '137', '333', '222', '12345', '"at"']) assert(!words.includes(secret), secret)
  assert.equal(JSON.parse(s.sent[0]).approach.gates.length, 2)
  assert.match(a.shareApproach({ ...straight(a), siteFrom: 'estimate' }), /showlocation/)
  const reporter = crypto.randomUUID()
  const gate = { e: -900, n: 0, u: 90, from: 'fix' }
  for (const bad of [{ own: {} }, { own: { speeds: [1] } }, { siteFrom: 'estimate' }, { kind: 'recorded', gates: [{ ...gate, from: 'estimate' }] }]) assert.equal(await s.post('', { reporter, approach: raw(bad) }), 400, JSON.stringify(bad))
  assert.equal(await s.post('', { reporter, approach: raw({ kind: 'recorded', gates: [{ ...gate, radar: 55 }], ship: 'Secret Ship' }) }), 200)
  assert(!s.sql.prepare('SELECT group_concat(data) AS d FROM approaches').get().d.match(/radar|Secret/), 'unknown fields are dropped')
})
test('only the key can approve', async () => {
  const s = service()
  for (const key of [null, '', KEY.slice(1), 'undefined']) assert.equal((await s.review({ action: 'list' }, key)).status, 403, String(key))
  for (const key of ['', undefined]) { s.key = key; assert.equal((await s.review({ action: 'list' })).status, 403) }
})
test('the service refuses nonsense and limits what one copy can send', async () => {
  const s = service(), reporter = crypto.randomUUID()
  s.now = 1.8e12
  const bads = [{ name: '...' }, { name: 'n'.repeat(81) }, { note: 'n'.repeat(501) }, { id: '1' }, { system: 'sol' }, { site: null }, { site: { ...site, frame: 'unturned' } }, { site: { ...site, body: 'a b' } }, { site: { ...site, km: [1, 2] } }, { site: { ...site, km: [1e6, 0, 0] } },
    { site: { frame: 'space', body: 'hurston', km: [1, 2, 3] } }, { plan: { ...PLAN, slope: 99 } }, { plan: { ...PLAN, speed: '9' } }, { plan: {} }, { missed: { climb: 0, heading: 1 } }, { kind: 'x' }, { kind: 'recorded' }, { kind: 'recorded', gates: Array(13).fill({ e: 1, n: 1, u: 1, from: 'fix' }) }, { size: 'huge' }, { siteHeight: 1 }]
  for (const bad of bads) assert.equal(await s.post('', { reporter, approach: raw(bad) }), 400, JSON.stringify(bad))
  assert.equal(await s.post('', { reporter, approach: null }), 400)
  const first = raw(), statuses = [await s.post('', { reporter, approach: first })]
  for (let i = 0; i < 10; i++) statuses.push(await s.post('', { reporter, approach: raw() }))
  assert.deepEqual(statuses.filter((v) => v !== 200), [429])
  assert.equal(await s.post('', { reporter, approach: first }), 200)
  const waiting = async () => (await s.review({ action: 'list' })).body.approaches.length
  await s.post('/undo', { reporter: crypto.randomUUID(), id: first.id })
  assert.equal(await waiting(), 10, 'nobody else can take it back')
  await s.post('/undo', { reporter, id: first.id })
  assert.equal(await waiting(), 9)
  assert.equal((await s.fetch(`${SERVICE}/v1/approaches`)).status, 400)
})
test('one vote for each copy and ship size, and bad ones leave the list until the owner puts them back', async () => {
  const s = service(), sender = crypto.randomUUID(), one = raw(), two = raw({ size: 'small' })
  for (const approach of [one, two]) await s.post('', { reporter: sender, approach })
  const vote = (id, size, good, reporter = crypto.randomUUID()) => s.post('/vote', { reporter, id, size, good })
  assert.equal(await vote(one.id, 'small', true), 409, 'not before it is approved')
  for (const { id } of [one, two]) await s.review({ action: 'approve', id, name: 'Pad', note: '', size: null })
  assert.equal(await vote(one.id, 'small', true, sender), 409, 'not on your own')
  assert.equal(await vote(one.id, 'huge', true), 400)
  const me = crypto.randomUUID()
  assert.equal(await vote(one.id, 'small', true, me), 200)
  await vote(one.id, 'small', false, me); await vote(one.id, 'large', true, me); await vote(one.id, 'small', true)
  const votesOf = async (id) => (await s.list()).find((a) => a.id === id)?.votes
  assert.deepEqual(await votesOf(one.id), { small: [1, 2], large: [1, 1] })
  for (let i = 0; i < 5; i++) { await vote(one.id, 'capital', false); await vote(two.id, 'capital', false) }
  assert.equal((await votesOf(one.id)).capital[1], 5, 'too tight for capital ships, but fine for others')
  assert.equal(await votesOf(two.id), undefined, 'works for nobody')
  await s.review({ action: 'keep', id: two.id })
  assert.deepEqual(await votesOf(two.id), {})
  s.now = Date.now()
  const busy = crypto.randomUUID()
  s.sql.exec(`WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 50) INSERT INTO approach_votes SELECT 'x' || n, '${busy}', 'small', 1, ${s.now} FROM c`)
  assert.equal(await vote(one.id, 'small', true, busy), 429)
})
test('the list is sorted for the ship size, and votes from the app count', async () => {
  const s = service(), p = await player(s)
  const make = (name, votes, size = null) => ({ ...raw({ name, size }), votes })
  const list = [make('one yes', { small: [1, 1] }), make('nineteen', { small: [19, 20] }), make('none', {}), make('large only', { large: [9, 9] }), make('too small', { large: [9, 9] }, 'small')]
  assert.deepEqual(p.ranked(list, 'small').slice(0, 2).map((a) => a.name), ['nineteen', 'one yes'])
  assert.equal(p.ranked(list, 'large')[0].name, 'large only')
  assert(!p.ranked(list, 'large').some((a) => a.name === 'too small'))
  assert.deepEqual(p.ranked(list, null, 'NINE').map((a) => a.name), ['nineteen'])
  const a = raw()
  await s.post('', { reporter: crypto.randomUUID(), approach: a })
  await s.review({ action: 'approve', id: a.id, name: 'Pad', note: '', size: null })
  await p.syncApproaches()
  await p.voteFor(a.id, true)
  assert.match(p.hint(), /ship size/)
  p.setShipSize('medium')
  await p.voteFor(a.id, true)
  assert.deepEqual(p.state().live.stanton[0].votes, { medium: [1, 1] })
  assert.equal(p.state().voted[a.id].medium, true)
})
test('with an older service or no connection nothing is offered, and what was shared goes later', async () => {
  const s = service(), p = await player(s, { owner: true })
  s.old = true
  await p.syncApproaches()
  assert.equal(p.state().available, false)
  s.old = false; s.down = true
  p.shareApproach(straight(p))
  await p.syncApproaches(); await p.syncApproaches()
  assert.equal(p.state().mine[0].state, 'unsent')
  s.down = false
  await p.syncApproaches()
  assert.equal(p.state().available, true)
  assert.equal(p.state().mine[0].state, 'waiting')
  await p.withdrawApproach(p.state().mine[0].id)
  assert.equal((await s.review({ action: 'list' })).body.approaches.length, 0)
})
