import { create } from 'zustand'
import { formatDistance, getBody, registerPersonalLookup, type MapPlace } from '@/data/stanton'
import { globalOf } from '@/nav/danger'
import { currentGlobalPosition, isSurfaceOffset } from '@/nav/frames'
import { trackPointFor } from '@/nav/liveNav'
import { say } from '@/store/dangerStore'
import type { SurfacePick } from '@/store/mapToolsStore'
import { useNavStore } from '@/store/navStore'
import { useSystemStore } from '@/store/systemStore'
import { MOST, POINTS, divide, inSector, middleOf, readFile, readPlan, tidyStops, writeFile, type Member, type Plan, type Point, type PointKind, type Route, type Sector } from '../../server/ops'
import type { Km, Spot } from '../../server/rules'

/** Planned group operations. Everything here stays on this computer until the player exports a file. */

type Saved = { plans: Plan[]; /** The plan on the map. */ openId: string | null; /** Who the player is in each plan. */ me: Record<string, string> }
type State = Saved & { /** A file for a plan that is here already. */ incoming: Plan | null; /** The host's plan, while in someone else's session. */ live: Plan | null; /** The route that the next drag from its last stop goes on with. */ drawing: string | null }

const KEY = 'sc-nav-operations-v1'
/** Warn this close to a hazard. */
export const HAZARD_KM = 10
/** This close counts as being at a point. */
export const REACHED_KM = 2
/** The start of the id of a point or sector on the map. Shares the marker prefix, so routes and the camera treat it like one. */
const MARK = 'pin:op:'

function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '') as Saved
    const plans = v.plans.flatMap((p) => readPlan(p) ?? [])
    return { plans, openId: plans.some((p) => p.id === v.openId) ? v.openId : null, me: Object.fromEntries(Object.entries(v.me ?? {}).filter(([id, who]) => plans.some((p) => p.id === id && p.members.some((m) => m.id === who)))) }
  } catch {
    return { plans: [], openId: null, me: {} }
  }
}
export const useOps = create<State>(() => ({ ...load(), incoming: null, live: null, drawing: null }))
const hint = (text: string) => useNavStore.getState().setHint(text)
function save(patch: Partial<Saved>) {
  useOps.setState(patch)
  const { plans, openId, me } = useOps.getState()
  try { localStorage.setItem(KEY, JSON.stringify({ plans, openId, me })) } catch { hint('Could not save the operation: storage is full') }
}

export const openPlan = (s: State = useOps.getState()) => s.live ?? s.plans.find((p) => p.id === s.openId) ?? null
export const useOpenPlan = () => useOps(openPlan)
export const meIn = (s: Saved, plan: Plan | null): Member | null => plan?.members.find((m) => m.id === s.me[plan.id]) ?? null
export const useMe = () => useOps((s) => meIn(s, openPlan(s)))

export function newPlan() {
  const plan: Plan = { id: crypto.randomUUID(), name: 'New operation', briefing: '', startsAt: null, members: [], points: [], sectors: [], routes: [], zone: null, formation: null, savedAt: Date.now() }
  save({ plans: [plan, ...useOps.getState().plans], openId: plan.id })
}
export const showPlan = (id: string | null) => save({ openId: id })
export function deletePlan(id: string) {
  const { plans, openId, me } = useOps.getState()
  dropTargets(plans.find((p) => p.id === id)?.points.map((p) => p.id) ?? [], plans.find((p) => p.id === id)?.sectors.map((s) => s.id) ?? [])
  const { [id]: _gone, ...rest } = me
  save({ plans: plans.filter((p) => p.id !== id), openId: openId === id ? null : openId, me: rest })
}
export function change(patch: Partial<Plan>) {
  // Only the host changes the plan of a session.
  if (useOps.getState().live) return
  const { plans, openId } = useOps.getState()
  save({ plans: plans.map((p) => (p.id === openId ? { ...p, ...patch, savedAt: Date.now() } : p)) })
}
export const iAm = (memberId: string | null) => {
  const { me } = useOps.getState(), openId = openPlan()?.id
  if (!openId) return
  const { [openId]: _old, ...rest } = me
  save({ me: memberId ? { ...rest, [openId]: memberId } : rest })
}

// ---------------------------------------------------------------- people, points and sectors

export function addMember() {
  const plan = openPlan()
  if (!plan || plan.members.length >= MOST.members) return
  change({ members: [...plan.members, { id: crypto.randomUUID(), callsign: '', role: plan.members.length ? 'Scout' : 'Commander', task: '', sectors: [] }] })
}
export const changeMember = (id: string, patch: Partial<Member>) => change({ members: openPlan()!.members.map((m) => (m.id === id ? { ...m, ...patch } : m)) })
export const removeMember = (id: string) => change({
  members: openPlan()!.members.filter((m) => m.id !== id),
  routes: openPlan()!.routes.map((r) => ({ ...r, members: r.members.filter((m) => m !== id) })),
})

