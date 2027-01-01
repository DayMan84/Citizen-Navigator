import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (file) => JSON.parse(readFileSync(path.join(root, 'public/data', file), 'utf8'))
const names = ['nav/passengers', 'nav/attendant', 'nav/passengerFlights', 'nav/hostile', 'nav/tours', 'nav/frames', 'nav/routePlan', 'store/passengerStore', 'store/navStore', 'store/overlayStore', 'store/dangerStore', 'store/systemStore', 'data/stanton', 'data/ships', 'hooks/useTelemetry', 'nav/telemetry']
const { outputFiles } = await build({
  stdin: { contents: [...names.map((n) => `export * from './src/${n}'`), "export * from './electron/services/telemetry'"].join('\n'), resolveDir: root, loader: 'ts' },
  define: { 'import.meta.env': '{"VITE_REPORT_URL":""}' }, logLevel: 'error', logOverride: { 'empty-import-meta': 'silent' },
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', alias: { '@': path.join(root, 'src') },
})
const saved = new Map()
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) }
let system = 'stanton'
globalThis.fetch = async (url) => ({ ok: true, json: async () => read(String(url).includes('cabins') ? 'cabins.json' : `systems/${/systems\/(\w+)/.exec(url)[1]}.json`) })
const titles = []
globalThis.window = { localStorage, scNav: { showTitle: (t) => titles.push(t) } }
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports
await m.loadSystemDump('stanton')
const { cabins } = read('cabins.json'), { ships } = read('ships.json')
const drive = m.driveFor(ships, 'Drake Cutlass Black', null)

const T = Date.parse('2026-12-30T12:00:00Z')
const A = { id: 'a', name: 'Lorville', system: 'stanton' }, B = { id: 'b', name: 'Orison', system: 'stanton' }
const offer = { id: 'x', from: A, to: B, passengers: 10, loadS: 35, unloadS: 21, points: 40, metres: 1e10 }
/** Flies a scripted trip at ten frames a second. */
function fly() {
  const t = m.newTrip(offer, 'SHIP', 'Ship', T), all = []
  const go = (seconds, moment) => {
    const out = []
    for (let i = 0; i < seconds * 10; i++) out.push(...m.step(t, { dt: 0.1, sign: false, piloting: true, landed: false, speed: 100, g: 1, air: true, present: true, atOrigin: false, atDestination: false, ...moment }))
    all.push(...out)
    return out
  }
  const down = { landed: true, speed: 0 }
  return { t, go, all, kinds: () => all.map((h) => h.kind), board: () => go(36, { ...down, atOrigin: true }), land: (sign) => go(23, { ...down, sign, atDestination: true }) }
}

test('a flight with the sign on at both ends is perfect, and forgetting it costs 10 each time', () => {
  for (const [up, dn, score] of [[true, true, 100], [false, true, 90], [true, false, 90], [false, false, 80]]) {
    const f = fly()
    f.board()
    assert.equal(f.t.stage, 'ready')
    f.go(60, { sign: up })
    f.land(dn)
    assert.equal(f.t.score, score)
    assert.equal(f.all.at(-1).kind, 'over')
    assert.equal(f.all.at(-1).failure, undefined)
    assert.equal(m.earned(f.t), Math.round(offer.points * score / 100))
  }
})
test('bouncing on the pad is one landing, and a later stop is another', () => {
  const f = fly()
  f.board()
  f.go(60, {})
  f.go(3, { landed: true, speed: 0 }); f.go(2, { speed: 3 }); f.go(1, { landed: true, speed: 0 })
  assert.equal(f.t.score, 80)
  f.go(40, { landed: true, speed: 0 })
  f.go(60, {})
  assert.equal(f.t.score, 70)
})
test('a ship that docks instead of landing arrives when its pilot leaves the seat', () => {
  const f = fly()
  f.board()
  f.go(60, { sign: true }); f.go(5, { sign: true, speed: 0.1, atDestination: true })
  assert.equal(f.t.stage, 'flying')
  f.go(23, { sign: true, piloting: false, landed: undefined, speed: undefined, g: undefined, air: undefined, atDestination: true })
  assert.deepEqual([f.all.at(-1).kind, f.t.score], ['over', 100])
})
test('leaving before everyone is aboard takes nobody anywhere', () => {
  const f = fly()
  f.go(10, { landed: true, speed: 0, atOrigin: true }); f.go(60, {}); f.land(true)
  assert.deepEqual([f.t.stage, f.t.score, f.all.length], ['boarding', 100, 0])
})
test('only two and a half seconds over the limit of the ship without the sign count, once a turn', () => {
  const f = fly()
  f.board(); f.go(30, { sign: true })
  f.go(2.3, { g: 7.5 }); f.go(3, {})
  assert.equal(f.t.score, 100)
  f.go(20, { g: 7.5 })
  assert.equal(f.t.score, 95)
  f.go(3, {}); f.go(3, { g: 9 })
  assert.equal(f.t.score, 90)
  f.go(3, {}); f.go(30, { g: 9, sign: true }); f.go(30, { g: 6.9 })
  assert.equal(f.t.score, 90)
  f.go(3, {}); f.go(30, { g: 7.5, limitG: 8 })
  assert.equal(f.t.score, 90)
  assert.deepEqual(f.go(3, { g: 6.5, limitG: 6 }), [{ kind: 'fault', what: 'turn', cost: 5, g: 6 }])
  const limit = (name) => m.limitOf(cabins, { key: '', name })
  assert.deepEqual(['Origin 600i Explorer', 'Origin 600i Touring', '600i Touring', 'Origin 600i'].map((name) => m.roomOf(cabins, { key: '', name })), [17, 17, 17, 17])
  assert.deepEqual(['Drake Cutter', 'Origin 600i', 'Drake Cutlass Black', '890 Jump', 'C2 Hercules Starlifter', 'Idris-P', 'No such ship'].map(limit), [8, 7, 7, 6, 7, 6, undefined])
})
test('every score has a mood, in John’s bands', () => {
  const mood = (score, extra) => m.moodOf({ score, airOffS: 0, ...extra })
  for (const [name, ...scores] of [['Happy', 100, 95, 90], ['Uncomfortable', 89.9, 80, 70], ['Agitated', 60, 50], ['Unhappy', 40, 30], ['Angry', 20, 10], ['Furious', 9.9, 0]])
    for (const s of scores) assert.equal(mood(s), name, String(s))
  assert.equal(mood(100, { airOffS: 5 }), 'Uncomfortable')
  assert.equal(mood(0, { failure: 'expired' }), 'Lost')
})
test('the ship list in the README has the limits the app uses', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  const list = [...readme.split('<!-- ship list -->')[1].split('<!-- end of ship list -->')[0].matchAll(/(?:\| |· )([^|·]+?) \*\*(\d+)\*\*/g), ...readme.split('| Most passengers |')[1].split('<details>')[0].matchAll(/\| ([^|]*[a-z0-9)]) \| (\d+)(?:\\\*)? \|/gi)]
  assert(list.length > 50, String(list.length))
  for (const [, name, n] of list) assert.equal(Number(n), m.roomIn(cabins.find((c) => c.name.replace(/^MISC /, '') === name.replace(' (both kinds)', ''))), name)
  // A Captain can fill any ship.
  assert.equal(Math.max(...cabins.map((c) => c.room)), m.RANKS.at(-1).most)
  const room = (id) => m.roomIn(cabins.find((c) => c.id === id))
  // John's own estimates: 5 to 6, about 15, 15 to 20, 5, and 30 to 50 with fewer in the Assault.
  const john = { MISC_Freelancer: [5, 6], RSI_Zeus_CL: [14, 16], ANVL_Asgard: [15, 20], RSI_Constellation_Mk5_Centaurus: [5, 5], DRAK_Ironclad: [30, 50], DRAK_Ironclad_Assault: [20, room('DRAK_Ironclad') - 1] }
  for (const [id, [least, top]] of Object.entries(john)) assert(room(id) >= least && room(id) <= top, `${id} ${room(id)}`)
  assert.deepEqual([room('ARGO_MPUV_Transport'), room('ORIG_890Jump'), room('ORIG_600i_Touring'), room('ORIG_600i')], [8, 56, 17, 17])
})
test('five minutes without life support kills everyone, and the letter waits for the landing', () => {
  const f = fly()
  f.board(); f.go(30, { sign: true })
  assert.deepEqual(f.go(2, { air: false }).length, 0)
  f.go(10, {})
  assert.equal(f.t.score, 100)
  f.go(150, { air: false })
  const half = f.t.score
  assert(half < 75 && half > 65, String(half))
  assert.deepEqual(f.go(1, {}).map((h) => h.kind), ['airOn'])
  assert.equal(f.t.airOffS, 0)
  f.go(299, { air: false })
  assert(!f.t.failure || f.t.failure === 'complaints')
  // The pilot leaving the seat does not turn it back on.
  f.go(2, { piloting: false, landed: undefined, speed: undefined, g: undefined, air: undefined })
  assert.equal(f.t.failure, 'expired')
  assert(!f.kinds().includes('over'))
  assert.deepEqual(f.go(1, { landed: true, speed: 0 }).find((h) => h.kind === 'over'), { kind: 'over', failure: 'expired' })
})
test('a ship that never reported life support, or is powered down on the ground, is no danger', () => {
  const f = fly()
  f.board(); f.t.airSeen = false
  f.go(400, { sign: true, air: undefined }); f.go(400, { sign: true, air: false })
  assert.equal(f.t.score, 100)
  const g = fly()
  g.board(); g.go(30, { sign: true }); g.go(400, { sign: true, landed: true, speed: 0, air: false })
  assert.equal(g.t.score, 100)
})
test('a score under 10 fails the flight at once, and corporate writes after the landing', () => {
  const f = fly()
  f.board(); f.go(30, {})
  for (let i = 0; i < 16; i++) { f.go(6, { g: 8 }); f.go(3, {}) }
  assert.equal(f.t.failure, undefined)
  assert.equal(f.t.score, 10)
  f.go(6, { g: 8 })
  assert.equal(f.t.failure, 'complaints')
  assert(!f.kinds().includes('over'))
  f.go(1, { landed: true, speed: 0 })
  assert.deepEqual(f.all.at(-1), { kind: 'over', failure: 'complaints' })
})
test('dying in flight loses everyone, and the letter waits until the pilot is up again', () => {
  const f = fly()
  f.board(); f.go(60, { sign: true })
  assert.deepEqual(m.step(f.t, { dt: 0.1, sign: true, piloting: true, present: true, died: true, atOrigin: false, atDestination: false }), [{ kind: 'lost' }])
  const gone = { piloting: false, landed: undefined, air: undefined }
  assert.equal(f.go(60, { ...gone, present: false }).length, 0)
  assert.equal(f.go(5, { ...gone }).length, 0)
  assert.deepEqual(m.step(f.t, { dt: 0.1, sign: true, piloting: false, present: true, revived: true, atOrigin: false, atDestination: false }), [{ kind: 'over', failure: 'lost' }])
  // Without a respawn event, being on foot for a while says the same.
  const g = fly()
  g.board(); g.go(60, {}); m.step(g.t, { dt: 0.1, piloting: true, present: true, died: true })
  assert(g.go(21, gone).some((h) => h.kind === 'over'))
})
test('a ship lost before it has really left costs nothing, and still gets a letter', () => {
  const lose = (fly1) => { const f = fly(); fly1(f); m.step(f.t, { dt: 0.1, piloting: true, present: true, died: true }); return f.t }
  // Up slowly, into something invisible, and down again.
  const bumped = lose((f) => { f.board(); f.go(5, { sign: true, speed: 3 }); f.go(58, { sign: true, speed: 0.5 }) })
  const standing = lose((f) => { f.board() })
  const away = lose((f) => { f.board(); f.go(60, { sign: true, speed: 100 }) })
  assert.deepEqual([bumped, standing, away].map((t) => [t.failure, m.neverLeft(t, 'lost'), m.afterFailure(1000, t, 'lost') < 1000]), [['lost', true, false], ['lost', true, false], ['lost', false, true]])
  const lost = m.resultOf(bumped, T, 0)
  assert.equal(lost.free, true)
  assert.equal(m.ratingOf([{ score: 90 }, lost]), 90)
  assert.equal(m.afterFailure(1000, bumped, 'expired') < 1000, true)
  const letter = m.letterText({ failure: 'lost', free: true, at: T, to: 'Port Tressler', passengers: 4, before: 127, after: 127, complaints: [] })
  assert.match(letter.body.join(' '), /all 4 passengers died.*costs you no rank points, and you keep your rank of Cadet/)
})
test('losses under the old rule are given back once, and nothing else changes', () => {
  const old = [{ at: 1, score: 98, points: 24, passengers: 4, to: 'A' }, { at: 2, score: 0, points: -48, passengers: 4, to: 'B', failure: 'cancelled' }, { at: 3, score: 0, points: -100, passengers: 2, to: 'C', failure: 'lost', notes: [] }]
  const once = m.forgive(107, old), twice = m.forgive(once.points, JSON.parse(JSON.stringify(once.results)))
  assert.deepEqual([once.points, once.results.slice(0, 2)], [207, old.slice(0, 2)])
  assert.deepEqual([once.results[2].points, once.results[2].notes], [0, ['The 100 rank points for this loss were given back.']])
  assert.deepEqual([m.ratingOf(old).toFixed(1), m.ratingOf(once.results)], ['32.7', 49])
  assert.deepEqual(twice, once)
  // A loss under the new rule stays, also after a restart.
  const f = fly()
  f.board(); f.go(60, { sign: true }); m.step(f.t, { dt: 0.1, piloting: true, present: true, died: true })
  const fresh = JSON.parse(JSON.stringify([m.resultOf(f.t, T, -72)]))
  assert.deepEqual(m.forgive(500, fresh), { points: 500, results: fresh })
})
test('dying on foot beside a parked ship leaves the passengers alive', () => {
  const f = fly()
  f.board(); f.go(60, { sign: true }); f.go(5, { sign: true, landed: true, speed: 0 })
  m.step(f.t, { dt: 0.1, piloting: false, present: true, died: true })
  assert.equal(f.t.failure, undefined)
})
test('ranks follow the points, and a failure takes some off', () => {
  assert.deepEqual(m.RANKS.map((r) => r.name), ['Cadet', 'Trainee', 'Second Officer', 'First Officer', 'Senior First Officer', 'Captain'])
  assert.deepEqual([0, 249, 250, 15_000, 99_999].map((p) => m.rankAt(p)), [0, 0, 1, 5, 5])
  const t = { offer: { points: 40 }, awayM: 5000 }
  for (const [failure, cost] of [['cancelled', 80], ['complaints', 80], ['expired', 120], ['lost', 120]]) assert.equal(m.afterFailure(2000, t, failure), 2000 - cost)
  assert.equal(m.afterFailure(50, t, 'lost'), 0)
  // Only the minimum of the rank decides.
  assert.deepEqual([1080, 1079].map((p) => m.rankAt(m.afterFailure(p, t, 'complaints'))), [2, 1])
  assert.equal(m.ratingOf([]), null)
  assert.equal(m.ratingOf([{ score: 100 }, { score: 80 }, { score: 90, failure: 'lost' }]), 60)
})
test('letters say what went wrong and what it costs', () => {
  const base = { at: T, to: 'Orison', passengers: 4, before: 1050, after: 970, complaints: [] }
  for (const failure of ['complaints', 'expired', 'lost', 'cancelled']) assert.match(m.letterText({ ...base, failure }).body.join(' '), /costs you 80 rank points.*rank drops to Trainee/)
  assert.match(m.letterText({ ...base, failure: 'lost', before: 2000, after: 1800 }).body.join(' '), /200 rank points\. You keep your rank of Second Officer/)
  assert.match(m.letterText({ ...base, failure: 'lost', before: 0, after: 0 }).body.join(' '), /no rank points to lose/)
  const said = (x) => m.complaintsOf({ signFaults: 0, signLandings: 0, turns: 0, airlessS: 0, ...x })
  assert.deepEqual(said({}), [])
  assert.deepEqual(said({ signFaults: 1 }), ['You took off without the seatbelt sign on.'])
  assert.deepEqual(said({ signFaults: 5, signLandings: 2 }), ['You took off 3 times without the seatbelt sign on.', 'You landed twice without the seatbelt sign on.'])
  assert.deepEqual(said({ signFaults: 1, signLandings: undefined }), ['The seatbelt sign was off during a take-off or landing.'])
  assert.deepEqual(said({ signFaults: 2, signLandings: undefined }), ['The seatbelt sign was off during 2 take-offs or landings.'])
  assert.deepEqual(said({ turns: 1 }), ['A hard turn threw people about while the seatbelt sign was off.'])
  assert.deepEqual(said({ turns: 2 }), ['Hard turns threw people about twice while the seatbelt sign was off.'])
  assert.deepEqual([1, 59.7, 61, 125].map((airlessS) => said({ airlessS })[0].slice(34)), ['1 second.', '1 minute.', '1 minute and 1 second.', '2 minutes and 5 seconds.'])
})

