import { useMemo } from 'react'
import { create } from 'zustand'
import { SERVICE } from '@/store/dangerStore'
import { isHeld, useHolds } from '@/store/holdStore'
import { useFindsAt, useOreFinds, markFinds, usePatch, type OreFind } from '@/store/oreFindStore'
import { useOverlayStore } from '@/store/overlayStore'
import { useSystemStore } from '@/store/systemStore'
import { BATCH, REBUILD_MS, cellOf, readMap, type OreCell, type OreMap } from '../../server/ores'
import { isId } from '../../server/rules'

type Vec3 = [number, number, number]
/** A shaded place: how many finds it stands for, and whether it is this player's own. */
export type OreSpot = { localKm: Vec3; weight: number; mine: boolean }

const KEY = 'sc-nav-ore-sharing-v1'
const TICK_MS = 5 * 60_000
/** A patch can move ore, so finds from another one count for less. */
const OLD_PATCH = 0.5

type Saved = {
  /** A random number for this copy of the app. Not the one on PvP reports, so the two can't be matched. */
  reporter: string
  /** Finds taken back that the service still has to forget. */
  gone: string[]
}
type State = Saved & { map: OreMap | null }

function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '') as Saved
    return { reporter: isId(v.reporter) ? v.reporter : crypto.randomUUID(), gone: v.gone.filter(isId) }
  } catch {
    return { reporter: crypto.randomUUID(), gone: [] }
  }
}

export const useSharedOres = create<State>(() => ({ ...load(), map: null }))

function update(patch: Partial<State>) {
  useSharedOres.setState(patch)
  const { reporter, gone } = useSharedOres.getState()
  try { localStorage.setItem(KEY, JSON.stringify({ reporter, gone })) } catch { /* Tried again with the next change. */ }
}

async function call(path: string, body?: object) {
  const res = await fetch(SERVICE + path, {
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, reporter: useSharedOres.getState().reporter }) } : {}),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw Object.assign(new Error(`Ore service answered ${res.status}`), { status: res.status })
  return res.json() as Promise<unknown>
}

const waiting = () => useOreFinds.getState().finds.filter((f) => f.sent === false && f.id && !isHeld(f.id))

async function send() {
  while (useSharedOres.getState().gone.length) {
    const ids = useSharedOres.getState().gone.slice(0, BATCH)
    await call('/v1/ores/undo', { ids })
    update({ gone: useSharedOres.getState().gone.filter((id) => !ids.includes(id)) })
  }
  while (useOverlayStore.getState().shareOres && waiting().length) {
    const batch = waiting().slice(0, BATCH)
    const ids = new Set(batch.map((f) => f.id!))
    const now = Date.now()
    // Marked first: a find taken back while this is under way is then on the list of finds to forget.
    markFinds(ids, now)
    try {
      await call('/v1/ores', { finds: batch.map((f) => ({ id: f.id, ore: f.ore, system: f.system, body: f.bodyId, km: f.localKm, at: f.at, turns: f.turns, patch: f.patch, from: f.from })) })
    } catch (err) {
      // Refused for good, so they stay on this computer. Anything else is tried again later.
      markFinds(ids, (err as { status?: number }).status === 400 ? undefined : false)
      throw err
    }
  }
}

let fetched = 0
let busy: Promise<void> | null = null
let again = false

/** Sends what is waiting. Fetches everyone's finds while an ore is on the map, and then rarely: the free service has a daily limit. */
export function syncOres(): Promise<void> {
  if (!SERVICE) return Promise.resolve()
  if (busy) { again = true; return busy }
  busy = (async () => {
    do {
      again = false
      try {
        await send()
      } catch (err) {
        console.warn('Ore finds not shared yet', err)
      }
      const { oreMap, sharedOres } = useOverlayStore.getState()
      if (!oreMap || !sharedOres || Date.now() - fetched < REBUILD_MS) continue
      try {
        const map = readMap(await call('/v1/ores'))
        fetched = Date.now()
        useSharedOres.setState({ map })
      } catch (err) {
        console.warn('Ore finds of other players not loaded', err)
      }
    } while (again)
    // In the same step as the last look at `again`, so that no request falls between the two.
    busy = null
  })()
  return busy
}

