import { useMemo } from 'react'
import { create } from 'zustand'
import { getBody } from '@/data/stanton'
import { loadOres, oresAt, useOres, type Ore, type OreData } from '@/data/ores'
import { isSystemId, type SystemId } from '@/data/systems'
import { useTelemetry } from '@/hooks/useTelemetry'
import { trackPointFor } from '@/nav/liveNav'
import { HOLD_MS, dropHold, hold } from '@/store/holdStore'
import { useNavStore, type PlayerFix } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useSystemStore } from '@/store/systemStore'

type Vec3 = [number, number, number]
/** Somewhere the player found an ore, in the world's own turning frame. */
export type OreFind = { ore: string; system: SystemId; bodyId: string; localKm: Vec3; at: number
  /** Finds logged before sharing existed have none of these, and stay on this computer. */
  id?: string
  /** Game version the find is from, such as 5.0. */
  patch?: string
  /** Whether `localKm` turns with the world. The app does not know that for every world. */
  turns?: boolean
  /** False while it has to reach the shared service, then when it was sent. Not there for one that is not shared. */
  sent?: number | false
}

const KEY = 'sc-nav-ore-finds-v1'
/** An older position is not where you are now. */
const FRESH_MS = 20_000
/** How long a press waits for a position. */
const WAIT_MS = 60_000
/** A second press this close is the same rock. */
const SAME_ROCK_M = 100
/** An estimate that could be further out than this says too little about where the rock is. */
const DRIFT_M = 5_000
const NOTE_MS = 4_000

type State = {
  finds: OreFind[]
  /** A press waiting for a position. */
  waiting: { ore: string; at: number } | null
  /** Game version from the game log, or null until it is read. */
  patch: string | null
  /** What the last press did, shown for a few seconds. */
  note: { text: string; good: boolean } | null
}

function load(): OreFind[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((f: OreFind) => f && typeof f.ore === 'string' && isSystemId(f.system) &&
      typeof f.bodyId === 'string' && Number.isFinite(f.at) && Array.isArray(f.localKm) && f.localKm.length === 3 && f.localKm.every(Number.isFinite)) : []
  } catch {
    return []
  }
}

export const useOreFinds = create<State>(() => ({ finds: load(), waiting: null, patch: null, note: null }))

let noteTimer: ReturnType<typeof setTimeout> | undefined
function say(text: string, good = false, ms = NOTE_MS) {
  clearTimeout(noteTimer)
  useOreFinds.setState({ note: { text, good } })
  noteTimer = setTimeout(() => useOreFinds.setState({ note: null }), ms)
}

function save(finds: OreFind[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(finds))
  } catch {
    say('Could not save: storage is full')
    return false
  }
  useOreFinds.setState({ finds })
  return true
}

/** The game's own version if the log gave it, or else the one the ore data is for. */
const patchOf = (data: Pick<OreData, 'version'>) => useOreFinds.getState().patch ?? data.version.split('.').slice(0, 2).join('.')
export function usePatch() {
  const data = useOres()
  useOreFinds((s) => s.patch)
  return data ? patchOf(data) : undefined
}

/** Notes what became of finds on their way to the service. */
export function markFinds(ids: Set<string>, sent: OreFind['sent']) {
  save(useOreFinds.getState().finds.map((f) => (f.id && ids.has(f.id) ? { ...f, sent } : f)))
}

const system = () => useSystemStore.getState().systemId

/** The player's spot on the ground, if it is recent and measured well enough. A last known position keeps the time it was measured. */
function spot(fix: PlayerFix | null, now: number) {
  if (!fix || fix.source === 'log' || ['APPROXIMATE', 'QUANTUM', 'LOST'].includes(fix.label ?? '')) return null
  if (now - fix.at > FRESH_MS) return null
  if (fix.source === 'telemetry' && (useTelemetry.getState().drift ?? 0) > DRIFT_M) return null
  return trackPointFor([fix.x, fix.y, fix.z], fix.at)
}

/** `picked` is for a spot chosen on the map. The globe turns with its places, so that is on the right ground even where the app has no rotation. */
function add(data: OreData, ore: Ore, fix: { containerId: string | null; localKm: Vec3 | null; at: number; accuracyM?: number }, picked = false) {
  const { containerId, localKm } = fix
  const body = containerId ? getBody(containerId) : undefined
  if (!body || !localKm) return say('Not logged: get close to the ground first')
  // Where the wiki has nothing about a world, players are the only source.
  if (oresAt(data.ores, system(), body.id).length && !ore.places.some((p) => p.id === body.id && p.system === system())) return say(`Not logged: no ${ore.name} on ${body.name}`)
  const { finds } = useOreFinds.getState()
  const here = finds.filter((f) => f.ore === ore.name && f.bodyId === body.id && f.system === system())
  if (here.some((f) => Math.hypot(...f.localKm.map((v, i) => v - localKm[i])) * 1000 < Math.max(SAME_ROCK_M, fix.accuracyM ?? 0))) return say(`${ore.name} already logged here`, true)
  const share = useOverlayStore.getState().shareOres
  const find: OreFind = {
    ore: ore.name, system: system(), bodyId: body.id, localKm, at: fix.at, id: crypto.randomUUID(), patch: patchOf(data), turns: picked || Boolean(body.rotationSpeedHours),
    ...(share ? { sent: false } : {}),
  }
  // Held before it is saved, because saving sends whatever is not held.
  hold({ id: find.id!, text: `${ore.name} find`, until: Date.now() + HOLD_MS, shared: share, cancel: () => dropFind(find.id!) })
  if (!save([...finds, find])) dropHold(find.id!)
  else {
    say(`${ore.name} logged · ${here.length + 1} on ${body.name}`, true)
  }
}