/** Where a right-click was: the ground under it, or the object itself. */
export function spotAt(place: MapPlace, surface?: SurfacePick): Spot {
  const system = useSystemStore.getState().systemId
  if (surface) return { system, body: surface.bodyId, km: surface.localKm }
  const host = place.containerId ? getBody(place.containerId) : undefined
  if (host && place.localKm && isSurfaceOffset(place.localKm, host)) return { system, body: host.id, km: place.localKm }
  return { system, body: null, km: currentGlobalPosition(place).map((v) => v / 1000) as Km }
}
let sendFind: ((point: Point) => void) | undefined
/** Where a member's finds go while they are in someone else's session. */
export function onLiveFind(send: (point: Point) => void) { sendFind = send; return () => { sendFind = undefined } }
/** Adds what a member found to the plan being hosted. */
export function addFound(planId: string, point: Point) {
  const { plans } = useOps.getState(), plan = plans.find((p) => p.id === planId)
  if (!plan || plan.points.length >= MOST.points || plan.points.some((p) => p.id === point.id)) return false
  save({ plans: plans.map((p) => (p === plan ? { ...p, points: [...p.points, point], savedAt: Date.now() } : p)) })
  return true
}
/** Keeps the host's plan after a session. */
export function keepPlan(plan: Plan) {
  useOps.setState({ live: null })
  importPlan(writeFile(plan))
}
export function addPoint(kind: PointKind, spot: Spot, name = '') {
  const plan = openPlan()
  if (!plan) return
  if (plan.points.length >= MOST.points) return hint(`An operation holds up to ${MOST.points} points`)
  const count = plan.points.filter((p) => p.kind === kind).length + 1
  const point: Point = { id: crypto.randomUUID(), kind, name: name || `${POINTS[kind]} ${count}`, note: '', ...spot }
  if (useOps.getState().live) return sendFind?.(point)
  change({ points: [...plan.points, point] })
  hint(`${point.name} added to ${plan.name}`)
}
export const changePoint = (id: string, patch: Partial<Point>) => change({ points: openPlan()!.points.map((p) => (p.id === id ? { ...p, ...patch } : p)) })
export function removePoint(id: string) {
  dropTargets([id], [])
  const plan = openPlan()!, points = plan.points.filter((p) => p.id !== id), known = new Set(points.map((p) => p.id))
  change({ points, routes: plan.routes.map((r) => ({ ...r, stops: tidyStops(r.stops, known) })).filter((r) => r.stops.length > 1) })
}

// ---------------------------------------------------------------- routes

