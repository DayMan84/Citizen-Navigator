import type { Contract } from '../../electron/services/telemetry'
import type { LogMission } from '../../electron/services/missionLog'

/**
 * Notes with a list of things to get, for missions that take longer than one evening. They come from what the game says
 * about a mission or from the player, and go on after the mission is dropped. This file has no state of its own.
 */
export type Goal = {
  id: string
  text: string
  /** 1 for something that is either done or not. */
  want: number
  have: number
  done?: boolean
  /** How the game's objective is recognised, whatever its counts are. Left out for the player's own. */
  key?: string
  /** The last count the game gave, so an old one does not undo what the player set. */
  game?: number
  /** The player changed the text or amount, so the game's no longer replace them. */
  own?: boolean
  /** The player removed it. Kept, or the game would bring it back. */
  removed?: boolean
  /** The game took it off its list without calling it done. */
  gone?: boolean
}
export type MissionNote = {
  id: string; title: string
  /** The game's title, so the player can change theirs. */
  name?: string
  giver?: string; text: string; goals: Goal[]
  /** The game's id for the contract, known only from telemetry. */
  contract?: string
  /** The game's id for this time it was accepted, known only from the log. */
  mission?: string
  /** How many objectives the game counts. It names only some of them. */
  total?: number
  group?: string; closed?: boolean
  createdAt: number; updatedAt: number
  /** The game or the player called the mission complete. */
  doneAt?: number
}
/** An objective as the game last gave it. */
export type Seen = { key: string; text: string; want: number; have: number; done?: boolean; gone?: boolean }
/** A mission the player has in the game now. */
export type Current = { mission?: string; title: string; giver?: string; contract?: string; total?: number; goals: Seen[] }

const MOST_GOALS = 60
const COUNT = /(?<![\w.,/])(\d[\d.,]*)\s*\/\s*(\d[\d.,]*)(?![\w/])/
/** A dot or comma before exactly three digits splits thousands. */
const amount = (s: string) => Number(s.replace(/[.,]$/, '').replace(/[.,](?=\d{3}(?!\d))/g, '').replace(',', '.'))

/** "Deliver 3/8 SCU of Beryl" becomes "Deliver 8 SCU of Beryl", 3 of 8. */
export function readGoal(raw: string): Seen {
  const text = raw.replace(/\s+/g, ' ').trim().replace(/\s*:$/, '')
  const m = COUNT.exec(text)
  const have = m ? amount(m[1]) : 0, want = m ? amount(m[2]) : 0
  const counted = want > 0 && Number.isFinite(have) && Number.isFinite(want)
  // Clocks, distances and running counts change all the time, and the objective stays the same.
  const key = (counted ? text.replace(COUNT, '#') : text).toLowerCase()
    .replace(/\b\d+(:\d\d)+\b/g, '#').replace(/\b\d+([.,]\d+)?\s?(km|m|s|%)(?!\w)/g, '#').replace(/:\s*\d+$/, ': #')
  if (!counted) return { key, text, want: 1, have: 0 }
  const before = text.slice(0, m!.index).trim(), after = text.slice(m!.index + m![0].length).trim()
  return { key, text: before && after ? text.replace(COUNT, m![2]) : (before || after).replace(/\s*:$/, ''), want, have: Math.min(have, want) }
}

/** The log sometimes leaves a gap such as ~mission(TargetName) where telemetry has the name. */
const GAP = /~mission\([^)]*\)/g
const plain = (s: string) => s.replace(/\s+/g, ' ').replace(/[\s:]+$/, '').trim().toLowerCase()
export const sameTitle = (a: string, b: string) => {
  if (plain(a) === plain(b)) return true
  const fits = (gappy: string, full: string) => new RegExp(GAP).test(gappy) && new RegExp(`^${gappy.split(new RegExp(GAP)).map((p) => plain(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+?')}$`).test(plain(full))
  return fits(a, b) || fits(b, a)
}
export const shownTitle = (s: string) => s.replace(GAP, '…')

/** Objectives telemetry has named one after the other, as it only gives the top one. */
export type Trail = { title: string; id: string; seen: Seen[]; done: number }
export function follow(trail: Trail | undefined, c: Contract): Trail {
  const same = trail && trail.id === c.id && plain(trail.title) === plain(c.title)
  let seen = same ? trail.seen : []
  if (c.objective) {
    const now = readGoal(c.objective), last = seen.at(-1)
    // The next one is on top because the last one is finished, but only if the game also counts one more.
    if (last && last.key !== now.key && c.done > trail!.done) seen = [...seen.slice(0, -1), { ...last, done: true }]
    seen = [...seen.filter((g) => g.key !== now.key), now].slice(-MOST_GOALS)
  }
  return { title: c.title, id: c.id, seen, done: c.done }
}

