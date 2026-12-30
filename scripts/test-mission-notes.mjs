import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: ["export * from './src/nav/missionNotes'", "export * from './src/store/missionNoteStore'", "export * from './src/store/notesStore'", "export { useSystemStore } from './src/store/systemStore'", "export * from './electron/services/missionLog'", "export * from './electron/services/gameLogWatcher'"].join('\n'), resolveDir: root, loader: 'ts' },
  define: { 'import.meta.env': '{"VITE_REPORT_URL":""}' }, logLevel: 'error', logOverride: { 'empty-import-meta': 'silent' },
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', alias: { '@': path.join(root, 'src') },
})
const saved = new Map([['sc-nav-place-notes', JSON.stringify({ state: { notes: [{ placeId: 'a', placeName: 'Lorville', systemId: 'stanton', text: 'Old note', updatedAt: 5 }] }, version: 1 })]])
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) }
globalThis.window = { localStorage }
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const m = mod.exports

// The shape of real lines, with made-up ids and names.
const at = '<2026-12-30T12:00:00.000Z> [Notice] '
const notice = (text, mission, goal = '') => `${at}<SHUDEvent_OnNotification> Added notification "${text}: " [3] to queue. New queue size: 1, MissionId: [${mission}], ObjectiveId: [${goal}] [Team_CoreGameplayFeatures][Missions][Comms]`
const accept = (title, mission) => notice(`Contract Accepted:  ${title}`, mission)
const goal = (text, mission, id) => notice(`New Objective: ${text}`, mission, id)
const state = (mission, id, s) => `${at}<ObjectiveUpserted> Received ObjectiveUpserted push message for: mission_id ${mission} - objective_id ${id} - state MISSION_OBJECTIVE_STATE_${s} - created 0 - flags=ShowInLog| [Team_GameServices][Missions]`
const end = (mission, how) => `${at}<EndMission> Ending mission for player. MissionId[${mission}] Player[Someone] PlayerId[1] CompletionType[${how}] Reason[Player left] [Team_MissionFeatures][Missions]`
const join = `${at}<Join PU> address[1.2.3.4] port[1] shard[pub_test_1_1] locationId[1]`
const read = (...lines) => { const log = new m.MissionLog(); lines.forEach((l) => log.line(l)); return log }
const TITLE = 'Fun Kopion Skull Gun'
const wikelo = (id) => [accept(TITLE, id), goal('Deliver 0/50 Irradiated Pearls to Wikelo', id, 'g1'), goal('Deliver 0/3 Tundra Skulls to Wikelo', id, 'g2')]

test('the log gives missions, their objectives and how they end', () => {
  const log = read(...wikelo('m1'), accept('Other', 'm2'), state('m1', 'g2', 'COMPLETED'), end('m2', 'Complete'))
  assert.deepEqual(log.list, [
    { id: 'm1', title: TITLE, goals: [{ id: 'g1', text: 'Deliver 0/50 Irradiated Pearls to Wikelo', state: 'open' }, { id: 'g2', text: 'Deliver 0/3 Tundra Skulls to Wikelo', state: 'done' }] },
    { id: 'm2', title: 'Other', goals: [], end: 'done' },
  ])
  assert.equal(log.news(), true)
  assert.equal(log.news(), false)
  log.line(end('m1', 'Abandon'))
  assert.equal(log.list[0].end, 'dropped')
  log.line(join)
  assert.deepEqual(log.list, [])
  // Shared but not accepted, a gap the game did not fill, and an objective of an unknown mission.
  assert.deepEqual(read(notice('Contract Shared: X', 'm3'), goal('Go there', 'm3', 'g')).list, [])
  assert.deepEqual(read(accept('T', 'm4'), goal('Go to ~mission(Location)', 'm4', 'g')).list[0].goals, [])
})

