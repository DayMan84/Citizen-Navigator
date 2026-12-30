import { create } from 'zustand'
import { areasNear, describe, globalOf, LEFT_KM, sampleOf, SPOT_MS, spotOf, type Sample } from '@/nav/danger'
import { HOLD_MS, dropHold, hold, isHeld } from '@/store/holdStore'
import { measuredBetween, type From } from '@/store/measuredStore'
import { useNavStore } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { onShard, useShard } from '@/store/shardStore'
import { useSystemStore } from '@/store/systemStore'
import { ADDRESS } from '../../server/address'
import { AGREE, NAME_MS, RADIUS_KM, RECORD_MS, isHandle, isId, isLive, readReport, repeats, sameName, type Area, type Kind, type Offender, type Report, type Snapshot, type Spot } from '../../server/rules'

/** Address of the shared service. Build with an empty VITE_REPORT_URL to keep reports on this computer. */
export const SERVICE: string = import.meta.env?.VITE_REPORT_URL ?? ADDRESS

const KEY = 'sc-nav-danger-v1'
const POLL_MS = 60_000
/** With no new positions nobody is close to anything, and the free service has a daily limit. */
const IDLE_POLL_MS = 5 * 60_000
const WAIT_MS = 60_000
const NOTE_MS = 5_000
const WARN_MS = 20_000
const ASK_MS = 120_000
const SIGHTING_MS = 15_000
/** Do not repeat a warning about the same player sooner than this. */
const SIGHTING_GAP_MS = 10 * 60_000

/** Further than this from the last /showlocation, a fight is somewhere else. */
const MOVED_KM = RADIUS_KM / 2
/** How long a report by hand can still be about the death the app could not place. */
const UNPLACED_MS = 10 * 60_000

/**
 * A report kept on this computer. `sent` is false while it still has to reach the service. `from` is how its place
 * was measured. Reports made with 0.3.0 don't have it, and may be from telemetry.
 */
type Own = Area & { sent?: boolean; from?: From; /** Code of the shard it was made on, once confirmed. */ shard?: string; /** The shard the log named then, while the player had not confirmed one. */ on?: string }
type Kill = { id: string; handle: string; at: number; typed?: true }
type Saved = { reporter: string; own: Own[]; kills: Kill[] }
export type Alert = { ids: string[]; at: number; until: number; level: 'red' | 'yellow'; title: string; detail: string; who?: string; /** Inside the area, where the player can see for themselves. */ ask: boolean }

type State = Saved & {
  shared: Snapshot | null
  areas: Area[]
  offenders: Offender[]
  alert: Alert | null
  /** A reported player who just showed up in the game log. */
  sighting: { handle: string; reports: number; typed: number; at: number } | null
  /** The player's latest report by hand, while they can still say who did it. */
  naming: { id: string; kind: Kind; at: number } | null
  waiting: { kind: Kind; at: number } | null
  note: { text: string; good: boolean } | null
}

function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '') as Saved
    return {
      reporter: isId(v.reporter) ? v.reporter : crypto.randomUUID(),
      own: v.own.filter((a) => readReport(a) && [a.at, a.lastAt, a.gone].every(Number.isFinite))
        .map((a) => (a.sent === false && !a.from ? { ...a, sent: undefined } : a)),
      kills: v.kills.filter((k) => isHandle(k.handle) && Number.isFinite(k.at)),
    }
  } catch {
    return { reporter: crypto.randomUUID(), own: [], kills: [] }
  }
}

const day = (at: number) => Math.floor(at / 86_400_000)