const room = (ship) => m.roomIn(m.findShip(cabins, ship))
const port = (name) => m.getPorts().find((p) => p.place.name === name) ?? assert.fail(name)
const board = (name, extra) => m.offersAt(port(name), { room: 200, rank: 5, system: 'stanton', now: T, drive, goals: { route: [] }, ...extra })
test('bigger ships have more room, and fighters have none', () => {
  assert.equal(room('AEGS_Gladius'), 0)
  // Never the crew's seats, so a two-seat fighter takes nobody either. Starter ships take one.
  assert.deepEqual(['ANVL_Hornet_F7CM', 'AEGS_Avenger_Titan', 'DRAK_Cutter', 'CNOU_Nomad', 'RSI_Aurora_GS_MR'].map(room), [0, 1, 1, 1, 1])
  assert(board('Lorville', { room: 1, rank: 0 }).every((o) => o.passengers === 1))
  assert(room('ANVL_C8_Pisces') < room('DRAK_Cutlass_Black') && room('DRAK_Cutlass_Black') < room('RSI_Constellation_Taurus') && room('RSI_Constellation_Taurus') < room('ORIG_600i'))
  assert.equal(room('Something New'), 2)
})
test('boards suit the port, the ship and the rank', () => {
  const most = (list) => Math.max(...list.map((o) => o.passengers))
  const city = board('Lorville')
  assert(city.length >= 6)
  assert(most(city) > 30)
  assert(most(board('Lorville', { rank: 0 })) <= 4)
  assert(most(board('Lorville', { room: 3 })) <= 3)
  assert.equal(board('Lorville', { room: 0 }).length, 0)
  for (const p of m.getPorts().filter((p) => p.kind === 'outpost')) for (const o of board(p.place.name)) assert(o.passengers <= 6)
  const [small, large] = [...city].sort((a, b) => a.passengers - b.passengers).flatMap((o, i, all) => (i === 0 || i === all.length - 1 ? [o] : []))
  assert(large.loadS > small.loadS)
  assert.deepEqual(board('Lorville'), city)
  assert.notDeepEqual(board('Lorville', { now: T + m.SLOT_MS }).map((o) => o.id), city.map((o) => o.id))
  for (const o of city) assert.notEqual(o.to.id, o.from.id)
})
test('places under the fog leave no gaps on the board, and one that comes out joins the others', () => {
  const hidden = new Set(m.getPorts().filter((p) => p.kind === 'city' || p.kind === 'outpost').map((p) => p.place.id))
  const shown = (p) => !hidden.has(p.id), ids = (list) => list.map((o) => o.to.id)
  for (const p of m.getPorts().filter((p) => p.kind === 'station')) for (let i = 0; i < 6; i++) {
    const now = T + i * m.SLOT_MS, list = board(p.place.name, { now, shown })
    assert(list.length >= 4, `${p.place.name}: ${list.length}`)
    assert(list.every((o) => !hidden.has(o.to.id)))
    const found = m.getPorts().find((c) => c.kind === 'city').place.id
    const after = ids(board(p.place.name, { now, shown: (c) => shown(c) || c.id === found }))
    assert(after.filter((id) => !ids(list).includes(id)).every((id) => id === found))
    const busy = m.traffic(now, shown).find((b) => b.port === p)
    assert.deepEqual(busy.routes.map((r) => r.to.place.id).sort(), ids(list).sort())
  }
})
test('flights the player’s way come first, whether or not one was on the board', () => {
  const orison = port('Orison').place, far = m.getPorts().find((p) => p.kind === 'outpost').place
  for (const p of [orison, far]) {
    const list = board('Lorville', { goals: { route: [p.id] } })
    assert.deepEqual([list[0].to.id, list[0].match], [p.id, 'route'])
    assert.equal(list.filter((o) => o.match).length, 1)
  }
  const list = board('Lorville', { goals: { route: [orison.id], contract: { title: 'Local delivery', objective: 'Take the box to Port Tressler' } } })
  assert.deepEqual(list.slice(0, 2).map((o) => [o.to.name, o.match]), [['Orison', 'route'], ['Port Tressler', 'contract']])
  const code = board('Lorville', { goals: { route: [], contract: { title: '', objective: 'Deliver to HUR-L2 Faithful Dream Station' } } })
  assert.match(code[0].to.name, /HUR-L2/)
})
test('every system has ports, without ruins or places that are gone', async () => {
  for (const [id, few] of [['stanton', 60], ['pyro', 20], ['nyx', 60]]) {
    system = id
    await m.loadSystemDump(id)
    const list = m.getPorts()
    assert(list.length >= few, `${id}: ${list.length}`)
    assert(!list.some((p) => /olisar|moraine base|shelter|abandoned|kareah/i.test(p.place.name)))
    const busy = m.traffic(T)
    assert(busy.every((b) => b.flights > 0))
  }
  system = 'stanton'
  await m.loadSystemDump('stanton')
})

test('no flight or tour goes where passengers may be shot at', async () => {
  const jump = m.driveFor(ships, 'Origin 600i Touring', null), gone = {}
  for (system of ['stanton', 'pyro', 'nyx']) {
    await m.loadSystemDump(system)
    const names = new Set(m.getPorts().map((p) => p.place.name))
    const safe = { stanton: ['Lorville', 'Area 18', 'Orison', 'New Babbage', 'Port Tressler', 'HDMS Edmond'], pyro: ['Orbituary', 'Checkmate', "Narena's Rest", "Prophet's Peak"], nyx: ['Levski'] }[system]
    const hostile = { stanton: ['Grim HEX', 'MT DataCenter E2Q-NSG-Y', 'HDSF Barnabas', 'The Pit', 'Security Post Prashad', 'HDMS Perlman'], pyro: ['Ruin Station', 'Fallow Field', 'The Golden Riviera'], nyx: ['Lone Spur', 'New Hamlet'] }[system]
    const places = m.getAllPlaces()
    for (const n of safe) assert(names.has(n), n)
    for (const n of hostile) assert(places.some((p) => p.name === n) && !names.has(n), n)
    // Not even when the player is going there.
    const to = places.find((p) => p.name === hostile[0]), from = m.getPorts()[0]
    const o = { room: 17, rank: 5, system, now: T, drive: jump, goals: { route: [to.id] } }
    assert(!m.offersAt(from, o).some((f) => f.to.id === to.id || f.match))
    for (const t of m.toursAt(from, o)) for (const s of t.tour.sights) assert(!m.isHostile(m.getBody(s.id)), s.id)
    gone[system] = m.TOURS.filter((t) => t.system === system && !m.safeTours(system).some((s) => s.id === t.id)).map((t) => t.id)
  }
  assert.deepEqual(gone, { stanton: ['crusader-clouds'], pyro: ['bloom-retreats'], nyx: [] })
  system = 'stanton'
  await m.loadSystemDump('stanton')
  assert.deepEqual(m.safeTours('stanton')[0].sights.map((s) => s.name), ['The First River', 'The Canyon River', 'Dunboro', "Harper's Point"])
  assert.equal(m.portHere(undefined, { system, at: T, pos: m.currentGlobalPosition(m.getBody('microtech__mt-datacenter-e2q-nsg-y'), T) }), null)
})

// ---- the balance and the contract, and a whole flight through the store

