import { create } from 'zustand'
import { useTelemetry } from '@/hooks/useTelemetry'
import type { SavedFlight } from '@/nav/flight'
import { advanceExpedition, isExpedition, snapshot, type Expedition, type NewObjective } from '@/nav/expedition'
import { Recorder, isMarks, isPlaceEntry, isTotals, isWorldEntry, journalFile, newJournal, parseJournal, type Journal } from '@/nav/journal'
import { currentSystem } from '@/nav/telemetry'
import { keepAuto, dropAuto } from '@/store/flightDb'
import { currentFlight, onFlightEnd, useFlightLog } from '@/store/flightLog'
import { readJournal, writeJournal, type JournalRow } from '@/store/journalDb'
import { useNavStore, type PlayerFix } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'

type Choices = {
  /** Record the journal. */
  on: boolean
  /** Keep whole flights for replay too. They hold far more than the journal needs, so this starts off. */
  flights: boolean
  /** Show the fog of exploration. On until the player switches it off. */
  fog: boolean
  /** With the fog, also show places on the map that the player has not discovered. */
  known: boolean
  /** Being at a place discovers it. Otherwise the player puts places on the map by hand. */
  auto: boolean
  /** Say at the start of the app that the fog is on. */
  notice: boolean
}
type State = Choices & {
  state: 'loading' | 'ready' | 'failed'
  journal: Journal
  expeditions: Expedition[]
  /** Goes up when the journal changed. The journal itself is changed in place. */
  rev: number
  /** The last save did not work. */
  unsaved: boolean
}

const KEY = 'sc-nav-journal-choices'
const LOOK_MS = 2000
const SAVE_MS = 10_000
const FLIGHT_MS = 5 * 60_000

function load(): Choices {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Choices>
    return { on: v.on !== false, flights: v.flights === true, fog: v.fog !== false, known: v.known === true, auto: v.auto !== false, notice: v.notice !== false }
  } catch { return { on: true, flights: false, fog: true, known: false, auto: true, notice: true } }
}
export const useJournal = create<State>(() => ({ ...load(), state: 'loading', journal: newJournal(Date.now()), expeditions: [], rev: 0, unsaved: false }))
const get = useJournal.getState
const set = useJournal.setState
const hint = (text: string) => useNavStore.getState().setHint(text)

function record(journal: Journal) {
  const r = new Recorder(journal)
  r.auto = get().auto
  return r
}
let recorder = record(get().journal)
/** Rows to write at the next save, and rows to take away. */
const dirty = new Set<string>()
const gone = new Set<string>()

export function choose(patch: Partial<Choices>) {
  if (patch.on === false && get().on) recorder.pause()
  set(patch)
  const { on, flights, fog, known, auto, notice } = get()
  recorder.auto = auto
  try { localStorage.setItem(KEY, JSON.stringify({ on, flights, fog, known, auto, notice })) } catch { hint('Could not save: storage is full') }
}

function rowOf(id: string): JournalRow | null {
  const { journal, expeditions } = get()
  const value = id === 'totals' ? journal.totals : id === 'marks' ? journal.marks : id.startsWith('w:') ? journal.worlds[id.slice(2)] : id.startsWith('p:') ? journal.places[id.slice(2)] : expeditions.find((e) => 'e:' + e.id === id)
  return value ? { id, value } : null
}

/** One save at a time, so that an older one can't end after a newer one. */
let saving: Promise<void> = Promise.resolve()
function saveNow(): Promise<void> {
  if (get().state !== 'ready') return saving
  take()
  if (!dirty.size && !gone.size) return saving
  const ids = [...dirty], drop = [...gone]
  dirty.clear()
  gone.clear()
  const rows = structuredClone(ids.flatMap((id) => rowOf(id) ?? []))
  return (saving = saving.then(() => writeJournal(rows, drop)).then(() => { if (get().unsaved) set({ unsaved: false }) }, (err) => {
    console.warn('Journal not saved', err)
    for (const id of ids) dirty.add(id)
    for (const id of drop) if (!rowOf(id)) gone.add(id)
    set({ unsaved: true })
  }))
}

/** Takes over what the recorder noticed. */
function take() {
  if (!recorder.changed.size) return
  for (const id of recorder.changed) dirty.add(id)
  recorder.changed.clear()
  set((s) => ({ rev: s.rev + 1 }))
  check()
}

function check() {
  const { expeditions, journal } = get()
  if (!expeditions.some((e) => e.startedAt && !e.endedAt)) return
  const now = snapshot(journal), at = Date.now()
  const next = expeditions.map((e) => advanceExpedition(e, journal, at, now))
  next.forEach((e, i) => {
    const old = expeditions[i]
    if (e === old) return
    dirty.add('e:' + e.id)
    hint(e.endedAt ? `Expedition complete: ${e.name}` : `${e.name}: ${e.objectives.filter((o) => o.doneAt).length} of ${e.objectives.length} done`)
  })
  if (next.some((e, i) => e !== expeditions[i])) set({ expeditions: next })
}