test('counts are read from the text and do not change what the objective is', () => {
  const goalOf = (t) => { const { key, ...rest } = m.readGoal(t); return rest }
  assert.deepEqual(goalOf('Deliver 3/8 SCU of Beryl to Riker'), { text: 'Deliver 8 SCU of Beryl to Riker', want: 8, have: 3 })
  assert.deepEqual(goalOf('Wikelo Favor: 2/1,200'), { text: 'Wikelo Favor', want: 1200, have: 2 })
  assert.deepEqual(goalOf('Go to Onyx Facility S2B5'), { text: 'Go to Onyx Facility S2B5', want: 1, have: 0 })
  assert.equal(m.readGoal('Deliver 1/8 SCU').key, m.readGoal('Deliver 7/8 SCU').key)
  assert.equal(m.readGoal('Time left 04:32').key, m.readGoal('Time left 04:31').key)
  assert.notEqual(m.readGoal('Go to HUR-L1').key, m.readGoal('Go to HUR-L2').key)
})

const contract = (o) => ({ id: 'c1', title: TITLE, giver: 'Wikelo', objective: '', done: 0, total: 0, ...o })
test('telemetry fills in the tracked mission, one objective after the other', () => {
  let trail
  for (const c of [contract({ objective: 'Deliver 0/50 Irradiated Pearls to Wikelo', total: 3 }), contract({ objective: 'Deliver 50/50 Irradiated Pearls to Wikelo', total: 3 }), contract({ objective: 'Bring 1/2 Quantanium', done: 1, total: 3 })]) trail = m.follow(trail, c)
  const [alone] = m.currentMissions([], contract({ total: 3 }), trail)
  assert.deepEqual([alone.giver, alone.contract, alone.total], ['Wikelo', 'c1', 3])
  assert.deepEqual(alone.goals.map((g) => [g.text, g.have, g.want, !!g.done]), [['Deliver 50 Irradiated Pearls to Wikelo', 50, 50, true], ['Bring 2 Quantanium', 1, 2, false]])
  const both = m.currentMissions(read(...wikelo('m1')).list, contract(), trail)
  assert.equal(both.length, 1)
  assert.deepEqual(both[0].goals.map((g) => g.have), [50, 0, 1])
  // Telemetry may name a mission a little longer than the log.
  assert.deepEqual(m.currentMissions(read(...wikelo('m1'), end('m1', 'Complete')).list, contract(), trail), [])
  assert(m.sameTitle('Bounty: ~mission(Name) | Low', 'Bounty: Jo (x) | Low'))
  assert(!m.sameTitle('Bounty: ~mission(Name) | Low', 'Bounty: Jo | High'))
})

const store = () => m.useMissionNotes.getState()
const reset = () => m.useMissionNotes.setState({ on: true, ask: true, notes: [], declined: [], log: [], tracked: undefined, trail: undefined })
const now = () => m.currentMissions(store().log, store().tracked, store().trail)
const add = () => m.answer(now(), [], false)
const counts = () => store().notes[0].goals.map((g) => g.have)

test('progress outlives dropping the mission, and picking it up again goes on with the same note', () => {
  reset()
  m.fromLog(read(...wikelo('m1')).list)
  add()
  const [note] = store().notes
  assert.equal(note.title, TITLE)
  m.changeGoal(note.id, note.goals[0].id, { have: 30 })
  m.changeNote(note.id, { title: 'My gun' })
  m.fromLog(read(...wikelo('m1'), state('m1', 'g1', 'WITHDRAWN'), end('m1', 'Abandon')).list)
  assert.deepEqual([counts(), store().notes[0].goals[0].gone, store().notes[0].doneAt], [[30, 0], undefined, undefined])
  // Another day, a new id, and the game's count is back at 0.
  m.fromLog([])
  m.fromLog(read(join, ...wikelo('m9')).list)
  assert.deepEqual([store().notes.length, counts(), store().notes[0].mission, store().notes[0].title], [1, [30, 0], 'm9', 'My gun'])
  const complete = read(join, ...wikelo('m9'), end('m9', 'Complete')).list
  m.fromLog(complete)
  assert(store().notes[0].doneAt)
  // The same mission once more is a new run, and the old ending does not close it.
  m.fromLog([...complete, ...read(...wikelo('m10')).list])
  assert.equal(now().length, 1)
  assert.equal(m.noteFor(store().notes, now()[0]), undefined)
  add()
  assert.deepEqual([store().notes.length, store().notes[1].doneAt, store().notes[1].goals[0].have], [2, undefined, 0])
})