const varint = (n) => { const out = []; while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128) } return Buffer.from([...out, n]) }
const field = (id, v) => (typeof v === 'number' ? Buffer.concat([varint(id * 8), varint(v)]) : (v = Buffer.isBuffer(v) ? v : Buffer.from(v), Buffer.concat([varint(id * 8 + 2), varint(v.length), v])))
const msg = (...parts) => Buffer.concat(parts)
const header = field(1, field(1, 1))
test('the balance and contract are read beside the frame, never into it', () => {
  const details = field(2, msg(field(1, 'id'), field(2, 'Haul it'), field(4, field(1, 'Go to Lorville'))))
  const bytes = (...actor) => msg(header, field(6, field(2, msg(...actor))))
  const wallet = new m.WalletReader()
  const first = bytes(field(4, 5_123_456_789), field(7, msg(field(1, 1), details)))
  assert.deepEqual(wallet.read(first), { uec: 5123456789, contract: { id: 'id', title: 'Haul it', giver: '', objective: 'Go to Lorville', done: 0, total: 0 } })
  assert.equal(wallet.read(bytes(field(4, 7), field(7, field(1, 1)))).contract.title, 'Haul it')
  assert.deepEqual(wallet.read(bytes(field(4, 7))), { uec: 7, contract: undefined })
  const text = JSON.stringify(m.decodeFrame(first))
  assert(!/5123456789|Haul|Lorville/.test(text))
})
test('life support is on, off or unknown', () => {
  const ship = (...parts) => m.decodeFrame(msg(header, field(3, field(2, msg(field(1, 'Titan'), ...parts))))).lifeSupport
  assert.deepEqual([ship(field(9, field(5, 1))), ship(field(9, field(1, 1))), ship()], [true, false, undefined])
})
test('being early or late moves the score, within limits', () => {
  const score = (flown) => m.timeScore(flown, 600)
  assert.deepEqual([600, 660, 540, 666, 534, 720, 480, 420, 60, 780, 6000].map(score), [0, 0, 0, -1, 1, -10, 10, 10, 10, -20, -20])
  const timed = (flown, etaS = 600, before = () => {}) => {
    const f = fly()
    f.t.offer = { ...offer, etaS }
    f.board()
    assert.equal(f.t.flownS, 0, 'boarding does not count')
    before(f)
    f.go(flown, { sign: true })
    f.land(true)
    return f
  }
  const early = timed(300)
  assert.deepEqual([early.t.score, early.t.earlyBonus, m.earned(early.t), m.mostPoints(early.t.offer)], [110, 10, 44, 44])
  assert.equal(early.all.find((h) => h.kind === 'arrived').change, 10)
  assert.equal(timed(600).t.score, 100)
  const late = timed(6000)
  assert.deepEqual([late.t.score, late.t.failure, late.all.find((h) => h.kind === 'arrived').change], [80, undefined, -20])
  // Not even a flight that has gone badly already fails for being late.
  const bad = timed(6000, 600, (f) => { f.t.score = 12 })
  assert.deepEqual([bad.t.score, bad.t.failure], [10, undefined])
  assert.deepEqual(m.complaintsOf({ ...late.t, flownS: 725, signFaults: 0, turns: 0, airlessS: 0 }), ['The flight was 2 minutes and 5 seconds behind schedule.'])
  // A flight saved before there were times goes on without one.
  const old = fly()
  old.board(); old.go(9000, { sign: true }); old.land(true)
  assert.deepEqual([old.t.score, old.all.some((h) => h.kind === 'arrived')], [100, false])
  assert.equal(m.ratingOf([{ score: 110 }]), 100)
})
test('landing at another place does not stop the clock', () => {
  const f = fly()
  f.t.offer = { ...offer, etaS: 600 }
  f.board(); f.go(100, { sign: true }); f.go(100, { landed: true, speed: 0, sign: true }); f.go(100, { sign: true })
  assert.equal(Math.round(f.t.flownS), 300)
})
test('boarding and leaving go on while the pilot is away, but not when the ship is', () => {
  const f = fly(), away = { piloting: false, atOrigin: false, atDestination: false }
  f.go(1, { landed: true, speed: 0, atOrigin: true })
  f.go(36, away)
  assert.equal(f.t.stage, 'ready')
  f.go(30, { sign: true })
  f.go(1, { landed: true, speed: 0, sign: true, atDestination: true })
  assert.equal(f.t.stage, 'unloading')
  f.go(22, away)
  assert.equal(f.all.at(-1).kind, 'over')
  const g = fly()
  g.go(10, { landed: true, speed: 0, atOrigin: true })
  g.go(5, {}); g.go(3, { landed: true, speed: 0 }); g.go(60, away)
  assert.equal(g.t.stage, 'boarding')
})
test('changing ships costs a little, upsets everyone for a while and takes boarding time', () => {
  const f = fly()
  f.t.offer = { ...offer, etaS: 600 }
  f.board(); f.go(100, { sign: true }); f.go(5, { landed: true, speed: 0, sign: true })
  m.transfer(f.t, 'OTHER', 'Other', 300)
  assert.deepEqual([f.t.score, f.t.stage, f.t.ship, f.t.offer.etaS, m.moodOf(f.t), m.counts(f.t)], [95, 'boarding', 'OTHER', 600, 'Uncomfortable', true])
  const before = f.t.flownS
  f.go(36, { landed: true, speed: 0, atOrigin: true })
  assert.equal(f.t.stage, 'ready')
  assert.equal(Math.round(f.t.flownS - before), 36, 'the clock goes on')
  f.go(200, { sign: true })
  assert.equal(m.moodOf(f.t), 'Happy')
  assert.deepEqual(m.complaintsOf(f.t), ['Everyone had to change ships.'])
  const g = fly()
  g.t.offer = { ...offer, etaS: 600 }
  g.board(); g.t.score = 12
  m.transfer(g.t, 'OTHER', 'Other', 300)
  assert.deepEqual([g.t.score, g.t.offer.etaS, m.counts(g.t)], [10, 300, false])
})
test('the expected time fits the distance and the ship', () => {
  const all = (ship) => ['Lorville', 'Everus Harbor', 'Orison'].flatMap((p) => board(p, { drive: m.driveFor(ships, ship, null) }))
  const slow = all('Avenger Titan'), quick = all('890 Jump')
  assert(slow.length > 5)
  for (const o of slow) assert(o.etaS % 10 === 0 && o.etaS >= 120 && o.etaS < 3600, `${o.to.name} ${o.etaS}`)
  const far = [...slow].sort((a, b) => b.metres - a.metres)[0]
  assert.notEqual(far.etaS, quick.find((o) => o.id === far.id).etaS)
  assert.deepEqual([300, 599, 600, 1500].map(m.gentleS), [60, 60, 120, 120])
  if (process.env.SHOW) for (const ship of ['Avenger Titan', 'Cutlass Black', 'C2 Hercules Starlifter', '890 Jump']) console.log(ship, all(ship).map((o) => `${o.from.name}>${o.to.name} ${(o.metres / 1e9).toFixed(1)}Gm ${(o.etaS / 60).toFixed(1)}m`).join(' | '))
})
test('a whole flight, from the board to the rank points, and a crash after it', () => {
  m.useOverlayStore.setState({ passengers: true, passengerSound: false })
  m.useNavStore.setState({ interactive: false })
  const orison = port('Orison').place, lorville = port('Lorville').place
  let at = T, n = 0
  const frames = (seconds, extra, where) => { for (let i = 0; i < seconds * 5; i++) m.passengerFrame({
    sequence: ++n, at: (at += 200), gameAt: at, actor: true, died: false, revived: false, vehicle: 1, ship: 'Drake Cutlass Black', shipClass: 'DRAK_Cutlass_Black', lifeSupport: true,
    locations: [{ id: 'StantonSolarSystem', name: 'Stanton' }, ...(where ? [{ id: where.id, name: where.name }] : [])], flight: { landed: false, speed: 200, g: 1 }, ...extra,
  }, 'stanton', null) }
  const down = { flight: { landed: true, speed: 0, g: 1 } }
  const state = () => m.usePassengers.getState()
  frames(3, down, lorville)
  assert.equal(state().here.place.name, 'Lorville')
  const list = board('Lorville', { room: room(state().ship.key), rank: 0, goals: { route: [orison.id] } })
  m.accept(list[0], at)
  assert.equal(m.useNavStore.getState().destination.id, orison.id)
  frames(list[0].loadS + 2, down, lorville)
  assert.equal(state().trip.stage, 'ready')
  m.setSign(true)
  frames(100, {})
  assert.equal(state().here, null)
  assert.equal(state().trip.stage, 'flying')
  m.setSign(false)
  frames(list[0].unloadS + 4, down, orison)
  assert.equal(state().trip, null)
  assert(list[0].etaS > 200)
  assert.equal(state().points, list[0].points)
  const first = state().results[0]
  assert.deepEqual([first.from, first.to, first.ship, first.etaS, first.failure, first.notes], ['Lorville', 'Orison', 'Drake Cutlass Black', list[0].etaS, undefined, ['You landed without the seatbelt sign on.']])
  assert(first.flownS > 95 && first.flownS < 105)
  assert.deepEqual([state().results.length, state().results[0].score, state().letter], [1, 100, null])

  const back = board('Orison', { room: 14, rank: 0 })[0]
  m.accept(back, at)
  frames(back.loadS + 2, down, orison)
  frames(30, {})
  frames(0.2, { died: true })
  assert.equal(state().trip.failure, 'lost')
  assert.deepEqual([titles.at(-1).title, titles.at(-1).skull], ['Passengers lost', true])
  m.giveUp()
  assert(state().trip, 'a failed flight cannot be dropped')
  frames(2, { vehicle: undefined, flight: undefined, ship: undefined, shipClass: undefined, lifeSupport: undefined, revived: true })
  assert.deepEqual([state().trip, state().letter.failure, state().points], [null, 'lost', 0])
  assert.equal(titles.at(-1).kicker, 'LETTER FROM CORPORATE')
  assert(titles.at(-1).body.length >= 2)
  assert.equal(titles.at(-1).skull, true)
  const kept = JSON.parse(saved.get('sc-nav-passengers-v1'))
  assert.equal(kept.letter.failure, 'lost')
  assert(!('here' in kept))

  // Switching the mode off: at once without a flight, and only after a yes during one.
  let off = 0
  m.leave(() => off++)
  assert.deepEqual([off, state().leaving], [1, null])
  m.usePassengers.setState({ points: 2000, letter: null })
  frames(2, down, orison)
  const last = board('Orison', { room: 14, rank: 2 }).find((o) => o.id !== back.id)
  // Before take-off both ways out are free, also with everyone aboard.
  m.accept(last, at)
  m.giveUp(at)
  assert.deepEqual([state().trip, state().points, state().letter], [null, 2000, null])
  m.accept(last, at)
  frames(last.loadS + 2, down, orison)
  assert.equal(state().trip.stage, 'ready')
  m.leave(() => off++)
  assert.deepEqual([off, state().trip, state().leaving, state().points, state().letter], [2, null, null, 2000, null])
  // After it they are not, not even after landing again.
  off = 1
  const fly = () => { m.accept(last, at); frames(last.loadS + 2, down, orison); frames(30, {}); frames(10, down, orison); assert.equal(state().trip.stage, 'flying') }
  fly()
  m.giveUp(at)
  assert.deepEqual([state().trip, state().letter.failure, state().points], [null, 'cancelled', 2000 - 2 * last.points])
  m.usePassengers.setState({ points: 2000, letter: null })
  fly()
  m.leave(() => off++)
  assert.equal(off, 1)
  m.stay()
  assert(state().trip && !state().leaving)
  m.leave(() => off++)
  m.leaveNow(at)
  assert.deepEqual([off, state().trip, state().leaving, state().letter.failure, state().points], [2, null, null, 'cancelled', 2000 - 2 * last.points])
  const { at: when, ...latest } = state().results.at(-1)
  assert.deepEqual(latest, { score: 0, points: -2 * last.points, passengers: last.passengers, to: last.to.name, from: last.from.name, ship: 'Drake Cutlass Black', failure: 'cancelled', notes: ['You took off without the seatbelt sign on.', 'You landed without the seatbelt sign on.'] })
  assert.equal(when, at)
})
test('taking another ship asks once, and moves the passengers only where both ships stand', async () => {
  const fetched = globalThis.fetch
  globalThis.fetch = async (url) => (String(url).includes('cabins') ? { ok: true, json: async () => ({ cabins }) } : fetched(url))
  m.usePassengers.setState({ trip: null, points: 2000, letter: null, taken: [], other: null, asking: false })
  const orison = port('Orison').place, lorville = port('Lorville').place
  let at = T + 9e6, n = 1e5
  const CUT = ['DRAK_Cutlass_Black', 'Drake Cutlass Black'], TITAN = ['AEGS_Avenger_Titan', 'Aegis Avenger Titan'], TAURUS = ['RSI_Constellation_Taurus', 'RSI Constellation Taurus']
  const frames = (seconds, ship, where, extra) => { for (let i = 0; i < seconds * 5; i++) m.passengerFrame({
    sequence: ++n, at: (at += 200), gameAt: at, actor: true, died: false, revived: false, ...(ship ? { vehicle: 1, shipClass: ship[0], ship: ship[1], lifeSupport: true, flight: { landed: Boolean(where), speed: where ? 0 : 200, g: 1 } } : {}),
    locations: where ? [{ id: where.id, name: where.name }] : [], ...extra,
  }, 'stanton', null) }
  const state = () => m.usePassengers.getState()
  frames(4, CUT, orison)
  await m.loadCabins()
  const o = board('Orison', { room: 5, rank: 2 }).find((x) => x.passengers > 3 && x.to.name !== 'Lorville')
  m.accept(o, at)
  // On foot, far from the port, everyone still comes aboard.
  frames(o.loadS + 4, null, null)
  assert.equal(state().trip.stage, 'ready')
  frames(1, TAURUS, orison)
  assert.equal(state().other, null, 'a moment is not a switch')
  frames(4, CUT, orison)
  assert.deepEqual([state().other, state().asking], [null, false])
  m.setSign(true)
  frames(20, CUT, null)
  frames(4, CUT, lorville)
  frames(5, null, lorville)
  // Another ship somewhere else is no place to move to.
  frames(5, TAURUS, orison); await null; frames(3, TAURUS, orison)
  assert.deepEqual([state().other.can, state().asking], ['apart', false])
  frames(5, TAURUS, lorville)
  assert.deepEqual([state().other.can, state().asking], ['yes', true])
  m.dontTransfer()
  frames(5, TAURUS, lorville)
  assert.equal(state().asking, false)
  // Declined: the flight waits with its clock running, even at the destination in the other ship.
  const flown = state().trip.flownS
  frames(5, TAURUS, null)
  frames(5, TAURUS, { id: o.to.id, name: o.to.name })
  assert.deepEqual([state().trip.stage, state().trip.shipName], ['flying', 'Drake Cutlass Black'])
  assert(state().trip.flownS > flown + 8)
  // Back in the first ship, then the other once more: asked again.
  frames(5, CUT, lorville)
  assert.equal(state().other, null)
  frames(5, TAURUS, lorville)
  assert.equal(state().asking, true)
  const score = state().trip.score
  m.transferNow()
  assert.deepEqual([state().trip.shipName, state().trip.stage, state().trip.score, state().asking], ['RSI Constellation Taurus', 'boarding', score - 5, false])
  frames(o.loadS + 4, null, orison)
  assert.equal(state().trip.stage, 'ready')
  frames(3, TAURUS, lorville)
  assert.equal(state().other, null)
  m.giveUp(at)
  assert.equal(state().letter.failure, 'cancelled')
  // Too small a ship is not offered.
  m.usePassengers.setState({ letter: null })
  frames(4, CUT, orison)
  const big = { ...o, id: 'big', passengers: 14 }
  m.accept(big, at)
  frames(5, TITAN, orison)
  assert.deepEqual([state().other.can, state().asking], ['full', false])
  m.giveUp(at)
  globalThis.fetch = fetched
})

/** A flight with an attendant listening, at ten frames a second. */
function cabin({ random = () => 0.99, shipName = 'Drake Cutlass Black' } = {}) {
  const a = new m.Attendant(random), t = m.newTrip({ ...offer, etaS: 600 }, 'SHIP', shipName, T), said = []
  let at = T
  const go = (seconds, look = {}, moment = {}) => {
    const from = said.length
    for (let i = 0; i < seconds * 10; i++) {
      at += 100
      const now = { sign: false, piloting: true, landed: false, speed: 100, ...moment, ...look }
      const h = m.step(t, { dt: 0.1, g: 1, air: true, present: true, atOrigin: false, atDestination: false, ...now })
      said.push(...a.frame(t, { at, travelling: false, system: 'stanton', toGo: 1e10, atMarker: () => false, ...now, ...(typeof look.left === 'function' && { left: look.left(i / (seconds * 10)) }) }, h))
      if (h.some((x) => x.kind === 'over')) said.push(...a.over(t, !!t.failure))
    }
    return said.slice(from).map((c) => c.moment)
  }
  const down = { landed: true, speed: 0 }
  return { a, t, go, said, down, board: () => go(36, down, { atOrigin: true }) }
}
const jump = (from, to) => ({ travelling: true, left: (x) => from + (to - from) * x })