// ---------------------------------------------------------------- expeditions

function change(id: string, step: (e: Expedition) => Expedition) {
  set((s) => ({ expeditions: s.expeditions.map((e) => (e.id === id ? step(e) : e)) }))
  dirty.add('e:' + id)
  check()
  void saveNow()
}
export function addExpedition(name: string, objectives: NewObjective[] = []) {
  const e: Expedition = { id: crypto.randomUUID(), name: name.trim().slice(0, 80) || 'Expedition', createdAt: Date.now(), objectives: objectives.map((o) => ({ ...o, id: crypto.randomUUID() })) }
  set((s) => ({ expeditions: [e, ...s.expeditions] }))
  dirty.add('e:' + e.id)
  void saveNow()
  return e.id
}
export const addObjective = (id: string, o: NewObjective) => change(id, (e) => (e.objectives.length >= 200 ? e : { ...e, objectives: [...e.objectives, { ...o, id: crypto.randomUUID() }] }))
export const dropObjective = (id: string, objective: string) => change(id, (e) => ({ ...e, objectives: e.objectives.filter((o) => o.id !== objective) }))
export const startExpedition = (id: string) => { take(); change(id, (e) => ({ ...e, startedAt: Date.now(), from: snapshot(get().journal) })) }
export const endExpedition = (id: string) => { take(); change(id, (e) => ({ ...e, endedAt: Date.now(), to: snapshot(get().journal), dropped: true })) }
/** Ticks an objective of the player's own words, or takes the tick away. */
export const tick = (id: string, objective: string) => change(id, (e) => ({ ...e, objectives: e.objectives.map((o) => (o.id === objective && o.type === 'custom' ? { ...o, doneAt: o.doneAt ? undefined : Date.now() } : o)) }))
export function dropExpedition(id: string) {
  set((s) => ({ expeditions: s.expeditions.filter((e) => e.id !== id) }))
  dirty.delete('e:' + id)
  gone.add('e:' + id)
  void saveNow()
}

// ---------------------------------------------------------------- the player's own data

/** Takes one place out of the journal. */
export function forgetPlace(key: string) {
  take()
  const { journal } = get()
  delete journal.places[key]
  if (Object.hasOwn(journal.marks, key)) {
    const { [key]: _, ...rest } = journal.marks
    journal.marks = rest
    dirty.add('marks')
  }
  dirty.delete('p:' + key)
  gone.add('p:' + key)
  set((s) => ({ rev: s.rev + 1 }))
  void saveNow()
}

/** Puts a place on the map by hand, or takes it off until the player is there again. What the journal recorded stays. */
export function markDiscovered(place: { id: string; name: string }, on: boolean, system: string = useSystemStore.getState().systemId) {
  if (get().state !== 'ready') return
  take()
  const { journal } = get()
  journal.marks = { ...journal.marks, [`${system}/${place.id}`]: on }
  dirty.add('marks')
  set((s) => ({ rev: s.rev + 1 }))
  hint(on ? `${place.name} is on your map` : `${place.name} is hidden until you discover it`)
  void saveNow()
}

/** How long ago a place still counts as where the player is. */
const HERE_MS = 5 * 60_000
/** Puts the places on the map that the player is at, or was at a moment ago. */
export function markHere() {
  take()
  const { journal } = get()
  const here = Object.values(journal.places).filter((p) => p.id && journal.marks[p.key] === false && Date.now() - p.lastAt < HERE_MS)
  for (const p of here) markDiscovered({ id: p.id!, name: p.name }, true, p.system)
  hint(here.length ? `Added to your map: ${here.map((p) => p.name).join(', ')}` : 'No hidden place found where you are. Use /showlocation there, or look it up in Search')
}

async function replace(journal: Journal, expeditions: Expedition[]) {
  recorder.pause()
  const rows: JournalRow[] = [
    { id: 'totals', value: journal.totals }, { id: 'marks', value: journal.marks }, ...Object.values(journal.worlds).map((value) => ({ id: 'w:' + value.key, value })),
    ...Object.values(journal.places).map((value) => ({ id: 'p:' + value.key, value })), ...expeditions.map((value) => ({ id: 'e:' + value.id, value })),
  ]
  await (saving = saving.catch(() => {}).then(async () => { await writeJournal(rows, [], true) }))
  recorder = record(journal)
  dirty.clear()
  gone.clear()
  set((s) => ({ journal, expeditions, state: 'ready', unsaved: false, rev: s.rev + 1 }))
}
/** Deletes the journal and its expeditions. Flights are apart, see `deleteAutoFlights`. */
export const deleteJournal = () => replace(newJournal(Date.now()), [])
export async function deleteAutoFlights() {
  await dropAuto()
  useFlightLog.setState((s) => ({ saved: s.saved + 1 }))
}
export const exportJournal = () => { take(); return journalFile(get().journal, get().expeditions) }
/** Puts a saved journal in the place of this one. Throws with a reason the player can read. */
export async function importJournal(source: string) {
  const { journal, expeditions } = parseJournal(source)
  if (!expeditions.every(isExpedition)) throw Error('This journal file is damaged')
  await replace(journal, expeditions)
}