/** Local and shared reports as one list. */
function combine({ own, kills, shared }: Pick<State, 'own' | 'kills' | 'shared'>, now: number) {
  const { code } = useShard.getState()
  const seen = new Set(shared?.areas.map((a) => a.id))
  const counts = new Map<string, Offender>((shared?.offenders ?? []).map((o) => [o.handle.toLowerCase(), o]))
  const mine = new Map<string, Offender & { days: Set<number> }>()
  for (const k of kills) {
    const key = k.handle.toLowerCase()
    const o = mine.get(key) ?? { handle: k.handle, reports: 0, typed: 0, lastAt: 0, days: new Set() }
    // Like the service: once a day against the same player, and a typed name once for each player.
    if (k.typed) o.typed = 1
    else Object.assign(o, { handle: k.handle, reports: o.days.add(day(k.at)).size })
    o.lastAt = Math.max(o.lastAt, k.at)
    mine.set(key, o)
  }
  for (const [key, { handle, reports, typed, lastAt }] of mine) {
    const o = counts.get(key)
    counts.set(key, { handle: o?.handle ?? handle, reports: Math.max(o?.reports ?? 0, reports), typed: Math.max(o?.typed ?? 0, typed), lastAt: Math.max(o?.lastAt ?? 0, lastAt) })
  }
  return {
    areas: [...(shared?.areas ?? []), ...own.filter((a) => !seen.has(a.id) && !(code && a.shard && a.shard !== code))].filter((a) => isLive(a, now)),
    offenders: [...counts.values()].sort((a, b) => b.reports - a.reports || b.typed - a.typed || b.lastAt - a.lastAt),
  }
}

const saved = load()
export const useDanger = create<State>(() => ({ ...saved, shared: null, ...combine({ ...saved, shared: null }, Date.now()), alert: null, sighting: null, naming: null, waiting: null, note: null }))

function update(patch: Partial<Pick<State, 'own' | 'kills' | 'shared'>>, now = Date.now()) {
  const s = { ...useDanger.getState(), ...patch }
  const own = s.own.filter((a) => isLive(a, now))
  const kills = s.kills.filter((k) => now - k.at < RECORD_MS)
  const next = { own, kills, shared: s.shared }
  useDanger.setState({ ...next, ...combine(next, now) })
  try {
    localStorage.setItem(KEY, JSON.stringify({ reporter: s.reporter, own, kills }))
  } catch {
    say('Could not save: storage is full')
  }
}

let noteTimer: ReturnType<typeof setTimeout> | undefined
/** One line on the flight card and the map for a moment. */
export function say(text: string, good = false, ms = NOTE_MS) {
  clearTimeout(noteTimer)
  useDanger.setState({ note: { text, good } })
  noteTimer = setTimeout(() => useDanger.setState({ note: null }), ms)
}

// ---------------------------------------------------------------- shared service

const sharing = () => Boolean(SERVICE) && useOverlayStore.getState().shareReports

async function call(path: string, body?: object): Promise<Snapshot> {
  const shard = useShard.getState().code ?? 'none'
  const res = await fetch(SERVICE + path + (body ? '' : `?shard=${shard}`), {
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, shard, reporter: useDanger.getState().reporter }) } : {}),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw Object.assign(new Error(`Report service answered ${res.status}`), { status: res.status })
  const v = (await res.json()) as Snapshot
  // An older service leaves this out and sends everything, like it always did.
  useShard.setState({ separate: v.separate === true })
  if ((useShard.getState().code ?? 'none') !== shard) throw new Error('The player changed shards meanwhile')
  return {
    areas: v.areas.filter((a) => readReport(a) && [a.at, a.lastAt, a.gone].every(Number.isFinite)),
    offenders: v.offenders.filter((o) => isHandle(o.handle) && Number.isFinite(o.reports) && Number.isFinite(o.typed)),
  }
}

/** Reports on their way to the service. One taken back meanwhile has to arrive first. */
const sending = new Map<string, Promise<unknown>>()

/** Sends one report. Undefined when the service refused it. */
async function send(a: Own) {
  let shared: Snapshot
  try {
    shared = await call('/v1/reports', { report: { ...readReport(a), from: a.from } })
  } catch (err) {
    // Refused, so sending it again would not help. It stays on this computer.
    if (![400, 429].includes((err as { status?: number }).status ?? 0)) throw err
    update({ own: useDanger.getState().own.map((o) => (o.id === a.id ? { ...o, sent: undefined } : o)) })
    say('The report service did not take this report')
    return
  }
  // Named while the report was on its way.
  const { killer } = useDanger.getState().own.find((o) => o.id === a.id) ?? {}
  if (killer && !shared.areas.find((o) => o.id === a.id)?.killer) shared = await call('/v1/name', { id: a.id, killer })
  update({ shared, own: useDanger.getState().own.filter((o) => o.id !== a.id) })
  return shared
}

