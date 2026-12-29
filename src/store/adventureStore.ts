import { create } from 'zustand'
import { useTelemetry } from '@/hooks/useTelemetry'
import { getBody, registerPersonalLookup, type MapPlace } from '@/data/stanton'
import {
  MOST, START_KM, begin, choose, complete, counted, fits, hideIn, inTime, isAnswer, isLocated, isRun, isWhole, kmAt, miss, newAdventure, newEnding, newStage, nextClue, openSteps, problems, readAdventure, readFile,
  reached, start, startClock, within, writeFile, type Adventure, type Ending, type Here, type Photo, type Place, type Run, type Seen, type Stage,
} from '@/nav/adventure'
import { globalOf } from '@/nav/danger'
import { downloadJson } from '@/nav/download'
import { snapshot } from '@/nav/expedition'
import { spotOf } from '@/nav/flight'
import { latLonOf } from '@/nav/frames'
import { isGroundVehicle } from '@/nav/mode'
import { currentSystem } from '@/nav/telemetry'
import { say } from '@/store/dangerStore'
import { itemsDb, type Row } from '@/store/itemsDb'
import { positionOf, useJournal } from '@/store/journalStore'
import type { SurfacePick } from '@/store/mapToolsStore'
import { fromTelemetry, type Pin } from '@/store/markerStore'
import { measuredBetween } from '@/store/measuredStore'
import { useNavStore } from '@/store/navStore'
import { spotAt } from '@/store/opsStore'
import { useSystemStore } from '@/store/systemStore'
import type { Spot } from '../../server/rules'

/** Expeditions the player wrote or got from others, and how far they are in each. Nothing here is sent anywhere. */

export type Kept = { a: Adventure; /** Written here, so its secrets may show. */ mine: boolean }
type State = {
  state: 'loading' | 'ready' | 'failed'
  list: Kept[]
  runs: Record<string, Run>
  openId: string | null
  /** The creator is open, and not the player's view. */
  editing: boolean
  /** The next right-click on the map can set this place. */
  picking: { title: string; put: (place: Place) => void } | null
  /** A file for an expedition that is here already in another version. */
  incoming: Adventure | null
  /** Why the app does not count an open stage yet, though the player is there. */
  notes: Record<string, Seen>
  unsaved: boolean
}

const OPEN = 'sc-nav-expedition-open'
const SAVE_MS = 600
/** The start of the id of a place on the map. Shares the marker prefix, so routes and the camera treat it like one. */
const MARK = 'pin:exp:'
/** A position this old still says that the player is at a starting location. */
const START_MS = 5 * 60_000
const FIX_MS = 10 * 60_000

const remembered = () => { try { return localStorage.getItem(OPEN) } catch { return null } }
export const useAdventures = create<State>(() => ({ state: 'loading', list: [], runs: {}, openId: null, editing: false, picking: null, incoming: null, notes: {}, unsaved: false }))
const get = useAdventures.getState, set = useAdventures.setState
const hint = (text: string) => useNavStore.getState().setHint(text)
const sumsNow = () => snapshot(useJournal.getState().journal)

export const openOne = (s: State = get()) => s.list.find((k) => k.a.id === s.openId) ?? null
export const useOpenOne = () => useAdventures(openOne)

// ---------------------------------------------------------------- saving

const db = itemsDb('sc-nav-expeditions')
const dirty = new Set<string>()
const gone = new Set<string>()
/** Photos that are saved. They never change, so each is written once. */
const saved = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined
let saving: Promise<unknown> = Promise.resolve()