function dropFind(id: string) {
  if (save(useOreFinds.getState().finds.filter((f) => f.id !== id))) say('Ore find cancelled', true)
}

/** The hold of a press that still needs a position. */
const WAITING = 'ore-position'
function stopWaiting() {
  dropHold(WAITING)
  useOreFinds.setState({ waiting: null })
}

/** Save the chosen ore at the player's position. */
export async function logOre(now = Date.now()) {
  const { oreMap, set } = useOverlayStore.getState()
  const data = await loadOres().catch(() => null)
  const ore = data?.ores.find((o) => o.name === useOverlayStore.getState().ore)
  if (!data || !ore) return nextOre()
  if (!oreMap) {
    // The card did not show which ore this would be.
    set({ oreMap: true })
    return say(`Ore: ${ore.name}. Press again to log it`)
  }
  const fix = spot(useNavStore.getState().player, now)
  if (fix) return add(data, ore, fix)
  useOreFinds.setState({ waiting: { ore: ore.name, at: now } })
  say('Waiting for a position: use /showlocation', false, WAIT_MS)
  hold({ id: WAITING, text: `${ore.name} find needs /showlocation`, until: now + WAIT_MS, waiting: true, cancel: () => { stopWaiting(); say('Ore find cancelled', true) } }, now)
}

/** Save an ore at a spot picked on the map, and show that ore. */
export async function logOreAt(name: string, pick: { bodyId: string; localKm: Vec3; at: number; accuracyM: number }) {
  const data = await loadOres().catch(() => null)
  const ore = data?.ores.find((o) => o.name === name)
  if (!data || !ore) return say('The ore list did not load')
  useOverlayStore.getState().set({ ore: name, oreMap: true })
  // A press still waiting for a position was for something else.
  stopWaiting()
  add(data, ore, { containerId: pick.bodyId, localKm: pick.localKm, at: pick.at, accuracyM: pick.accuracyM }, true)
}

/** Choose the next ore on this world that is mined the same way. */
export async function nextOre() {
  const data = await loadOres().catch(() => null)
  if (!data) return say('The ore list did not load')
  const { ore: name, set } = useOverlayStore.getState()
  const player = useNavStore.getState().player
  const bodyId = player ? trackPointFor([player.x, player.y, player.z], player.at).containerId : null
  const method = data.ores.find((o) => o.name === name)?.places[0].method ?? 'ship'
  const here = bodyId ? oresAt(data.ores, system(), bodyId) : []
  const same = here.filter((p) => p.method === method)
  const names = (same.length ? same : here).map((p) => p.ore)
  const list = names.length ? names : data.ores.filter((o) => o.places[0].method === method).map((o) => o.name)
  const next = list[(list.indexOf(name) + 1) % list.length]
  set({ ore: next, oreMap: true })
  // A press still waiting was for the ore before.
  stopWaiting()
  say(`Ore: ${next}`, true)
}

export function undoFind() {
  const { finds } = useOreFinds.getState()
  const last = finds.at(-1)
  if (last && save(finds.slice(0, -1))) say(`Removed the last ${last.ore}`, true)
  // Only now: a find that is no longer held may be sent at once.
  if (last?.id) dropHold(last.id)
}

export function clearFinds(ore: string) {
  const { finds } = useOreFinds.getState()
  const saved = save(finds.filter((f) => f.ore !== ore))
  for (const f of finds) if (f.ore === ore && f.id) dropHold(f.id)
  return saved
}

/** Finishes a waiting press when a position arrives, until the returned function is called. */
export function startOreFinds() {
  return useNavStore.subscribe((s, prev) => {
    const { waiting } = useOreFinds.getState()
    if (!waiting || !s.player || s.player === prev.player) return
    const now = Date.now()
    if (now - waiting.at > WAIT_MS) return stopWaiting()
    const fix = spot(s.player, now)
    if (!fix || s.player.at < waiting.at) return
    stopWaiting()
    void loadOres().then((data) => {
      const ore = data.ores.find((o) => o.name === waiting.ore)
      if (ore) add(data, ore, fix)
    })
  })
}

/** Finds of one ore on one world of the system on screen. */
export function useFindsAt(ore: string | undefined, bodyId: string) {
  const finds = useOreFinds((s) => s.finds)
  const systemId = useSystemStore((s) => s.systemId)
  return useMemo(() => finds.filter((f) => f.ore === ore && f.bodyId === bodyId && f.system === systemId), [finds, ore, bodyId, systemId])
}
