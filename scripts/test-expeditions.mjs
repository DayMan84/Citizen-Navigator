// Expeditions that players write for each other: the way through, what stays hidden, checks, files and saving.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const { outputFiles } = await build({
  stdin: { contents: `export * as store from './src/store/adventureStore'; export * as adv from './src/nav/adventure'; export * from './src/data/stanton'; export { useNavStore } from './src/store/navStore'; export { useSystemStore } from './src/store/systemStore'
    export { useTelemetry } from './src/hooks/useTelemetry'; export { useJournal } from './src/store/journalStore'; export { newJournal } from './src/nav/journal'; export { localKmToGlobal, latLonOf } from './src/nav/frames'; export { sunAt } from './src/nav/sun'; export { useDanger } from './src/store/dangerStore'`, resolveDir: root, loader: 'ts' },
  define: { 'import.meta.env': '{"VITE_REPORT_URL":""}' }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error', loader: { '.css': 'empty' }, alias: { '@': root + 'src' },
})
const read = (path) => readFileSync(root + 'public' + path.split('?')[0], 'utf8')
/** Just enough of IndexedDB for one list of records. */
function fakeDb(items) {
  return { open() {
    const later = (o, value) => { setTimeout(() => { o.result = value; o.onsuccess?.() }); return o }
    return later({}, { transaction() {
      const work = { objectStore: () => ({ getAll: () => ({ result: structuredClone([...items.values()]) }), put: (r) => void items.set(r.id, structuredClone(r)), delete: (id) => void items.delete(id), clear: () => items.clear() }) }
      setTimeout(() => work.oncomplete?.())
      return work
    } })
  } }
}
const pause = (ms = 20) => new Promise((ok) => setTimeout(ok, ms))
async function app({ items = new Map(), kept = new Map() } = {}) {
  const local = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) }
  const mod = { exports: {} }, listen = { addEventListener() {}, removeEventListener() {} }
  new Function('module', 'exports', 'require', 'localStorage', 'fetch', 'window', 'document', 'indexedDB', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url), local,
    async (url) => ({ ok: true, json: async () => JSON.parse(read(url)), text: async () => read(url) }), { localStorage: local, ...listen }, listen, fakeDb(items))
  const m = mod.exports
  await m.loadSystemDump('stanton')
  m.useNavStore.setState({ ready: true })
  const stop = m.store.startAdventures()
  await pause()
  const s = m.store
  return {
    ...m, ...s, ...m.adv, items, kept, stop, get: s.useAdventures.getState, one: () => s.openOne().a, run: () => s.useAdventures.getState().runs[s.openOne().a.id], open: () => m.adv.openSteps(s.openOne().a, s.useAdventures.getState().runs[s.openOne().a.id]).map((o) => o.stage.name),
    marks: () => s.marksOf(s.useAdventures.getState()).map((v) => v.name), note: () => m.useDanger.getState().note?.text,
    /** Puts the player `offKm` above a place, measured with /showlocation unless told otherwise. */
    stand(place, offKm = 0, more = {}, at = Date.now() + 5) {
      const r = Math.hypot(...place.km), [x, y, z] = m.localKmToGlobal(place.km.map((v) => (v * (r + offKm)) / r), m.getBody(place.body), at)
      m.useNavStore.setState({ player: { x, y, z, at, source: 'clipboard', ...more } })
    },
  }
}
const daymar = (m, id) => { const p = m.getBody(`daymar__${id}`); return { system: 'stanton', body: 'daymar', km: p.localKm, name: p.name } }