test('the attendant announces each stage of a flight once', () => {
  const c = cabin()
  assert.deepEqual(c.board(), ['welcome', 'boarded'])
  assert.deepEqual(c.go(5, { ...c.down, sign: true }, { atOrigin: true }), ['seatbelt-on'])
  assert.deepEqual(c.go(10, { sign: true }), [])
  assert.deepEqual(c.go(10), ['seatbelt-off'])
  assert.deepEqual(c.go(60, jump(1e10, 1e5)), ['quantum'])
  assert.deepEqual(c.go(5, { toGo: null }), [])
  assert.deepEqual(c.go(5, { toGo: 1e6 }), ['approach'])
  c.go(5, { sign: true, speed: 2, toGo: 5000 })
  assert.deepEqual(c.go(10, { ...c.down, sign: true, toGo: 0 }, { atDestination: true }), ['disembark', 'early'])
})
test('a jump cut short is an interdiction, and one that only leads past another world says nothing', () => {
  const c = cabin()
  c.board(); c.go(5)
  c.go(20, jump(1e10, 5e9))
  assert.deepEqual(c.go(5), ['interdiction'])
  assert.equal(c.said.at(-1).urgent, true)
  c.go(130)
  assert.deepEqual(c.go(20, jump(1e10, 1e5)), ['quantum-next'])
  assert.deepEqual(c.go(20), [])
})
test('only the first jump of a flight gets the whole quantum announcement', () => {
  const c = cabin(), leap = () => c.go(30, jump(1e10, 1e5)).filter((line) => line.startsWith('quantum'))
  c.board(); c.go(5)
  assert.deepEqual(leap(), ['quantum'])
  c.go(20)
  assert.deepEqual(leap(), [], 'too soon for another announcement')
  for (let i = 0; i < 3; i++) { c.go(130); assert.deepEqual(leap(), ['quantum-next']) }
  // The next flight starts over.
  const d = cabin()
  d.board(); d.go(5)
  assert.deepEqual(d.go(30, jump(1e10, 1e5)), ['quantum'])
})
test('halfway through a jump only passengers in a bad mood are told off', () => {
  for (const [score, line] of [[100, []], [60, ['halfway-upset']]]) {
    const c = cabin()
    c.board(); c.go(5)
    c.t.score = score
    assert.deepEqual(c.go(60, jump(1e10, 1e5)), ['quantum', ...line])
  }
})
test('a jump point is announced at the exit, when the speed reading comes loose', () => {
  const c = cabin()
  c.board(); c.go(5)
  assert.deepEqual(c.go(10, { system: 'pyro' }), [])
  assert.deepEqual(c.go(5, { system: 'pyro', speed: 40 }), ['jump'])
  assert(c.said.at(-1).tags.includes('pyro'))
})
test('only a fast touchdown is a hard landing', () => {
  for (const [speed, line] of [[3, []], [10, []], [15, ['hard-landing']]]) {
    const c = cabin()
    c.board(); c.go(5); c.go(2, { speed, sign: true })
    assert.deepEqual(c.go(1, { ...c.down, sign: true }), line)
  }
})
test('small talk comes at most once, in a quiet moment, and every third flight ends with a sigh', () => {
  const c = cabin({ random: () => 0 })
  c.board()
  assert.deepEqual(c.go(400, { sign: true }), ['chat'])
  const quiet = cabin()
  quiet.board()
  assert.deepEqual(quiet.go(400, { sign: true }), [])
  const over = [1, 2, 3, 4].map(() => c.a.over(c.t, false).map((x) => x.moment))
  assert.deepEqual(over, [[], [], ['cabin-clear'], []])
  assert.deepEqual(c.a.over(c.t, true), [])
})
/** The names in the files John records for the sights, as in `sight-look.dunboro.mp3`, and the sights each belongs to. */
const SCRIPTS = {
  dunboro: ['Dunboro'], harperspoint: ["Harper's Point"], rayari: ['Rayari Deltana'], pointwain: ['Point Wain'], calhoun: ['Calhoun Pass'],
  weepingcove: ['Weeping Cove'], cuttersrig: ['Cutter’s Rig'], northernrivers: ['The Northern Rivers'], polarriver: ['The Polar River'],
  flyssa: ['UEES Flyssa'], mountainview: ['Mountain View'], giantfootprint: ['The Giant Footprint'], skettorock: ['Sketto Rock'],
  stormwals: ['Stormwals of Crusader'], bennyhenge: ['Benny Henge'], gundo: ['Covalex Hub Gundo'],
  crystalfields: ['Northern Crystal Fields', 'Crystal Fields of Wala'], shadyglen: ['Shady Glen Farms'], humboldt: ['Humboldt Mines'],
  obsidiancrack: ['The Obsidian Crack'], feocanyon: ['Feo Canyon'], fuego: ['Fuego'], impact: ['The Impact of Pyro IV'], chawlasbeach: ["Chawla's Beach"],
  thespikes: ['The Spikes'], southernspikes: ['The Southern Spikes'],
  nyxi: ['Nyx I'], glaciemring: ['The Glaciem Ring'], levski: ['Levski'], servicestation: ['People’s Service Station Alpha'],
  goldenriviera: ['The Golden Riviera'], stonearches: ['The Stone Arches'], redcoast: ['The Red Coast'], buenoravine: ['Bueno Ravine'], goodtimes: ['Good Times Temple'],
  empyreanpark: ['Empyrean Park'], prospectpoint: ['Prospect Point'], cloudrest: ['Cloudrest Retreat'],
}
const OFF_TOUR = ['greatwall', 'ghosthollow', 'whistlerscrypt']
test('each recording John has a script for plays at its own sight and nowhere else, and a sight without one has the general line', () => {
  const general = ['sight-look.mp3', 'sight-port.mp3', 'sight-starboard.mp3'], all = [...general, ...[...Object.keys(SCRIPTS), ...OFF_TOUR].map((tag) => `sight-look.${tag}.mp3`)]
  const heard = {}
  for (const t of m.TOURS) for (const s of t.sights) {
    const side = s.pass.side ?? s.told, cue = { moment: side ? `sight-${side}` : 'sight-look', ...(side && { or: 'sight-look' }), tags: [s.name, t.name, 'Origin 600i Touring', s.system] }
    // Of two that fit, either could play.
    const fits = all.filter((f) => !general.includes(f) && m.pickLine([...general, f], cue, []) === f)
    assert(fits.length <= 1, `${s.name}: ${fits}`)
    assert.equal(m.pickLine(all, cue, []), fits[0] ?? `${cue.moment}.mp3`)
    assert.equal(m.pickLine(general, cue, []), `${cue.moment}.mp3`)
    if (fits[0]) (heard[fits[0].split('.')[1]] ??= new Set()).add(s.name)
  }
  assert.deepEqual(Object.fromEntries(Object.entries(heard).map(([k, v]) => [k, [...v].sort()])), Object.fromEntries(Object.entries(SCRIPTS).map(([k, v]) => [k, [...v].sort()])))
  // One that names the side comes first, and the general line of a sight without a recording names the side.
  const cue = { moment: 'sight-port', or: 'sight-look', tags: ['Dunboro', 'Rivers of microTech'] }
  assert.equal(m.pickLine([...all, 'sight-port.dunboro.mp3'], cue, []), 'sight-port.dunboro.mp3')
  assert.equal(m.pickLine(all, { ...cue, tags: ['The First River', 'Rivers of microTech'] }, []), 'sight-port.mp3')
})
test('the new places are on tours, and ask for no side', () => {
  const on = (tour) => m.TOURS.find((t) => t.id === tour).sights, all = m.TOURS.flatMap((t) => t.sights)
  for (const [tour, ids] of Object.entries({
    'microtech-frontier': ['microtech__rayari-deltana-research-outpost', 'microtech__point-wain-emergency-shelter', 'microtech__calhoun-pass-emergency-shelter'],
    'hurston-waters': ['hurston__cutter-s-rig-ocean-forge'], 'crusader-legends': ['daymar__javelin-wreck', 'crusader'], 'arccorp-moons': ['wala__samson-son-s-salvage-yard', 'wala__shady-glen-farms', 'lyria__humboldt-mines'],
    'pyro-iv-broken': ['pyro-iv__dinger-s-depot', 'pyro-iv__chawla-s-beach'], 'pyro-v-moons': ['fuego'], 'nyx-free': ['delamar__om-1'], 'stanton-grand': ['magda__sketto-rock'],
  })) for (const id of ids) assert(on(tour).some((s) => s.id === id), `${tour} ${id}`)
  for (const id of ['microtech__rayari-deltana-research-outpost', 'microtech__point-wain-emergency-shelter', 'microtech__calhoun-pass-emergency-shelter', 'hurston__cutter-s-rig-ocean-forge', 'crusader', 'wala__shady-glen-farms', 'lyria__humboldt-mines', 'pyro-iv__dinger-s-depot', 'fuego', 'delamar__om-1']) assert(all.filter((s) => s.id === id).every((s) => !s.pass.side), id)
  for (const id of ['microtech__ghost-hollow', 'daymar__whistlers-crypt', 'aberdeen__the-great-wall']) assert(!all.some((s) => s.id === id), id)
})
test('every recording has a moment, and one for a ship or system only plays there', () => {
  const dir = path.join(root, 'src/sounds/crew/attendant-1'), files = readdirSync(dir)
  for (const f of files) assert(m.MOMENTS.includes(m.lineOf(f)?.moment), f)
  const listed = [...readFileSync(path.join(dir, '../README.md'), 'utf8').matchAll(/^\| `([a-z-]+)` \|/gm)].map((x) => x[1])
  assert.deepEqual(listed.sort(), [...m.MOMENTS].sort())
  // Nobody has recorded a `quantum-next` yet, so `quantum-again` plays.
  for (const x of m.MOMENTS) if (x !== 'quantum-next') assert(files.some((f) => m.lineOf(f).moment === x), x)
  // A line for one sight has to match it, on the side it is on or without one. The sight decides which line plays.
  const about = files.map(m.lineOf).filter((l) => l.tag && l.moment.startsWith('sight-'))
  for (const tag of ['canyonriver', 'firstriver', 'pyrov']) assert(about.some((l) => l.tag === tag), tag)
  for (const l of about) {
    // Recorded for places that no tour goes to yet.
    if (OFF_TOUR.includes(l.tag)) continue
    const at = m.TOURS.flatMap((t) => t.sights).filter((s) => s.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(l.tag))
    assert(at.length && (l.moment === 'sight-look' || at.every((s) => l.moment === `sight-${s.pass.side ?? s.told}`)), l.tag)
  }
  assert.match(m.pickLine(files, { moment: 'sight-look', tags: ['Pyro V', 'Scars and red seas', 'pyro'] }, []), /pyrov/)
  assert.equal(m.pickLine(files, { moment: 'sight-look', tags: ['Benny Henge', 'stanton'] }, []), 'sight-look.mp3')
  const chats = files.filter((f) => m.lineOf(f).moment === 'chat')
  assert(chats.length > 1)
  const pick = (moment, tags, used = []) => m.pickLine(files, { moment, tags }, used, () => 0)
  assert.equal(pick('approach', ['Drake Cutlass Black', 'pyro']), 'approach.pyro.mp3')
  assert.equal(pick('approach', ['Drake Cutlass Black', 'stanton']), 'approach.mp3')
  assert.equal(pick('seatbelt-on', ['Origin 600i Explorer', 'stanton']), 'seatbelt-on.600i.mp3')
  assert.equal(pick('jump', ['Origin 600i', 'stanton']), 'jump.stanton.mp3')
  assert.equal(pick('jump', ['Origin 600i', 'terra']), undefined)
  const next = { moment: 'quantum-next', or: ['quantum-again', 'quantum'], tags: [] }
  for (const files of [['quantum.mp3'], ['quantum.mp3', 'quantum-again.mp3'], ['quantum.mp3', 'quantum-again.mp3', 'quantum-next.mp3']]) assert.equal(m.pickLine(files, next, []), files.at(-1))
  assert.equal(m.pickLine(['chat.mp3'], next, []), undefined)
  assert.equal(m.pickLine(['quantum.mp3'], { moment: 'quantum-again', or: 'quantum', tags: [] }, []), 'quantum.mp3')
  assert.equal(pick('chat', [], chats.filter((f) => f !== 'chat-5.mp3')), 'chat-5.mp3')
  assert.equal(pick('chat', [], chats), chats[0])
})
test('a hard drop from NAV to SCM without the sign gets the line at once, and costs nothing by itself', () => {
  const NAV = { master: 1, modeReady: true }, SCM = { master: 2, modeReady: true }, turning = { master: 2, modeReady: false }
  const c = cabin()
  c.board(); c.go(60, { sign: true }, NAV); c.go(60, { speed: 568 }, NAV)
  const score = c.t.score
  assert.deepEqual(c.go(1, { speed: 568 }, turning), [])
  assert.deepEqual(c.go(0.2, { speed: 450 }, { ...SCM, g: 23.5 }), ['hard-turn'])
  assert.deepEqual(c.go(10, { speed: 344 }, { ...SCM, g: 5 }), [])
  assert.equal(c.t.score, score)
  // With the sign on, while slow, or long after the switch, it is no surprise.
  c.go(60, { speed: 568 }, NAV)
  assert.deepEqual(c.go(8, { speed: 300, sign: true }, { ...SCM, g: 12 }).filter((x) => x === 'hard-turn'), [])
  c.go(60, { speed: 20 }, NAV)
  assert.deepEqual(c.go(8, { speed: 5 }, { ...SCM, g: 4 }), [])
  c.go(60, { speed: 568 }, NAV); c.go(8, { speed: 568 }, SCM)
  assert.deepEqual(c.go(2, { speed: 300 }, { ...SCM, g: 6 }), [])
  // Each drop counts, even a minute after the last.
  c.go(40, { speed: 568 }, NAV)
  assert.deepEqual(c.go(1, { speed: 300 }, { ...SCM, g: 6 }), ['hard-turn'])
})
test('the attendant notices what the pilot forgets, and when the cabin has no air', () => {
  const c = cabin()
  assert.deepEqual(c.board(), ['welcome', 'boarded'])
  assert.deepEqual(c.go(12), ['takeoff-no-sign'])
  assert.deepEqual(c.go(3, { sign: true }), ['seatbelt-again'])
  assert.deepEqual(c.go(3), ['seatbelt-off'])
  assert.deepEqual(c.go(7, {}, { g: 8 }), ['hard-turn'])
  assert.deepEqual(c.go(8, {}, { air: false }), ['air-off'])
  assert.deepEqual(c.go(2), ['air-on'])
  c.go(20, { speed: 2 })
  assert.deepEqual(c.go(1, c.down), ['landing-no-sign'])
})
test('early and late are announced, and so are complaints', () => {
  const c = cabin()
  c.board(); c.go(300, { sign: true, speed: 2 })
  assert.deepEqual(c.go(5, { ...c.down, sign: true }, { atDestination: true }), ['disembark', 'early'])
  const d = cabin()
  d.board()
  assert(d.go(700).includes('late'))
  d.t.score = 5
  assert.deepEqual(d.go(1), ['complaints'])
})
test('a rare line replaces the usual one 1 time in 20', () => {
  const files = ['disembark.mp3', 'disembark-rare.mp3'], cue = { moment: 'disembark', tags: [] }
  const used = []
  let rare = 0
  for (let i = 0; i < 2000; i++) {
    const file = m.pickLine(files, cue, used, () => (i % 100) / 100)
    if (file === 'disembark-rare.mp3') rare++
    used.push(file)
  }
  assert.equal(rare, 100)
})
test('a hop too short for the line is not announced, and no jump that ends at a marker is an interdiction', () => {
  const c = cabin()
  c.board(); c.go(5)
  assert.deepEqual(c.go(60, { ...jump(1e10, 3e9), eta: 40 }), ['quantum'])
  // The distance left was for the whole route, but the ship is at its marker.
  assert.deepEqual(c.go(130, { atMarker: () => true }), [])
  assert.deepEqual(c.go(1.8, { ...jump(1e9, 4e8), eta: 1 }), [])
  assert.deepEqual(c.go(10, { toGo: 1e6 }), ['approach'])
  c.go(130, { toGo: 1e10 })
  assert.deepEqual(c.go(8, { ...jump(1e9, 1e5), eta: 5 }), [])
})
test('a party group gets its own small talk from the third flight in a row', () => {
  const at = (min, failure) => ({ at: T + min * 60_000, failure })
  assert.equal(m.chainOf([at(0), at(20), at(45)], T + 50 * 60_000), 3)
  assert.equal(m.chainOf([at(0), at(20, 'cancelled'), at(45)], T + 50 * 60_000), 1)
  assert.equal(m.chainOf([at(0), at(20)], T + 60 * 60_000), 0)
  assert.equal(m.chainOf([at(0), at(120)], T + 125 * 60_000), 1)
  const c = cabin()
  c.board()
  assert.deepEqual(c.go(400, { sign: true, party: true }), ['chat'])
  const files = ['chat-1.mp3', 'chat.party.mp3']
  assert.equal(m.pickLine(files, c.said.at(-1), []), 'chat.party.mp3')
  assert.equal(m.pickLine(files, { moment: 'chat', tags: ['Drake Cutlass Black', 'stanton'] }, ['chat-1.mp3']), 'chat-1.mp3')
  // Not in the last seconds of a jump.
  const d = cabin()
  d.board(); d.go(170, { sign: true, party: true })
  assert.deepEqual(d.go(30, { ...jump(1e10, 1e5), eta: 30, sign: true, party: true }), ['quantum'])
})
test('nobody gets off before the doors are open, and only then does the time run', () => {
  const f = fly()
  f.board(); f.go(60, { sign: true })
  const end = { landed: true, speed: 0, sign: true, atDestination: true }
  f.go(20, { ...end, doorsShut: true })
  assert.deepEqual([f.t.stage, f.t.doneS, f.t.doorsShut], ['unloading', 0, true])
  f.go(20, end)
  assert.equal(f.t.stage, 'unloading')
  assert(!f.kinds().includes('over'))
  f.go(2, end)
  assert.equal(f.kinds().at(-1), 'over')
})