/** Sends what is waiting, then fetches everyone's reports. */
export async function sync() {
  if (!SERVICE) return
  try {
    let shared: Snapshot | undefined
    const ready = (o: Own) => o.sent === false && !isHeld(o.id)
    if (sharing() && useDanger.getState().own.some(ready)) {
      // Asks first whether the service keeps shards apart. If so, only reports from the confirmed shard go out.
      if (!useShard.getState().separate) shared = await call('/v1/areas')
      const { separate, code } = useShard.getState()
      for (const { id } of useDanger.getState().own.filter((o) => ready(o) && (!separate || (code && o.shard === code)))) {
        // It may have been taken back, named or sent while the one before it was on its way.
        const a = useDanger.getState().own.find((o) => o.id === id)
        if (!a || sending.has(id)) continue
        const job = send(a)
        sending.set(id, job)
        try {
          shared = (await job) ?? shared
        } finally {
          sending.delete(id)
        }
      }
    }
    update({ shared: shared ?? (await call('/v1/areas')) })
  } catch (err) {
    console.warn('Reports not shared yet', err)
  }
}

// ---------------------------------------------------------------- reporting

/** Recent positions, newest last. These may be from telemetry, so they are for this player's own warnings and never go into a report. */
let samples: Sample[] = []
/** Areas the player has been told about on this visit, and whether they have been asked. */
const visits = new Map<string, { asked: boolean }>()

function add(kind: Kind, where: Sample | Spot, from: From, now: number, killer?: string) {
  const report: Report = { id: crypto.randomUUID(), kind, ...('global' in where ? spotOf(where) : where), ...(killer ? { killer } : {}) }
  const { own, kills } = useDanger.getState(), { code, seen } = useShard.getState()
  if (reported.some((r) => r.shard === code && repeats(report, r, now))) return say(killer ? `Killed by ${killer} · already reported` : 'You already reported this area', true)
  visits.set(report.id, { asked: true })
  reported = [...reported.filter((r) => now - r.at < SPOT_MS * 10), { ...report, at: now, shard: code }]
  hold({ id: report.id, text: `${label(kind)} report${killer ? ` on ${killer}` : ''}`, until: now + HOLD_MS, shared: sharing(), cancel: () => void undoReport(report.id), done: () => void sync() }, now)
  update({
    own: [...own, { ...report, at: now, lastAt: now, gone: 0, from, ...(code ? { shard: code } : seen ? { on: seen } : {}), ...(sharing() ? { sent: false } : {}) }],
    kills: killer ? [...kills, { id: report.id, handle: killer, at: now }] : kills,
  }, now)
  if (!killer) useDanger.setState({ naming: { id: report.id, kind, at: now } })
  say(killer ? `Killed by ${killer} · area reported` : `${label(kind)} reported · add a name on the map`, true)
}
const label = (kind: Kind) => (kind === 'pvp' ? 'PvP' : 'Griefing')

/** Says who did it, for the report just made by hand. True when the name was taken. */
export async function nameAttacker(text: string, now = Date.now()) {
  const { naming, own } = useDanger.getState()
  const killer = text.trim()
  if (!naming) return false
  if (!isHandle(killer)) { say('Use the name as the game shows it: letters, numbers, _ and -'); return false }
  const mine = own.some((a) => a.id === naming.id)
  if (!mine && sharing()) {
    try {
      update({ shared: await call('/v1/name', { id: naming.id, killer }) })
    } catch (err) {
      const late = (err as { status?: number }).status === 409
      if (late) useDanger.setState({ naming: null })
      say(late ? 'Too late to add a name to that report' : 'Could not reach the report service')
      return false
    }
  }
  const name = <T extends Report>(a: T): T => (a.id === naming.id ? { ...a, killer, typed: true } : a)
  reported = reported.map(name)
  const s = useDanger.getState()
  update({ own: s.own.map(name), kills: [...s.kills.filter((k) => k.id !== naming.id), { id: naming.id, handle: killer, at: now, typed: true }] })
  useDanger.setState({ naming: null })
  say(`${killer} added to your report`, true)
  return true
}
export const skipName = () => useDanger.setState({ naming: null })

