import { getBody } from '@/data/stanton'
import { globalOf } from '@/nav/danger'
import { isObjective, label, progress, snapshot, type Expedition, type NewObjective, type Snapshot } from '@/nav/expedition'
import type { Journal } from '@/nav/journal'
import { sunAt } from '@/nav/sun'
import { isNumber, line, lines, readAll, readSpot } from '../../server/ops'
import { isId, type Km, type Spot } from '../../server/rules'

/**
 * An expedition that one player writes and others play: stages, clues, photos and endings. In the code it is an
 * "adventure", because `expedition.ts` already holds the journal's own goals.
 *
 * Everything in an `Adventure` can be handed out. It only holds what its creator wrote and places from /showlocation or
 * the map, never telemetry. A `Run` is how far this player is. It comes partly from telemetry and stays on this computer.
 */

export type Place = Spot & { name: string }
export type Light = 'day' | 'night'
export type Travel = 'foot' | 'ground' | 'ship'
export type Shown = 'marker' | 'area' | 'hidden'
export type Goal =
  /** Be somewhere. `area` is what the player sees when the destination is hidden in a wider circle. */
  | { type: 'reach'; place: Place | null; radiusKm: number; shown: Shown; area: { km: Km; radiusKm: number } | null; light: Light | null; travel: Travel | null }
  /** Work out where something is, and give its coordinates. */
  | { type: 'locate'; place: Place | null; radiusKm: number }
  | { type: 'answer'; question: string; answers: string[] }
  /** Something the discovery journal can count, from the moment the stage opens. */
  | { type: 'journal'; what: NewObjective | null }
  /** The player says that it is done. */
  | { type: 'confirm' }
/** Where to go on. `to` is a later stage or an ending. */
export type Way = { id: string; label: string; to: string }
export type Stage = {
  id: string
  name: string
  /** Opens together with the stage above it, and nothing waits for it. */
  optional: boolean
  text: string
  /** What to look out for, in the creator's words. */
  warning: string
  photos: string[]
  /** The player asks for these one at a time. */
  clues: string[]
  goal: Goal
  /** Time for the stage. Runs once the player starts the clock. */
  limitMin: number | null
  /** Shown once the stage is done. */
  after: string
  /** None goes on to the next stage. With two or more the player chooses. */
  ways: Way[]
}
export type Ending = { id: string; name: string; text: string; photos: string[] }
export type Photo = { id: string; data: string; caption: string }
export type Adventure = {
  id: string
  name: string
  by: string
  /** What anyone may read before starting. */
  summary: string
  intro: string
  introPhotos: string[]
  /** The player begins at any one of these. Without any, the first stage opens at once. */
  starts: Place[]
  stages: Stage[]
  endings: Ending[]
  /** How many optional stages have to be done before the ending. */
  needs: number
  photos: Photo[]
  savedAt: number
}

export const MOST = { name: 80, by: 60, summary: 400, text: 4000, clue: 500, answer: 80, stages: 60, endings: 10, starts: 5, clues: 10, answers: 12, ways: 6, photos: 40, each: 6, photo: 700_000, km: 5000 }
/** A start counts from this close. */
export const START_KM = 2
/** An estimate from telemetry that may be further out than this can't settle a small radius. */
const LEAST_DRIFT_KM = 0.5

const uid = () => crypto.randomUUID()
export const newGoal = (type: Goal['type']): Goal =>
  type === 'reach' ? { type, place: null, radiusKm: 1, shown: 'marker', area: null, light: null, travel: null }
    : type === 'locate' ? { type, place: null, radiusKm: 5 }
      : type === 'answer' ? { type, question: '', answers: [] }
        : type === 'journal' ? { type, what: null } : { type }
export const newStage = (name = ''): Stage => ({ id: uid(), name, optional: false, text: '', warning: '', photos: [], clues: [], goal: newGoal('reach'), limitMin: null, after: '', ways: [] })
export const newEnding = (name = 'The end'): Ending => ({ id: uid(), name, text: '', photos: [] })
export const newAdventure = (at: number): Adventure => ({
  id: uid(), name: 'New expedition', by: '', summary: '', intro: '', introPhotos: [], starts: [], stages: [newStage('First stage')], endings: [newEnding()], needs: 0, photos: [], savedAt: at,
})