/** Flies a scripted tour of three sights, ten frames a second. */
function tour() {
  const sights = ['one', 'two', 'three'].map((id) => ({ id, name: id.toUpperCase(), about: '' }))
  const t = m.newTrip({ ...offer, to: A, tour: { id: 'x', name: 'Test tour', sights } }, 'SHIP', 'Ship', T)
  const go = (seconds, moment) => {
    const out = []
    for (let i = 0; i < seconds * 10; i++) out.push(...m.step(t, { dt: 0.1, sign: true, piloting: true, landed: false, speed: 100, g: 1, air: true, present: true, atOrigin: false, atDestination: false, ...moment }))
    return out
  }
  return { t, go, down: { landed: true, speed: 0, atOrigin: true, atDestination: true } }
}
test('a tour ends where it began, once every sight was looked at for long enough', () => {
  const { t, go, down } = tour()
  go(36, { ...down, near: [0] })
  assert.deepEqual([t.stage, t.sights[0].s], ['ready', 0])
  go(5, { atDestination: true }); go(30, down)
  assert.equal(t.stage, 'flying')
  assert.equal(m.goalOf(t).name, 'ONE')
  assert.deepEqual(go(20, { near: [0] }).filter((h) => h.kind !== 'takeoff'), [{ kind: 'look', sight: 0 }])
  // A later one on the way is left alone.
  assert.deepEqual([go(60, { near: [1, 2], ahead: [1, 2] }), t.sights[1].s, t.sights[2].s], [[], 0, 0])
  // Going away does not lose the time spent there.
  assert.deepEqual(go(11, { near: [0] }), [{ kind: 'seen', sight: 0, change: 0, accuracy: undefined }])
  assert.equal(m.goalOf(t).name, 'TWO')
  go(62, { near: [1, 2] })
  assert.equal(m.nextSight(t), -1)
  assert.equal(m.goalOf(t).name, A.name)
  const end = go(23, down)
  assert.deepEqual([end.at(-1).kind, t.score, m.resultOf(t, T, 40).tour], ['over', 100, 'Test tour'])
})
test('a tour is never late, and coming back early earns nothing', () => {
  for (const etaS of [30, 100_000]) {
    const { t, go, down } = tour()
    t.offer.etaS = etaS
    go(36, down); go(400, { near: [0, 1, 2] })
    const end = go(23, down)
    assert.deepEqual([end.find((h) => h.kind === 'arrived').change, t.score, m.complaintsOf(t)], [0, 100, []])
  }
  // Failing one costs no more than failing a standard flight that is as long.
  assert.deepEqual([{ points: 40 }, { points: 160, standard: 40 }].map((offer) => m.afterFailure(1000, { offer, awayM: 5000 }, 'lost')), [880, 880])
  const o = { points: 100, etaS: 600, tour: { sights: [{}, {}] } }
  assert.deepEqual([m.mostPoints(o), m.mostPoints({ points: 100, etaS: 600 })], [100, 110])
})
test('skipping sights on a tour costs their share of the score, and never fails it by itself', () => {
  const { t, go, down } = tour()
  assert.equal(m.skipSight(t), null)
  go(36, down); go(5, {})
  assert.equal(m.skipSight(t).name, 'ONE')
  assert.equal(t.score, 70)
  m.skipSight(t); m.skipSight(t)
  assert.deepEqual([t.score, m.skipSight(t)], [10, null])
  const end = go(23, down)
  assert.deepEqual([end.at(-1).kind, end.at(-1).failure, m.complaintsOf(t)], ['over', undefined, ['You left out 3 sights of the tour.']])
  assert.match(m.letterText({ failure: 'lost', at: T, to: 'Lorville', tour: 'Test tour', passengers: 2, before: 0, after: 0, complaints: [] }).body[0], /lost on the tour “Test tour”/)
})
/** A tour of one sight that asks for everything, and the lines said on it. */
function flyPast(pass = { height: 300, speed: 100, side: 'port' }) {
  const t = m.newTrip({ ...offer, to: A, tour: { id: 'x', name: 'Rivers of Test', sights: [{ id: 'one', name: "Harper's Point", about: '', pass }, { id: 'two', name: 'Two', about: '' }] } }, 'SHIP', 'Ship', T)
  const a = new m.Attendant(() => 0.99), said = []
  let at = T
  const go = (seconds, moment) => {
    const out = []
    for (let i = 0; i < seconds * 10; i++) {
      const now = { dt: 0.1, sign: true, piloting: true, landed: false, speed: 100, g: 1, air: true, present: true, atOrigin: false, atDestination: false, ...moment }
      const h = m.step(t, now)
      out.push(...h)
      said.push(...a.frame(t, { at: at += 100, piloting: true, sign: true, travelling: false, speed: now.speed, toGo: null }, h))
    }
    return out
  }
  go(36, { landed: true, speed: 0, atOrigin: true }); go(5, {})
  return { t, go, said, lines: () => said.map((c) => c.moment).filter((x) => /^(tour|sight|pass)-/.test(x)) }
}
test('a sight flown past as asked raises the score, and a bad pass lowers it', () => {
  const good = flyPast()
  assert.deepEqual(good.go(5, { ahead: [0] }), [{ kind: 'ahead', sight: 0 }])
  const [, seen] = good.go(31, { near: [0], height: 320, bearings: [270, null] })
  assert.deepEqual([seen.kind, seen.accuracy.toFixed(3), seen.change, good.t.score], ['seen', '1.000', 10, 110])
  good.go(31, { near: [1] })
  assert.deepEqual(good.lines(), ['tour-welcome', 'sight-ahead', 'sight-port', 'pass-good', 'sight-look', 'tour-home'])
  assert(good.said.find((c) => c.moment === 'sight-port').tags.includes("Harper's Point"))
  assert.equal(m.pickLine(['sight-port.mp3', 'sight-port.harperspoint.mp3'], good.said.find((c) => c.moment === 'sight-port'), []), 'sight-port.harperspoint.mp3')
  assert.equal(m.resultOf(good.t, T, 1).accuracy.toFixed(3), '1.000')

  const bad = flyPast()
  const h = bad.go(31, { near: [0], height: 600, speed: 100, bearings: [90, null] })
  // Told once what is most wrong, and never twice.
  assert.deepEqual(h.map((x) => x.what ?? x.kind), ['look', 'high', 'seen'])
  assert.deepEqual([h[2].change, bad.t.score], [-3, 97])
  assert.deepEqual(m.complaintsOf(bad.t), ['You flew past 1 sight in the wrong way.'])
  assert.deepEqual(bad.lines().slice(1), ['sight-port', 'pass-high', 'pass-poor'])
  const low = flyPast()
  low.t.score = 12
  low.go(31, { near: [0], height: 5, speed: 400, bearings: [90] })
  assert.deepEqual([low.t.score, low.t.failure], [10, undefined])
})
test('a sight counts by its best stretch, and can get better until the ship leaves', () => {
  // John's flight over The First River: a mountain at the waypoint, and the right height only well past it.
  const river = flyPast()
  river.go(8, { near: [0], height: 590, bearings: [0, null] })
  river.go(10, { near: [0], height: 300, bearings: [270, null] })
  const [seen] = river.go(13, { near: [0], height: 30, speed: 10, bearings: [180, null] })
  assert.deepEqual([seen.kind, seen.accuracy.toFixed(2), river.t.score], ['seen', '1.00', 110])

  const late = flyPast({ height: 300 })
  assert.equal(late.go(31, { near: [0], height: 600 }).at(-1).change, -10)
  assert.deepEqual(late.go(11, { near: [0], height: 300 }), [])
  assert.deepEqual([late.t.score, late.t.sights[0].accuracy.toFixed(2)], [110, '1.00'])
  late.go(60, { near: [0], height: 900 })
  assert.equal(late.t.score, 110)
  // A lucky moment is not a stretch.
  const short = flyPast({ height: 300 })
  short.go(20, { near: [0], height: 600 }); short.go(2, { near: [0], height: 300 })
  assert(short.go(10, { near: [0], height: 900 }).at(-1).accuracy < 0.25)
})
test('a river counts along its whole length', () => {
  const s = m.TOURS[0].sights[0], o = { from: { system: 'stanton' }, tour: { sights: [s, { id: s.id }] } }
  const a = m.currentGlobalPosition(m.getBody(s.id), T), b = m.currentGlobalPosition(m.getBody(s.to), T)
  const at = (share) => ({ system: 'stanton', pos: a.map((v, i) => v + (b[i] - v) * share), at: T })
  assert.deepEqual([0, 0.7, 1.3, 2].map((x) => m.sightsNear(o, at(x))), [[0, 1], [0], [0], []])
  assert.deepEqual(m.sightsNear(o, at(0.9), m.STAY_M), [0, 1])
})
test('a river goes on past its point for a ship that flies low and slow along it', () => {
  const s = m.TOURS.flatMap((t) => t.sights).find((x) => x.id === 'hurston__river-13'), world = m.getBody('hurston'), o = { from: { system: 'stanton' }, tour: { sights: [s, { ...s, wide: undefined }] } }
  const up = m.globalToLocalKm(m.currentGlobalPosition(m.getBody(s.id), T), world, T), flat = Math.hypot(up[0], up[1])
  const at = (km) => ({ system: 'stanton', pos: m.localKmToGlobal([up[0] - km * up[1] / flat, up[1] + km * up[0] / flat, up[2]], world, T), at: T })
  const see = (km, flight, begun = false) => m.sightsAt(o, at(km), () => begun, flight)
  const low = { radar: 200, speed: 90 }
  assert.deepEqual([see(17.6, low), see(21, low), see(4, { radar: 8500, speed: 900 }), see(17.6, { radar: 8500, speed: 90 }), see(17.6, { radar: 200, speed: 400 }), see(17.6, { radar: -1, speed: 90 }), see(17.6)], [[0], [], [0, 1], [], [], [], []])
  assert.deepEqual([see(17.6, { radar: 2000, speed: 400 }, true), see(9, undefined, true)], [[0], [0, 1]])
  const canyon = m.TOURS[0].sights[1], fly = flyPast(canyon.pass)
  // A tour that is under way gets the new rules too.
  const old = { id: 'microtech-rivers', name: 'X', sights: [{ id: 'microtech__river-2-the-canyon-river', name: 'Old', pass: { height: 400, side: 'starboard' } }, { id: 'gone', name: 'Gone' }] }
  assert.deepEqual(m.refreshed({ tour: old }).tour.sights, [canyon, old.sights[1]])
  assert.deepEqual(m.refreshed({ id: 'plain' }), { id: 'plain' })
  // It asks for no side, and its recording still plays.
  Object.assign(fly.t.offer.tour.sights[0], { name: canyon.name, told: canyon.told })
  assert.equal(fly.go(31, { near: [0], height: 400, bearings: [270, null] }).at(-1).accuracy, 1)
  const cue = fly.said.find((c) => c.moment === 'sight-starboard')
  assert.match(m.pickLine(readdirSync(new URL('../src/sounds/crew/attendant-1', import.meta.url)), cue, []), /canyonriver/)
})
test('a sight is not over while the ship is still on its way there', () => {
  const s = m.TOURS[0].sights[3], world = m.getBody('microtech'), o = { from: { system: 'stanton' }, tour: { sights: [s, { id: 'microtech' }] } }
  const up = m.globalToLocalKm(m.currentGlobalPosition(m.getBody(s.id), T), world, T), flat = Math.hypot(up[0], up[1])
  const fly = flyPast(s.pass), seenAt = []
  let last, at = T
  // From 4.9 km out at 80 m/s, so half a minute is over long before.
  for (let km = -4.9; km < 2; km += 0.08) {
    at += 1000
    const where = { system: 'stanton', pos: m.localKmToGlobal([up[0] - km * up[1] / flat, up[1] + km * up[0] / flat, up[2]], world, at), at }
    last = m.approaching(o, where, last)
    if (fly.go(1, { near: m.sightsNear(o, where).filter((i) => !i), coming: last.coming, height: 250, speed: 80 }).some((h) => h.kind === 'seen')) seenAt.push(km)
  }
  assert(seenAt.length === 1 && seenAt[0] > -0.4 && seenAt[0] < 0.3, String(seenAt))
  // Hovering, or flying away, is not on the way. Nor is anything known without a position or an earlier look.
  const still = { system: 'stanton', pos: [0, 0, 0], at }
  assert.deepEqual([m.approaching(o, still, { at: at - 1000, m: m.approaching(o, still).m }).coming, m.approaching(o, still).coming, m.approaching(o, { ...still, pos: null }, last).coming], [[], [], []])
})
test('The Canyon River counts from the old point to the lake, and its point is in the canyon', () => {
  const s = m.TOURS[0].sights[1], p = m.getBody(s.id), world = m.getBody('microtech'), o = { from: { system: 'stanton' }, tour: { sights: [s] } }
  const old = [-671.595, 741.266, 19.689], flat = Math.hypot(old[0], old[1])
  const near = (e, n, up = 0.2) => m.sightsNear(o, { system: 'stanton', pos: m.localKmToGlobal(old.map((v, i) => v * (1 + up / 1000) + [-old[1] / flat, old[0] / flat, 0][i] * e + (i === 2 ? n : 0)), world, T), at: T }).length
  // Over the old point, where John was along the river in two pictures, in the canyon and over the lake.
  assert.deepEqual([near(0, 0), near(17.5, 1.8), near(7.5, 1.5), near(8.7, 1.1), near(17.5, 2.5), near(13, 2)], [1, 1, 1, 1, 1, 1])
  assert.deepEqual([near(-6, 0), near(24, 2.5), near(10, 9)], [0, 0, 0])
  assert(s.course.some((c) => c.every((v, i) => v === p.localKm[i])))
  assert(p.localKm.every((v, i) => Math.abs(world.position[i] + v * 1000 - p.position[i]) < 2))
})
test('a sight starts once the ship has come down, and high over it costs nothing', () => {
  // John's flight: 8.5 km over Dunboro while another sight was next.
  const { t, go, lines } = flyPast()
  assert.deepEqual(go(60, { near: [0], height: 8500, speed: 337, bearings: [90, null] }), [{ kind: 'descend', sight: 0 }])
  assert.deepEqual([t.sights[0].s, t.score, lines()], [0, 100, ['tour-welcome']])
  assert.deepEqual(go(31, { near: [0], height: 300, bearings: [270, null] }).map((h) => h.kind), ['look', 'seen'])
  assert.deepEqual([t.score, 'highS' in t.sights[0]], [110, false])
  // Seen on an older version, which did not keep what it paid. Back there, it can still get better.
  const old = flyPast({ height: 300 })
  Object.assign(old.t.sights[0], { s: 30, done: 'seen', accuracy: 0.05 }); old.t.score = 91
  old.go(11, { near: [0], height: 300 })
  assert.equal(old.t.score, 110)
})
test('The First River gets full marks along the way John measured in the game', () => {
  const s = m.TOURS[0].sights[0], world = m.getBody('microtech'), o = { from: { system: 'stanton' }, tour: { sights: [s] } }
  const a = m.globalToLocalKm(m.currentGlobalPosition(m.getBody(s.id), T), world, T), flat = Math.hypot(a[0], a[1]), r = Math.hypot(...a)
  const east = [-a[1] / flat, a[0] / flat, 0], north = [-a[2] * a[0] / (flat * r), -a[2] * a[1] / (flat * r), flat / r]
  const at = (e, n) => ({ system: 'stanton', pos: m.localKmToGlobal(a.map((v, i) => v + e * east[i] + n * north[i]), world, T), at: T })
  const rad = (d) => d * Math.PI / 180
  const line = m.bearingTo(at(0, 0).pos, m.currentGlobalPosition(m.getBody(s.to), T), world, T)
  assert(Math.abs(line - 284) < 6, String(line))
  // From each side first, then along the river: above it, or with it 300 m to port.
  for (const from of [194, 14, 284]) for (const off of [0, 0.3]) {
    const fly = flyPast(s.pass), said = []
    const leg = (km, heading, e, n, height) => { for (let d = 0; d < km; d += 0.12) {
      const where = at(e + Math.sin(rad(heading)) * d, n + Math.cos(rad(heading)) * d), near = m.sightsNear(o, where, fly.t.sights[0].s ? m.STAY_M : m.SIGHT_M)
      said.push(...fly.go(1, { near, height: height(d), speed: 120, bearings: [m.bearingsOf(o, where, heading, 50)[0], null] }))
    } }
    leg(5, from, -Math.sin(rad(from)) * 5, -Math.cos(rad(from)) * 5, () => 900)
    leg(9, 284, Math.sin(rad(14)) * off, Math.cos(rad(14)) * off, (d) => (d < 1 ? 355 : 300))
    assert.equal(fly.t.sights[0].accuracy?.toFixed(2), '1.00', `from ${from}, ${off} km off: ${JSON.stringify(fly.t.sights[0])}`)
    assert(said.some((h) => h.kind === 'seen'))
  }
})
test('a sight is only seen once the recording about it is over', () => {
  const { t, go } = tour()
  go(36, { landed: true, speed: 0, atOrigin: true }); go(5, {})
  const play = (seconds, from, near = [0]) => { const out = []; for (let i = 0; i < seconds * 10; i++) out.push(...go(0.1, { near, telling: { sight: 0, leftS: from - i / 10 } })); return out }
  // Still waiting for its turn, so nobody knows how long it takes.
  assert.deepEqual(go(35, { near: [0], telling: { sight: 0, leftS: null } }).map((h) => h.kind), ['look'])
  assert.deepEqual(play(40, 60), [])
  // Away from the sight the line plays on, but the time left there does not get shorter.
  play(20, 20, [])
  assert.deepEqual(go(19, { near: [0] }), [])
  assert.deepEqual(go(2, { near: [0] }).map((h) => h.kind), ['seen'])
  // A short line changes nothing, nor does one about another sight.
  const short = go(31, { near: [1], telling: { sight: 1, leftS: 0 } })
  assert.deepEqual(short.map((h) => h.kind), ['look', 'seen'])
  assert.deepEqual(go(31, { near: [2], telling: { sight: 0, leftS: 90 } }).map((h) => h.kind), ['look', 'seen'])
})
test('what can not be measured at a sight costs nothing', () => {
  const none = flyPast({ side: 'port' })
  const seen = none.go(31, { near: [0], bearings: [null] }).at(-1)
  assert.deepEqual([seen.kind, seen.change, seen.accuracy, none.t.score], ['seen', 0, undefined, 100])
  const some = flyPast()
  assert.equal(some.go(31, { near: [0], bearings: [null] }).at(-1).change, 10)
  assert.deepEqual([m.closeness(390, 300), m.closeness(210, 300), m.closeness(0, 300), m.closeness(600, 300)], [1, 1, 0, 0])
  assert.deepEqual([90, 270, 5, 175, 355, -90].map((b) => m.sideOf(b)), ['starboard', 'port', null, null, null, 'port'])
})
test('the side of a sight is only known with a heading and a good position', () => {
  const place = m.getBody('microtech__harper-s-point'), world = m.getBody(place.containerId)
  const o = { from: { system: 'stanton' }, tour: { sights: [{ id: place.id }] } }
  const spot = m.currentGlobalPosition(place, T), local = m.globalToLocalKm(spot, world, T)
  // Three kilometers west of it, along the ground.
  const flat = Math.hypot(local[0], local[1]), west = [local[0] + 3 * local[1] / flat, local[1] - 3 * local[0] / flat, local[2]]
  const where = { system: 'stanton', pos: m.localKmToGlobal(west, world, T), at: T }
  const see = (heading, drift) => m.bearingsOf(o, where, heading, drift)[0]
  assert(Math.abs(see(0, 0) - 90) < 0.5, String(see(0, 0)))
  assert.equal(m.sideOf(see(180, 0)), 'port')
  assert(Math.min(see(90, 0), 360 - see(90, 0)) < 0.5)
  assert.deepEqual([see(undefined, 0), see(0, undefined), see(0, 5000), typeof see(0, 400)], [null, null, null, 'number'])
})
test('the way to a sight has a distance, a turn, and says when it is a guess', () => {
  const place = m.getBody('microtech__harper-s-point'), world = m.getBody(place.containerId)
  const o = { from: { system: 'stanton' }, tour: { sights: [{ id: place.id }] } }
  const local = m.globalToLocalKm(m.currentGlobalPosition(place, T), world, T), flat = Math.hypot(local[0], local[1])
  const where = { system: 'stanton', pos: m.localKmToGlobal([local[0] + 20 * local[1] / flat, local[1] - 20 * local[0] / flat, local[2]], world, T), at: T }
  const right = m.wayTo(o, 0, where, 45, 100)
  assert(Math.abs(right.m - 20_000) < 50 && Math.abs(right.turn - 45) < 1, JSON.stringify(right))
  assert(Math.abs(m.wayTo(o, 0, where, 135, 100).turn + 45) < 1)
  assert.deepEqual([m.wayTo(o, 0, where, undefined, 100).turn, m.wayTo(o, 0, where, 0, undefined), m.wayTo(o, 0, { ...where, pos: null }, 0, 0)], [null, null, null])
  assert.deepEqual([100, 1900, 5000].map((d) => m.findable(m.wayTo(o, 0, where, 0, d))), [true, true, false])
  assert.equal(m.findable(null), false)
})
test('a sight stays on the route until it is seen', () => {
  const nav = () => m.useNavStore.getState(), place = m.getBody('microtech__harper-s-point'), home = m.getPorts().find((p) => p.place.name === 'New Babbage')
  nav().setRouteFromPlaces([place, home.place])
  const fix = (at) => { const p = m.currentGlobalPosition(place, at); nav().setPlayer({ x: p[0], y: p[1], z: p[2], at, source: 'clipboard' }) }
  m.holdWaypoints([place.id])
  fix(T + 1000)
  assert.deepEqual(nav().waypoints.map((w) => w.id), [place.id])
  m.holdWaypoints([])
  fix(T + 2000)
  assert.deepEqual(nav().waypoints, [])
})
test('on the world of the next sight, an unknown or old position is pointed out now and then', () => {
  m.useOverlayStore.setState({ passengers: true, passengerSound: false })
  m.useNavStore.setState({ interactive: false, destination: null, waypoints: [] })
  m.usePassengers.setState({ trip: null, ship: { key: 'ORIG_600i_Touring', name: 'Origin 600i Touring' } })
  const home = m.getPorts().find((p) => p.place.name === 'New Babbage'), stop = { id: home.place.id, name: home.place.name, system: 'stanton' }
  const place = m.getBody('microtech__harper-s-point')
  let at = T + 2e7, n = 5e6, notes = []
  m.accept({ id: 'way', from: stop, to: stop, passengers: 2, loadS: 1, unloadS: 1, points: 10, metres: 1e6, etaS: 600, tour: { id: 'x', name: 'Test', sights: [{ id: place.id, name: "Harper's Point", about: '' }] } }, at)
  const frames = (seconds, flight, drift, far = 0) => { for (let i = 0; i < seconds * 5; i++) {
    at += 200
    const p = m.currentGlobalPosition(far ? place : home.place, at)
    m.useDanger.setState({ note: null })
    m.passengerFrame({ sequence: ++n, at, gameAt: at, actor: true, vehicle: 1, ship: 'Origin 600i Touring', shipClass: 'ORIG_600i_Touring', lifeSupport: true,
      locations: [{ id: 'StantonSolarSystem', name: 'Stanton' }, { id: 'Stanton4', name: 'microTech' }], flight: { landed: false, speed: 200, g: 1, altitude: 9000, heading: 0, ...flight } },
    'stanton', drift == null ? null : { x: p[0] + far, y: p[1], z: p[2], at, source: 'telemetry' }, drift)
    const { note } = m.useDanger.getState()
    if (note) notes.push(note.text)
  } }
  frames(4, { landed: true, speed: 0 }, 0)
  m.setSign(true)
  notes = []
  frames(3, {}, 0)
  assert.deepEqual(notes, [])
  const { way } = m.usePassengers.getState().trip
  assert(way.m > 1e4 && way.turn != null && way.driftM === 0, JSON.stringify(way))
  // Tracking gave up, but the ship has not gone far from where it was.
  frames(20, {}, null)
  assert.deepEqual(notes, [])
  assert(Math.abs(m.usePassengers.getState().trip.way.driftM - 4000) < 300)
  // A jump could have ended anywhere.
  m.passengerFrame({ sequence: ++n, at: at += 200, gameAt: at, actor: true, vehicle: 1, ship: 'Origin 600i Touring', shipClass: 'ORIG_600i_Touring', lifeSupport: true, locations: [], qt: { state: 4 } }, 'stanton', null)
  frames(20, {}, null)
  assert.deepEqual(notes, ["Use /showlocation to find Harper's Point · your position is unknown"])
  frames(60, {}, 9000, 20_000)
  assert.equal(notes.length, 1)
  frames(60, {}, 9000, 20_000)
  assert.deepEqual(notes.slice(1), ["Use /showlocation to find Harper's Point · your position is only a rough guess"])
  m.giveUp(at)
})
/** John's tour: a Constellation from a data center on microTech, and a river 800 km away. */
function riverTour() {
  const dump = m.getAllPlaces().filter((p) => p.containerId === 'microtech' && p.localKm)
  const river = m.getBody('microtech__harper-s-point'), home = { place: dump.find((p) => p.name === 'MT DataCenter E2Q-NSG-Y') }
  const stop = { id: home.place.id, name: home.place.name, system: 'stanton' }
  m.useOverlayStore.setState({ passengers: true, passengerSound: false })
  m.usePassengers.setState({ trip: null, here: null, ship: { key: 'RSI_Constellation_Phoenix', name: 'RSI Constellation Mk IV Phoenix' } })
  m.useNavStore.setState({ interactive: false, player: null, track: [], destination: null, waypoints: [], chosen: null, qtPlan: null, arrivedId: null, lead: 'own', aside: null, gameGoal: null, flightOff: false })
  return { river, home: home.place, other: dump.find((p) => p.id !== river.id && p.id !== home.place.id), far: m.getBody('hurston'),
    offer: { id: 'river' + Math.random(), from: stop, to: stop, passengers: 2, loadS: 1, unloadS: 1, points: 10, metres: 1e6, etaS: 600, tour: { id: 'x', name: 'Rivers', sights: [{ id: river.id, name: river.name, about: '' }] } } }
}
const nav = () => m.useNavStore.getState()
const route = () => [nav().lead, ...nav().waypoints.map((w) => w.id), nav().destination?.id]
const quiet = (at, place) => { const p = m.currentGlobalPosition(place, at); return [{ sequence: at, at, gameAt: at, actor: true, vehicle: 1, ship: 'RSI Constellation Mk IV Phoenix', shipClass: 'RSI_Constellation_Phoenix', lifeSupport: true,
  locations: [{ id: 'StantonSolarSystem', name: 'Stanton' }, { id: 'Stanton4', name: 'microTech' }], flight: { landed: false, speed: 100, g: 1, altitude: 3000, heading: 0 } }, 'stanton', { x: p[0], y: p[1], z: p[2], at, source: 'telemetry' }, 0] }