test('the example can be played from start to end, and shows nothing too early', async () => {
  const m = await app()
  assert.equal(await m.openExample(), null)
  assert.equal(m.useAdventures.getState().list[0].mine, false)
  assert.deepEqual(m.problems(m.one()), [])
  assert.deepEqual(m.marks(), ['Start: Dunlow Ridge Aid Shelter'])
  m.startRun()
  assert.deepEqual(m.open(), [])
  m.stand(m.one().starts[0], 1)
  assert.deepEqual(m.open(), ['The abandoned facility'])
  assert.deepEqual(m.marks(), ['Abandoned research facility'])
  assert.match(m.note(), /begins · Next: The abandoned facility/)

  m.stand(m.one().stages[0].goal.place, 5)
  assert.deepEqual(m.open(), ['The abandoned facility'], 'too far away')
  m.stand(m.one().stages[0].goal.place, 1)
  assert.deepEqual(m.open(), ['The rock formation'])
  const two = m.one().stages[1].id, three = m.one().stages[2].id
  assert.equal(m.giveAnswer(two, 'table rock'), false)
  assert.equal(m.giveAnswer(three, 'broken arch'), false, 'a stage that is not open takes no answer')
  assert.equal(m.giveAnswer(two, ' BROKEN-arch! '), true)

  // The way the story describes, with the coordinates the app shows for the facility.
  const f = m.latLonOf(m.one().stages[0].goal.place.km), told = m.one().stages[2].text.match(/(\d+) degrees north and (\d+) degrees west/)
  assert.equal(m.marks().some((n) => /camp/i.test(n)), false)
  assert.equal(m.giveDegrees(three, f.lat, f.lon), false)
  assert.equal(m.giveDegrees(three, Number(f.lat.toFixed(1)) + Number(told[1]), Number(f.lon.toFixed(1)) - Number(told[2])), true)
  assert.deepEqual(m.open(), ['The cave entrance', 'The wreck by night'])
  assert(m.marks().includes('Search area: The cave entrance'))
  assert(!JSON.stringify(m.marksOf(m.get())).includes('Cave of the last log'), 'the search area does not name the place')

  m.stand(m.one().stages[3].goal.place)
  assert.equal(m.choosing(m.one(), m.run()).name, 'The cave entrance')
  m.chooseWay(m.one().stages[3].ways[0].id)
  assert.deepEqual(m.open(), ['Back to Dunlow Ridge', 'The wreck by night'])
  m.stand(m.one().stages[5].goal.place)
  assert.equal(m.one().endings.find((e) => e.id === m.run().ending).name, 'The surveyor comes home')
  assert(m.run().endedAt)
  assert.deepEqual([m.score(m.one(), m.run()).stages, m.score(m.one(), m.run()).misses, m.score(m.one(), m.run()).byHand], [5, 2, 0])
  m.stop()
})
test('the other choice leads to the other ending', async () => {
  const m = await app()
  await m.openExample()
  m.startRun(); m.beginHere()
  for (const s of m.one().stages.slice(0, 4)) m.doneByHand(s.id)
  m.chooseWay(m.one().stages[3].ways[1].id)
  assert.equal(m.one().endings.find((e) => e.id === m.run().ending).name, 'What the sand keeps')
  assert.equal(m.score(m.one(), m.run()).byHand, 4)
  assert(!m.run().steps.some((s) => s.stage === m.one().stages[5].id), 'the stage that was not taken stays closed')
  m.stop()
})
test('the wreck counts only at night', async () => {
  const m = await app()
  await m.openExample()
  const wreck = m.one().stages[4].goal, body = m.getBody('daymar'), base = Date.now()
  const when = (up) => { for (let t = base; ; t += 60_000) if (m.sunAt(wreck.place.km, body, t).up === up) return t }
  const here = (at) => ({ system: 'stanton', global: m.localKmToGlobal(wreck.place.km, body, at), at })
  assert.equal(m.reached(wreck, here(when(true))), 'light')
  assert.equal(m.reached(wreck, here(when(false))), 'yes')
  assert.equal(m.reached({ ...wreck, light: null, travel: 'foot' }, { ...here(base), travel: 'ship' }), 'travel')
  assert.equal(m.reached({ ...wreck, light: null, travel: 'foot' }, here(base)), 'yes', 'without telemetry it is up to the player')
  assert.equal(m.reached({ ...wreck, light: null, radiusKm: 0.5 }, { ...here(base), driftKm: 3 }), 'unsure')
  assert.equal(m.reached({ ...wreck, light: null }, { ...here(base), system: 'pyro' }), 'no')
  m.stop()
})
test('only positions that say where the player really is count', async () => {
  const m = await app()
  await m.openExample()
  m.startRun(); m.beginHere()
  const place = m.one().stages[0].goal.place, closed = () => assert.deepEqual(m.open(), ['The abandoned facility'])
  m.stand(place, 0, { source: 'manual', label: 'Chosen' }); closed()
  m.stand(place, 0, { source: 'log', label: 'APPROXIMATE' }); closed()
  m.stand(place, 0, { label: 'LAST KNOWN' }); closed()
  m.stand(place, 0, {}, Date.now() - 60_000); closed()
  m.useTelemetry.setState({ drift: 5000 })
  m.stand(place, 0, { source: 'telemetry', label: 'ESTIMATED' }); closed()
  assert.match(m.note(), /showlocation/)
  m.useTelemetry.setState({ drift: 200 })
  m.stand(place, 0, { source: 'telemetry', label: 'ESTIMATED' })
  assert.deepEqual(m.open(), ['The rock formation'])
  m.stop()
})
/** Five stages, two of them optional, with a branch over the third main one. */
async function own() {
  const m = await app()
  m.createAdventure()
  const first = m.one().stages[0].id
  m.changeStage(first, { name: 'A', goal: { type: 'confirm' } })
  const side = m.addStage(true), b = m.addStage(), late = m.addStage(true), c = m.addStage()
  for (const [id, name] of [[side, 'A side'], [b, 'B'], [late, 'B side'], [c, 'C']]) m.changeStage(id, { name, goal: { type: 'confirm' } })
  return { m, ids: { first, side, b, late, c } }
}
test('optional stages open with the one above them, and the ending waits for as many as it needs', async () => {
  const { m, ids } = await own()
  m.change({ needs: 2 })
  m.openAdventure(m.one().id); m.startRun()
  assert.deepEqual(m.open(), ['A', 'A side'])
  m.confirmDone(ids.first)
  assert.deepEqual(m.open(), ['B', 'A side', 'B side'])
  m.confirmDone(ids.b); m.confirmDone(ids.c)
  assert.equal(m.stillNeeded(m.one(), m.run()), 2)
  assert.equal(m.run().endedAt, undefined)
  m.confirmDone(ids.side); assert.equal(m.run().endedAt, undefined)
  m.confirmDone(ids.late); assert(m.run().endedAt)
  m.stop()
})
test('a branch can pass over a stage, and optional stages nobody was offered are not asked for', async () => {
  const { m, ids } = await own()
  m.changeStage(ids.first, { ways: [{ id: crypto.randomUUID(), label: 'Short', to: ids.c }, { id: crypto.randomUUID(), label: 'Long', to: ids.b }] })
  m.change({ needs: 2 })
  assert.deepEqual(m.problems(m.one()), [])
  m.openAdventure(m.one().id); m.startRun(); m.confirmDone(ids.first)
  assert.deepEqual(m.open(), ['A side'], 'the choice comes first')
  m.chooseWay(m.one().stages[0].ways[0].id)
  assert.deepEqual(m.open(), ['C', 'A side'])
  m.confirmDone(ids.c); m.confirmDone(ids.side)
  assert(m.run().endedAt)
  m.stop()
})
test('ways that lead back are reported, and every expedition still ends', async () => {
  const { m, ids } = await own()
  m.changeStage(ids.c, { ways: [{ id: crypto.randomUUID(), label: '', to: ids.first }] })
  assert(m.problems(m.one()).some((p) => p.stop && /leads back/.test(p.text)))
  assert.equal(m.nextOf(m.one(), m.one().stages.at(-1), m.one().stages.at(-1).ways[0]), m.one().endings[0].id)
  m.changeStage(ids.c, { ways: [] }); m.changeStage(ids.first, { ways: [{ id: crypto.randomUUID(), label: '', to: ids.c }] })
  assert(m.problems(m.one()).some((p) => !p.stop && /no way leads here/.test(p.text)))
  m.removeStage(ids.c)
  assert.deepEqual(m.one().stages[0].ways, [], 'a way to a removed stage goes with it')
  m.stop()
})
test('a stage with a time limit counts only while the clock runs', async () => {
  const { m, ids } = await own()
  m.changeStage(ids.first, { limitMin: 10 })
  m.openAdventure(m.one().id); m.startRun()
  assert.equal(m.confirmDone(ids.first), false, 'the clock was not started')
  m.runClock(ids.first)
  const step = m.run().steps[0], stage = m.one().stages[0]
  assert.equal(m.inTime(stage, step, step.clockAt + 9 * 60_000), true)
  assert.equal(m.inTime(stage, step, step.clockAt + 11 * 60_000), false)
  assert.equal(m.confirmDone(ids.first), true)
  m.stop()
})
test('the journal counts only what happens after the stage opened', async () => {
  const { m, ids } = await own(), journal = m.newJournal(Date.now() - 1e6)
  journal.totals.flownM = 9e6
  m.useJournal.setState({ journal, state: 'ready' })
  m.changeStage(ids.first, { goal: { type: 'journal', what: { type: 'distance', amount: 100 } } })
  m.openAdventure(m.one().id); m.startRun()
  const fly = (metres) => { journal.totals.flownM += metres; m.useJournal.setState((s) => ({ rev: s.rev + 1 })) }
  fly(60_000); assert.equal(m.open()[0], 'A')
  fly(50_000); assert.equal(m.open()[0], 'B')
  m.stop()
})
test('places from telemetry and of other players are refused', async () => {
  const m = await app(), shelter = m.getBody('daymar__dunlow-ridge-aid-shelter'), pin = (more) => ({ ...shelter, id: 'pin:x', ...more })
  assert.equal(m.refused(shelter), null)
  assert.equal(m.refused(pin({ source: '/showlocation' })), null)
  for (const bad of [pin({ source: 'Estimated · TRACKING' }), pin({ source: 'Map location', anchorId: 'pin:y' }), pin({ id: 'pin:crew:1' }), pin({ id: 'pin:approach:1' })]) {
    assert(m.refused(bad)); assert.equal(m.placeFrom(bad), null)
  }
  m.stand(daymar(m, 'jumptown'), 0, { source: 'telemetry', label: 'TRACKING' })
  assert.equal(m.placeFromFix(), null, 'an estimate is no /showlocation')
  m.stand(daymar(m, 'jumptown'), 0, {}, Date.now())
  const got = m.placeFromFix()
  assert.equal(got.body, 'daymar')
  assert(Math.hypot(...got.km.map((v, i) => v - daymar(m, 'jumptown').km[i])) < 0.01)
  m.stop()
})
test('a whole world counts from its ground up, also where nobody knows how it turns', async () => {
  const m = await app(), body = m.getBody('daymar'), place = m.placeFrom(body)
  assert.deepEqual([place.body, place.km, m.canCheck(place)], ['daymar', [0, 0, 0], true])
  const seen = (km) => m.within(place, 10, { system: 'stanton', at: Date.now(), global: [body.position[0] + (body.radiusKm + km) * 1000, body.position[1], body.position[2]] })
  assert.deepEqual([seen(-0.5), seen(9), seen(11)], ['yes', 'yes', 'no'])
  assert.equal(m.placeFrom(m.getBodies().find((b) => b.kind === 'star')), null)
})