const photoRow = (a: Adventure, p: Photo) => `p:${a.id}/${p.id}`
function rowsOf(id: string): Row[] {
  const own = id.slice(2)
  if (id.startsWith('r:')) return get().runs[own] ? [{ id, value: get().runs[own] }] : []
  const kept = get().list.find((k) => k.a.id === own)
  if (!kept) return []
  const fresh = kept.a.photos.filter((p) => !saved.has(photoRow(kept.a, p)))
  return [{ id, value: { mine: kept.mine, a: { ...kept.a, photos: kept.a.photos.map((p) => ({ ...p, data: '' })) } } }, ...fresh.map((p) => ({ id: photoRow(kept.a, p), value: p.data }))]
}
export function saveNow(): Promise<unknown> {
  clearTimeout(timer)
  timer = undefined
  if (get().state !== 'ready' || (!dirty.size && !gone.size)) return saving
  const ids = [...dirty], drop = [...gone], rows = ids.flatMap(rowsOf)
  dirty.clear()
  gone.clear()
  for (const id of ids.filter((v) => v.startsWith('a:'))) {
    const kept = get().list.find((k) => 'a:' + k.a.id === id), used = new Set(kept?.a.photos.map((p) => photoRow(kept.a, p)))
    for (const row of saved) if (row.startsWith(`p:${id.slice(2)}/`) && !used.has(row)) drop.push(row)
  }
  return (saving = saving.then(() => db.write(rows, drop)).then(() => {
    for (const r of rows) if (r.id.startsWith('p:')) saved.add(r.id)
    for (const id of drop) saved.delete(id)
    if (get().unsaved) set({ unsaved: false })
  }, (err) => {
    console.warn('Expeditions not saved', err)
    for (const id of ids) dirty.add(id)
    for (const id of drop) if (!rowsOf(id).length) gone.add(id)
    set({ unsaved: true })
    timer ??= setTimeout(() => void saveNow(), 10_000)
  }))
}
function touch(id: string) {
  dirty.add(id)
  gone.delete(id)
  timer ??= setTimeout(() => void saveNow(), SAVE_MS)
}
function forget(...ids: string[]) {
  for (const id of ids) { dirty.delete(id); gone.add(id) }
  timer ??= setTimeout(() => void saveNow(), SAVE_MS)
}

async function load() {
  try {
    const rows = await db.read(), list: Kept[] = [], runs: Record<string, Run> = {}
    const data = new Map(rows.filter((r) => r.id.startsWith('p:')).map((r) => [r.id, r.value]))
    for (const { id, value } of rows) {
      if (id.startsWith('r:') && isRun(value)) runs[value.id] = value
      if (!id.startsWith('a:')) continue
      const { a: raw, mine } = value as Kept
      const a = readAdventure({ ...raw, photos: raw.photos.map((p) => ({ ...p, data: data.get(photoRow(raw, p)) })) })
      if (a) list.push({ a, mine: mine === true })
      else console.warn('Expedition not read', id)
    }
    for (const id of data.keys()) saved.add(id)
    list.sort((x, y) => y.a.savedAt - x.a.savedAt)
    for (const id of Object.keys(runs)) if (!list.some((k) => k.a.id === id && fits(k.a, runs[id]))) delete runs[id]
    const openId = remembered()
    set({ state: 'ready', list, runs, openId: list.some((k) => k.a.id === openId) ? openId : null })
  } catch (err) {
    // Nothing is saved then, so that what can't be read is not written over.
    console.warn('Expeditions not read', err)
    set({ state: 'failed' })
  }
}

// ---------------------------------------------------------------- the list

export function openAdventure(id: string | null, editing = false) {
  set({ openId: id, editing: Boolean(id) && editing, picking: null, notes: {} })
  try { if (id) localStorage.setItem(OPEN, id); else localStorage.removeItem(OPEN) } catch { /* It only forgets which one was open. */ }
  tidyTargets()
}
function add(kept: Kept, editing: boolean) {
  set((s) => ({ list: [kept, ...s.list] }))
  touch('a:' + kept.a.id)
  openAdventure(kept.a.id, editing)
}
export const createAdventure = () => add({ a: newAdventure(Date.now()), mine: true }, true)
/** A version of someone else's expedition to change. It shows every secret, so the panel asks first. */
export function takeOver(id: string) {
  const from = get().list.find((k) => k.a.id === id)
  if (from) add({ a: { ...from.a, id: crypto.randomUUID(), name: `${from.a.name} (my version)`.slice(0, MOST.name), savedAt: Date.now() }, mine: true }, true)
}
export function deleteAdventure(id: string) {
  const kept = get().list.find((k) => k.a.id === id)
  if (!kept) return
  const { [id]: _run, ...runs } = get().runs
  forget('a:' + id, 'r:' + id, ...kept.a.photos.map((p) => photoRow(kept.a, p)))
  set((s) => ({ list: s.list.filter((k) => k !== kept), runs }))
  if (get().openId === id) openAdventure(null)
}