test('a new flight leads the way, whatever the last one left behind', () => {
  const { river, home, offer } = riverTour()
  // The last flight came here, and its destination stayed.
  nav().setDestinationFromPlace(home)
  m.accept(offer, T + 3e7)
  assert.deepEqual([...route(), nav().aside], ['flight', river.id, home.id, null])
  m.giveUp(T + 3e7)
  assert.deepEqual(route(), ['own', undefined])
})
test('the route of a flight, one of the player and the one in the game stand side by side', () => {
  const { river, home, other, far, offer } = riverTour(), at = T + 4e7
  nav().setDestinationFromPlace(far)
  m.accept(offer, at)
  assert.deepEqual([route(), nav().aside.destination.id], [['flight', river.id, home.id], far.id])
  // The game's navigation neither replaces the route nor takes it away.
  nav().setGameRoute([other])
  assert.deepEqual([route(), nav().gameGoal.id], [['flight', river.id, home.id], other.id])
  nav().endGameRoute()
  assert.deepEqual([route(), nav().gameGoal], [['flight', river.id, home.id], null])
  // A detour leads until the player gets there.
  nav().setDestinationFromPlace(other)
  m.passengerFrame(...quiet(at + 2000, river))
  assert.deepEqual(route(), ['own', other.id])
  const p = m.currentGlobalPosition(other, at + 4000)
  nav().setPlayer({ x: p[0], y: p[1], z: p[2], at: at + 4000, source: 'telemetry' })
  m.passengerFrame(...quiet(at + 4000, other))
  assert.deepEqual([route(), nav().aside.destination.id], [['flight', river.id, home.id], far.id])
  // Cleared by hand, it stays off.
  nav().clearRoute()
  m.passengerFrame(...quiet(at + 6000, other))
  assert.deepEqual(route(), ['own', undefined])
  m.routeFlight()
  // With the flight over, the player's own route is back.
  m.giveUp(at + 7000)
  assert.deepEqual([route(), nav().aside], [['own', far.id], null])
})
test('a destination picked in the game leads at once, and what was under way comes after it', () => {
  const { river, home, far, offer } = riverTour(), at = T + 4.5e7, other = m.getBody('microtech__dunboro')
  const moveTo = (place, t) => { const p = m.currentGlobalPosition(place, t); nav().setPlayer({ x: p[0], y: p[1], z: p[2], at: t, source: 'telemetry' }) }
  // An old route of the player's own used to keep it off the minimap.
  nav().setDestinationFromPlace(far)
  nav().setGameRoute([other], true)
  assert.deepEqual([route(), nav().aside.destination.id, nav().gameGoal], [['game', other.id], far.id, null])
  nav().setGameRoute([river], true)
  assert.deepEqual([route(), nav().aside.destination.id], [['game', river.id], far.id])
  nav().endGameRoute()
  nav().resumeAside()
  assert.deepEqual(route(), ['own', far.id])
  // The same during a tour, until the player gets there.
  nav().clearRoute()
  m.accept(offer, at)
  nav().setGameRoute([other], true)
  m.passengerFrame(...quiet(at + 2000, river))
  assert.deepEqual(route(), ['game', other.id])
  moveTo(other, at + 4000)
  m.passengerFrame(...quiet(at + 4000, other))
  assert.deepEqual(route(), ['flight', river.id, home.id])
  // Going where the flight goes anyway, or to a marker on the way, changes nothing.
  for (const place of [home, river, m.getPois().find((p) => p.kind === 'orbital-marker' && p.containerId === 'microtech')]) {
    nav().setGameRoute([place], true)
    assert.deepEqual(route(), ['flight', river.id, home.id])
  }
  m.giveUp(at + 5000)
})
test('the next jump of a route set in the game is not a new destination', () => {
  const { river, home, other, far, offer } = riverTour(), at = T + 4.7e7
  m.accept(offer, at)
  nav().setGameRoute([other, far])
  nav().setGameRoute([other])
  assert.deepEqual([route(), nav().gameGoal.id], [['flight', river.id, home.id], far.id])
  m.giveUp(at + 1000)
  nav().endGameRoute()
  nav().setGameRoute([other, far], true)
  nav().setGameRoute([far])
  assert.deepEqual(route(), ['game', other.id, far.id])
})
test('the route of a tour is back after the app restarts in the middle of it', () => {
  const { river, home, offer } = riverTour(), at = Date.now()
  const canyon = m.getBody('microtech__river-2-the-canyon-river')
  offer.tour.sights.push({ id: canyon.id, name: 'The Canyon River', about: '' })
  m.accept(offer, at)
  // The first sight has been seen.
  const key = 'sc-nav-passengers-v1', kept = JSON.parse(saved.get(key))
  kept.points = 50
  kept.results = [{ at, score: 0, points: -100, passengers: 2, to: 'C', failure: 'lost' }]
  kept.trip = { ...kept.trip, stage: 'flying', departed: true, sights: [{ s: 30, done: 'seen' }, { s: 0 }] }
  saved.set(key, JSON.stringify(kept))
  const again = { exports: {} }
  new Function('module', 'exports', 'require', outputFiles[0].text)(again, again.exports, createRequire(import.meta.url))
  const n = again.exports, now = () => n.useNavStore.getState()
  assert.equal(n.usePassengers.getState().points, 150)
  n.useOverlayStore.setState({ passengers: true, passengerVoice: false, passengerSound: false })
  return n.loadSystemDump('stanton').then(() => {
    // The position is not known yet, and the map may still show another system.
    n.passengerFrame(quiet(at + 1000, river)[0], null, null)
    assert.equal(now().destination, null)
    n.passengerFrame(quiet(at + 2000, river)[0], 'stanton', null)
    assert.deepEqual([now().lead, now().waypoints.map((w) => [w.id, w.name]), now().destination.id], ['flight', [[canyon.id, 'The Canyon River']], home.id])
    // A new session in the game, or a change of system, empties the map again.
    now().setRouteFromPlaces([])
    n.passengerFrame(quiet(at + 4000, river)[0], 'stanton', null)
    assert.equal(now().waypoints[0]?.id, canyon.id)
    m.giveUp(at + 5000)
    n.giveUp(at + 5000)
  })
})
test('without another route the one in the game leads, and its end leaves nothing', () => {
  const { far, other } = riverTour()
  nav().setGameRoute([other, far])
  assert.deepEqual(route(), ['game', other.id, far.id])
  nav().endGameRoute()
  assert.deepEqual(route(), ['own', undefined])
  nav().setDestinationFromPlace(far)
  nav().endGameRoute()
  assert.deepEqual(route(), ['own', far.id])
  // Clearing the app's route makes way for it.
  nav().setGameRoute([other])
  nav().clearRoute()
  assert.deepEqual([route(), nav().gameGoal], [['game', other.id], null])
})
test('/showlocation finds the next sight in a ship that flies decoupled, where tracking gives up at once', () => {
  const { river, home, offer } = riverTour(), tracker = new m.Tracker()
  let at = T + 5e7, player = null
  m.accept(offer, at)
  const fly = (seconds) => { for (let i = 0; i < seconds * 10; i++) {
    const [f] = quiet(at += 100, home)
    f.flight = { ...f.flight, coupled: false, climb: 0, radar: 3000, density: 1 }
    const r = tracker.update(f, player)
    if (r.confidence !== 'FIXED') player = r.pos ? { x: r.pos[0], y: r.pos[1], z: r.pos[2], at, source: 'telemetry', label: r.confidence } : player && { ...player, label: 'LAST KNOWN' }
    m.passengerFrame(f, 'stanton', player, r.confidence === 'FIXED' ? 0 : r.drift)
  } }
  fly(3)
  const p = m.currentGlobalPosition(home, at)
  player = { x: p[0], y: p[1], z: p[2], at, source: 'clipboard', label: '/showlocation' }
  fly(0.5)
  assert.equal(player.label, 'LAST KNOWN')
  fly(5)
  const { way } = m.usePassengers.getState().trip
  assert(way && m.findable(way) && Math.abs(way.driftM - 550) < 150 && way.turn != null, JSON.stringify(way))
  m.giveUp(at)
})
test('in space above the world, /showlocation shows the way until the ship has flown a tenth of it', () => {
  const { river, home, offer } = riverTour(), tracker = new m.Tracker()
  const far = m.distanceMeters(m.currentGlobalPosition(river, T), m.currentGlobalPosition(home, T))
  let at = T + 7e7, player = null
  m.accept(offer, at)
  const fly = (seconds) => { for (let i = 0; i < seconds * 10; i++) {
    const [f] = quiet(at += 100, home)
    f.flight = { landed: false, speed: 1020, g: 0, coupled: false, climb: 0, radar: -1, density: 0, heading: 0 }
    const r = tracker.update(f, player)
    if (r.confidence !== 'FIXED') player = r.pos ? { x: r.pos[0], y: r.pos[1], z: r.pos[2], at, source: 'telemetry', label: r.confidence } : player && { ...player, label: 'LAST KNOWN' }
    m.passengerFrame(f, 'stanton', player, r.confidence === 'FIXED' ? 0 : r.drift)
  } }
  fly(3)
  const p = m.currentGlobalPosition(home, at)
  player = { x: p[0], y: p[1], z: p[2], at, source: 'clipboard', label: '/showlocation' }
  const lasts = far * 0.1 / 1020, way = () => m.usePassengers.getState().trip.way
  fly(lasts * 0.8)
  assert(m.findable(way()) && way().turn === null, JSON.stringify(way()))
  fly(lasts * 0.5)
  assert(way() && !m.findable(way()))
  m.giveUp(at)
})
test('a /showlocation taken while the game stood still counts', () => {
  const { home } = riverTour(), tracker = new m.Tracker()
  const frame = (at) => { const [f] = quiet(at, home); return { ...f, flight: { ...f.flight, coupled: true, climb: 0, radar: 3000, density: 1 } } }
  const fix = (at) => { const p = m.currentGlobalPosition(home, at); return { x: p[0], y: p[1], z: p[2], at, source: 'clipboard', label: '/showlocation' } }
  const at = T + 6e7
  tracker.update(frame(at), null)
  assert.equal(tracker.update(frame(at + 4000), fix(at + 3000)).confidence, 'FIXED')
  // One from before the gap does not.
  assert.notEqual(tracker.update(frame(at + 8000), fix(at + 3000)).confidence, 'FIXED')
})
test('a sight that is a whole world counts in its clouds, and needs no position', () => {
  const o = { from: { system: 'stanton' }, tour: { sights: [{ id: 'crusader' }, { id: 'crusader__empyrean-park' }] } }
  assert.deepEqual([m.worldsAround(o, 'crusader', 0.4), m.worldsAround(o, 'crusader', 0), m.worldsAround(o, 'crusader'), m.worldsAround(o, 'hurston', 1), m.worldsAround(o, undefined, 1)], [[0], [], [], [], []])
  // Where the air is too thin, low over the ground is enough. High over it, or without a radar height, is not.
  assert.deepEqual([m.worldsAround(o, 'crusader', 0.01, 900), m.worldsAround(o, 'crusader', 0.01, 20_000), m.worldsAround(o, 'crusader', 0.01, -1), m.worldsAround(o, 'hurston', 0.01, 900)], [[0], [], [], []])
  const c = m.getBody('crusader'), at = (km) => ({ system: 'stanton', pos: [c.position[0] + (c.radiusKm + km) * 1000, c.position[1], c.position[2]], at: T })
  assert.equal(Math.round(m.wayTo(o, 0, at(200), 10, 0).m), 200_000)
  assert.deepEqual([m.sightsAhead(o, at(200)).includes(0), m.sightsAhead(o, at(900)).includes(0)], [true, false])
})
test('luxury, touring and exploration ships fly tours, and others do not', () => {
  const can = (name) => m.isTourer(cabins, { key: '', name })
  for (const name of ['890 Jump', 'Origin 600i Touring', 'Origin 600i Explorer', '400i', 'Carrack', 'Constellation Mk IV Phoenix', 'Constellation Mk IV Aquila', 'Zeus Mk II ES', 'Corsair', 'MISC Freelancer DUR']) assert(can(name), name)
  for (const name of ['Drake Cutlass Black', 'C2 Hercules Starlifter', 'Zeus Mk II CL', 'MISC Freelancer', 'Drake Cutter', 'Idris-P', 'No such ship']) assert(!can(name), name)
  assert(cabins.every((c) => !c.touring || c.room > 0))
})
test('every tour passes real places, in a sensible time', async () => {
  const jump = m.driveFor(ships, 'Origin 600i Touring', null)
  for (system of ['stanton', 'pyro', 'nyx']) {
    await m.loadSystemDump(system)
    const mine = m.TOURS.filter((t) => t.system === system)
    assert(mine.length)
    for (const t of mine) for (const s of t.sights) {
      assert(m.getBody(s.id), s.id)
      assert(s.about.length < 160, s.id)
      // There is no ground in space or in the clouds of Crusader, and no heading in space.
      const spot = m.getBody(s.id), body = spot.containerId && m.getBody(spot.containerId)
      const up = body ? Math.hypot(...m.globalToLocalKm(m.currentGlobalPosition(spot, T), body, T)) - body.radiusKm : Infinity
      if (process.env.SHOW) console.log(s.id, body?.id, up.toFixed(1), JSON.stringify(s.pass))
      assert(s.pass?.speed && (up < 100 || !s.pass.side) && (up < 30 || !s.pass.height), s.id)
      // Nobody can find a place on a world whose rotation is unknown.
      const { containerId } = m.getBody(s.id), host = containerId && m.getBody(containerId)
      assert(!host || host.rotationSpeedHours || m.getBody(s.id).qtMarker, s.id)
    }
    for (const port of m.getPorts()) {
      const list = m.toursAt(port, { room: 17, rank: 5, system, now: T, drive: jump })
      assert.equal(list.length, m.safeTours(system).length, port.place.name)
      if (process.env.SHOW && /^(lorville|new babbage|levski|orbituary|ruin station|everus harbor)$/i.test(port.place.name)) console.log(port.place.name, list.map((o) => `${o.tour.name} ${Math.round(o.etaS / 60)}min ${o.points}`).join(' | '))
      for (const o of list) assert(o.etaS > 300 && o.etaS < 7200 && o.passengers >= 1 && o.passengers <= 17 && o.points > 0, `${port.place.name} ${o.tour.name} ${o.etaS}`)
    }
  }
  system = 'stanton'
  await m.loadSystemDump('stanton')
  const port = m.getPorts().find((p) => p.place.name === 'Lorville'), o = { room: 6, rank: 5, system, now: T, drive: jump }
  const [first] = m.toursAt(port, o)
  for (const t of m.toursAt(port, o)) assert(t.points / t.standard >= 2.9 && t.points / t.standard <= 4.6, t.tour.name)
  assert(!m.toursAt(port, { ...o, taken: [first.id] }).some((t) => t.id === first.id))
  assert.equal(m.toursAt(port, { ...o, shown: () => false })[0].hidden.length, first.tour.sights.length)
  assert.equal(m.etaFor(first, port, jump, m.slotAt(T) * m.SLOT_MS), first.etaS)
  const spot = m.currentGlobalPosition(m.getBody(first.tour.sights[1].id), T)
  assert.deepEqual(m.sightsNear(first, { system, pos: [spot[0] + 4000, spot[1], spot[2]], at: T }), [1])
  assert.deepEqual(m.sightsNear(first, { system, pos: [spot[0] + 6000, spot[1], spot[2]], at: T }), [])
})
test('a whole tour, from taking it to the history', () => {
  m.useOverlayStore.setState({ passengers: true, passengerSound: false })
  m.useNavStore.setState({ interactive: false, destination: null, waypoints: [] })
  m.usePassengers.setState({ points: 0, results: [], letter: null, taken: [] })
  const lorville = m.getPorts().find((p) => p.place.name === 'Lorville'), jump = m.driveFor(ships, 'Origin 600i Touring', null)
  let at = T + 9e6, n = 1e6
  /** Frames at a place on the map, or in the middle of nowhere. */
  const frames = (seconds, extra, id, offset) => { for (let i = 0; i < seconds * 5; i++) {
    at += 200
    const pos = id ? offset ? offset(m.getBody(id)) : m.currentGlobalPosition(m.getBody(id), at) : [1e9, 1e9, 1e9]
    m.passengerFrame({
      sequence: ++n, at, gameAt: at, actor: true, died: false, revived: false, vehicle: 1, ship: 'Origin 600i Touring', shipClass: 'ORIG_600i_Touring', lifeSupport: true,
      locations: [{ id: 'StantonSolarSystem', name: 'Stanton' }], flight: { landed: false, speed: 200, g: 1 }, ...extra,
    }, 'stanton', { x: pos[0], y: pos[1], z: pos[2], at, source: 'telemetry' }, 20)
  } }
  /** Three kilometers west of a place, so it is to the right of a ship that flies north. */
  const west = (place) => {
    const world = m.getBody(place.containerId), p = m.globalToLocalKm(m.currentGlobalPosition(place, at), world, at), flat = Math.hypot(p[0], p[1])
    return m.localKmToGlobal([p[0] + 3 * p[1] / flat, p[1] - 3 * p[0] / flat, p[2]], world, at)
  }
  const down = { flight: { landed: true, speed: 0, g: 1 } }, home = lorville.place.id
  const state = () => m.usePassengers.getState(), nav = () => m.useNavStore.getState()
  frames(3, down, home)
  const { hidden, kind, ...tour } = m.toursAt(lorville, { room: 17, rank: 0, system: 'stanton', now: at, drive: jump })[0]
  const ids = tour.tour.sights.map((s) => s.id)
  m.accept(tour, at)
  assert.deepEqual([nav().destination.id, nav().waypoints.map((w) => w.id)], [home, ids])
  frames(tour.loadS + 2, down, home)
  m.setSign(true)
  frames(20, {})
  // Turning back early ends nothing.
  frames(40, down, home)
  assert.equal(state().trip.stage, 'flying')
  for (const [i, id] of ids.entries()) {
    frames(20, {})
    if (i === 1) m.skipNext()
    else {
      const { height, speed, side } = tour.tour.sights[i].pass
      frames(33, { flight: { landed: false, speed, g: 1, radar: height ?? -1, altitude: 5000, heading: side === 'port' ? 180 : 0 } }, id, west)
      assert.equal(state().trip.sights[i].accuracy.toFixed(3), '1.000')
      assert.equal(Boolean(state().trip.sights[i].flown.side), Boolean(side))
    }
    assert.equal(state().trip.sights[i].done, i === 1 ? 'skipped' : 'seen')
    assert.deepEqual(nav().waypoints.map((w) => w.id), ids.slice(i + 1))
  }
  frames(20, {})
  frames(tour.unloadS + 4, down, home)
  assert.equal(state().trip, null)
  const [r] = state().results
  assert.deepEqual([r.tour, r.failure, r.notes.at(-1)], [tour.tour.name, undefined, 'You left out 1 sight of the tour.'])
  // Four sights: one skipped for 22 points, and three perfect passes for 5 each.
  assert.deepEqual([ids.length, r.score, r.points], [4, 93, Math.round(tour.points * 0.93)])
  assert(r.accuracy > 0.99)
})

