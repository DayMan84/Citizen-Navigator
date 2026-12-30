import { useMemo } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Contract } from '../../electron/services/telemetry'
import type { LogMission } from '../../electron/services/missionLog'
import { useTelemetry } from '@/hooks/useTelemetry'
import { closeNote, currentMissions, follow, newNote, noteFor, sameTitle, takeIn, type Current, type Goal, type MissionNote, type Trail } from '@/nav/missionNotes'

/**
 * Mission notes. On this computer only: they are filled from telemetry, whose terms keep it with the player, so nothing
 * here may be sent or put in a file to share.
 */
type State = {
  /** Follow the missions in the game at all. */
  on: boolean
  /** Ask about a note for a new mission. */
  ask: boolean
  notes: MissionNote[]
  /** Titles of missions the player wants no note for. They stay available in the notes. */
  declined: string[]
  // Not saved from here on.
  log: LogMission[]; tracked?: Contract; trail?: Trail
}
export const useMissionNotes = create<State>()(persist((): State => ({ on: true, ask: true, notes: [], declined: [], log: [] }), {
  name: 'sc-nav-mission-notes', version: 1,
  partialize: ({ on, ask, notes, declined }) => ({ on, ask, notes, declined }),
}))

const current = (s: State) => (s.on ? currentMissions(s.log, s.tracked, s.trail) : [])

/** Brings the notes up to date with the game. */
function update() {
  const s = useMissionNotes.getState(), now = Date.now()
  if (!s.on) return
  let notes = s.notes
  const put = (old: MissionNote, next: MissionNote) => { if (next !== old) notes = notes.map((n) => (n === old ? next : n)) }
  for (const m of s.log) {
    const note = m.end && notes.find((n) => n.mission === m.id && !n.doneAt)
    if (note) put(note, closeNote(note, m.end!, now))
  }
  // Two missions with the same name share a note, and only the first fills it.
  const filled = new Set<string>()
  for (const c of current(s)) {
    const note = noteFor(notes, c)
    if (!note || filled.has(note.id)) continue
    filled.add(note.id)
    put(note, takeIn(note, c, now))
  }
  if (notes !== s.notes) useMissionNotes.setState({ notes })
}

export function fromLog(log: LogMission[]) {
  useMissionNotes.setState({ log })
  update()
}
export function fromTelemetry(tracked: Contract | undefined) {
  useMissionNotes.setState((s) => ({ tracked, trail: tracked ? follow(s.trail, tracked) : s.trail }))
  update()
}

/** Missions the player has in the game now, each with its note. */
export function useCurrentMissions() {
  const s = useMissionNotes()
  return useMemo(() => current(s).map((c) => ({ mission: c, note: noteFor(s.notes, c) })), [s])
}
/** Those to ask about. */
export function useAsked() {
  const { ask, declined } = useMissionNotes()
  const list = useCurrentMissions()
  return ask ? list.filter(({ mission, note }) => !note && !declined.some((t) => sameTitle(t, mission.title))).map((x) => x.mission) : []
}

export function addMission(c: Current) {
  const s = useMissionNotes.getState()
  if (!noteFor(s.notes, c)) useMissionNotes.setState({ notes: [...s.notes, takeIn(newNote(c.title, Date.now()), c, Date.now())] })
}
/** The answer to the question: a note for some, none for the others. */
export function answer(yes: Current[], no: Current[], never: boolean) {
  yes.forEach(addMission)
  useMissionNotes.setState((s) => ({ ...(never && { ask: false }), declined: [...s.declined, ...no.map((c) => c.title)].slice(-200) }))
}
export function addList() {
  const note = newNote('New list', Date.now())
  useMissionNotes.setState((s) => ({ notes: [...s.notes, note] }))
  return note.id
}
export function changeNote(id: string, to: Partial<MissionNote>) {
  useMissionNotes.setState((s) => ({ notes: s.notes.map((n) => (n.id === id ? { ...n, ...to, updatedAt: Date.now() } : n)) }))
}
export function changeGoal(id: string, goal: string, to: Partial<Goal>) {
  const note = useMissionNotes.getState().notes.find((n) => n.id === id)
  if (note) changeNote(id, { goals: note.goals.map((g) => (g.id === goal ? { ...g, ...to } : g)) })
}
export function addGoal(id: string, text: string, want: number) {
  const note = useMissionNotes.getState().notes.find((n) => n.id === id)
  if (note && text.trim()) changeNote(id, { goals: [...note.goals, { id: crypto.randomUUID(), text: text.trim().slice(0, 200), want: Math.max(1, want || 1), have: 0 }] })
}
export function removeGoal(id: string, goal: Goal) {
  const note = useMissionNotes.getState().notes.find((n) => n.id === id)
  if (note) changeNote(id, { goals: goal.key ? note.goals.map((g) => (g.id === goal.id ? { ...g, removed: true } : g)) : note.goals.filter((g) => g.id !== goal.id) })
}
export function removeMissionNote(note: MissionNote) {
  // Deleting is an answer too, so the question does not come straight back.
  useMissionNotes.setState((s) => ({ notes: s.notes.filter((n) => n.id !== note.id), declined: [...s.declined, note.name ?? note.title].slice(-200) }))
}

export function startMissionNotes() {
  void window.scNav?.missions?.().then((list) => { if (list.length) fromLog(list) })
  const facts = (c?: Contract) => c && JSON.stringify([c.id, c.title, c.giver, c.objective, c.done, c.total])
  let last: string | undefined
  const take = (c?: Contract) => { const next = facts(c); if (next !== last) { last = next; fromTelemetry(c) } }
  take(useTelemetry.getState().wallet?.contract)
  const stop = useTelemetry.subscribe((s) => take(s.wallet?.contract))
  // Turning it on, or adding a note by hand for a mission under way, catches up at once.
  const stopOn = useMissionNotes.subscribe((s, old) => { if (s.on !== old.on || s.notes.length > old.notes.length) update() })
  return () => { stop(); stopOn() }
}