// ---------------------------------------------------------------- writing one

export function change(patch: Partial<Adventure>) {
  const kept = openOne()
  if (!kept?.mine) return
  const a = { ...kept.a, ...patch, savedAt: Date.now() }
  // Photos that nothing shows any more go away.
  if (!('photos' in patch)) {
    const used = new Set([a.introPhotos, ...a.stages.map((s) => s.photos), ...a.endings.map((e) => e.photos)].flat())
    a.photos = a.photos.filter((p) => used.has(p.id))
  }
  set((s) => ({ list: s.list.map((k) => (k === kept ? { ...k, a } : k)) }))
  touch('a:' + a.id)
  const run = get().runs[a.id]
  if (run && !fits(a, run)) { resetRun(a.id); hint('Your test of this expedition was reset, because a stage in it is gone') }
  tidyTargets()
}
export const changeStage = (id: string, patch: Partial<Stage>) => change({ stages: openOne()!.a.stages.map((s) => (s.id === id ? { ...s, ...patch } : s)) })
export function addStage(optional = false) {
  const a = openOne()!.a
  if (a.stages.length >= MOST.stages) return hint(`An expedition holds up to ${MOST.stages} stages`)
  const stage = { ...newStage(`Stage ${a.stages.length + 1}`), optional }
  change({ stages: [...a.stages, stage] })
  return stage.id
}
export function moveStage(id: string, by: -1 | 1) {
  const stages = [...openOne()!.a.stages], i = stages.findIndex((s) => s.id === id), k = i + by
  if (k < 0 || k >= stages.length) return
  ;[stages[i], stages[k]] = [stages[k], stages[i]]
  change({ stages })
}
export const removeStage = (id: string) => change({ stages: openOne()!.a.stages.filter((s) => s.id !== id).map((s) => ({ ...s, ways: s.ways.filter((w) => w.to !== id) })) })
export const addEnding = () => { const a = openOne()!.a; if (a.endings.length < MOST.endings) change({ endings: [...a.endings, newEnding(`Ending ${a.endings.length + 1}`)] }) }
export const changeEnding = (id: string, patch: Partial<Ending>) => change({ endings: openOne()!.a.endings.map((e) => (e.id === id ? { ...e, ...patch } : e)) })
export function removeEnding(id: string) {
  const a = openOne()!.a
  if (a.endings.length > 1) change({ endings: a.endings.filter((e) => e.id !== id), stages: a.stages.map((s) => ({ ...s, ways: s.ways.filter((w) => w.to !== id) })) })
}
/** Adds a photo and shows it where `put` says. */
export function addPhoto(data: string, put: (id: string) => Partial<Adventure>) {
  const a = openOne()!.a
  if (a.photos.length >= MOST.photos) return hint(`An expedition holds up to ${MOST.photos} photos`)
  const photo: Photo = { id: crypto.randomUUID(), data, caption: '' }
  change({ ...put(photo.id), photos: [...a.photos, photo] })
}
export const changePhoto = (id: string, caption: string) => change({ photos: openOne()!.a.photos.map((p) => (p.id === id ? { ...p, caption } : p)) })