// ---------------------------------------------------------------- the way through

const mainAfter = (a: Adventure, id: string) => a.stages.slice(a.stages.findIndex((s) => s.id === id) + 1).find((s) => !s.optional)
/** Whether a way may lead there. Only onwards, so that every expedition ends. */
export function leadsOn(a: Adventure, from: Stage, to: string) {
  if (a.endings.some((e) => e.id === to)) return true
  const i = a.stages.findIndex((s) => s.id === to)
  return i > a.stages.indexOf(from) && !a.stages[i].optional
}
/** Where a stage leads: the id of a stage or an ending. */
export function nextOf(a: Adventure, stage: Stage, way?: Way): string {
  if (way && leadsOn(a, stage, way.to)) return way.to
  return mainAfter(a, stage.id)?.id ?? a.endings[0].id
}
/** The optional stages that open together with a main one: those right below it, and for the first also those above. */
function sidesOf(a: Adventure, id: string): Stage[] {
  const i = a.stages.findIndex((s) => s.id === id)
  const until = a.stages.findIndex((s, k) => k > i && !s.optional)
  const first = !a.stages.slice(0, i).some((s) => !s.optional)
  return a.stages.slice(first ? 0 : i + 1, until < 0 ? undefined : until).filter((s) => s.optional)
}
/** Stages that some way leads to. */
export function reachable(a: Adventure): Set<string> {
  const out = new Set<string>(), first = a.stages.find((s) => !s.optional)
  const visit = (id: string) => {
    if (out.has(id)) return
    out.add(id)
    const stage = a.stages.find((s) => s.id === id)
    if (!stage) return
    for (const s of sidesOf(a, id)) out.add(s.id)
    for (const w of stage.ways.length ? stage.ways : [undefined]) visit(nextOf(a, stage, w))
  }
  if (first) visit(first.id)
  return out
}

/** What is still wrong or odd. A `stop` has to be put right before the expedition can be exported or started. */
export function problems(a: Adventure): { stage?: string; text: string; stop: boolean }[] {
  const out: { stage?: string; text: string; stop: boolean }[] = []
  const say = (text: string, stop: boolean, stage?: string) => void out.push({ text, stop, stage })
  if (!a.name.trim()) say('Give the expedition a name', true)
  if (!a.stages.some((s) => !s.optional)) say('Add at least one stage that is not optional', true)
  const seen = reachable(a), known = new Set(a.photos.map((p) => p.id))
  a.stages.forEach((s, i) => {
    const at = (text: string, stop: boolean) => say(`Stage ${i + 1}${s.name ? `, ${s.name}` : ''}: ${text}`, stop, s.id), g = s.goal
    if (!s.name.trim()) at('has no name', true)
    if ((g.type === 'reach' || g.type === 'locate') && !g.place) at('choose the place', true)
    if (g.type === 'locate' && g.place && (!g.place.body || isWhole(g.place))) at('coordinates need a place on the ground of a planet or moon', true)
    if (g.type === 'answer' && (!g.question.trim() || !g.answers.some((v) => fold(v)))) at('write the question and at least one answer', true)
    if (g.type === 'journal' && !g.what) at('choose what to do', true)
    if (g.type === 'reach' && g.shown === 'area' && g.place && !g.area) at('set the size of the search area', true)
    if (g.type === 'reach' && g.light && g.place && (!g.place.body || isWhole(g.place))) at('day and night need a place on the ground of a planet or moon', true)
    if (g.type === 'reach' && g.shown === 'area' && g.place && isWhole(g.place)) at('a search area needs a place on the ground or in space, not a whole world', true)
    if (!s.optional && s.ways.some((w) => !leadsOn(a, s, w.to))) at('a way leads back or to a stage that is gone', true)
    if (!s.optional && s.ways.length > 1 && s.ways.some((w) => !w.label.trim())) at('describe every way the player can choose', true)
    if (g.type === 'reach' && g.shown === 'hidden' && !s.text.trim() && !s.clues.length && !s.photos.length) at('the destination is hidden and nothing hints at it', false)
    if (!seen.has(s.id)) at('no way leads here', false)
    if (s.photos.some((p) => !known.has(p))) at('a photo is gone', false)
  })
  for (const e of a.endings) if (!seen.has(e.id)) say(`Ending “${e.name}”: no way leads here`, false)
  if (a.needs > a.stages.filter((s) => s.optional && seen.has(s.id)).length) say('More optional stages are required than there are', false)
  return out
}

