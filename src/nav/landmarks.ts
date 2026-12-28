import { getBodies, type MapPlace } from '@/data/stanton'
import { firstObstruction } from './qtRoute'

type Vec3 = [number, number, number]
const DEG = 180 / Math.PI

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (v: Vec3) => { const d = Math.hypot(...v); return v.map((n) => n / d) as Vec3 }
/** Angle between two directions, exact also for very small ones. */
const angle = (a: Vec3, b: Vec3) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b)) * DEG

/** A world or star in the player's sky. */
export type Sight = {
  id: string
  name: string
  color: string
  toward: Vec3
  /** From its middle to its edge, in degrees. */
  sizeDeg: number
  /** Large enough to see by eye. Anything smaller needs its quantum marker on the ship's display. */
  visible: boolean
}

/** Smaller than this, a world is lost among the stars. */
const VISIBLE_DEG = 0.1

export function sightsFrom(here: Vec3): Sight[] {
  return getBodies().flatMap((body: MapPlace) => {
    if (!['planet', 'moon', 'star'].includes(body.kind) || !body.radiusKm) return []
    const gap = body.position.map((v, k) => v - here[k]) as Vec3
    const metres = Math.hypot(...gap)
    const radius = body.radiusKm * 1000
    const blocker = metres > radius ? firstObstruction(here, body.position) : null
    if (metres <= radius || (blocker && blocker.id !== body.id)) return []
    const sizeDeg = Math.asin(radius / metres) * DEG
    return [{ id: body.id, name: body.kind === 'star' ? 'the star' : body.name, color: body.color, toward: unit(gap), sizeDeg, visible: sizeDeg >= VISIBLE_DEG }]
  })
}

export type Finder = {
  /** The sky with the waypoint in the middle and both landmarks level. */
  view: { right: Vec3; up: Vec3; forward: Vec3 }
  left: Sight
  right: Sight
  /** How far across from the left landmark to the right one. Below 0 and above 1 are beyond them. */
  share: number
  /** Degrees above the line between them. */
  above: number
  text: [string, string]
}

/**
 * Says where a waypoint is by two worlds the player can see. It needs neither the ship's heading nor its roll:
 * once both landmarks are where the text puts them, the ship is turned the right way up.
 */
export function finder(toward: Vec3, sights: Sight[], skip?: string): Finder | null {
  let best: { a: Sight; b: Sight; cost: number } | null = null
  const usable = sights.filter((s) => s.id !== skip && angle(s.toward, toward) > 1 && angle(s.toward, toward) < 88)
  for (const [i, a] of usable.entries()) {
    for (const b of usable.slice(i + 1)) {
      const apart = angle(a.toward, b.toward)
      if (apart < 8 || apart > 150) continue
      const line = unit(cross(b.toward, a.toward))
      const off = Math.abs(Math.asin(Math.max(-1, Math.min(1, dot(line, toward)))) * DEG)
      const hidden = Number(!a.visible) + Number(!b.visible)
      const cost = angle(a.toward, toward) + angle(b.toward, toward) + 2 * off + 60 * hidden
      if (!best || cost < best.cost) best = { a, b, cost }
    }
  }
  if (!best) return null
  // Either could be the left one. Ships mostly fly with the system's north up, so that takes the least rolling.
  const flip = cross(best.b.toward, best.a.toward)[2] < 0
  const [left, right] = flip ? [best.b, best.a] : [best.a, best.b]
  const up = unit(cross(right.toward, left.toward))
  const along = cross(left.toward, up)
  const apart = angle(left.toward, right.toward)
  const above = Math.asin(Math.max(-1, Math.min(1, dot(up, toward)))) * DEG
  const from = Math.atan2(dot(along, toward), dot(left.toward, toward)) * DEG
  const share = from / apart
  // The view looks at the waypoint itself, with up as near to square with the line as it gets.
  const side = unit(cross(toward, up))
  const across = share < 0 ? `${Math.round(-from)}° LEFT OF ${left.name}`
    : share > 1 ? `${Math.round(from - apart)}° RIGHT OF ${right.name}`
    : `${Math.round(share * 100)}% ACROSS`
  const height = Math.abs(above) < 1.5 ? 'ON THE LINE' : `${Math.round(Math.abs(above))}° ${above > 0 ? 'ABOVE' : 'BELOW'}`
  return {
    view: { forward: toward, right: side, up: cross(side, toward) }, left, right, share, above,
    text: [`${left.name} LEFT, ${right.name} RIGHT`.toUpperCase(), `${across}, ${height}`.toUpperCase()],
  }
}