/** This session's own reports, for undo and to spot repeats once the service holds them. */
let reported: (Report & { at: number; shard: string | null })[] = []

/** Where the player was at `at`, from /showlocation. Null when there is none, or they had moved on from it. */
function measuredAt(at: number, until = at + 500): Sample | null {
  // The log and the app may write the same moment a little apart.
  const m = measuredBetween(at - SPOT_MS, until)
  const sample = m && sampleOf(m, m.system)
  if (!sample) return null
  const last = samples.filter((s) => s.system === sample.system && s.at <= until).at(-1)
  const place = last && globalOf(spotOf(sample), last.at)
  return place && Math.hypot(...place.map((v, i) => v - last.global[i])) / 1000 > MOVED_KM ? null : sample
}

const ON_MAP = 'right-click the map where it happened to report it'
/** `sample` is null when there was no /showlocation shortly before. */
let died: { at: number; sample: Sample | null } | null = null
/** A killer named by the log, while the app does not know where it happened. */
let unplaced: { id: string; killer: string; at: number } | null = null
/** The game says the player died, but not how. The log may name a killer a moment later. */
export function onDied(at: number) {
  died = { at, sample: measuredAt(at) }
  if (useOverlayStore.getState().dangerAlerts) say(`Killed by a player? ${died.sample ? 'The report key marks where you died' : ON_MAP[0].toUpperCase() + ON_MAP.slice(1)}`, false, 12_000)
}

/** Report the area around the player. */
export function reportHere(kind: Kind, now = Date.now()) {
  // Just killed, the fight is where that happened and not where the player woke up.
  const dead = died && now - died.at < SPOT_MS ? died : null
  // A new /showlocation would give the place where the player woke up.
  if (dead && !dead.sample) return say(`No /showlocation before you died. ${ON_MAP[0].toUpperCase() + ON_MAP.slice(1)}`, false, 12_000)
  const here = dead?.sample ?? measuredAt(now, Infinity)
  if (here && now - here.at < SPOT_MS && here.system === useSystemStore.getState().systemId) return add(kind, here, 'showlocation', now)
  useDanger.setState({ waiting: { kind, at: now } })
  say('Waiting for a position: use /showlocation', false, WAIT_MS)
  hold({ id: WAITING, text: `${label(kind)} report needs /showlocation`, until: now + WAIT_MS, waiting: true, cancel: () => { useDanger.setState({ waiting: null }); say('Report cancelled', true) } }, now)
}
/** The hold of a report that still needs a position. */
const WAITING = 'pvp-position'

/** Report the area around a place picked on the map, wherever the player is. */
export function reportAt(kind: Kind, where: Sample | Spot, now = Date.now()) {
  const kill = kind === 'pvp' && unplaced && now - unplaced.at < UNPLACED_MS ? unplaced : null
  if (!kill) return add(kind, where, 'map', now)
  // The log named the killer, and the player now says where it was.
  unplaced = null
  update({ kills: useDanger.getState().kills.filter((k) => k.id !== kill.id) }, now)
  add(kind, where, 'map', now, kill.killer)
}

/** Takes back a report made in this session, or else the last one. One that was not sent yet never leaves this computer. */
export async function undoReport(id = reported.at(-1)?.id) {
  const last = reported.find((r) => r.id === id)
  if (!last) return
  dropHold(last.id)
  await sending.get(last.id)?.catch(() => undefined)
  const { own, kills, shared } = useDanger.getState()
  const sent = !own.some((a) => a.id === last.id)
  if (sent) {
    try {
      update({ shared: await call('/v1/undo', { id: last.id }) })
    } catch {
      return say('Could not reach the report service')
    }
    if (useDanger.getState().shared?.areas.some((a) => a.id === last.id)) return say('Too late to take that report back')
  }
  reported = reported.filter((r) => r.id !== last.id)
  update({ own: own.filter((a) => a.id !== last.id), kills: kills.filter((k) => k.id !== last.id), ...(sent ? {} : { shared }) })
  if (useDanger.getState().naming?.id === last.id) skipName()
  say(sent ? 'Report taken back' : 'Report cancelled', true)
}