/** Why a place on the map may not go into an expedition, or null. Expeditions go to other players, and telemetry may not. */
export function refused(place: MapPlace): string | null {
  if (place.id.startsWith('pin:crew:')) return 'This is where another player is'
  if (place.id.startsWith('pin:approach:') || fromTelemetry(place) || (place as Partial<Pin>).anchorId?.startsWith('pin:')) return 'This place may come from telemetry, which has to stay on your computer'
  return null
}
const spotName = (spot: Spot) => {
  const body = spot.body ? getBody(spot.body) : undefined
  if (!body) return 'A point in space'
  const { lat, lon } = latLonOf(spot.km)
  return `${body.name} ${lat.toFixed(2)}°, ${lon.toFixed(2)}°`
}
export function placeFrom(place: MapPlace, surface?: SurfacePick): Place | null {
  const no = surface ? null : refused(place)
  if (no) { hint(no); return null }
  // A star has no ground to get near to.
  if (!surface && place.kind === 'star') { hint('A star can’t be reached. Pick another place'); return null }
  const spot: Spot = !surface && (place.kind === 'planet' || place.kind === 'moon') ? { system: useSystemStore.getState().systemId, body: place.id, km: [0, 0, 0] } : spotAt(place, surface)
  return { ...spot, name: (surface ? spotName(spot) : place.name).slice(0, MOST.name) }
}
/** The last /showlocation, which may be handed out. */
export function placeFromFix(): Place | null {
  const fix = measuredBetween(Date.now() - FIX_MS)
  if (!fix) { hint('No /showlocation in the last ten minutes'); return null }
  const spot = spotOf([fix.x, fix.y, fix.z], fix.at)
  if (spot.frame === 'unturned') { hint('It is not known how this world turns, so pick the place on the map instead'); return null }
  const place: Spot = { system: fix.system, body: spot.frame === 'ground' ? spot.body : null, km: spot.km }
  return { ...place, name: spotName(place).slice(0, MOST.name) }
}
export const pick = (picking: State['picking']) => set({ picking })
/** Puts a stage's place, and moves its search area along. */
export function putPlace(id: string, place: Place | null) {
  const stage = openOne()?.a.stages.find((s) => s.id === id), g = stage?.goal
  if (g?.type === 'locate') changeStage(id, { goal: { ...g, place } })
  if (g?.type === 'reach') changeStage(id, { goal: place && isWhole(place) ? { ...g, place, shown: g.shown === 'area' ? 'marker' : g.shown, area: null, light: null } : { ...g, place, area: place && g.area ? hideIn(place, g.area.radiusKm) : null } })
}

// ---------------------------------------------------------------- files

export async function exportAdventure() {
  const a = openOne()?.a
  if (!a) return
  if (problems(a).some((p) => p.stop)) return hint('Put the points under “Check” right first')
  try {
    downloadJson(await writeFile(a), `${a.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-') || 'expedition'}.expedition.json`)
  } catch (err) { console.warn(err); hint('The expedition could not be exported') }
}
const same = (x: Adventure, y: Adventure) => JSON.stringify({ ...readAdventure(x), savedAt: 0 }) === JSON.stringify({ ...y, savedAt: 0 })
/** Takes in a file. Gives back what is wrong with it, or null. */
export async function importAdventure(text: string): Promise<string | null> {
  if (get().state !== 'ready') return 'Your expeditions can’t be read right now. Restart the app and try again.'
  const a = await readFile(text)
  if (typeof a === 'string') return a
  const here = get().list.find((k) => k.a.id === a.id)
  if (!here) add({ a, mine: false }, false)
  else if (same(here.a, a)) openAdventure(a.id)
  else set({ incoming: a })
  return null
}
export function settle(how: 'replace' | 'both' | 'cancel') {
  const a = get().incoming
  set({ incoming: null })
  if (!a || how === 'cancel') return
  if (how === 'both') return add({ a: { ...a, id: crypto.randomUUID(), name: `${a.name} (new)`.slice(0, MOST.name) }, mine: false }, false)
  set((s) => ({ list: s.list.map((k) => (k.a.id === a.id ? { ...k, a } : k)) }))
  touch('a:' + a.id)
  const run = get().runs[a.id]
  if (run && !fits(a, run)) resetRun(a.id)
  openAdventure(a.id)
}
export async function openExample() {
  try {
    const answer = await fetch('/data/expeditions/the-lost-surveyor.expedition.json')
    if (!answer.ok) throw Error(String(answer.status))
    return await importAdventure(await answer.text())
  } catch (err) { console.warn(err); return 'The example could not be opened.' }
}