// ---- through the jump gates
const jumper = m.driveFor(ships, 'Origin 600i Touring', null)
const goTo = (system) => { m.useSystemStore.getState().setSystem(system); return m.loadSystemDump(system) }
test('each system keeps its own ports, also when its map is asked for twice at once', async () => {
  await Promise.all([m.loadOthers(['pyro', 'nyx']), m.loadOthers(['nyx', 'pyro'])])
  for (const s of ['stanton', 'pyro', 'nyx']) m.inSystem(s, () => {
    assert(m.getPorts().length > 15, s)
    for (const p of m.getPorts()) assert.equal(m.getBody(p.place.id), p.place, `${p.place.name} in ${s}`)
  })
})
test('flights through jump gates go to both other systems, for a Second Officer with a quantum drive', async () => {
  const at = port('Lorville'), o = { room: 17, rank: m.GATE_RANK, system: 'stanton', now: T, drive: jumper, goals: { route: [] } }
  assert.equal(m.RANKS[m.GATE_RANK].name, 'Second Officer')
  const version = m.getDataVersion(), list = m.gateOffersAt(at, o)
  assert.equal(m.getDataVersion(), version, 'the map on screen is back')
  assert.equal(m.getBody('pyro-v'), undefined)
  assert.deepEqual([...new Set(list.map((f) => f.to.system))].sort(), ['nyx', 'pyro'])
  const local = board('Lorville', { ...o, goals: { route: [] } })
  for (const f of list) {
    assert.deepEqual([f.from.system, f.gates, f.kind === 'outpost'], ['stanton', 1, false])
    assert(f.etaS > 400 && f.etaS < 3600, `${f.to.name} ${f.etaS}`)
    assert.equal(m.etaIn(f, jumper, m.slotAt(T) * m.SLOT_MS), f.etaS)
    const same = local.find((l) => l.passengers >= f.passengers)
    if (same) assert(f.points / Math.sqrt(f.passengers) > same.points / Math.sqrt(same.passengers), f.to.name)
    if (process.env.SHOW) console.log(f.to.name, f.to.system, f.passengers, Math.round(f.etaS / 60), (f.metres / 1e9).toFixed(0), f.points)
  }
  if (process.env.SHOW) for (const l of local) console.log('  local', l.to.name, l.passengers, Math.round(l.etaS / 60), (l.metres / 1e9).toFixed(0), l.points)
  assert.deepEqual(m.gateOffersAt(at, o), list)
  assert.deepEqual(m.gateOffersAt(at, { ...o, rank: m.GATE_RANK - 1 }), [])
  assert.deepEqual(m.gateOffersAt(at, { ...o, drive: m.driveFor(ships, 'Argo MPUV Personnel', null) }), [])
  assert(!m.gateOffersAt(at, { ...o, taken: [list[0].id] }).some((f) => f.id === list[0].id))
  assert.deepEqual(m.gateOffersAt(at, { ...o, shownIn: (s, p) => s === 'pyro' && m.getBody(p.id) === p }).map((f) => f.to.system).filter((s) => s !== 'pyro'), [])
  const wanted = m.gateOffersAt(at, { ...o, goals: { route: [], contract: { title: 'Delivery', objective: 'Take it to Orbituary' } } })
  assert.deepEqual([wanted[0].to.name, wanted[0].match], ['Orbituary', 'contract'])
  // Never into hostile territory, from any port at any time.
  for (const p of m.getPorts()) for (let i = 0; i < 4; i++) for (const f of m.gateOffersAt(p, { ...o, now: T + i * m.SLOT_MS })) assert(m.inSystem(f.to.system, () => !m.isHostile(m.getBody(f.to.id))), f.to.name)
})
test('tours lead through the gates to Pyro and Nyx, and pay for it', () => {
  const at = port('Lorville'), o = { room: 17, rank: m.GATE_RANK, system: 'stanton', now: T, drive: jumper }
  const all = m.toursAt(at, o), far = all.filter((t) => t.gates)
  assert.deepEqual(all.filter((t) => !t.gates).map((t) => t.tour.id).sort(), m.safeTours('stanton').map((t) => t.id).sort())
  assert.deepEqual(far.map((t) => t.tour.id).sort(), ['nyx-free', 'pyro-i-stone', 'pyro-iv-broken', 'pyro-v-moons', 'three-stars'])
  for (const t of far) {
    if (process.env.SHOW) console.log(t.tour.name, t.gates, t.passengers, Math.round(t.etaS / 60), t.points, t.tour.sights.map((s) => s.name).join(' > '))
    assert.equal(t.gates, t.tour.id === 'three-stars' ? 3 : 2)
    assert.equal(m.etaFor(t, at, jumper, m.slotAt(T) * m.SLOT_MS), t.etaS)
  }
  assert(m.toursAt(at, { ...o, rank: 0 }).every((t) => !t.gates))
})
/** Frames in one system, at a place or anywhere. */
function pilot() {
  let at = Date.now(), n = 5e6
  const fly = (seconds, name, extra = {}, place) => { for (let i = 0; i < seconds * 5; i++) {
    at += 200
    const pos = place && m.currentGlobalPosition(place, at)
    m.passengerFrame({
      sequence: ++n, at, gameAt: at, actor: true, died: false, revived: false, vehicle: 1, ship: 'Origin 600i Touring', shipClass: 'ORIG_600i_Touring', lifeSupport: true,
      locations: [{ id: `${name}SolarSystem`, name: `${name} System` }, ...(place ? [{ id: place.id, name: place.name }] : [])], flight: { landed: false, speed: 200, g: 1, quantum: 0.8 }, ...extra,
    }, name.toLowerCase(), pos ? { x: pos[0], y: pos[1], z: pos[2], at, source: 'telemetry' } : null, 20)
  } }
  m.useOverlayStore.setState({ passengers: true, passengerSound: false, passengerVoice: false })
  m.useNavStore.setState({ interactive: false, destination: null, waypoints: [], lead: 'own', aside: null, flightOff: false })
  m.usePassengers.setState({ points: 5000, results: [], letter: null, taken: [] })
  return { fly, now: () => at, down: { flight: { landed: true, speed: 0, g: 1, quantum: 0.8 } } }
}
const flightNow = () => m.usePassengers.getState().trip, wayNow = () => { const s = m.useNavStore.getState(); return [...s.waypoints, s.destination].map((w) => w?.id) }
test('a flight from Pyro to Stanton leads to the gate, and after the jump on to its port', async () => {
  await goTo('pyro')
  await m.loadOthers(['stanton', 'nyx'])
  const p = pilot(), from = port('Orbituary')
  const offer = m.gateOffersAt(from, { room: 17, rank: 3, system: 'pyro', now: p.now(), drive: jumper, goals: { route: [] } }).find((o) => o.to.system === 'stanton')
  p.fly(3, 'Pyro', p.down, from.place)
  m.accept(offer, p.now())
  assert.deepEqual([wayNow(), flightNow().gate], [['jump-stanton'], { id: 'jump-stanton', name: 'Stanton Jump Point', system: 'pyro', to: 'stanton' }])
  p.fly(offer.loadS + 2, 'Pyro', p.down, from.place)
  m.setSign(true); p.fly(20, 'Pyro'); m.setSign(false)
  const gate = m.getBody('jump-stanton')
  p.fly(20, 'Pyro', {}, gate)
  assert.equal(flightNow().stage, 'flying')
  // The tunnel, where the g reading hangs on a high value.
  const inside = (left) => ({ locations: [{ id: 'PyroSolarSystem', name: 'Pyro System' }, { id: 'RR_JP_PyroStanton', name: 'Stanton Gateway' }], flight: { landed: false, speed: 1.0376, g: 203.9, quantum: left } })
  p.fly(6, 'Pyro', inside(0.7)); p.fly(60, 'Pyro', inside(0.6))
  assert.deepEqual([flightNow().score, flightNow().turns], [100, 0])
  await goTo('stanton')
  assert.deepEqual(wayNow(), [undefined])
  p.fly(5, 'Stanton')
  assert.deepEqual([wayNow(), flightNow().gate, m.useNavStore.getState().lead], [[offer.to.id], null, 'flight'])
  // The wrong way: another gate leads back.
  await goTo('nyx')
  p.fly(3, 'Nyx')
  assert.deepEqual([wayNow(), flightNow().gate.to], [['jump-castra'], 'stanton'])
  await goTo('stanton')
  m.setSign(true)
  p.fly(offer.unloadS + 6, 'Stanton', p.down, m.getBody(offer.to.id))
  assert.equal(flightNow(), null)
  assert.deepEqual([wayNow(), m.usePassengers.getState().results.at(-1).failure], [[undefined], undefined])
})
test('giving up before the gate takes the gate off the map too', async () => {
  const p = pilot(), from = port('Lorville')
  const offer = m.gateOffersAt(from, { room: 17, rank: 3, system: 'stanton', now: p.now(), drive: jumper, goals: { route: [] } })[0]
  p.fly(3, 'Stanton', p.down, from.place)
  m.accept(offer, p.now())
  assert.equal(wayNow().length, 1)
  m.giveUp(p.now())
  assert.deepEqual(wayNow(), [undefined])
})
test('a tour of Nyx from Stanton: through the gate, past its sights, and home again', async () => {
  const p = pilot(), from = port('Lorville')
  await m.loadOthers(['pyro', 'nyx'])
  p.fly(3, 'Stanton', p.down, from.place)
  const { hidden, kind, ...offer } = m.toursAt(from, { room: 17, rank: 3, system: 'stanton', now: p.now(), drive: jumper }).find((t) => t.tour.id === 'nyx-free')
  m.accept(offer, p.now())
  assert.deepEqual(wayNow(), ['jump-magnus'])
  m.setSign(true)
  p.fly(offer.loadS + 2, 'Stanton', p.down, from.place); p.fly(20, 'Stanton')
  // Home again too early ends nothing.
  p.fly(10, 'Stanton', p.down, from.place)
  assert.equal(flightNow().stage, 'flying')
  await goTo('nyx')
  p.fly(3, 'Nyx')
  const ids = offer.tour.sights.map((s) => s.id)
  assert.deepEqual(wayNow(), [...ids, 'jump-castra'])
  for (const [i, s] of offer.tour.sights.entries()) {
    if (s.id.startsWith('space__')) m.skipNext()
    else p.fly(34, 'Nyx', { flight: { landed: false, speed: s.pass.speed, g: 1, quantum: 0.8, density: 0.2 } }, m.getBody(s.id))
    assert.equal(flightNow().sights[i].done, s.id.startsWith('space__') ? 'skipped' : 'seen', s.id)
    assert.deepEqual(wayNow(), [...ids.slice(i + 1), 'jump-castra'])
  }
  p.fly(2, 'Nyx')
  assert.equal(flightNow().gate.to, 'stanton')
  // The tour goes on after a restart: what its sights ask for now still says where they are.
  assert(m.refreshed(offer).tour.sights.every((s) => s.system === 'nyx'))
  await goTo('stanton')
  p.fly(3, 'Stanton')
  assert.deepEqual(wayNow(), [from.place.id])
  p.fly(offer.unloadS + 4, 'Stanton', p.down, from.place)
  assert.equal(flightNow(), null)
  assert.deepEqual([m.usePassengers.getState().results.at(-1).tour, m.usePassengers.getState().results.at(-1).failure], ['Free worlds of Nyx', undefined])
})
test('skipping the only sights behind a gate leads straight home', async () => {
  const p = pilot(), from = port('Lorville')
  p.fly(3, 'Stanton', p.down, from.place)
  const { hidden, kind, ...offer } = m.toursAt(from, { room: 17, rank: 3, system: 'stanton', now: p.now(), drive: jumper }).find((t) => t.tour.id === 'pyro-i-stone')
  m.accept(offer, p.now())
  p.fly(offer.loadS + 2, 'Stanton', p.down, from.place); p.fly(5, 'Stanton')
  m.skipNext()
  assert.deepEqual(wayNow(), ['jump-pyro'])
  m.skipNext()
  assert.deepEqual([wayNow(), flightNow().gate], [[from.place.id], null])
  m.giveUp(p.now())
})