// ---------------------------------------------------------------- a player's progress

export type Step = {
  stage: string
  openedAt: number
  doneAt?: number
  /** The player ticked it off, because the app could not tell. */
  byHand?: true
  clues: number
  /** Wrong answers. */
  misses: number
  /** When the clock of a timed stage was started, and how often. */
  clockAt?: number
  clocks?: number
  way?: string
  /** The journal's sums when the stage opened. */
  from?: Snapshot
}
export type Run = {
  id: string
  startedAt: number
  /** When the player got to a starting location. */
  begunAt?: number
  steps: Step[]
  /** The ending the player is heading for. It waits for the optional stages it needs. */
  ending?: string
  endedAt?: number
}

const stageOf = (a: Adventure, id: string) => a.stages.find((s) => s.id === id)
/** Whether progress still belongs to this version of the expedition. */
export const fits = (a: Adventure, r: Run) => r.steps.every((s) => stageOf(a, s.stage)) && (!r.ending || a.endings.some((e) => e.id === r.ending))

function open(a: Adventure, r: Run, id: string, at: number, from: Snapshot): Run {
  if (a.endings.some((e) => e.id === id)) return close(a, { ...r, ending: id }, at)
  const add = [stageOf(a, id)!, ...sidesOf(a, id)].filter((s) => !r.steps.some((t) => t.stage === s.id))
  return { ...r, steps: [...r.steps, ...add.map((s): Step => ({ stage: s.id, openedAt: at, clues: 0, misses: 0, ...(s.goal.type === 'journal' ? { from } : {}) }))] }
}
const sideSteps = (a: Adventure, r: Run) => r.steps.filter((s) => stageOf(a, s.stage)?.optional)
/** How many more optional stages the ending waits for. Never more than the player was offered. */
export function stillNeeded(a: Adventure, r: Run) {
  const side = sideSteps(a, r)
  return Math.max(0, Math.min(a.needs, side.length) - side.filter((s) => s.doneAt).length)
}
const close = (a: Adventure, r: Run, at: number): Run => (r.ending && !r.endedAt && !stillNeeded(a, r) ? { ...r, endedAt: at } : r)

export function start(a: Adventure, at: number, from: Snapshot): Run {
  const r: Run = { id: a.id, startedAt: at, steps: [] }
  return a.starts.length ? r : begin(a, r, at, from)
}
/** The player is at a starting location. */
export function begin(a: Adventure, r: Run, at: number, from: Snapshot): Run {
  return r.begunAt ? r : open(a, { ...r, begunAt: at }, a.stages.find((s) => !s.optional)!.id, at, from)
}
/** The stage whose ways the player has to choose from. */
export function choosing(a: Adventure, r: Run): Stage | null {
  if (r.ending) return null
  const last = r.steps.filter((s) => !stageOf(a, s.stage)?.optional).at(-1), stage = last?.doneAt && !last.way ? stageOf(a, last.stage) : undefined
  return stage && stage.ways.length > 1 ? stage : null
}
const edit = (r: Run, stage: string, step: Partial<Step>): Run => ({ ...r, steps: r.steps.map((s) => (s.stage === stage ? { ...s, ...step } : s)) })

