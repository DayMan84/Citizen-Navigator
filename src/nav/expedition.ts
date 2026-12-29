import type { Journal } from './journal'

/** A plan with objectives, which the journal ticks off by itself. Kept on this PC. */
type Goal =
  | { type: 'world' | 'land' | 'place'; key: string; name: string }
  | { type: 'ground'; key: string; name: string; amount: number }
  | { type: 'distance' | 'places' | 'sunrise' | 'sunset'; amount: number }
  | { type: 'custom'; text: string }
export type Objective = Goal & { id: string; doneAt?: number }
export type NewObjective = Goal

/** The journal's sums at one moment. An expedition is the difference between two of them. */
export type Snapshot = {
  metres: number; quantumM: number; landings: number; sunrises: number; sunsets: number
  worlds: number; places: number; km2: number
  /** Explored km² of each world that has some. */
  ground: Record<string, number>
}
export type Expedition = {
  id: string; name: string; createdAt: number
  startedAt?: number; endedAt?: number
  /** Ended before everything was done. */
  dropped?: true
  from?: Snapshot; to?: Snapshot
  objectives: Objective[]
}

export function snapshot(j: Journal): Snapshot {
  const worlds = Object.values(j.worlds), t = j.totals
  return {
    metres: t.flownM + t.drivenM, quantumM: t.quantumM, landings: t.landings, sunrises: t.sunrises, sunsets: t.sunsets,
    worlds: worlds.length, places: Object.keys(j.places).length, km2: worlds.reduce((s, w) => s + w.km2, 0),
    ground: Object.fromEntries(worlds.filter((w) => w.km2).map((w) => [w.key, w.km2])),
  }
}

const since = (now: number, then: number) => Math.max(0, now - then)

/** What happened during an expedition. */
export function gained(e: Expedition, now: Snapshot) {
  const a = e.from ?? now, b = e.to ?? now
  return {
    metres: since(b.metres, a.metres), quantumM: since(b.quantumM, a.quantumM), landings: since(b.landings, a.landings),
    sunrises: since(b.sunrises, a.sunrises), sunsets: since(b.sunsets, a.sunsets), worlds: since(b.worlds, a.worlds), places: since(b.places, a.places), km2: since(b.km2, a.km2),
  }
}

/** How far an objective is, and how far it has to get. */
export function progress(o: Objective, e: Expedition, j: Journal, now = snapshot(j)): { have: number; want: number } {
  if (o.doneAt) return { have: amountOf(o), want: amountOf(o) }
  if (!e.startedAt || !e.from) return { have: 0, want: amountOf(o) }
  const start = e.startedAt, got = gained(e, now)
  const after = (at?: number) => Number(at != null && at >= start)
  switch (o.type) {
    case 'world': return { have: after(j.worlds[o.key]?.lastAt), want: 1 }
    case 'land': return { have: after(j.worlds[o.key]?.lastLandingAt), want: 1 }
    case 'place': return { have: after(j.places[o.key]?.lastAt), want: 1 }
    case 'ground': return { have: since(now.ground[o.key] ?? 0, e.from.ground[o.key] ?? 0), want: o.amount }
    case 'distance': return { have: got.metres / 1000, want: o.amount }
    case 'places': return { have: got.places, want: o.amount }
    case 'sunrise': return { have: got.sunrises, want: o.amount }
    case 'sunset': return { have: got.sunsets, want: o.amount }
    case 'custom': return { have: 0, want: 1 }
  }
}
const amountOf = (o: Objective) => ('amount' in o ? o.amount : 1)

/** Ticks off what is done. Gives back the same expedition when nothing changed. */
export function advanceExpedition(e: Expedition, j: Journal, at: number, now = snapshot(j)): Expedition {
  if (!e.startedAt || e.endedAt) return e
  let changed = false
  const objectives = e.objectives.map((o) => {
    if (o.doneAt) return o
    const { have, want } = progress(o, e, j, now)
    if (have < want) return o
    changed = true
    return { ...o, doneAt: at }
  })
  const all = objectives.length > 0 && objectives.every((o) => o.doneAt)
  return changed || all ? { ...e, objectives, ...(all ? { endedAt: at, to: now } : {}) } : e
}

export function label(o: NewObjective): string {
  switch (o.type) {
    case 'world': return `Visit ${o.name}`
    case 'land': return `Land on ${o.name}`
    case 'place': return `Reach ${o.name}`
    case 'ground': return `Explore ${o.amount.toLocaleString()} km² of new ground on ${o.name}`
    case 'distance': return `Travel ${o.amount.toLocaleString()} km without quantum`
    case 'places': return `Find ${o.amount} new ${o.amount === 1 ? 'place' : 'places'}`
    case 'sunrise': return `See ${o.amount} ${o.amount === 1 ? 'sunrise' : 'sunrises'}`
    case 'sunset': return `See ${o.amount} ${o.amount === 1 ? 'sunset' : 'sunsets'}`
    case 'custom': return o.text
  }
}

export type Tally = { finished: number; dropped: number; objectives: number; done: number; quickestMs?: number; metres: number; km2: number }
/** Statistics over all expeditions that were started. */
export function record(list: Expedition[], now: Snapshot): Tally {
  const started = list.filter((e) => e.startedAt)
  const finished = started.filter((e) => e.endedAt && !e.dropped)
  const got = started.map((e) => gained(e, now))
  return {
    finished: finished.length, dropped: started.filter((e) => e.dropped).length,
    objectives: started.reduce((s, e) => s + e.objectives.length, 0), done: started.reduce((s, e) => s + e.objectives.filter((o) => o.doneAt).length, 0),
    quickestMs: finished.length ? Math.min(...finished.map((e) => e.endedAt! - e.startedAt!)) : undefined,
    metres: got.reduce((s, g) => s + g.metres, 0), km2: got.reduce((s, g) => s + g.km2, 0),
  }
}

const count = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0
const words = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0 && s.length <= 200
const isSnapshot = (v: unknown) => { const s = v as Snapshot; return !!s && [s.metres, s.quantumM, s.landings, s.sunrises, s.sunsets, s.worlds, s.places, s.km2].every(count) && !!s.ground && Object.values(s.ground).every(count) }
export function isObjective(v: unknown): v is Objective {
  const o = (v ?? {}) as Objective
  if (!words(o.id) || (o.doneAt !== undefined && !count(o.doneAt))) return false
  if (o.type === 'custom') return words(o.text)
  if (o.type === 'world' || o.type === 'land' || o.type === 'place') return words(o.key) && words(o.name)
  if (o.type === 'ground') return words(o.key) && words(o.name) && count(o.amount) && o.amount > 0
  const { type, amount } = o as { type: string; amount: number }
  return ['distance', 'places', 'sunrise', 'sunset'].includes(type) && count(amount) && amount > 0
}
export function isExpedition(v: unknown): v is Expedition {
  const e = (v ?? {}) as Expedition
  return words(e.id) && words(e.name) && count(e.createdAt) && (e.startedAt === undefined || (count(e.startedAt) && isSnapshot(e.from))) &&
    (e.endedAt === undefined || (count(e.endedAt) && isSnapshot(e.to))) && Array.isArray(e.objectives) && e.objectives.length <= 200 && e.objectives.every(isObjective)
}
