import { useEffect, useState } from 'react'
import type { SystemId } from '@/data/systems'

export type MiningMethod = 'ship' | 'vehicle' | 'hand'
export type OrePlace = {
  id: string
  name: string
  system: SystemId
  /** A planet or moon, rather than an asteroid field. */
  world: boolean
  method: MiningMethod
  /** Percent of the rocks for this mining method whose main ore is this one. */
  share: number
  /** The wiki names the ore for this world, but not its share. `share` is 0 then. */
  listed?: true
  quality?: [number, number]
}
export type Ore = {
  name: string
  /** What the scanner reads for one rock. Hand-mined gems all share one value, and so do ground vehicle ones. */
  signature?: number
  /** Fewest and most rocks in a cluster. */
  cluster?: [number, number]
  places: OrePlace[]
}
export type OreData = { source: string; version: string; ores: Ore[] }

/** What to show for how common an ore is at a place. */
export const shareLabel = (p: Pick<OrePlace, 'share' | 'listed'>) => (p.listed ? 'listed' : `${p.share}%`)
/** An ore the wiki names for a world without its share. */
export const LISTED = '#d7dee6'
export const placeColor = (p: Pick<OrePlace, 'share' | 'listed'>, top: number) => (p.listed ? LISTED : heatColor(p.share / top))

export const METHOD_LABELS: Record<MiningMethod, string> = { ship: 'Ship', vehicle: 'Ground vehicle', hand: 'Hand' }

let loading: Promise<OreData> | null = null
let loaded: OreData | null = null

export function loadOres() {
  loading ??= fetch('/data/ores.json')
    .then((res) => {
      if (!res.ok) throw new Error(`Ore data: ${res.status}`)
      return res.json() as Promise<OreData>
    })
    .then((data) => (loaded = data))
    .catch((err) => {
      loading = null
      throw err
    })
  return loading
}

/** Ore locations, or null until they are read from disk. */
export function useOres() {
  const [data, setData] = useState(loaded)
  useEffect(() => {
    if (data) return
    let on = true
    loadOres().then((d) => on && setData(d), (err) => console.warn(err))
    return () => { on = false }
  }, [data])
  return data
}

/** Scanner readings for a cluster, which add up over its rocks. None for gems, whose clusters are too big to list. */
export function clusterReadings({ signature, cluster }: Pick<Ore, 'signature' | 'cluster'>) {
  if (!signature || !cluster || cluster[1] > 6) return []
  return Array.from({ length: cluster[1] - cluster[0] + 1 }, (_, i) => ({ rocks: cluster[0] + i, reading: signature * (cluster[0] + i) }))
}

/** Best share of this ore anywhere, which is the red end of the scale. */
export const topShare = (ore: Ore) => Math.max(...ore.places.map((p) => p.share))

const STOPS = [[44, 91, 255], [0, 200, 230], [60, 200, 90], [250, 200, 40], [255, 72, 40]]

/** Heat colour from blue (0) to red (1). */
export function heatColor(t: number) {
  const at = Math.min(Math.max(t, 0), 1) * (STOPS.length - 1)
  const i = Math.min(Math.floor(at), STOPS.length - 2)
  return `rgb(${STOPS[i].map((c, k) => Math.round(c + (STOPS[i + 1][k] - c) * (at - i))).join(', ')})`
}

export const HEAT_GRADIENT = `linear-gradient(90deg, ${STOPS.map((_, i) => heatColor(i / (STOPS.length - 1))).join(', ')})`
/** Worlds without the chosen ore. */
export const NO_ORE = '#3c444c'

/**
 * Ores that never spawn on a world's acidic ground (zone facts: star-compendium.com).
 * The ground itself is marked in public/data/ore-zones, see scripts/build-ore-zones.mjs.
 */
export const ACIDIC_ABSENT: Record<string, string[]> = {
  arial: ['Aluminum', 'Corundum', 'Hephaestanite', 'Ouratite', 'Quantainium', 'Tin'],
  hurston: ['Aluminum', 'Ouratite', 'Quantainium', 'Tin'],
}

/** True where only part of this world has the ore and we know which part. */
export const hasOreZones = (bodyId: string, ore: string) => ACIDIC_ABSENT[bodyId]?.includes(ore) ?? false

export function findOres(ores: Ore[], query: string) {
  const q = query.trim().toLowerCase().replace('aluminium', 'aluminum')
  return ores.filter((o) => o.name.toLowerCase().includes(q))
}

export function oresAt(ores: Ore[], system: string, id: string) {
  return ores
    .flatMap((o) => o.places.filter((p) => p.id === id && p.system === system).map((p) => ({ ...p, ore: o.name })))
    .sort((a, b) => b.share - a.share)
}