// ---------------------------------------------------------------- recording

async function open() {
  try {
    const rows = await readJournal()
    const journal = newJournal(Date.now()), expeditions: Expedition[] = []
    for (const { id, value } of rows) {
      if (id === 'totals' && isTotals(value)) journal.totals = value
      else if (id === 'marks' && isMarks(value)) journal.marks = value
      else if (id.startsWith('w:') && isWorldEntry(value)) journal.worlds[value.key] = value
      else if (id.startsWith('p:') && isPlaceEntry(value)) journal.places[value.key] = value
      else if (id.startsWith('e:') && isExpedition(value)) expeditions.push(value)
      else console.warn('Journal entry not read', id)
    }
    expeditions.sort((a, b) => b.createdAt - a.createdAt)
    recorder = record(journal)
    if (!rows.length) dirty.add('totals')
    set((s) => ({ journal, expeditions, state: 'ready', rev: s.rev + 1 }))
  } catch (err) {
    // Nothing is recorded then, so that a journal that can't be read is not written over.
    console.warn('Journal not read', err)
    set({ state: 'failed' })
  }
}

/** Only positions that say where the player really was. A start picked on the map is a plan, and a place name is no position. */
function positionOf(p: PlayerFix, drift?: number) {
  const global: [number, number, number] = [p.x, p.y, p.z]
  if (p.source === 'clipboard' && p.label !== 'LAST KNOWN') return { global, at: p.at, by: 'fix' as const }
  if (p.source === 'telemetry' && (p.label === 'TRACKING' || p.label === 'ESTIMATED')) return { global, at: p.at, by: 'estimate' as const, drift }
  return null
}

async function keepWhole(flight: SavedFlight) {
  try {
    await keepAuto(structuredClone(flight))
    useFlightLog.setState((s) => ({ saved: s.saved + 1 }))
  } catch (err) { console.warn('Flight not kept', err) }
}

/** Records until the returned function is called. */
export function startJournal() {
  if (get().state === 'loading') void open()
  const ready = () => get().on && get().state === 'ready' && useNavStore.getState().ready
  const offTelemetry = useTelemetry.subscribe((s, prev) => {
    if (s.frame === prev.frame || !ready()) return
    if (!s.frame) return
    const system = useSystemStore.getState().systemId, detected = currentSystem(s.frame)
    // Names can only be looked up on the map of the system the player is in.
    if (detected ? detected === system : !s.frame.locations.length) recorder.frame(system, s.frame)
    else recorder.pause()
  })
  const offNav = useNavStore.subscribe((s, prev) => {
    if (!s.player || s.player === prev.player || !ready()) return
    // The label of an old fix changes, but it is not measured again.
    if (s.player.source === 'clipboard' && prev.player?.source === 'clipboard' && prev.player.at === s.player.at) return
    const { frame, drift } = useTelemetry.getState()
    const system = useSystemStore.getState().systemId
    const detected = frame && currentSystem(frame)
    if (detected && detected !== system) return
    const p = positionOf(s.player, drift)
    const radar = frame?.flight && Math.abs(frame.at - s.player.at) < 3000 ? frame.flight.radar : undefined
    if (p) recorder.position(system, p, radar != null && radar >= 0 ? radar : undefined)
  })
  const offSystem = useSystemStore.subscribe((s, prev) => { if (s.systemId !== prev.systemId) { recorder.pause(); take() } })
  const looks = setInterval(take, LOOK_MS)
  const saves = setInterval(() => void saveNow(), SAVE_MS)
  const flights = setInterval(() => {
    const flight = currentFlight()
    if (get().flights && flight && Date.now() - flight.endedAt < FLIGHT_MS && flight.samples.length > 1) void keepWhole(flight)
  }, FLIGHT_MS)
  const ended = (f: SavedFlight) => { if (get().flights) void keepWhole(f) }
  onFlightEnd.add(ended)
  const leaving = () => void saveNow()
  window.addEventListener('pagehide', leaving)
  document.addEventListener('visibilitychange', leaving)
  return () => {
    offTelemetry(); offNav(); offSystem()
    clearInterval(looks); clearInterval(saves); clearInterval(flights)
    onFlightEnd.delete(ended)
    window.removeEventListener('pagehide', leaving)
    document.removeEventListener('visibilitychange', leaving)
    void saveNow()
  }
}