/** The game log says another player killed this one. */
export function onDeath(killer: string, at: number, now = Date.now()) {
  // Old lines are read again whenever the app starts.
  if (now - at > SPOT_MS || !isHandle(killer) || !useOverlayStore.getState().reportDeaths) return
  const there = measuredAt(at)
  if (there) return add('pvp', there, 'showlocation', now, killer)
  // Kept on this computer, so that this player is still warned about them.
  unplaced = { id: crypto.randomUUID(), killer, at: now }
  update({ kills: [...useDanger.getState().kills, { id: unplaced.id, handle: killer, at: now }] }, now)
  say(`Killed by ${killer} · no /showlocation before, so ${ON_MAP}`, false, 12_000)
}

const sighted = new Map<string, number>()
/** Another player's name turned up in the game log, so they are close by. */
export function onSeen(handle: string, at: number, now = Date.now()) {
  if (now - at > 60_000 || !useOverlayStore.getState().dangerAlerts) return
  const { offenders, kills } = useDanger.getState()
  const known = offenders.find((o) => sameName(o.handle, handle))
  // One stranger's typing is not enough to call someone dangerous. The log, a second player or your own word is.
  if (!known || !(known.reports || known.typed >= AGREE || kills.some((k) => sameName(k.handle, handle))) || now - (sighted.get(handle) ?? 0) < SIGHTING_GAP_MS) return
  sighted.set(handle, now)
  const sighting = { handle, reports: known.reports, typed: known.typed, at: now }
  useDanger.setState({ sighting })
  setTimeout(() => { if (useDanger.getState().sighting === sighting) useDanger.setState({ sighting: null }) }, SIGHTING_MS)
}

/** Whether the trouble is still there, for the areas the player is being asked about. */
export async function answer(present: boolean, now = Date.now()) {
  const { alert, own, shared } = useDanger.getState()
  if (!alert?.ask) return say('No reported area to answer for here')
  const ids = new Set(alert.ids)
  useDanger.setState({ alert: null })
  const apply = <T extends Area>(a: T): T => (!ids.has(a.id) ? a : present ? { ...a, lastAt: now, gone: 0 } : { ...a, gone: a.gone + 1 })
  const theirs = shared?.areas.filter((a) => ids.has(a.id)).map((a) => a.id) ?? []
  update({ own: own.map(apply), shared: shared && { ...shared, areas: shared.areas.map(apply) } }, now)
  say(present ? 'Marked as still active' : 'Marked as quiet', true)
  if (!theirs.length || !sharing()) return
  try {
    update({ shared: await call('/v1/answers', { ids: theirs, present }) })
  } catch {
    say('Could not reach the report service')
  }
}

// ---------------------------------------------------------------- warnings

function warn(here: Sample, now: number) {
  const { areas, offenders, alert } = useDanger.getState()
  if (!useOverlayStore.getState().dangerAlerts) return alert && useDanger.setState({ alert: null })
  const wide = areasNear(areas, here, now, LEFT_KM)
  for (const id of visits.keys()) if (!wide.some((n) => n.area.id === id)) visits.delete(id)
  const near = areasNear(areas, here, now)
  const inside = near.filter((n) => n.km <= RADIUS_KM)
  const asking = inside.filter((n) => !visits.get(n.area.id)?.asked)
  const fresh = near.filter((n) => !visits.has(n.area.id))
  if (asking.length) {
    for (const n of near) visits.set(n.area.id, { asked: n.km <= RADIUS_KM || Boolean(visits.get(n.area.id)?.asked) })
    // Someone told on the way in is only asked now, without the flashing again.
    return useDanger.setState({ alert: { ...describe(inside, offenders, now), ids: inside.map((n) => n.area.id), ask: true, at: fresh.length || !alert ? now : alert.at, until: now + ASK_MS } })
  }
  if (fresh.length) {
    for (const n of fresh) visits.set(n.area.id, { asked: false })
    return useDanger.setState({ alert: { ...describe(near, offenders, now), ids: near.map((n) => n.area.id), ask: false, at: now, until: now + WARN_MS } })
  }
  if (!alert) return
  const still = near.filter((n) => alert.ids.includes(n.area.id))
  useDanger.setState({ alert: still.length && now < alert.until ? { ...alert, ...describe(still, offenders, now), ids: still.map((n) => n.area.id) } : null })
}