test('the game raises a count once and leaves the player’s own changes alone', () => {
  reset()
  const tell = (n) => m.fromTelemetry(contract({ objective: `Deliver ${n}/50 Irradiated Pearls to Wikelo` }))
  tell(2); add(); tell(5)
  assert.deepEqual(counts(), [5])
  const { id, goals: [g] } = store().notes[0]
  m.changeGoal(id, g.id, { have: 3 })
  m.fromLog([])
  assert.deepEqual(counts(), [3], 'an old count does not come back')
  tell(4)
  assert.deepEqual(counts(), [4])
  m.changeGoal(id, g.id, { text: 'Pearls', want: 60, own: true })
  tell(6)
  assert.deepEqual([store().notes[0].goals[0].text, store().notes[0].goals[0].want], ['Pearls', 60])
  m.removeGoal(id, store().notes[0].goals[0])
  tell(7)
  assert.equal(m.shownGoals(store().notes[0]).length, 0, 'a removed one stays away')
  m.addGoal(id, 'Something else', 4)
  assert.deepEqual(m.shownGoals(store().notes[0]).map((x) => [x.text, x.want]), [['Something else', 4]])
})

test('no, never and off', () => {
  reset()
  m.fromLog(read(...wikelo('m1')).list)
  m.answer([], now(), true)
  assert.deepEqual([store().notes, store().ask, store().declined], [[], false, [TITLE]])
  m.addMission(now()[0])
  assert.equal(store().notes.length, 1)
  m.useMissionNotes.setState({ on: false })
  m.fromLog(read(...wikelo('m1'), state('m1', 'g1', 'COMPLETED')).list)
  assert.equal(store().notes[0].goals[0].done, undefined)
  const kept = JSON.parse(saved.get('sc-nav-mission-notes')).state
  assert.deepEqual(Object.keys(kept).sort(), ['ask', 'declined', 'notes', 'on'])
})

test('notes from before groups are kept, and a group can go without its notes', () => {
  const s = () => m.useNotesStore.getState()
  assert.deepEqual([s().notes.map((n) => n.text), s().groups], [['Old note'], []])
  s().addGroup('Wikelo'); s().addGroup('Mining')
  const [a, b] = s().groups
  s().moveNote(s().notes[0], b.id)
  s().setNote('a', 'Lorville', 'New text')
  assert.deepEqual([s().notes[0].text, s().notes[0].group], ['New text', b.id])
  s().shiftGroup(b.id, -1); s().shiftGroup(b.id, -1)
  s().changeGroup(a.id, { closed: true })
  assert.deepEqual(s().groups.map((g) => [g.name, !!g.closed]), [['Mining', false], ['Wikelo', true]])
  s().removeGroup(b.id)
  assert.deepEqual([s().groups.length, s().notes.length], [1, 1])
})

test('missions from long before the app was started are found in the log', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cn-missions-')), file = path.join(dir, 'Game.log')
  const filler = `${at}<Something> nothing of interest, é\n`
  writeFileSync(file, [join, ...wikelo('m1')].join('\n') + '\n' + filler.repeat(9000) + goal('Late one', 'm1', 'g3') + '\n' + filler.repeat(3000))
  const watcher = new m.GameLogWatcher(), got = []
  try {
    watcher.start(file, (e) => { if (e.type === 'missions') got.push(structuredClone(e.list)) })
    assert.equal(got.length, 1)
    assert.deepEqual(got[0][0].goals.map((g) => g.id), ['g1', 'g2', 'g3'])
    appendFileSync(file, end('m1', 'Abandon') + '\n')
    for (let i = 0; i < 100 && got.length < 2; i++) await new Promise((r) => setTimeout(r, 50))
    assert.equal(got.at(-1)[0].end, 'dropped')
    // A new start of the game empties the file.
    writeFileSync(file, 'new\n')
    for (let i = 0; i < 100 && got.at(-1).length; i++) await new Promise((r) => setTimeout(r, 50))
    assert.deepEqual(got.at(-1), [])
  } finally {
    watcher.stop()
    rmSync(dir, { recursive: true, force: true })
  }
})