/** Where a drawn line starts or ends. A place without a name gets one. */
export type RouteEnd = { spot: Spot; name: string }
/** Connects two places with a route. Places that are not in the plan yet become destinations. */
export function connect(from: RouteEnd, to: RouteEnd) {
  const { live, drawing } = useOps.getState(), plan = openPlan()
  if (!plan || live) return
  const points = [...plan.points]
  const idAt = ({ spot, name }: RouteEnd) => {
    const here = points.find((p) => p.system === spot.system && p.body === spot.body && Math.hypot(...p.km.map((v, i) => v - spot.km[i])) < 0.001)
    if (here) return here.id
    const point: Point = { id: crypto.randomUUID(), kind: 'destination', name: (name || `Destination ${points.filter((p) => p.kind === 'destination').length + 1}`).slice(0, MOST.name), note: '', ...spot }
    points.push(point)
    return point.id
  }
  const a = idAt(from), b = idAt(to)
  if (a === b) return
  if (points.length > MOST.points) return hint(`An operation holds up to ${MOST.points} points`)
  const nameOf = (id: string) => points.find((p) => p.id === id)!.name
  const old = plan.routes.find((r) => r.id === drawing && r.stops.at(-1) === a)
  if (old) {
    if (old.stops.length >= MOST.stops) return hint(`A route holds up to ${MOST.stops} stops`)
    change({ points, routes: plan.routes.map((r) => (r === old ? { ...r, stops: [...r.stops, b] } : r)) })
    return hint(`${old.name} goes on to ${nameOf(b)}`)
  }
  if (plan.routes.length >= MOST.routes) return hint(`An operation holds up to ${MOST.routes} routes`)
  let n = plan.routes.length + 1
  while (plan.routes.some((r) => r.name === `Route ${n}`)) n++
  const route: Route = { id: crypto.randomUUID(), name: `Route ${n}`, stops: [a, b], members: [] }
  change({ points, routes: [...plan.routes, route] })
  drawOn(route.id)
  hint(`${route.name}: ${nameOf(a)} to ${nameOf(b)}`)
}
/** Which route the next drag adds stops to. */
export const drawOn = (id: string | null) => useOps.setState({ drawing: id })
export const changeRoute = (id: string, patch: Partial<Route>) => change({ routes: openPlan()!.routes.map((r) => (r.id === id ? { ...r, ...patch } : r)) })
export const removeRoute = (id: string) => change({ routes: openPlan()!.routes.filter((r) => r.id !== id) })
/** Takes the last stop off a route. The point stays in the plan, and one stop is no route. */
export function dropLastStop(id: string) {
  const route = openPlan()!.routes.find((r) => r.id === id)!
  if (route.stops.length > 2) changeRoute(id, { stops: route.stops.slice(0, -1) })
  else removeRoute(id)
}
/** Puts a member on a route or takes them off it. Any number of members can share one. */
export function assignRoute(id: string, memberId: string, on: boolean) {
  const route = openPlan()!.routes.find((r) => r.id === id)!
  changeRoute(id, { members: [...route.members.filter((m) => m !== memberId), ...(on ? [memberId] : [])] })
}
export const callsign = (m: Member) => m.callsign || m.role
/** Follows a route of the plan, from its first stop. */
export function followRoute(route: Route) {
  const points = openPlan()!.points, stops = route.stops.map((id) => points.find((p) => p.id === id)!)
  if (!stops.every((p) => inThisSystem(p.system))) return
  useNavStore.getState().setRouteFromPlaces(stops.flatMap((p) => getBody(MARK + p.id) ?? []))
}

export function setZone(spot: Spot, radiusKm?: number) {
  change({ zone: { ...spot, radiusKm: radiusKm ?? openPlan()?.zone?.radiusKm ?? (spot.body ? 50 : 1000) } })
}

/** Splits a world into equal sectors, in place of the ones it had. */
export function divideWorld(body: MapPlace, count: number) {
  const plan = openPlan()
  if (!plan) return
  const others = plan.sectors.filter((s) => s.body !== body.id)
  if (others.length + count > MOST.sectors) return hint(`An operation holds up to ${MOST.sectors} sectors`)
  const system = useSystemStore.getState().systemId
  const old = plan.sectors.filter((s) => s.body === body.id).map((s) => s.id)
  dropTargets([], old)
  change({
    sectors: [...others, ...divide(count).map((d, i) => ({ id: crypto.randomUUID(), name: `${body.name} ${i + 1}`, system, body: body.id, ...d }))],
    members: plan.members.map((m) => ({ ...m, sectors: m.sectors.filter((id) => !old.includes(id)) })),
  })
}
export function clearSectors(bodyId: string) {
  const plan = openPlan()!
  const old = plan.sectors.filter((s) => s.body === bodyId).map((s) => s.id)
  dropTargets([], old)
  change({ sectors: plan.sectors.filter((s) => s.body !== bodyId), members: plan.members.map((m) => ({ ...m, sectors: m.sectors.filter((id) => !old.includes(id)) })) })
}
/** Gives a sector to one member, or to nobody. */
export function assign(sectorId: string, memberId: string | null) {
  change({ members: openPlan()!.members.map((m) => ({ ...m, sectors: [...m.sectors.filter((id) => id !== sectorId), ...(m.id === memberId ? [sectorId] : [])] })) })
}
/** Shares the sectors of the plan out over the surveyors, or over everyone when there are none. */
export function shareOut() {
  const { members, sectors } = openPlan()!
  const surveyors = members.filter((m) => m.role === 'Surveyor')
  const crew = surveyors.length ? surveyors : members
  if (!crew.length) return hint('Add people first')
  change({ members: members.map((m) => ({ ...m, sectors: sectors.filter((_, i) => crew[i % crew.length].id === m.id).map((s) => s.id) })) })
}

// ---------------------------------------------------------------- on the map

export const pointColor: Record<PointKind, string> = { rally: '#6ee7a0', destination: '#8aeaff', hazard: '#ff8f5a', deposit: '#c9a0ff', note: '#e6d08a' }
export const SECTOR_COLOR = '#8aa8ff'
export type Mark = MapPlace & { icon: PointKind | 'sector' }