/** The game log named the shard the player joined. */
export function joined(shard: string | null) {
  if (onShard(shard) && sharing() && useShard.getState().separate) say('New shard: confirm it on the map to see reports from players there', false, 12_000)
}

/** Follows the player, warns near reported areas and keeps the shared list fresh, until the returned function is called. */
export function startDanger() {
  let checked = 0
  const stop = useNavStore.subscribe((s, prev) => {
    if (s.player === prev.player) return
    const now = Date.now()
    // A jump leaves the old place far behind.
    if (s.player?.label === 'QUANTUM') samples = []
    const sample = sampleOf(s.player, useSystemStore.getState().systemId)
    const { waiting } = useDanger.getState()
    // Before the check below: telemetry may already have a newer position than this reading.
    if (waiting && sample && s.player?.source === 'clipboard' && sample.at >= waiting.at) {
      useDanger.setState({ waiting: null })
      dropHold(WAITING)
      if (now - waiting.at < WAIT_MS) add(waiting.kind, sample, 'showlocation', now)
    }
    if (!sample || sample.at <= (samples.at(-1)?.at ?? 0)) return
    if (sample.at - (samples.at(-1)?.at ?? 0) >= 1000 || s.player?.source !== 'telemetry') samples = [...samples.filter((p) => now - p.at < SPOT_MS), sample]
    if (now - checked < 1000) return
    checked = now
    warn(sample, now)
  })
  // Turning warnings off also takes down the one on screen.
  const mute = useOverlayStore.subscribe((s, prev) => {
    if (prev.dangerAlerts && !s.dangerAlerts) useDanger.setState({ alert: null, sighting: null })
  })
  const moved = useShard.subscribe(({ code, name }, prev) => {
    if (code === prev.code) return
    // What happened on another shard is not here.
    visits.clear()
    useDanger.setState({ alert: null })
    // Made before the player confirmed the shard, in this session and as far as known on this same one.
    const mine = (a: Own) => code && a.sent === false && !a.shard && (!a.on || a.on === name) && reported.some((r) => r.id === a.id)
    reported = reported.map((r) => (useDanger.getState().own.some((a) => a.id === r.id && mine(a)) ? { ...r, shard: code } : r))
    update({ shared: null, own: useDanger.getState().own.map((a) => (mine(a) ? { ...a, shard: code! } : a)) })
    void sync()
  })
  // Without new positions, warnings still have to end and old areas still have to go.
  const tick = setInterval(() => {
    const now = Date.now()
    const { alert, naming } = useDanger.getState()
    if (naming && now - naming.at > NAME_MS) skipName()
    if (alert && now > alert.until) useDanger.setState({ alert: null })
  }, 1000)
  let synced = Date.now()
  const poll = setInterval(() => {
    const now = Date.now()
    const playing = now - (samples.at(-1)?.at ?? 0) < IDLE_POLL_MS || useDanger.getState().own.some((a) => a.sent === false)
    // A little early is fine: timers drift.
    if (!SERVICE || (!playing && now - synced < IDLE_POLL_MS - 1000)) return update({}, now)
    synced = now
    void sync()
  }, POLL_MS)
  void sync()
  return () => { stop(); mute(); moved(); clearInterval(tick); clearInterval(poll) }
}