test('a file holds the expedition and nothing of the player', async () => {
  const { m, ids } = await own()
  m.changeStage(ids.b, { goal: { ...m.newGoal('reach'), place: daymar(m, 'jumptown') }, text: 'The secret is under the third dune' })
  m.addPhoto('data:image/jpeg;base64,QUJD', (id) => ({ introPhotos: [id] }))
  m.openAdventure(m.one().id); m.startRun(); m.confirmDone(ids.first)
  Object.assign(m.one(), { player: { x: 1 }, mine: true }); Object.assign(m.one().stages[0], { doneAt: 5, from: { metres: 1 } })
  const text = await m.writeFile(m.one())
  assert(!text.includes('third dune') && !text.includes('jumptown'), 'the story can not be read by opening the file')
  const got = await m.readFile(text)
  assert.deepEqual(got.photos.length, 1)
  for (const word of ['player', 'mine', 'doneAt', 'metres', 'openedAt', 'steps']) assert(!JSON.stringify(got).includes(`"${word}"`), word)
  assert.deepEqual(got, m.readAdventure(m.one()))
  const other = await app()
  assert.equal(await other.importAdventure(text), null)
  assert.equal(other.get().list[0].mine, false)
  assert.equal(other.get().runs[got.id], undefined)
  m.stop(); other.stop()
})
test('damaged or strange files are refused', async () => {
  const m = await app()
  await m.openExample()
  const good = m.readAdventure(m.one())
  const bad = [
    (a) => { a.id = '../x' }, (a) => { a.stages[0].goal.type = 'constructor' }, (a) => { a.stages[0].goal.place.km = [1, null, 2] }, (a) => { a.stages[0].goal.place.body = '<b>' }, (a) => { a.stages[0].goal.radiusKm = 1e9 },
    (a) => { a.photos[0].data = 'data:image/svg+xml;base64,QUJD' }, (a) => { a.photos[0].data = 'https://example.com/x.jpg' }, (a) => { a.stages.push(a.stages[0]) }, (a) => { a.endings = [] }, (a) => { a.endings[0].id = a.stages[0].id },
    (a) => { a.stages[1].goal.answers = [1] }, (a) => { a.stages[0].clues = 'x' }, (a) => { a.stages[0].limitMin = -1 }, (a) => { a.needs = NaN }, (a) => { a.stages[0].goal = { type: 'journal', what: { type: 'custom', text: 'x' } } },
    (a) => { a.stages[0].goal = { type: 'journal', what: { type: 'world', key: 'stanton/../x', name: 'x' } } },
  ]
  for (const spoil of bad) { const a = structuredClone(good); spoil(a); assert.equal(m.readAdventure(a), null, spoil.toString()) }
  for (const text of ['', '[]', 'null', '{', '{"kind":"operation"}', '{"kind":"expedition","format":1,"pack":"!!"}', '{"kind":"expedition","format":1}']) assert.equal(typeof await m.importAdventure(text), 'string', text)
  assert.match(await m.readFile('{"kind":"expedition","format":2}'), /newer version/)
  // Forty megabytes of nothing in a small file.
  const { gzipSync } = await import('node:zlib')
  assert.match(await m.readFile(JSON.stringify({ kind: 'expedition', format: 1, pack: gzipSync(Buffer.alloc(60_000_000, 32)).toString('base64') })), /damaged/)
  m.stop()
})
test('expeditions, photos and progress are there after a restart, and a deleted one is gone', async () => {
  const { m, ids } = await own()
  m.addPhoto('data:image/jpeg;base64,QUJD', (id) => ({ introPhotos: [id] }))
  m.openAdventure(m.one().id); m.startRun(); m.confirmDone(ids.first)
  await m.saveNow(); m.stop(); await pause()
  const again = await app(m)
  assert.equal(again.one().photos[0].data, 'data:image/jpeg;base64,QUJD')
  assert.equal(again.get().list[0].mine, true)
  assert.deepEqual(again.open(), ['B', 'A side', 'B side'])
  again.openAdventure(again.one().id, true)
  again.change({ introPhotos: [] })
  await again.saveNow(); await pause()
  assert(![...m.items.keys()].some((k) => k.startsWith('p:')), 'a photo nobody shows is not kept')
  again.deleteAdventure(again.one().id)
  await again.saveNow(); await pause()
  assert.deepEqual([...m.items.keys()], [])
  again.stop()
})
test('a new version of a file asks first and keeps progress that still fits', async () => {
  const m = await app()
  await m.openExample()
  m.startRun(); m.beginHere()
  const a = structuredClone(m.one())
  assert.equal(await m.importAdventure(await m.writeFile(a)), null)
  assert.equal(m.get().incoming, null, 'the same file again changes nothing')
  a.summary = 'Better'
  await m.importAdventure(await m.writeFile(a))
  m.settle('replace')
  assert.equal(m.one().summary, 'Better')
  assert.deepEqual(m.open(), ['The abandoned facility'])
  a.stages[0].id = crypto.randomUUID()
  await m.importAdventure(await m.writeFile(a))
  m.settle('replace')
  assert.equal(m.run(), undefined, 'a stage the player was in is gone')
  m.stop()
})
test('a hidden or finished place takes its route along', async () => {
  const { m, ids } = await own()
  const goal = { ...m.newGoal('reach'), place: daymar(m, 'jumptown') }
  m.changeStage(ids.first, { goal })
  m.openAdventure(m.one().id); m.startRun()
  m.routeToMark(m.marksOf(m.get())[0])
  assert.equal(m.useNavStore.getState().destination.id, 'pin:exp:' + ids.first)
  m.openAdventure(m.one().id, true)
  m.changeStage(ids.first, { goal: { ...goal, shown: 'hidden' } })
  m.openAdventure(m.one().id)
  assert.equal(m.useNavStore.getState().destination, null)
  assert.deepEqual(m.marks(), [])
  m.stop()
})
test('a search area always holds the place, away from its middle', async () => {
  const m = await app()
  for (const place of [daymar(m, 'jumptown'), { system: 'stanton', body: null, km: [1e6, 2e6, 3], name: 'x' }]) for (let i = 0; i < 300; i++) {
    const area = m.hideIn(place, 25), away = Math.hypot(...area.km.map((v, k) => v - place.km[k]))
    assert(away > 5 && away < 24, String(away))
  }
  for (const [lat, lon] of [[0, 0], [35.7, 15.8], [-60, -170], [89, 90]]) {
    const got = m.latLonOf(m.kmAt(lat, lon, 295))
    assert(Math.abs(got.lat - lat) < 1e-9 && Math.abs(got.lon - lon) < 1e-9)
  }
  m.stop()
})