// ---------------------------------------------------------------- playing one

function setRun(run: Run) {
  set((s) => ({ runs: { ...s.runs, [run.id]: run } }))
  touch('r:' + run.id)
  tidyTargets()
}
export function resetRun(id: string) {
  const { [id]: _old, ...runs } = get().runs
  set({ runs, notes: {} })
  forget('r:' + id)
  tidyTargets()
}
function play(step: (a: Adventure, r: Run, at: number) => Run) {
  const a = openOne()?.a, run = a && get().runs[a.id]
  if (!a || !run) return
  const next = step(a, run, Date.now())
  if (next !== run) setRun(next)
}
export function startRun() {
  const a = openOne()?.a
  if (!a || problems(a).some((p) => p.stop)) return
  setRun(start(a, Date.now(), sumsNow()))
  const { player } = useNavStore.getState()
  // Someone who is there already need not ask the game again.
  if (player && Date.now() - player.at < START_MS) look()
}
export const beginHere = () => play((a, r, at) => begin(a, r, at, sumsNow()))
export const doneByHand = (stage: string) => play((a, r, at) => complete(a, r, stage, at, sumsNow(), true))
export const chooseWay = (way: string) => play((a, r, at) => choose(a, r, way, at, sumsNow()))
export const askClue = (stage: string) => play((a, r) => nextClue(a, r, stage))
export const runClock = (stage: string) => play((_, r, at) => startClock(r, stage, at))
/** The player's answer. True when it is right. */
function answer(id: string, right: (stage: Stage) => boolean): boolean {
  let ok = false
  play((a, r, at) => {
    const open = openSteps(a, r).find((o) => o.stage.id === id)
    if (!open) return r
    if (!inTime(open.stage, open.step, at)) { hint(open.step.clockAt ? 'Time is up. Start the clock again' : 'Start the clock first'); return r }
    ok = right(open.stage)
    return ok ? complete(a, r, id, at, sumsNow()) : miss(r, id)
  })
  return ok
}
/** Ticks off a stage that only the player can judge. */
export const confirmDone = (id: string) => answer(id, (s) => s.goal.type === 'confirm')
export const giveAnswer = (id: string, text: string) => answer(id, (s) => s.goal.type === 'answer' && isAnswer(s.goal, text))
export const giveSpot = (id: string, spot: Spot) => answer(id, (s) => s.goal.type === 'locate' && isLocated(s.goal, spot))
export function giveDegrees(id: string, lat: number, lon: number) {
  return answer(id, (s) => {
    const place = s.goal.type === 'locate' ? s.goal.place : null
    return Boolean(place && s.goal.type === 'locate' && isLocated(s.goal, { system: place.system, body: place.body, km: kmAt(lat, lon, Math.hypot(...place.km)) }))
  })
}

// ---------------------------------------------------------------- what the app notices by itself