export function complete(a: Adventure, r: Run, id: string, at: number, from: Snapshot, byHand = false): Run {
  const stage = stageOf(a, id), step = r.steps.find((s) => s.stage === id)
  if (!stage || !step || step.doneAt || r.endedAt) return r
  const done = edit(r, id, { doneAt: at, ...(byHand ? { byHand: true } : {}) })
  if (stage.optional) return close(a, done, at)
  return stage.ways.length > 1 ? done : open(a, done, nextOf(a, stage, stage.ways[0]), at, from)
}
export function choose(a: Adventure, r: Run, way: string, at: number, from: Snapshot): Run {
  const stage = choosing(a, r), to = stage?.ways.find((w) => w.id === way)
  return stage && to ? open(a, edit(r, stage.id, { way }), nextOf(a, stage, to), at, from) : r
}
export const nextClue = (a: Adventure, r: Run, id: string): Run => edit(r, id, { clues: Math.min((r.steps.find((s) => s.stage === id)?.clues ?? 0) + 1, stageOf(a, id)?.clues.length ?? 0) })
export const startClock = (r: Run, id: string, at: number): Run => edit(r, id, { clockAt: at, clocks: (r.steps.find((s) => s.stage === id)?.clocks ?? 0) + 1 })
export const miss = (r: Run, id: string): Run => edit(r, id, { misses: (r.steps.find((s) => s.stage === id)?.misses ?? 0) + 1 })

/** Milliseconds left, or null without a running clock. */
export const leftMs = (stage: Stage, step: Step, now: number) => (stage.limitMin && step.clockAt ? step.clockAt + stage.limitMin * 60_000 - now : null)
/** A timed stage only counts while its clock runs. */
export const inTime = (stage: Stage, step: Step, now: number) => !stage.limitMin || (leftMs(stage, step, now) ?? -1) >= 0

/** The stages that are open, the main one first. */
export const openSteps = (a: Adventure, r: Run) => (r.endedAt ? [] : r.steps.filter((s) => !s.doneAt).flatMap((step) => { const stage = stageOf(a, step.stage); return stage ? [{ stage, step }] : [] }).sort((x, y) => Number(x.stage.optional) - Number(y.stage.optional)))

// ---------------------------------------------------------------- checks, on this computer only

/** Where the player is, how sure that is, and how they travel. `travel` is only known with telemetry. */
export type Here = { system: string; global: Km; at: number; driftKm?: number; travel?: Travel }
export type Seen = 'no' | 'yes' | /** Close, but the position is too rough. */ 'unsure' | /** At the right place, at the wrong time of day. */ 'light' | /** At the right place, in the wrong way. */ 'travel'

/** A planet or moon as a whole is kept as its centre. */
export const isWhole = (p: Spot) => Boolean(p.body) && Math.hypot(...p.km) < 1
/** To a place, or to the ground of a whole world. */
const kmTo = (spot: Spot, here: Here) => {
  const there = spot.system === here.system ? globalOf(spot, here.at) : null
  return there ? Math.max(0, Math.hypot(...there.map((v, i) => v - here.global[i])) / 1000 - (isWhole(spot) ? getBody(spot.body!)?.radiusKm ?? 0 : 0)) : Infinity
}
export function within(place: Place, radiusKm: number, here: Here): Seen {
  const drift = here.driftKm ?? 0, km = kmTo(place, here)
  if (km > radiusKm) return 'no'
  return drift > Math.max(radiusKm, LEAST_DRIFT_KM) ? 'unsure' : 'yes'
}
/** Day or night at a place. Null where the map does not know how the world turns. */
export function lightAt(place: Place, at: number): Light | null {
  const body = place.body && !isWhole(place) ? getBody(place.body) : undefined, sun = body && sunAt(place.km, body, at)
  return sun ? (sun.up ? 'day' : 'night') : null
}
export function reached(goal: Goal & { type: 'reach' }, here: Here): Seen {
  if (!goal.place) return 'no'
  const near = within(goal.place, goal.radiusKm, here)
  if (near !== 'yes') return near
  const light = goal.light && lightAt(goal.place, here.at)
  if (light && light !== goal.light) return 'light'
  if (goal.travel && here.travel && here.travel !== goal.travel) return 'travel'
  return 'yes'
}
/** The map does not know how some worlds turn, so a position there can't be compared with a place on their ground. */
export function canCheck(place: Place) {
  const body = place.body ? getBody(place.body) : undefined
  return !place.body || isWhole(place) || !body || Boolean(body.rotationSpeedHours) || body.shape === 'asteroid'
}