/** Keeps finds shared until the returned function is called. */
export function startSharedOres() {
  if (!SERVICE) return () => undefined
  const stops = [
    useOreFinds.subscribe((s, prev) => {
      if (s.finds === prev.finds) return
      const kept = new Set(s.finds.map((f) => f.id))
      const gone = prev.finds.filter((f) => f.id && typeof f.sent === 'number' && !kept.has(f.id)).map((f) => f.id!)
      if (gone.length) update({ gone: [...useSharedOres.getState().gone, ...gone] })
      if (gone.length || s.finds.length > prev.finds.length) void syncOres()
    }),
    // Nobody cancelled in time.
    useHolds.subscribe((s, prev) => {
      if (s.items.length < prev.items.length && waiting().length) void syncOres()
    }),
    useOverlayStore.subscribe((s, prev) => {
      if ((s.oreMap && !prev.oreMap) || (s.sharedOres && !prev.sharedOres) || (s.shareOres && !prev.shareOres)) void syncOres()
    }),
  ]
  const tick = setInterval(() => void syncOres(), TICK_MS)
  void syncOres()
  return () => { stops.forEach((stop) => stop()); clearInterval(tick) }
}

const keyOf = (patch: string | undefined, cell: string) => `${patch} ${cell}`

/** This player's finds and everyone else's of one ore on one world, each find once. */
export function mergeSpots(mine: OreFind[], cells: OreCell[], built: number, patch: string | undefined): OreSpot[] {
  // The service counts this player too, once in each cell.
  const counted = new Set(mine.filter((f) => typeof f.sent === 'number' && f.sent < built).map((f) => keyOf(f.patch, cellOf(f.localKm))))
  return [
    ...cells.flatMap((c) => {
      const players = c.players - (counted.has(keyOf(c.patch, c.cell)) ? 1 : 0)
      return players > 0 ? [{ localKm: c.km, weight: players * (c.patch === patch ? 1 : OLD_PATCH), mine: false }] : []
    }),
    ...mine.map((f) => ({ localKm: f.localKm, weight: 1, mine: true })),
  ]
}

const NONE: OreCell[] = []
export function useSpotsAt(ore: string | undefined, bodyId: string) {
  const mine = useFindsAt(ore, bodyId)
  const map = useSharedOres((s) => s.map)
  const on = useOverlayStore((s) => s.sharedOres)
  const system = useSystemStore((s) => s.systemId)
  const patch = usePatch()
  const cells = useMemo(() => (on && map ? map.cells.filter((c) => c.ore === ore && c.body === bodyId && c.system === system) : NONE), [on, map, ore, bodyId, system])
  return useMemo(() => mergeSpots(mine, cells, map?.built ?? 0, patch), [mine, cells, map, patch])
}

/** What other players found of one ore: places on the map, how many of those `covered` hides, and finds on worlds where they can't be placed yet. */
export function useSharedCount(ore: string, system?: string, covered?: (system: string, body: string, km: OreSpot['localKm']) => boolean) {
  const map = useSharedOres((s) => s.map)
  const on = useOverlayStore((s) => s.sharedOres)
  const finds = useOreFinds((s) => s.finds)
  const patch = usePatch()
  return useMemo(() => {
    const here = <T extends { ore: string; system: string }>(list: T[] | undefined) => (on && list ? list.filter((c) => c.ore === ore && (!system || c.system === system)) : [])
    const worlds = new Map<string, OreCell[]>()
    for (const c of here(map?.cells)) worlds.set(`${c.system}/${c.body}`, [...(worlds.get(`${c.system}/${c.body}`) ?? []), c])
    // Merged as on the map, so that the numbers match it.
    const spots = [...worlds.values()].flatMap((cells) => {
      const { system: s, body } = cells[0]
      return mergeSpots(finds.filter((f) => f.ore === ore && f.system === s && f.bodyId === body), cells, map?.built ?? 0, patch).filter((p) => !p.mine).map((p) => ({ system: s, body, km: p.localKm }))
    })
    const unplaced = here(map?.unplaced)
    return { places: spots.length, hidden: covered ? spots.filter((p) => covered(p.system, p.body, p.km)).length : 0, worlds: new Set(spots.map((p) => `${p.system}/${p.body}`)).size, unplaced: unplaced.reduce((n, c) => n + c.players, 0), unplacedOn: unplaced.map((c) => c.body) }
  }, [on, map, ore, system, covered, finds, patch])
}