/** Where the player is now, or null when nothing says so for sure. */
function here(): Here | null {
  const { player, ready } = useNavStore.getState(), { frame, drift } = useTelemetry.getState(), system = useSystemStore.getState().systemId
  if (!ready || !player) return null
  const live = frame && Math.abs(Date.now() - frame.at) < 5000 ? frame : undefined
  const detected = live && currentSystem(live)
  const p = positionOf(player, drift)
  if (!p || (detected && detected !== system)) return null
  const travel = !live?.actor ? undefined : live.vehicle != null ? (isGroundVehicle(live) ? 'ground' : 'ship') : live.locomotion === 3 ? undefined : 'foot'
  return { system, global: p.global, at: p.at, ...(p.by === 'estimate' && p.drift != null ? { driftKm: p.drift / 1000 } : {}), ...(travel ? { travel } : {}) }
}
export const WHY: Partial<Record<Seen, string>> = {
  unsure: 'You seem to be there. Use /showlocation to make sure', light: 'This is the place, but at the wrong time of day', travel: 'This is the place, but you have to get here another way',
}
function tell(a: Adventure, before: Run, after: Run) {
  if (after.endedAt) return say(`Expedition complete: ${a.name}`, true, 10_000)
  const done = after.steps.find((s) => s.doneAt && !before.steps.find((b) => b.stage === s.stage)?.doneAt)
  const next = after.steps.find((s) => !before.steps.some((b) => b.stage === s.stage) && !a.stages.find((v) => v.id === s.stage)?.optional)
  const name = (id?: string) => a.stages.find((s) => s.id === id)?.name
  say([done ? `Done: ${name(done.stage)}` : `${a.name} begins`, next && `Next: ${name(next.stage)}`].filter(Boolean).join(' · '), true, 10_000)
}
/** Compares where the player is with every expedition that is under way. */
export function look() {
  const { list, runs, state } = get()
  if (state !== 'ready' || !Object.values(runs).some((r) => !r.endedAt)) return
  const at = here()
  if (!at) return
  const notes: Record<string, Seen> = {}
  for (const { a } of list) {
    const run = runs[a.id]
    if (!run || run.endedAt) continue
    let next = run
    if (!run.begunAt) {
      if (a.starts.some((p) => within(p, START_KM, at) === 'yes')) next = begin(a, run, Date.now(), sumsNow())
    } else {
      for (const { stage, step } of openSteps(a, run)) {
        // A position from before the stage opened says nothing about it.
        if (stage.goal.type !== 'reach' || at.at < step.openedAt || !inTime(stage, step, at.at)) continue
        const seen = reached(stage.goal, at)
        if (seen === 'yes') next = complete(a, next, stage.id, Date.now(), sumsNow())
        else if (seen !== 'no') notes[stage.id] = seen
      }
    }
    if (next !== run) { setRun(next); tell(a, run, next) }
  }
  const old = get().notes
  const fresh = Object.keys(notes).find((id) => notes[id] !== old[id])
  if (fresh) say(WHY[notes[fresh]]!, false, 8_000)
  if (fresh || Object.keys(old).length !== Object.keys(notes).length) set({ notes })
}
/** Counts what the journal noticed since the stages opened. */
export function count() {
  const { list, runs, state } = get(), { journal } = useJournal.getState()
  if (state !== 'ready') return
  for (const { a } of list) {
    const run = runs[a.id]
    if (!run || run.endedAt) continue
    const sums = snapshot(journal)
    let next = run
    for (const { stage, step } of openSteps(a, run)) {
      if (stage.goal.type !== 'journal' || !stage.goal.what || !inTime(stage, step, Date.now())) continue
      const { have, want } = counted(step, stage.goal.what, journal, sums)
      if (have >= want) next = complete(a, next, stage.id, Date.now(), sums)
    }
    if (next !== run) { setRun(next); tell(a, run, next) }
  }
}

export function startAdventures() {
  if (get().state === 'loading') void load()
  const offNav = useNavStore.subscribe((s, prev) => { if (s.player !== prev.player) look() })
  const offJournal = useJournal.subscribe((s, prev) => { if (s.rev !== prev.rev) count() })
  const leaving = () => void saveNow()
  window.addEventListener('pagehide', leaving)
  document.addEventListener('visibilitychange', leaving)
  return () => {
    offNav(); offJournal(); leaving()
    window.removeEventListener('pagehide', leaving)
    document.removeEventListener('visibilitychange', leaving)
  }
}

// ---------------------------------------------------------------- on the map

export type Mark = { key: string; place: Place; name: string; color: string; /** A circle around it. */ radiusKm?: number }
const COLOR = { open: '#ffd98a', done: '#6ee7a0', start: '#8aeaff', edit: '#c9a0ff' }