/** Letters and digits only, without accents, so that spelling details don't matter. */
export const fold = (v: string) => v.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
export const isAnswer = (goal: Goal & { type: 'answer' }, v: string) => fold(v) !== '' && goal.answers.some((a) => fold(a) === fold(v))
export const isLocated = (goal: Goal & { type: 'locate' }, spot: Spot) =>
  Boolean(goal.place && spot.system === goal.place.system && spot.body === goal.place.body && Math.hypot(...spot.km.map((v, i) => v - goal.place!.km[i])) <= goal.radiusKm)

/** Counts like an objective that began when the stage opened. */
export function counted(step: Step, what: NewObjective, journal: Journal, now = snapshot(journal)) {
  return progress({ ...what, id: step.stage }, { startedAt: step.openedAt, from: step.from } as Expedition, journal, now)
}

/** Degrees as the map writes them, to a place on the ground. The other way round from `latLonOf`. */
export function kmAt(lat: number, lon: number, radiusKm: number): Km {
  const a = (lat * Math.PI) / 180, o = (lon * Math.PI) / 180
  return [-radiusKm * Math.cos(a) * Math.sin(o), radiusKm * Math.cos(a) * Math.cos(o), radiusKm * Math.sin(a)]
}
/** A circle that holds the place somewhere inside, but not in its middle. `dice` gives numbers from 0 to 1. */
export function hideIn(place: Place, radiusKm: number, dice: () => number = Math.random): { km: Km; radiusKm: number } {
  const far = radiusKm * (0.3 + 0.5 * dice()), turn = 2 * Math.PI * dice(), r = Math.hypot(...place.km)
  const [x, y, z] = place.km
  // Two directions along the ground. In space the systems are flat, so there the circle moves sideways.
  const flat = Math.hypot(x, y)
  const east: Km = place.body && flat > 1e-9 ? [-y / flat, x / flat, 0] : [1, 0, 0]
  const north: Km = place.body && flat > 1e-9 ? [(-z * x) / (flat * r), (-z * y) / (flat * r), flat / r] : [0, 1, 0]
  const moved = place.km.map((v, i) => v + far * (Math.cos(turn) * north[i] + Math.sin(turn) * east[i])) as Km
  const size = Math.hypot(...moved)
  return { km: place.body && size ? (moved.map((v) => (v * r) / size) as Km) : moved, radiusKm }
}

/** The goal in one line, without giving anything away. */
export function goalText(g: Goal): string {
  switch (g.type) {
    case 'reach': return g.shown === 'marker' ? `Reach ${g.place?.name || 'the marked place'}` : g.shown === 'area' ? 'Find the place inside the search area' : 'Find the hidden place'
    case 'locate': return 'Work out the coordinates'
    case 'answer': return g.question
    case 'journal': return g.what ? label(g.what) : ''
    case 'confirm': return 'Mark it done yourself'
  }
}

export type Score = { ms: number; stages: number; optional: number; clues: number; misses: number; byHand: number; clocks: number }
export function score(a: Adventure, r: Run): Score {
  const done = r.steps.filter((s) => s.doneAt), sum = (of: (s: Step) => number) => r.steps.reduce((n, s) => n + of(s), 0), side = sideSteps(a, r).filter((s) => s.doneAt).length
  return {
    ms: (r.endedAt ?? Date.now()) - (r.begunAt ?? r.startedAt), stages: done.length - side, optional: side,
    clues: sum((s) => s.clues), misses: sum((s) => s.misses), byHand: done.filter((s) => s.byHand).length, clocks: sum((s) => Math.max(0, (s.clocks ?? 0) - 1)),
  }
}

// ---------------------------------------------------------------- reading what others wrote

const JPEG = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const oneOf = <T extends string>(v: unknown, all: readonly T[]): v is T => all.includes(v as T)