/** A point as the map draws it, or null when its world is not on this map. */
export function markOf(p: Point): Mark | null {
  const at = globalOf(p, Date.now())
  if (!at) return null
  const body = p.body ? getBody(p.body) : undefined
  return {
    id: MARK + p.id, name: p.name || POINTS[p.kind], kind: 'poi', icon: p.kind, visualRadius: 0.00001, color: pointColor[p.kind], qtMarker: false, position: at, description: p.note || undefined,
    ...(body ? { containerId: body.id, containerName: body.name, localKm: p.km } : {}),
  }
}
export function markOfSector(s: Sector): Mark | null {
  const body = getBody(s.body)
  if (!body?.radiusKm) return null
  const km = middleOf(s, body.radiusKm)
  return { id: MARK + s.id, name: s.name, kind: 'poi', icon: 'sector', visualRadius: 0.00001, color: SECTOR_COLOR, qtMarker: false, containerId: body.id, containerName: body.name, localKm: km, position: globalOf({ system: s.system, body: s.body, km }, Date.now())! }
}
registerPersonalLookup(MARK, (id) => {
  const plan = openPlan(), system = useSystemStore.getState().systemId, own = id.slice(MARK.length)
  const point = plan?.points.find((p) => p.id === own && p.system === system)
  const sector = plan?.sectors.find((s) => s.id === own && s.system === system)
  return (point ? markOf(point) : sector ? markOfSector(sector) : null) ?? undefined
})

/** A route must not lead to something that is gone. */
function dropTargets(points: string[], sectors: string[]) {
  const nav = useNavStore.getState()
  for (const id of [...points, ...sectors].map((v) => MARK + v)) {
    if (nav.destination?.id === id) nav.setDestination(null)
    if (nav.waypoints.some((w) => w.id === id)) nav.removeWaypoint(id)
    if (nav.selectedBodyId === id) nav.setSelectedBodyId(null)
    if (nav.focusRequest?.id === id) nav.clearFocus()
  }
}
const inThisSystem = (system: string) => system === useSystemStore.getState().systemId || (hint('Open that star system first'), false)
export function goTo(item: Point | Sector) {
  if (!inThisSystem(item.system)) return
  const nav = useNavStore.getState()
  nav.setSelectedBodyId(MARK + item.id)
  // A sector is seen best with its whole world.
  if ('kind' in item) nav.requestFocus(MARK + item.id, { mode: 'site' })
  else nav.requestFocus(item.body)
}
export function routeTo(item: Point | Sector) {
  if (!inThisSystem(item.system)) return
  const place = getBody(MARK + item.id)
  if (place) useNavStore.getState().setDestinationFromPlace(place)
}
/** A route along every destination of the plan in this system, in order. */
export function routeAll() {
  const system = useSystemStore.getState().systemId
  const places = (openPlan()?.points ?? []).filter((p) => p.kind === 'destination' && p.system === system).flatMap((p) => getBody(MARK + p.id) ?? [])
  if (places.length) useNavStore.getState().setRouteFromPlaces(places)
}

// ---------------------------------------------------------------- files

const fileName = (plan: Plan) => `${plan.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-') || 'operation'}.operation.json`
export function exportPlan() {
  const plan = openPlan()
  if (!plan) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([writeFile(plan)], { type: 'application/json' }))
  a.download = fileName(plan)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
/** Takes in a file. Gives back what is wrong with it, or null. */
export function importPlan(text: string): string | null {
  const plan = readFile(text)
  if (typeof plan === 'string') return plan
  const here = useOps.getState().plans.find((p) => p.id === plan.id)
  if (here && JSON.stringify(readPlan(here)) !== JSON.stringify(plan)) useOps.setState({ incoming: plan })
  else save({ plans: here ? useOps.getState().plans : [plan, ...useOps.getState().plans], openId: plan.id })
  return null
}
/** What to do with a file for a plan that is here already. */
export function settle(how: 'replace' | 'both' | 'cancel') {
  const { incoming, plans, me } = useOps.getState()
  useOps.setState({ incoming: null })
  if (!incoming || how === 'cancel') return
  if (how === 'both') {
    const copy = { ...incoming, id: crypto.randomUUID(), name: `${incoming.name} (new)`.slice(0, MOST.name) }
    return save({ plans: [copy, ...plans], openId: copy.id })
  }
  const old = plans.find((p) => p.id === incoming.id)!
  const kept = new Set([...incoming.points, ...incoming.sectors].map((v) => v.id))
  dropTargets(old.points.map((p) => p.id).filter((id) => !kept.has(id)), old.sectors.map((s) => s.id).filter((id) => !kept.has(id)))
  const { [incoming.id]: who, ...rest } = me
  save({ plans: plans.map((p) => (p.id === incoming.id ? incoming : p)), openId: incoming.id, me: incoming.members.some((m) => m.id === who) ? me : rest })
}