/** What may be seen on the map. A player only gets what the open stages show, and what they found. */
export function marksOf(s: Pick<State, 'list' | 'openId' | 'editing' | 'runs'>): Mark[] {
  const kept = s.list.find((k) => k.a.id === s.openId)
  if (!kept) return []
  const { a } = kept
  const starts = () => a.starts.map((place, i): Mark => ({ key: `start-${i}`, place, name: `Start: ${place.name}`, color: COLOR.start, radiusKm: START_KM }))
  if (s.editing && kept.mine) return [...starts(), ...a.stages.flatMap((v, i): Mark[] => {
    const g = v.goal
    if ((g.type !== 'reach' && g.type !== 'locate') || !g.place) return []
    const name = `${i + 1}. ${v.name}`
    return [{ key: v.id, place: g.place, name, color: COLOR.edit, radiusKm: g.radiusKm }, ...(g.type === 'reach' && g.area && g.shown === 'area' ? [{ key: `area-${v.id}`, place: { ...g.place, km: g.area.km }, name: `Search area of ${name}`, color: COLOR.open, radiusKm: g.area.radiusKm }] : [])]
  })]
  const run = s.runs[a.id]
  if (!run?.begunAt) return starts()
  return run.steps.flatMap((step): Mark[] => {
    const stage = a.stages.find((v) => v.id === step.stage), g = stage?.goal
    if (!stage || (g?.type !== 'reach' && g?.type !== 'locate') || !g.place) return []
    if (step.doneAt) return [{ key: stage.id, place: g.place, name: g.place.name || stage.name, color: COLOR.done }]
    if (run.endedAt || g.type === 'locate' || g.shown === 'hidden') return []
    return g.shown === 'marker' ? [{ key: stage.id, place: g.place, name: g.place.name || stage.name, color: COLOR.open }]
      : g.area ? [{ key: `area-${stage.id}`, place: { system: g.place.system, body: g.place.body, km: g.area.km, name: '' }, name: `Search area: ${stage.name}`, color: COLOR.open, radiusKm: g.area.radiusKm }] : []
  })
}
export function mapPlaceOf(m: Mark): MapPlace | null {
  const position = globalOf(m.place, Date.now())
  if (!position) return null
  const body = m.place.body && !isWhole(m.place) ? getBody(m.place.body) : undefined
  return { id: MARK + m.key, name: m.name, kind: 'poi', visualRadius: 0.00001, color: m.color, qtMarker: false, position, ...(body ? { containerId: body.id, containerName: body.name, localKm: m.place.km } : {}) }
}
registerPersonalLookup(MARK, (id) => {
  const system = useSystemStore.getState().systemId
  const mark = marksOf(get()).find((m) => MARK + m.key === id && m.place.system === system)
  return (mark && mapPlaceOf(mark)) ?? undefined
})
/** The world of the mark the camera went to last. */
let shownOn: string | null = null
/** A route must not lead to something that is gone or hidden again. */
function tidyTargets() {
  const nav = useNavStore.getState(), known = new Set(marksOf(get()).map((m) => MARK + m.key))
  const lost = (id?: string | null) => Boolean(id?.startsWith(MARK) && !known.has(id))
  if (lost(nav.destination?.id)) nav.setDestination(null)
  for (const w of nav.waypoints) if (lost(w.id)) nav.removeWaypoint(w.id)
  if (lost(nav.selectedBodyId)) nav.setSelectedBodyId(null)
  if (lost(nav.focusRequest?.id)) {
    // The camera stays at the world it is looking at.
    if (shownOn && getBody(shownOn)) nav.requestFocus(shownOn, { mode: 'surface' })
    else nav.clearFocus()
  }
}
/** Opens the star system of a mark first, if the map shows another. */
function onMap(m: Mark) {
  if (m.place.system === useSystemStore.getState().systemId) return true
  hint('Open that star system first')
  return false
}
export function showMark(m: Mark) {
  if (!onMap(m)) return
  const nav = useNavStore.getState()
  if (isWhole(m.place)) return nav.requestFocus(m.place.body!)
  shownOn = m.place.body
  nav.setSelectedBodyId(MARK + m.key)
  nav.requestFocus(MARK + m.key, { mode: 'site' })
}
export function routeToMark(m: Mark) {
  const place = onMap(m) && getBody(isWhole(m.place) ? m.place.body! : MARK + m.key)
  if (place) useNavStore.getState().setDestinationFromPlace(place)
}