function readPlace(v: unknown): Place | null {
  if (!v || typeof v !== 'object') return null
  const spot = readSpot(v as Place), name = line((v as Place).name, MOST.name)
  return spot && name !== null ? { ...spot, name } : null
}
/** A place, or null when none is chosen yet. Undefined when it is damaged. */
const maybePlace = (v: unknown) => (v === null ? null : readPlace(v) ?? undefined)
function readGoal(v: unknown): Goal | null {
  const g = v as Goal
  switch (g?.type) {
    case 'reach': {
      const place = maybePlace(g.place)
      if (place === undefined || !isNumber(g.radiusKm, 0.05, MOST.km) || !oneOf(g.shown, ['marker', 'area', 'hidden']) || !(g.light === null || oneOf(g.light, ['day', 'night'])) || !(g.travel === null || oneOf(g.travel, ['foot', 'ground', 'ship']))) return null
      let area: { km: Km; radiusKm: number } | null = null
      if (g.area !== null) {
        const spot = place && g.area && typeof g.area === 'object' ? readSpot({ ...place, km: g.area.km }) : null
        if (!spot || !isNumber(g.area.radiusKm, 0.05, 1e8)) return null
        area = { km: spot.km, radiusKm: g.area.radiusKm }
      }
      return { type: 'reach', place, radiusKm: g.radiusKm, shown: g.shown, area, light: g.light, travel: g.travel }
    }
    case 'locate': {
      const place = maybePlace(g.place)
      return place === undefined || !isNumber(g.radiusKm, 0.05, MOST.km) ? null : { type: 'locate', place, radiusKm: g.radiusKm }
    }
    case 'answer': {
      const question = line(g.question, MOST.text), answers = readWords(g.answers, MOST.answers, MOST.answer)
      return question === null || !answers ? null : { type: 'answer', question, answers }
    }
    case 'journal': {
      if (g.what === null) return { type: 'journal', what: null }
      if (!isObjective({ ...(g.what as object), id: 'x' }) || g.what.type === 'custom') return null
      const w = g.what
      if ('key' in w && !/^(stanton|pyro|nyx)\/[\w-]{1,64}$/.test(w.key)) return null
      const what = (w.type === 'ground' ? { type: w.type, key: w.key, name: line(w.name, MOST.name)!, amount: w.amount }
        : 'key' in w ? { type: w.type, key: w.key, name: line(w.name, MOST.name)! } : { type: w.type, amount: w.amount }) as NewObjective
      return { type: 'journal', what }
    }
    case 'confirm': return { type: 'confirm' }
    default: return null
  }
}
const readWords = (v: unknown, most: number, length: number) => (Array.isArray(v) && v.length <= most && v.every((s) => typeof s === 'string') ? v.map((s) => lines(s, length)!) : null)
const readIds = (v: unknown, known: Set<string>) => (Array.isArray(v) && v.length <= MOST.each ? [...new Set(v)].filter((id): id is string => known.has(id as string)) : null)
function readWay(v: Way): Way | null {
  const text = line(v.label, MOST.name)
  return isId(v.id) && isId(v.to) && text !== null ? { id: v.id, label: text, to: v.to } : null
}
function readStage(v: Stage, photos: Set<string>): Stage | null {
  const name = line(v.name, MOST.name), text = lines(v.text, MOST.text), warning = lines(v.warning, MOST.clue), after = lines(v.after, MOST.text)
  const clues = readWords(v.clues, MOST.clues, MOST.clue), pictures = readIds(v.photos, photos), goal = readGoal(v.goal), ways = readAll<Way>(v.ways, MOST.ways, readWay)
  if (!isId(v.id) || name === null || text === null || warning === null || after === null || !clues || !pictures || !goal || !ways) return null
  if (typeof v.optional !== 'boolean' || !(v.limitMin === null || isNumber(v.limitMin, 1, 1440))) return null
  return { id: v.id, name, optional: v.optional, text, warning, photos: pictures, clues, goal, limitMin: v.limitMin, after, ways }
}
function readEnding(v: Ending, photos: Set<string>): Ending | null {
  const name = line(v.name, MOST.name), text = lines(v.text, MOST.text), pictures = readIds(v.photos, photos)
  return isId(v.id) && name !== null && text !== null && pictures ? { id: v.id, name, text, photos: pictures } : null
}
function readPhoto(v: Photo): Photo | null {
  const caption = line(v.caption, MOST.name)
  return isId(v.id) && caption !== null && typeof v.data === 'string' && v.data.length <= MOST.photo && JPEG.test(v.data) ? { id: v.id, data: v.data, caption } : null
}
const allPhotos = (a: Pick<Adventure, 'introPhotos' | 'stages' | 'endings'>) => new Set([a.introPhotos, ...a.stages.map((s) => s.photos), ...a.endings.map((e) => e.photos)].flat())

