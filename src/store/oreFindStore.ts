import { useMemo } from 'react'
import { create } from 'zustand'
import { getBody } from '@/data/stanton'
import { loadOres, oresAt, type Ore } from '@/data/ores'
import { isSystemId, type SystemId } from '@/data/systems'
import { useTelemetry } from '@/hooks/useTelemetry'
import { trackPointFor } from '@/nav/liveNav'
import { useNavStore, type PlayerFix } from '@/store/navStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useSystemStore } from '@/store/systemStore'

type Vec3 = [number, number, number]
/** Somewhere the player found an ore, in the world's own turning frame. */
export type OreFind = { ore: string; system: SystemId; bodyId: string; localKm: Vec3; at: number }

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

export const useOreFinds = create<State>(() => ({ finds: load(), waiting: null, note: null }))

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

const system = () => useSystemStore.getState().systemId

/** The player's spot on the ground, if it is recent and measured well enough. A last known position keeps the time it was measured. */
function spot(fix: PlayerFix | null, now: number) {
  if (!fix || fix.source === 'log' || ['APPROXIMATE', 'QUANTUM', 'LOST'].includes(fix.label ?? '')) return null
  if (now - fix.at > FRESH_MS) return null
  if (fix.source === 'telemetry' && (useTelemetry.getState().drift ?? 0) > DRIFT_M) return null
  return trackPointFor([fix.x, fix.y, fix.z], fix.at)
}

function add(ore: Ore, fix: ReturnType<typeof spot> & object, now: number) {
  const { containerId, localKm } = fix
  const body = containerId ? getBody(containerId) : undefined
  if (!body || !localKm) return say('Not logged: get close to the ground first')
  if (!ore.places.some((p) => p.id === body.id && p.system === system())) return say(`Not logged: no ${ore.name} on ${body.name}`)
  const { finds } = useOreFinds.getState()
  const here = finds.filter((f) => f.ore === ore.name && f.bodyId === body.id && f.system === system())
  if (here.some((f) => Math.hypot(...f.localKm.map((v, i) => v - localKm[i])) * 1000 < SAME_ROCK_M)) return say(`${ore.name} already logged here`, true)
  if (save([...finds, { ore: ore.name, system: system(), bodyId: body.id, localKm, at: now }])) {
    say(`${ore.name} logged · ${here.length + 1} on ${body.name}`, true)
  }
}

const chosen = async () => (await loadOres()).ores.find((o) => o.name === useOverlayStore.getState().ore)

/** Save the chosen ore at the player's position. */
export async function logOre(now = Date.now()) {
  const { oreMap, set } = useOverlayStore.getState()
  const ore = await chosen().catch(() => undefined)
  if (!ore) return nextOre()
  if (!oreMap) {
    // The card did not show which ore this would be.
    set({ oreMap: true })
    return say(`Ore: ${ore.name}. Press again to log it`)
  }
  const fix = spot(useNavStore.getState().player, now)
  if (fix) return add(ore, fix, now)
  useOreFinds.setState({ waiting: { ore: ore.name, at: now } })
  say('Waiting for a position: use /showlocation', false, WAIT_MS)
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
  useOreFinds.setState({ waiting: null })
  say(`Ore: ${next}`, true)
}

export function undoFind() {
  const { finds } = useOreFinds.getState()
  const last = finds.at(-1)
  if (last && save(finds.slice(0, -1))) say(`Removed the last ${last.ore}`, true)
}

export function clearFinds(ore: string) {
  return save(useOreFinds.getState().finds.filter((f) => f.ore !== ore))
}

/** Finishes a waiting press when a position arrives, until the returned function is called. */
export function startOreFinds() {
  return useNavStore.subscribe((s, prev) => {
    const { waiting } = useOreFinds.getState()
    if (!waiting || !s.player || s.player === prev.player) return
    const now = Date.now()
    if (now - waiting.at > WAIT_MS) return useOreFinds.setState({ waiting: null })
    const fix = spot(s.player, now)
    if (!fix || s.player.at < waiting.at) return
    useOreFinds.setState({ waiting: null })
    void loadOres().then(({ ores }) => {
      const ore = ores.find((o) => o.name === waiting.ore)
      if (ore) add(ore, fix, now)
    })
  })
}

/** Finds of one ore on one world of the system on screen. */
export function useFindsAt(ore: string | undefined, bodyId: string) {
  const finds = useOreFinds((s) => s.finds)
  const systemId = useSystemStore((s) => s.systemId)
  return useMemo(() => finds.filter((f) => f.ore === ore && f.bodyId === bodyId && f.system === systemId), [finds, ore, bodyId, systemId])
}
