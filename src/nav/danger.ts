import { getBody } from '@/data/stanton'
import { localKmToGlobal } from '@/nav/frames'
import { trackPointFor } from '@/nav/liveNav'
import type { PlayerFix } from '@/store/navStore'
import { RADIUS_KM, isLive, levelOf, sameName, type Area, type Km, type Offender, type Spot } from '../../server/rules'

/** Warn this far outside an area, so there is time to turn round. */
export const WARN_KM = RADIUS_KM + 25
/** Far enough away that coming back is a new visit. */
export const LEFT_KM = RADIUS_KM + 50
/** A ship can cover too much ground after this for an old position to say where something happened. */
export const SPOT_MS = 120_000

export type Sample = { at: number; system: string; global: Km }
export type Near = { area: Area; km: number }

export const DANGER = { red: '#ff3b30', yellow: '#ffc21a' }

/** A position good enough to place a fight within an area's reach. */
export function sampleOf(fix: PlayerFix | null, system: string): Sample | null {
  if (!fix || fix.source === 'log' || fix.source === 'manual' || fix.label === 'QUANTUM' || fix.label === 'LOST') return null
  return { at: fix.at, system, global: [fix.x, fix.y, fix.z] }
}

/** Ground positions turn with their world. Anything else keeps its place in the star system. */
export function spotOf({ at, system, global }: Sample): Spot {
  const { containerId, localKm } = trackPointFor(global, at)
  return localKm && containerId ? { system, body: containerId, km: localKm } : { system, body: null, km: global.map((v) => v / 1000) as Km }
}

/** Where an area is now, in metres. Null when its world is not on this map. */
export function globalOf(spot: Spot, now: number): Km | null {
  if (!spot.body) return spot.km.map((v) => v * 1000) as Km
  const body = getBody(spot.body)
  return body ? localKmToGlobal(spot.km, body, now) : null
}

/** Areas within reach of the player, nearest first. */
export function areasNear(areas: Area[], here: Sample, now: number, withinKm = WARN_KM): Near[] {
  return areas.flatMap((area) => {
    if (area.system !== here.system || !isLive(area, now)) return []
    const at = globalOf(area, now)
    if (!at) return []
    const km = Math.hypot(...at.map((v, i) => v - here.global[i])) / 1000
    return km <= withinKm ? [{ area, km }] : []
  }).sort((a, b) => a.km - b.km)
}

const ago = (ms: number) => (ms < 60_000 ? 'just now' : ms < 3600_000 ? `${Math.floor(ms / 60_000)} min ago` : `${Math.floor(ms / 3600_000)} h ago`)
const times = (n: number) => (n === 1 ? 'reported once' : `reported ${n} times`)
/** What is known against a player. Names that players typed are only their word for it. */
export const record = (o: Pick<Offender, 'reports' | 'typed'>) => (o.reports ? times(o.reports) : `named by ${o.typed === 1 ? '1 player' : `${o.typed} players`}, unconfirmed`)

/** What to tell the player about the areas around them. */
export function describe(near: Near[], offenders: Offender[], now: number) {
  const level: 'red' | 'yellow' = near.some((n) => levelOf(n.area) === 'red') ? 'red' : 'yellow'
  const what = near.some((n) => n.area.kind === 'griefing') ? 'Griefing' : 'PvP'
  const last = Math.max(...near.map((n) => n.area.lastAt))
  const known = near.flatMap(({ area }) => (area.killer && offenders.find((o) => sameName(o.handle, area.killer))) || []).sort((a, b) => b.reports - a.reports || b.typed - a.typed)[0]
  return {
    level,
    title: level === 'red' ? `${what} reported here` : `${what} may be over`,
    detail: `${near[0].km < 1 ? 'Under 1' : Math.round(near[0].km)} km away · ${near.length === 1 ? '1 report' : `${near.length} reports`} · ${ago(now - last)}`,
    who: known ? `${known.handle}, ${record(known)}` : undefined,
  }
}