/** An expedition with only the fields it should have, or null when something is wrong with it. */
export function readAdventure(v: unknown): Adventure | null {
  const a = v as Adventure
  if (!a || typeof a !== 'object' || !isId(a.id) || !isNumber(a.savedAt, 0, 1e14) || !isNumber(a.needs, 0, MOST.stages)) return null
  const name = line(a.name, MOST.name), by = line(a.by, MOST.by), summary = lines(a.summary, MOST.summary), intro = lines(a.intro, MOST.text)
  const photos = readAll<Photo>(a.photos, MOST.photos, readPhoto)
  if (name === null || by === null || summary === null || intro === null || !photos || !Array.isArray(a.starts) || a.starts.length > MOST.starts) return null
  const known = new Set(photos.map((p) => p.id)), introPhotos = readIds(a.introPhotos, known), starts = a.starts.map(readPlace)
  const stages = readAll<Stage>(a.stages, MOST.stages, (s) => readStage(s, known)), endings = readAll<Ending>(a.endings, MOST.endings, (e) => readEnding(e, known))
  if (!introPhotos || !stages || !endings?.length || !starts.every((s) => s !== null)) return null
  // Stages and endings are found by the same ids.
  if (stages.some((s) => endings.some((e) => e.id === s.id))) return null
  const used = allPhotos({ introPhotos, stages, endings })
  return { id: a.id, name, by, summary, intro, introPhotos, starts: starts as Place[], stages, endings, needs: Math.floor(a.needs), photos: photos.filter((p) => used.has(p.id)), savedAt: a.savedAt }
}

const count = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0
const maybe = (v: unknown) => v === undefined || count(v)
export function isRun(v: unknown): v is Run {
  const r = v as Run
  return Boolean(r) && isId(r.id) && count(r.startedAt) && maybe(r.begunAt) && maybe(r.endedAt) && (r.ending === undefined || isId(r.ending)) && Array.isArray(r.steps) &&
    r.steps.every((s) => s && isId(s.stage) && count(s.openedAt) && maybe(s.doneAt) && count(s.clues) && count(s.misses) && maybe(s.clockAt) && maybe(s.clocks))
}

// ---------------------------------------------------------------- files

/** Room for every photo and text at their largest, packed or not. */
export const MAX_FILE = 40_000_000
const FORMAT = 1

const through = async (bytes: Uint8Array, by: CompressionStream | DecompressionStream, most: number) => {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(by as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader(), parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    // A small file can unpack to something huge.
    if ((size += value.length) > most) { await reader.cancel(); throw Error('Too large') }
    parts.push(value)
  }
  return new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer())
}
function toText(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/**
 * The story is packed, so that nobody reads what is ahead by opening the file. It is not secret: anyone who sets out to
 * can unpack it, because the app has to be able to as well.
 */
export async function writeFile(a: Adventure): Promise<string> {
  const clean = readAdventure(a)
  if (!clean) throw Error('Expedition not valid')
  const pack = toText(await through(new TextEncoder().encode(JSON.stringify(clean)), new CompressionStream('gzip'), MAX_FILE))
  return JSON.stringify({ app: 'citizen-navigator', kind: 'expedition', format: FORMAT, name: clean.name, by: clean.by, summary: clean.summary, pack }, null, 1)
}
/** The expedition in a file, or what is wrong with the file. */
export async function readFile(text: string): Promise<Adventure | string> {
  if (text.length > MAX_FILE) return 'This file is too large to be an expedition.'
  let v: { kind?: unknown; format?: unknown; pack?: unknown } | null
  try { v = JSON.parse(text) } catch { return 'This file is not an expedition.' }
  if (v?.kind !== 'expedition') return 'This file is not an expedition.'
  if (typeof v.format === 'number' && v.format > FORMAT) return 'This expedition needs a newer version of the app.'
  try {
    const bytes = Uint8Array.from(atob(v.pack as string), (c) => c.charCodeAt(0))
    const a = readAdventure(JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip'), MAX_FILE))))
    return a && !problems(a).some((p) => p.stop) ? a : 'This expedition file is damaged.'
  } catch { return 'This expedition file is damaged.' }
}
