import { getBodies, type MapPlace } from '@/data/stanton'
import { globalToLocalKm, latLonOf } from './frames'
import { advance } from './telemetry'

type Vec3 = [number, number, number]
const RAD = Math.PI / 180
const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180

/**
 * Stanton's light does not come from the exact middle of the system. That puts the sun north of the
 * equator, by about 13° at Hurston. Position from the game-file data published with VerseTime (metres).
 */
const LIGHT_OFFSET: Record<string, Vec3> = { 'stanton-star': [136_049_870, 1_294_427_400, 2_923_345_368] }
/** Worlds whose published rotation data disagree by more than a few degrees. */
export const UNSURE = new Set(['yela', 'adir', 'vuur'])
/** The sun is this far below the horizon when it is fully dark. */
const TWILIGHT_DEG = 6
/** How far ahead to look for a change of light. */
const AHEAD_S = 2 * 3600

function star() {
  return getBodies().find((b) => b.kind === 'star')
}

/** Where the light of the current system comes from, in global metres. */
export function sunPosition(): Vec3 {
  const s = star()
  const offset = LIGHT_OFFSET[s?.id ?? ''] ?? [0, 0, 0]
  return (s?.position ?? [0, 0, 0]).map((v, i) => v + offset[i]) as Vec3
}

/** Unit vector to the sun in the world's own turning frame. Null when its rotation is not known. */
export function sunDirection(body: MapPlace, at: number): Vec3 | null {
  if ((body.kind !== 'planet' && body.kind !== 'moon') || !body.rotationSpeedHours) return null
  const v = globalToLocalKm(sunPosition(), body, at)
  const r = Math.hypot(...v)
  return r ? (v.map((n) => n / r) as Vec3) : null
}

export type Sun = {
  /** Local solar time, 0–24. The sun is highest at 12. */
  clock: number
  elevationDeg: number
  /** Compass direction to the sun. At night it is the shortest way to daylight. */
  bearingDeg: number
  /** Any part of the sun is above the horizon, seen from this height. */
  up: boolean
  phase: 'Night' | 'Dawn' | 'Morning' | 'Midday' | 'Afternoon' | 'Dusk'
  /** Real seconds until sunrise or sunset for someone who stays put. Null where the sun never crosses the horizon. */
  changeS: number | null
  /** Sources disagree about this world, so times can be well off. */
  unsure: boolean
}

export function sunAt(localKm: Vec3, body: MapPlace, at: number): Sun | null {
  const sun = sunDirection(body, at)
  const radius = Math.hypot(...localKm)
  if (!sun || !radius) return null
  const { lat, lon } = latLonOf(localKm)
  const s = latLonOf(sun)
  // How far the sun has moved past its highest point.
  const hour = wrap(lon - s.lon)
  const [sinLat, cosLat] = [Math.sin(lat * RAD), Math.cos(lat * RAD)]
  const [sinDec, cosDec] = [Math.sin(s.lat * RAD), Math.cos(s.lat * RAD)]
  const elevationDeg = Math.asin(Math.max(-1, Math.min(1, sinLat * sinDec + cosLat * cosDec * Math.cos(hour * RAD)))) / RAD
  const bearing = Math.atan2(-Math.sin(hour * RAD) * cosDec, cosLat * sinDec - sinLat * cosDec * Math.cos(hour * RAD)) / RAD

  // The horizon drops as you climb, and the sun is a wide disc, so it shows before its centre does.
  const dip = Math.acos(Math.min(1, (body.radiusKm ?? radius) / radius)) / RAD
  const distanceKm = Math.hypot(...globalToLocalKm(sunPosition(), body, at))
  const disc = Math.asin(Math.min(1, (star()?.radiusKm ?? 0) / distanceKm)) / RAD
  const horizon = -(dip + disc)
  const up = elevationDeg > horizon

  const cosEdge = (Math.sin(horizon * RAD) - sinLat * sinDec) / (cosLat * cosDec)
  let changeS: number | null = null
  if (Math.abs(cosEdge) < 1) {
    const edge = Math.acos(cosEdge) / RAD
    const turn = up ? edge - hour : (((-edge - hour) % 360) + 360) % 360
    changeS = Math.max(0, turn / 360) * (body.rotationSpeedHours ?? 0) * 3600
  }
  const phase = up
    ? Math.abs(hour) < 15 ? 'Midday' : hour < 0 ? 'Morning' : 'Afternoon'
    : elevationDeg > horizon - TWILIGHT_DEG ? (hour < 0 ? 'Dawn' : 'Dusk') : 'Night'
  return { clock: (12 + hour / 15 + 24) % 24, elevationDeg, bearingDeg: (bearing + 360) % 360, up, phase, changeS, unsure: UNSURE.has(body.id) }
}

/**
 * Seconds until day turns to night, or night to day, if you keep this heading, speed and height.
 * Null when nothing changes within two hours. Slow or parked, this is simply sunset or sunrise.
 */
export function lightChangeS(localKm: Vec3, body: MapPlace, heading: number | null, speed: number | null, at: number) {
  const now = sunAt(localKm, body, at)
  if (!now) return null
  if (heading == null || !speed || speed < 5) return now.changeS != null && now.changeS <= AHEAD_S ? now.changeS : null
  const flight = { heading, speed, climb: 0, landed: false } as Parameters<typeof advance>[1]
  const step = 30
  let pos = localKm
  for (let t = 0; t < AHEAD_S; t += step) {
    const next = advance(pos, flight, step)
    if (sunAt(next, body, at + (t + step) * 1000)!.up !== now.up) {
      let [low, high] = [0, step]
      for (let i = 0; i < 5; i++) {
        const mid = (low + high) / 2
        if (sunAt(advance(pos, flight, mid), body, at + (t + mid) * 1000)!.up === now.up) low = mid
        else high = mid
      }
      return t + high
    }
    pos = next
  }
  return null
}

export function formatClock(sun: Sun) {
  const minutes = Math.floor(sun.clock * 60) % 1440
  return `${sun.unsure ? '~' : ''}${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/** "12 min" or "1h 05m". */
export function formatWait(seconds: number | null) {
  if (seconds == null) return '> 2h'
  const m = Math.floor(seconds / 60)
  return m < 1 ? '< 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}
