import { distanceMeters, getBodies, getBody, getPois, getQtMarkers, type MapPlace } from '@/data/stanton'
import { currentGlobalPosition } from '@/nav/frames'

type Vec3 = [number, number, number]

const LONG_TRIP_M = 20_000_000_000

export type QtHop = {
  id: string
  name: string
  position: Vec3
  role: 'start' | 'qt' | 'approach' | 'detour' | 'final' | 'waypoint'
  distanceFromPrev: number
  qtMarker: boolean
  note?: string
  /** Why a chosen route stops here. */
  stop?: 'waypoint' | 'sight' | 'ore' | 'fuel'
}

export type QtObstruction = {
  bodyId: string
  bodyName: string
  fromName: string
  toName: string
  resolvedVia?: string
}

export type QtRoutePlan = {
  hops: QtHop[]
  totalDistance: number
  needsFinalApproach: boolean
  summary: string
  obstructions: QtObstruction[]
  computedAt: number
  /** Picked by the player in the route planner. It goes through their own waypoints too, and is kept until it is done. */
  chosen?: boolean
}

function asPos(p: { x: number; y: number; z: number } | Vec3): Vec3 {
  if (Array.isArray(p)) return p
  return [p.x, p.y, p.z]
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

function dot(a: Vec3, b: Vec3) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/** QT-blocking radius: body plus a margin for atmosphere / terrain. */
function blockRadiusM(body: MapPlace) {
  const km = body.radiusKm ?? (body.kind === 'moon' ? 250 : 1000)
  const margin = body.kind === 'star' ? 1.05 : 1.08
  return km * 1000 * margin
}

/** True when segment a→b enters the sphere (center c, radius r) strictly between its ends. */
function segmentHitsSphere(a: Vec3, b: Vec3, c: Vec3, r: number): boolean {
  const d = sub(b, a)
  const f = sub(a, c)
  const A = dot(d, d)
  if (A < 1) return false
  const B = 2 * dot(f, d)
  const C = dot(f, f) - r * r
  const disc = B * B - 4 * A * C
  if (disc <= 0) return false
  const s = Math.sqrt(disc)
  const t1 = (-B - s) / (2 * A)
  const t2 = (-B + s) / (2 * A)
  // Both ends are outside. A margin here, as a share of a jump across the system, would be wider than a whole planet.
  return (t1 > 0 && t1 < 1) || (t2 > 0 && t2 < 1)
}

function blockingBodies(): MapPlace[] {
  return getBodies().filter((b) => b.kind === 'planet' || b.kind === 'moon' || b.kind === 'star')
}

/** First body that obstructs a→b (ignores bodies an endpoint sits on, but still checks their far side). */
export function firstObstruction(a: Vec3, b: Vec3): MapPlace | null {
  let best: { body: MapPlace; d: number } | null = null
  for (const body of blockingBodies()) {
    const c = body.position
    const rBlock = blockRadiusM(body)
    const rSurface = (body.radiusKm ?? 0) * 1000
    const da = distanceMeters(a, c)
    const db = distanceMeters(b, c)
    // Endpoint resting on/near this body: test against the solid surface only.
    const endpointOnBody = da < rBlock * 1.02 || db < rBlock * 1.02
    const r = endpointOnBody ? rSurface * 0.97 : rBlock
    if (da < r || db < r) continue
    if (!segmentHitsSphere(a, b, c, r)) continue
    if (!best || da < best.d) best = { body, d: da }
  }
  return best?.body ?? null
}

function orbitalMarkersOf(bodyId: string, atMs: number) {
  return getPois()
    .filter((p) => p.kind === 'orbital-marker' && p.containerId === bodyId)
    .map((p) => ({ place: p, pos: currentGlobalPosition(p, atMs) }))
}

/** Closer than this, the player is at the marker already. */
const AT_MARKER_M = 60_000

/** The shortest way round a world by one of its orbital markers, or by two when the other side can't be seen from the first. */
function wayRound(body: MapPlace, from: Vec3, to: Vec3, atMs: number) {
  const oms = orbitalMarkersOf(body.id, atMs).filter((om) => distanceMeters(from, om.pos) > AT_MARKER_M)
  // Neighbouring markers see each other just over the horizon, closer to it than other lines are allowed.
  const between = (a: Vec3, b: Vec3) => !segmentHitsSphere(a, b, body.position, (body.radiusKm ?? 0) * 1000)
  const atMarker = orbitalMarkersOf(body.id, atMs).some((om) => distanceMeters(from, om.pos) <= AT_MARKER_M)
  const first = oms.map((om) => ({ om, clear: atMarker ? between(from, om.pos) : !firstObstruction(from, om.pos) }))
  const last = oms.map((om) => ({ om, clear: !firstObstruction(om.pos, to) }))
  const ways = [
    ...first.map((a, i) => ({ via: [a.om], clear: a.clear && last[i].clear })),
    ...first.flatMap((a) => last.flatMap((b) => (a.om !== b.om && a.clear && b.clear && between(a.om.pos, b.om.pos) ? [{ via: [a.om, b.om], clear: true }] : []))),
  ].map((w) => {
    const stops = [from, ...w.via.map((om) => om.pos), to]
    return { ...w, cost: stops.slice(1).reduce((sum, p, i) => sum + distanceMeters(stops[i], p), 0) }
  })
  return ways.sort((a, b) => Number(b.clear) - Number(a.clear) || a.via.length - b.via.length || a.cost - b.cost)[0]?.via ?? []
}

function hop(place: MapPlace, pos: Vec3, prev: Vec3, role: QtHop['role'], note: string): QtHop {
  return {
    id: place.id,
    name: place.name,
    position: pos,
    role,
    distanceFromPrev: distanceMeters(prev, pos),
    qtMarker: Boolean(place.qtMarker) || place.kind === 'orbital-marker',
    note,
  }
}

/**
 * QT route plan (Jericho / Valalol inspired):
 * 1) optional intermediate QT marker if it barely detours,
 * 2) final QT to the destination or the closest QT marker / OM above it,
 * 3) any leg that passes through a planet or moon is split at that body's best OM.
 */
export function planQtRoute(
  from: { x: number; y: number; z: number } | Vec3,
  destination: MapPlace,
  options?: { maxIntermediate?: number; atMs?: number },
): QtRoutePlan {
  const atMs = options?.atMs ?? Date.now()
  const start = asPos(from)
  const destPos = currentGlobalPosition(destination, atMs)
  const markers = getQtMarkers()
    .filter((m) => m.id !== destination.id)
    .map((m) => ({ m, pos: currentGlobalPosition(m, atMs) }))

  const hops: QtHop[] = [
    { id: 'you', name: 'You', position: start, role: 'start', distanceFromPrev: 0, qtMarker: false },
  ]

  const direct = distanceMeters(start, destPos)

  // Only long cross-system trips benefit from a stop-over (fuel / spool); short hops go direct.
  const intermediates = (direct < LONG_TRIP_M ? [] : markers)
    .filter(({ m }) => ['planet', 'moon', 'lagrange', 'station', 'qt'].includes(m.kind) || m.qtMarker)
    .map(({ m, pos }) => {
      const dStart = distanceMeters(start, pos)
      const dDest = distanceMeters(pos, destPos)
      return { m, pos, dStart, detour: dStart + dDest - direct, progress: direct - dDest }
    })
    .filter((c) => c.progress > direct * 0.25 && c.detour < direct * 0.08 && c.dStart > 2_000_000_000)
    .sort((a, b) => a.detour - b.detour || b.progress - a.progress)

  let prev = start
  for (const c of intermediates.slice(0, options?.maxIntermediate ?? 1)) {
    if (destination.qtMarker && distanceMeters(prev, destPos) < c.dStart * 1.1) break
    hops.push(hop(c.m, c.pos, prev, 'qt', 'Quantum hop'))
    prev = c.pos
  }

  // Non-QT destination: QT to whichever marker (QT point or OM of its body) is closest.
  if (!destination.qtMarker) {
    const candidates = [...markers]
    if (destination.containerId) {
      for (const om of orbitalMarkersOf(destination.containerId, atMs)) {
        candidates.push({ m: om.place, pos: om.pos })
      }
    }
    let best: { m: MapPlace; pos: Vec3; d: number } | null = null
    for (const c of candidates) {
      const d = distanceMeters(destPos, c.pos)
      if (!best || d < best.d) best = { ...c, d }
    }
    const alreadyCloser = best ? distanceMeters(prev, destPos) <= best.d * 1.05 : false
    if (best && best.d > 500 && !alreadyCloser && !hops.some((h) => h.id === best!.m.id)) {
      const isOm = best.m.kind === 'orbital-marker'
      hops.push(
        hop(
          best.m,
          best.pos,
          prev,
          'approach',
          isOm ? `QT to ${best.m.name}, then fly down` : 'Closest QT marker to destination',
        ),
      )
      prev = best.pos
    }
  }

  hops.push({
    id: destination.id,
    name: destination.name,
    position: destPos,
    role: destination.qtMarker ? 'qt' : 'final',
    distanceFromPrev: distanceMeters(prev, destPos),
    qtMarker: Boolean(destination.qtMarker),
    note: destination.qtMarker ? 'Quantum destination' : 'Final approach (no QT on target)',
  })

  // Obstruction pass over QT legs only (final sub-QT approach is flown manually).
  const obstructions: QtObstruction[] = []
  for (let i = 1; i < hops.length && obstructions.length < 4; i++) {
    const to = hops[i]
    if (to.role === 'final') continue
    const fromHop = hops[i - 1]
    const blocker = firstObstruction(fromHop.position, to.position)
    if (!blocker) continue
    const entry: QtObstruction = {
      bodyId: blocker.id,
      bodyName: blocker.name,
      fromName: fromHop.name,
      toName: to.name,
    }
    const via = wayRound(blocker, fromHop.position, to.position, atMs)
    if (via.length) {
      entry.resolvedVia = via.map((om) => om.place.name).join(', ')
      let last = fromHop.position
      hops.splice(i, 0, ...via.map((om) => {
        const added = hop(om.place, om.pos, last, 'detour', `${blocker.name} blocks the QT line · route via ${om.place.name}`)
        last = om.pos
        return added
      }))
      to.distanceFromPrev = distanceMeters(last, to.position)
      i += via.length
    }
    obstructions.push(entry)
  }

  const totalDistance = hops.reduce((sum, h) => sum + h.distanceFromPrev, 0)
  const needsFinalApproach = !destination.qtMarker
  const qtLegs = hops.filter((h) => h.role === 'qt' || h.role === 'approach' || h.role === 'detour').length
  let summary = needsFinalApproach
    ? `${qtLegs} QT jump(s), then fly to target`
    : `${Math.max(qtLegs, 1)} QT jump(s) to destination`
  if (obstructions.length) summary += ` · ${obstructions.length} obstruction(s) avoided`

  return { hops, totalDistance, needsFinalApproach, summary, obstructions, computedAt: atMs }
}

/** Resolve a waypoint id back to its map place, if any. */
export function placeForHop(id: string): MapPlace | undefined {
  return getBody(id)
}