const placeName = (spot: Pick<Spot, 'body' | 'system'>) => (spot.body ? getBody(spot.body)?.name ?? spot.body : 'in space')
/** The plan as text, to paste into a chat. */
export function briefingText(plan: Plan): string {
  const list = (title: string, rows: string[]) => (rows.length ? ['', title, ...rows.map((r) => `- ${r}`)] : [])
  const names = new Map([...plan.sectors, ...plan.points].map((s) => [s.id, s.name]))
  return [
    `OPERATION: ${plan.name}`,
    ...(plan.startsAt ? [`Starts: ${new Date(plan.startsAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`] : []),
    ...(plan.briefing ? ['', plan.briefing] : []),
    ...list('People', plan.members.map((m) => [`${m.callsign || 'Open place'}, ${m.role}`, m.task, m.sectors.map((id) => names.get(id)).join(', ')].filter(Boolean).join(' · '))),
    ...(Object.keys(POINTS) as PointKind[]).flatMap((kind) => list(`${POINTS[kind]}s`, plan.points.filter((p) => p.kind === kind).map((p) => [`${p.name} (${placeName(p)})`, p.note].filter(Boolean).join(' · ')))),
    ...list('Routes', plan.routes.map((r) => [`${r.name}: ${r.stops.map((id) => names.get(id)).join(', ')}`, plan.members.filter((m) => r.members.includes(m.id)).map(callsign).join(', ')].filter(Boolean).join(' · '))),
    ...(plan.zone ? ['', `Operational area: ${plan.zone.radiusKm} km around a point ${plan.zone.body ? `on ${placeName(plan.zone)}` : 'in space'}`] : []),
    ...(plan.formation ? ['', `Formation: ${plan.formation.shape}, ${formatDistance(plan.formation.spacingM)} apart`] : []),
  ].join('\n')
}

// ---------------------------------------------------------------- alerts, worked out on this computer only

/** What the player is near or inside: the area, hazards, points and their own sectors. */
export function nearby(plan: Plan, me: Member | null, global: Km, at: number, system: string) {
  const track = trackPointFor(global, at)
  const km = (spot: Spot) => {
    if (spot.system !== system) return Infinity
    const there = globalOf(spot, at)
    return there ? Math.hypot(...there.map((v, i) => v - global[i])) / 1000 : Infinity
  }
  return {
    outside: Boolean(plan.zone && km(plan.zone) > plan.zone.radiusKm),
    points: plan.points.filter((p) => km(p) <= (p.kind === 'hazard' ? HAZARD_KM : REACHED_KM)),
    sectors: track.localKm && track.containerId
      ? plan.sectors.filter((s) => me?.sectors.includes(s.id) && s.system === system && s.body === track.containerId && inSector(s, track.localKm!)) : [],
  }
}

let last: { plan: string; outside: boolean; known: Set<string> } | null = null
function watch() {
  const s = useOps.getState(), plan = openPlan(s), { player, ready } = useNavStore.getState()
  if (!plan) { last = null; return }
  if (!ready || !player || player.source === 'log' || player.source === 'manual' || ['APPROXIMATE', 'QUANTUM', 'LOST'].includes(player.label ?? '')) return
  const now = nearby(plan, meIn(s, plan), [player.x, player.y, player.z], player.at, useSystemStore.getState().systemId)
  const known = new Set([...now.points, ...now.sectors].map((v) => v.id))
  const before = last?.plan === plan.id ? last : null
  last = { plan: plan.id, outside: now.outside, known }
  const fresh = now.points.filter((p) => !before?.known.has(p.id))
  const hazard = fresh.find((p) => p.kind === 'hazard')
  // Only one line fits, so the most urgent goes first.
  if (hazard) return say(`Hazard nearby: ${hazard.name}`, false, 8_000)
  // Someone who opens a plan far away has not left its area.
  if (before && now.outside && !before.outside) return say(`You left the area of ${plan.name}`, false, 8_000)
  if (before && !now.outside && before.outside) return say(`You are in the area of ${plan.name}`, true)
  if (fresh.length) return say(`${POINTS[fresh[0].kind]}: ${fresh[0].name}${fresh[0].note ? ` · ${fresh[0].note}` : ''}`, true, 8_000)
  const sector = now.sectors.find((v) => !before?.known.has(v.id))
  if (sector) say(`You are in your sector, ${sector.name}`, true)
}
/** Watches where the player is in the open plan, until the returned function is called. */
export const startOps = () => useNavStore.subscribe((s, prev) => { if (s.player !== prev.player) watch() })