/** The missions the player has now, from the log and from telemetry, which knows only the tracked one. */
export function currentMissions(log: LogMission[], tracked?: Contract, trail?: Trail): Current[] {
  const list: Current[] = log.filter((m) => !m.end && m.title).map((m) => {
    const times = new Map<string, number>()
    return {
      mission: m.id, title: m.title,
      goals: m.goals.map((g) => {
        const seen = readGoal(g.text), nth = (times.get(seen.key) ?? 0) + 1
        times.set(seen.key, nth)
        return { ...seen, key: nth > 1 ? `${seen.key} (${nth})` : seen.key, ...(g.state === 'done' && { done: true }), ...(g.state === 'gone' && { gone: true }) }
      }),
    }
  })
  if (!tracked?.title) return list
  let mission = list.find((m) => sameTitle(m.title, tracked.title))
  if (!mission) {
    // Telemetry can still name a mission for a moment after the log has closed it.
    if (log.some((m) => m.end && sameTitle(m.title, tracked.title))) return list
    list.push(mission = { title: tracked.title, goals: [] })
  }
  Object.assign(mission, { title: tracked.title }, tracked.giver && { giver: tracked.giver }, tracked.id && { contract: tracked.id }, tracked.total && { total: tracked.total })
  for (const g of trail?.seen ?? []) {
    const known = mission.goals.find((k) => k.key === g.key)
    if (known) Object.assign(known, { have: Math.max(known.have, g.have), want: g.want }, g.done && { done: true })
    else mission.goals.push(g)
  }
  return list
}

export const isDone = (g: Goal) => Boolean(g.done) || g.have >= g.want
export const shownGoals = (n: MissionNote) => n.goals.filter((g) => !g.removed)

/** The open note for a mission. A completed one is not used again. */
export function noteFor(notes: MissionNote[], c: Pick<Current, 'title' | 'contract' | 'mission'>) {
  const open = notes.filter((n) => !n.doneAt)
  return (c.mission && open.find((n) => n.mission === c.mission)) || (c.contract && open.find((n) => n.contract === c.contract)) ||
    open.find((n) => sameTitle(n.name ?? n.title, c.title) && !(n.contract && c.contract && n.contract !== c.contract)) || undefined
}

/** Adds what the game says to a note. It never lowers a count: a mission starts at 0 again when it is picked up again. */
export function takeIn(note: MissionNote, c: Current, now: number): MissionNote {
  const goals = [...note.goals]
  let changed = false
  for (const seen of c.goals) {
    const i = goals.findIndex((g) => g.key === seen.key)
    if (i < 0) {
      if (seen.gone || goals.length >= MOST_GOALS) continue
      goals.push({ id: crypto.randomUUID(), key: seen.key, text: seen.text, want: seen.want, have: seen.have, game: seen.have, ...(seen.done && { done: true }) })
      changed = true
      continue
    }
    const old = goals[i], next = { ...old }
    if (!old.own) Object.assign(next, { text: seen.text, want: seen.want })
    if (seen.have !== old.game) Object.assign(next, { game: seen.have, have: Math.max(old.have, Math.min(seen.have, next.want)) })
    if (seen.done && !old.done) next.done = true
    if (Boolean(seen.gone) !== Boolean(old.gone)) next.gone = seen.gone
    if ((Object.keys(next) as (keyof Goal)[]).some((k) => next[k] !== old[k])) { goals[i] = next; changed = true }
  }
  const facts = { name: c.title, giver: c.giver ?? note.giver, contract: c.contract ?? note.contract, total: c.total ?? note.total, mission: c.mission ?? note.mission }
  if (!changed && facts.name === note.name && facts.giver === note.giver && facts.contract === note.contract && facts.total === note.total && facts.mission === note.mission) return note
  return { ...note, ...facts, goals, updatedAt: now }
}

/** The mission left the game. Dropped or failed, the note stays open with everything counted so far. */
export function closeNote(note: MissionNote, end: NonNullable<LogMission['end']>, now: number): MissionNote {
  if (end === 'done') return { ...note, mission: undefined, doneAt: now, updatedAt: now }
  return { ...note, mission: undefined, goals: note.goals.map((g) => (g.gone ? { ...g, gone: undefined } : g)) }
}

export function newNote(title: string, now: number): MissionNote {
  return { id: crypto.randomUUID(), title: shownTitle(title).slice(0, 200), text: '', goals: [], createdAt: now, updatedAt: now }
}
