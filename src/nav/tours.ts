import { findShip } from '@/data/ships'
import { getBody, getDataVersion, getQtMarkers, distanceMeters, inSystem } from '@/data/stanton'
import { bearingTo, currentGlobalPosition, localKmToGlobal } from './frames'
import { isHostile } from './hostile'
import { toSurfaceM } from './liveNav'
import { OUTPOST_MOST, SLOT_MS, canJump, dice, etaIn, fuelStopsS, gatePay, gentleS, loadS, pathOf, pointsFor, seatsFor, slotAt, stopOf, unloadS, LEAVE_S, LAND_S, TYPICAL_CRUISE, type Cabin, type Node, type Port, type PortKind, type Shown } from './passengerFlights'
import { AHEAD_M, DOWN_TO, GATE_RANK, LOOK_S, SIGHT_M, STAY_M, type Offer, type Sight, type Way } from './passengers'
import type { Drive } from './routePlan'

/**
 * Sightseeing flights: from a port past a few sights and back to it. Every sight is a place that is already on the
 * map, so its position is the map's. What is said of it comes from the notes of starmap.space or the sightseeing guide
 * of the Star Citizen Wiki, in our own words. A sight known by its name alone says no more than that.
 * In Nyx only whole worlds and places a jump leads to are sights: the angle of Nyx I is unknown, so no place on its ground can be found.
 * The same goes for Fuego, which is a sight as a whole.
 *
 * How to fly past each sight is ours to choose, and not tried in the game. Over Crusader there is no ground to measure
 * a height from, and out in space the game gives no heading either, so nothing is asked there that can't be told.
 */
export type Tour = { id: string; name: string; /** Where its sights are, unless one names another system. Empty for a tour of several. */ system: string; sights: Sight[] }

/** From below the hill its point used to be on (by eye), along the canyon to the lake. All but the first are /showlocation by DayMan84, with the time the app noted for each. */
const CANYON_RIVER: Sight['course'] = [
  [-672.008, 740.669, 20.393],
  [-675.08, 737.921, 21.172],
  [-675.177, 737.863, 21.274],
  [-676.133, 737.017, 21.532],
  [-676.901, 736.305, 21.155],
  [-677.816, 735.36, 20.787],
  [-678.742, 734.591, 20.818],
  [-679.481, 733.935, 21.216],
  [-680.276, 733.133, 21.859],
  [-681.083, 732.391, 21.928],
  [-681.964, 731.565, 21.758],
  [-682.54, 731.022, 21.974],
  [-683.32, 730.32, 21.848],
  [-684.166, 729.432, 22.222],
]
/** Ours to choose. Nothing says on which side such a river is, so none is asked for. */
const RIVER_M = 20_000

const LIST: Tour[] = [
  { id: 'microtech-rivers', name: 'Rivers of microTech', system: 'stanton', sights: [
    { id: 'microtech__microtech-river-head', to: 'microtech__microtech-river-lake', name: 'The First River', about: 'The first river ever added to Star Citizen. It runs through green land for almost 14 km and ends in a lake.', pass: { height: 300, speed: 120, side: 'port' } },
    { id: 'microtech__river-2-the-canyon-river', name: 'The Canyon River', course: CANYON_RIVER, told: 'starboard', about: 'A river with canyon walls along its whole length.', pass: { height: 400, speed: 100 } },
    { id: 'microtech__dunboro', name: 'Dunboro', about: 'A settlement around the wreck of a Reclaimer, in river country. The nearest river is about 7 km away.', pass: { height: 500, speed: 120, side: 'port' } },
    { id: 'microtech__harper-s-point', name: "Harper's Point", about: 'A little river runs past here into a small lake.', pass: { height: 250, speed: 80, side: 'starboard' } },
  ] },
  { id: 'microtech-frontier', name: 'Cold frontier of microTech', system: 'stanton', sights: [
    { id: 'microtech__rayari-deltana-research-outpost', name: 'Rayari Deltana', about: 'A lonely research outpost of Rayari, a company that breeds plants for other worlds.', pass: { height: 300, speed: 100 } },
    { id: 'microtech__point-wain-emergency-shelter', name: 'Point Wain', about: 'An emergency shelter in the ice. The next one, Clear View, is almost 300 km away.', pass: { height: 250, speed: 80 } },
    { id: 'microtech__calhoun-pass-emergency-shelter', name: 'Calhoun Pass', about: 'An emergency shelter near the equator that players use as a racetrack.', pass: { height: 250, speed: 120 } },
  ] },
  { id: 'hurston-waters', name: 'Coast and rivers of Hurston', system: 'stanton', sights: [
    { id: 'hurston__weeping-cove', name: 'Weeping Cove', about: 'A cove on Calypso Island, with the old rig Ocean Forge 2 km away.', pass: { height: 300, speed: 100, side: 'starboard' } },
    { id: 'hurston__cutter-s-rig-ocean-forge', name: 'Cutter’s Rig', about: 'A settlement on a platform in the water, partly built from the wreck of a Reclaimer. Weeping Cove is 2.4 km away.', pass: { height: 250, speed: 80 } },
    { id: 'hurston__river-13', name: 'The Northern Rivers', wide: RIVER_M, about: 'One of a group of rivers in the north of Hurston.', pass: { height: 300, speed: 120 } },
    { id: 'hurston__river-1', name: 'The Polar River', wide: RIVER_M, about: 'A river close to the south pole.', pass: { height: 300, speed: 100 } },
  ] },
  { id: 'daymar-canyons', name: 'Canyons of Daymar', system: 'stanton', sights: [
    { id: 'daymar__javelin-wreck', name: 'UEES Flyssa', about: 'The wreck of a Javelin destroyer that came down in 2862. Players searched two weeks for it.', pass: { height: 250, speed: 80, side: 'port' } },
    { id: 'daymar__sand-cave-025', name: 'Mountain View', about: 'A hillside over a plain full of canyons, with a mountain range on the horizon.', pass: { height: 400, speed: 120, side: 'starboard' } },
    { id: 'daymar__sand-cave-013', name: 'The Giant Footprint', about: 'A hollow shaped like the footprint of a huge bird, among canyons and rocks.', pass: { height: 400, speed: 100, side: 'port' } },
  ] },
  { id: 'crusader-clouds', name: 'Clouds of Crusader', system: 'stanton', sights: [
    { id: 'crusader__empyrean-park', name: 'Empyrean Park', about: 'A platform high in the clouds of Crusader. Look out for stormwals.', pass: { speed: 100, side: 'starboard' } },
    { id: 'crusader__prospect-point', name: 'Prospect Point', about: 'A platform in the clouds of the far north.', pass: { speed: 120, side: 'port' } },
    { id: 'crusader__cloudrest-retreat', name: 'Cloudrest Retreat', about: 'A platform in the clouds along the equator.', pass: { speed: 100, side: 'starboard' } },
  ] },
  { id: 'crusader-legends', name: 'Legends of Crusader', system: 'stanton', sights: [
    { id: 'yela__bennyhenge', name: 'Benny Henge', about: 'A circle of vending machines hidden in the ring of Yela, and one of the oldest secrets of the game.', pass: { speed: 60 } },
    { id: 'daymar__covalex-shipping-hub-gundo', name: 'Covalex Hub Gundo', about: 'A wrecked shipping hub in orbit around Daymar.', pass: { speed: 60 } },
    { id: 'daymar__javelin-wreck', name: 'UEES Flyssa', about: 'The wreck of a Javelin destroyer that came down in 2862. Players searched two weeks for it.', pass: { height: 250, speed: 80, side: 'starboard' } },
    // The whole planet, as nobody knows where a stormwal will be.
    { id: 'crusader', name: 'Stormwals of Crusader', about: 'The home of the largest flying animals known. Dive into the clouds, best near Orison, and stay there. A sighting is never certain.', pass: { speed: 100 } },
  ] },
  { id: 'arccorp-moons', name: 'Moons of ArcCorp', system: 'stanton', sights: [
    { id: 'wala__samson-son-s-salvage-yard', name: 'Northern Crystal Fields', about: 'Blue-green crystals grow out of the ground all over Wala. This stop is by Samson & Son’s Salvage Yard.', pass: { height: 200, speed: 80, side: 'port' } },
    { id: 'wala__good-times-temple', name: 'Good Times Temple', about: 'More of the crystal ground of Wala, at a place with an odd name.', pass: { height: 300, speed: 100, side: 'starboard' } },
    { id: 'wala__shady-glen-farms', name: 'Shady Glen Farms', about: 'An independent farm on a moon with hardly any air, over 70 km from its next neighbor.', pass: { height: 250, speed: 80 } },
    { id: 'lyria__humboldt-mines', name: 'Humboldt Mines', about: 'A surface mine on Lyria, the ice moon of ArcCorp.', pass: { height: 300, speed: 100 } },
  ] },
  { id: 'stanton-grand', name: 'Grand tour of Stanton', system: 'stanton', sights: [
    { id: 'hurston__weeping-cove', name: 'Weeping Cove', about: 'A cove on Calypso Island on Hurston.', pass: { height: 300, speed: 100, side: 'port' } },
    { id: 'magda__sketto-rock', name: 'Sketto Rock', about: 'A natural platform on a mountain top of Magda with a wide view. Players liked it so much that the developers made it permanent.', pass: { height: 400, speed: 120, side: 'starboard' } },
    { id: 'yela__bennyhenge', name: 'Benny Henge', about: 'A circle of vending machines hidden in the ring of Yela.', pass: { speed: 60 } },
    { id: 'wala__samson-son-s-salvage-yard', name: 'Crystal Fields of Wala', about: 'Blue-green crystals grow out of the ground all over this moon.', pass: { height: 200, speed: 80, side: 'port' } },
    { id: 'microtech__microtech-river-head', to: 'microtech__microtech-river-lake', name: 'The First River', about: 'The first river ever added to Star Citizen, on microTech. It ends in a lake.', pass: { height: 300, speed: 120, side: 'port' } },
  ] },
  { id: 'pyro-iv-broken', name: 'Broken world of Pyro IV', system: 'pyro', sights: [
    { id: 'pyro-iv__fallow-field', name: 'The Stone Arches', about: 'Huge arches of stone around Fallow Field, in the red mountains. Nobody knows what made them.', pass: { height: 300, speed: 80, side: 'starboard' } },
    // On the map of its surface, this depot stands on the dark floor of the crater.
    { id: 'pyro-iv__dinger-s-depot', name: 'The Impact of Pyro IV', about: 'A crater so large that it can be seen from space, with rings of mountains around it. Dinger’s Depot stands inside.', pass: { height: 800, speed: 120 } },
    { id: 'pyro-iv__chawla-s-beach', name: "Chawla's Beach", about: 'An outpost named after a beach.', pass: { height: 250, speed: 100, side: 'port' } },
  ] },
  { id: 'pyro-v-moons', name: 'Scars and red seas', system: 'pyro', sights: [
    { id: 'pyro-v', name: 'Pyro V', about: 'The largest planet of Pyro, all gas and no ground. Dive into its clouds and stay there.', pass: { speed: 150 } },
    { id: 'adir__prophet-s-peak', name: 'The Obsidian Crack', about: 'A huge dark scar across the moon Adir, seen from Prophet’s Peak.', pass: { height: 500, speed: 120, side: 'port' } },
    { id: 'fairo__derelict-outpost-01', name: 'The Red Coast', about: 'The shore of the blood-red ocean that circles Fairo, with mountains around it.', pass: { height: 300, speed: 100, side: 'starboard' } },
    { id: 'fairo__feo-canyon-depot', name: 'Feo Canyon', about: 'A depot on Fairo named after a canyon.', pass: { height: 400, speed: 100, side: 'port' } },
    { id: 'fuego', name: 'Fuego', about: 'A cold moon named after fire, yellow and black from the iron and sulfur in its ground. Fly low over it, anywhere you like.', pass: { speed: 150 } },
  ] },
  { id: 'pyro-i-stone', name: 'Petrified Pyro I', system: 'pyro', sights: [
    { id: 'pyro-i__rock-cave-008', name: 'The Spikes', about: 'Petrified spikes of unknown origin rise from the ground here. The air is toxic and over 300 °C.', pass: { height: 250, speed: 80, side: 'port' } },
    { id: 'pyro-i__sand-cave-011', name: 'The Southern Spikes', about: 'More of the petrified spikes, on the other side of the plain.', pass: { height: 300, speed: 100, side: 'starboard' } },
  ] },
  { id: 'bloom-retreats', name: 'Retreats of Bloom', system: 'pyro', sights: [
    { id: 'bloom__the-golden-riviera', name: 'The Golden Riviera', about: 'An outpost on Bloom with the name of a holiday coast.', pass: { height: 250, speed: 100, side: 'starboard' } },
    { id: 'bloom__bueno-ravine', name: 'Bueno Ravine', about: 'An outpost named after a ravine.', pass: { height: 400, speed: 100, side: 'port' } },
  ] },
  { id: 'nyx-free', name: 'Free worlds of Nyx', system: 'nyx', sights: [
    { id: 'nyx-i', name: 'Nyx I', about: 'The green world of Nyx. Dive into its air and stay there, high above the ground.', pass: { speed: 150 } },
    // Over the pole of Delamar, so it is in the same spot however far the asteroid has turned.
    { id: 'delamar__om-1', name: 'The Glaciem Ring', about: 'A vast belt of rock, ice and dust around the star of Nyx. The stop is the orbital marker OM-1 of Delamar, its largest asteroid.', pass: { speed: 60 } },
    { id: 'delamar__levski', name: 'Levski', about: 'A free city in an old mine, dug into Delamar, the largest asteroid of the Glaciem Ring.', pass: { speed: 80 } },
    { id: 'space__people-s-service-station-alpha', name: 'People’s Service Station Alpha', about: 'A service station far out in the Keeger Belt.', pass: { speed: 60 } },
  ] },
  { id: 'three-stars', name: 'Three suns', system: '', sights: [
    { id: 'microtech__microtech-river-head', to: 'microtech__microtech-river-lake', system: 'stanton', name: 'The First River', about: 'The first river ever added to Star Citizen, on microTech in Stanton. It ends in a lake.', pass: { height: 300, speed: 120, side: 'port' } },
    { id: 'pyro-v', system: 'pyro', name: 'Pyro V', about: 'The largest planet of Pyro, all gas and no ground. Dive into its clouds and stay there.', pass: { speed: 150 } },
    { id: 'delamar__levski', system: 'nyx', name: 'Levski', about: 'A free city in an old mine on Delamar, in the Glaciem Ring of Nyx.', pass: { speed: 80 } },
  ] },
]
/** Every sight says which system it is in. */
export const TOURS: Tour[] = LIST.map((t) => ({ ...t, sights: t.sights.map((s) => ({ ...s, system: s.system ?? t.system })) }))
const systemOf = (o: Pick<Offer, 'from'>, s: Pick<Sight, 'system'>) => s.system ?? o.from.system

/** A tour taken on an older version, with what its sights ask for now. */
export function refreshed(o: Offer): Offer {
  const now = TOURS.find((t) => t.id === o.tour?.id)?.sights
  return o.tour && now ? { ...o, tour: { ...o.tour, sights: o.tour.sights.map((s) => now.find((n) => n.id === s.id) ?? s) } } : o
}

/** Whether a ship is a luxury, touring or exploration ship with seats for guests. */
export const isTourer = (cabins: Cabin[], ship: { key: string; name: string }) => Boolean((findShip(cabins, ship.key) ?? findShip(cabins, ship.name))?.touring)

/** Ours to choose: coming down to a sight, and climbing away from it, for a typical ship. */
const DOWN_S = 90
const UP_S = 60

type Point = [number, number, number]
const nearest = new Map<string, number>()
/** How far the player has to fly by hand from the last marker a jump can end at. */
function handM(sight: string, at: number) {
  const key = `${getDataVersion()}|${sight}`
  let m = nearest.get(key)
  if (m == null) {
    const place = getBody(sight)
    if (!place) return 0
    const here = currentGlobalPosition(place, at)
    // The game's star map leads to every station, also where our data does not say so.
    m = place.qtMarker || place.poiType === 'RestStop' ? 0 : Math.min(...getQtMarkers().map((p) => Math.max(0, distanceMeters(here, currentGlobalPosition(p, at)) - (p.kind === 'planet' || p.kind === 'moon' ? (p.radiusKm ?? 0) * 1000 : 0))))
    if (nearest.size > 500) nearest.clear()
    nearest.set(key, m)
  }
  return m
}

/** The whole round in metres and in seconds, take-off to landing. Null when the map lacks a sight. */
export function roundOf(port: Port, sights: Pick<Sight, 'id' | 'system'>[], drive: Drive, at: number, home: string): { metres: number; etaS: number; gates: number } | null {
  const places = sights.flatMap((s): Node[] => {
    const system = s.system ?? home
    return inSystem(system, () => { const place = getBody(s.id); return place && [{ system, place, handM: handM(s.id, at) }] }) ?? []
  })
  if (!places.length || places.length < sights.length) return null
  const start = { system: home, place: port.place }, way = pathOf([start, ...places, start], drive, at)
  if (!way) return null
  const { metres, gates } = way
  let s = way.s + fuelStopsS(metres, drive, gates)
  s += (LEAVE_S[port.kind] + LAND_S[port.kind] + sights.length * (DOWN_S + UP_S)) * (TYPICAL_CRUISE / drive.cruise) + sights.length * LOOK_S
  return { metres, gates, etaS: Math.ceil((s + gentleS(s)) / 10) * 10 }
}

/** The flight time of a flight already taken, in another ship. */
export function etaFor(o: Offer, port: Port | undefined, drive: Drive, at: number) {
  return o.tour ? port && roundOf(port, o.tour.sights, drive, at, o.from.system)?.etaS : etaIn(o, drive, at)
}

/** John wants tours to pay a lot more than standard flights. How much is ours: 3 times as much with two sights, and half as much again for each one more. */
export const tourPay = (sights: number) => 2 + 0.5 * sights

export type ListedTour = Offer & { tour: NonNullable<Offer['tour']>; /** Sights the fog hides, whose names stay secret until the tour is taken. */ hidden: string[]; kind: PortKind }

const SIGHTS_LEAST = 2
/** Tours without the sights in hostile territory. One that has too few left is not offered. */
const safe = (tours: Tour[]) => tours.flatMap((t) => {
  const sights = t.sights.filter((s) => inSystem(s.system!, () => {
    const place = getBody(s.id)
    return !place || !isHostile(place)
  }))
  return sights.length >= SIGHTS_LEAST && (t.system || sights.length === t.sights.length) ? [{ ...t, sights }] : []
})
/** The tours that stay in a system. */
export const safeTours = (system: string): Tour[] => safe(TOURS.filter((t) => t.system === system))

/** The orders in which a round can go. In one system that is there and back, and through gates it may also begin anywhere. */
const ordersOf = (t: Tour) => (t.system ? [t.sights] : t.sights.map((_, i) => [...t.sights.slice(i), ...t.sights.slice(0, i)])).flatMap((s) => [s, [...s].reverse()])

/** The tours that leave from a port, shortest first. Every port offers all of its system, and with the rank for it those of the others, behind the jump gates. */
export function toursAt(port: Port, o: { room: number; rank: number; system: string; now: number; drive: Drive; taken?: string[]; shown?: Shown; /** Asked with the map of that system in place. */ shownIn?: (system: string, p: Parameters<Shown>[0]) => boolean }): ListedTour[] {
  const slot = slotAt(o.now), at = slot * SLOT_MS
  const limit = Math.min(seatsFor(o.room, o.rank), port.kind === 'outpost' ? OUTPOST_MOST : Infinity)
  if (limit < 1) return []
  const far = o.rank >= GATE_RANK && canJump(o.drive) ? safe(TOURS.filter((t) => t.system !== o.system)) : []
  const seen = (s: Sight) => inSystem(s.system!, () => (s.system === o.system ? o.shown?.(getBody(s.id)!) : o.shownIn?.(s.system!, getBody(s.id)!)) ?? true)
  return [...safeTours(o.system), ...far].flatMap((t) => {
    const id = `${port.place.id}|${slot}|tour:${t.id}`
    if (o.taken?.includes(id)) return []
    // The other way round when that is shorter, by the place the round starts from.
    const ways = ordersOf(t).flatMap((sights) => {
      const round = roundOf(port, sights, o.drive, at, o.system)
      return round ? [{ sights, ...round }] : []
    }).sort((a, b) => a.etaS - b.etaS)
    if (!ways.length) return []
    const { sights, metres, etaS, gates } = ways[0]
    const passengers = Math.max(1, Math.round(limit * (0.4 + 0.6 * dice(id)())))
    const standard = pointsFor(passengers, metres) * gatePay(gates)
    const home = stopOf(port, o.system)
    return [{
      id, from: home, to: home, passengers, metres, etaS, loadS: loadS(passengers), unloadS: unloadS(passengers),
      points: Math.round(standard * tourPay(sights.length)), standard: Math.round(standard),
      tour: { id: t.id, name: t.name, sights }, kind: port.kind, ...(gates ? { gates } : {}),
      hidden: sights.filter((s) => !seen(s)).map((s) => s.id),
    }]
  }).sort((a, b) => Number(Boolean(a.gates)) - Number(Boolean(b.gates)) || a.etaS! - b.etaS!)
}

/** Kilograms in a cubic meter. A guess: with this much air around it, a ship is in the clouds of a world. */
const CLOUD = 0.05
/** Ours to choose: this low over the ground a ship is at a world whose air is too thin for that, in metres. */
const LOW_M = 5000
/** How far above a world the pilot hears that it is next. */
const WORLD_AHEAD_M = 300_000
const isWorld = (p: { kind: string } | undefined) => p?.kind === 'planet' || p?.kind === 'moon'
/** Sights that are a whole world. The game says which world a ship is at and how thick the air is, so no position is needed. */
export function worldsAround(o: Offer, worldId: string | undefined, density = 0, radar = -1): number[] {
  if (!worldId || (density < CLOUD && !(radar >= 0 && radar <= LOW_M))) return []
  return (o.tour?.sights ?? []).flatMap((s, i) => (s.id === worldId && isWorld(getBody(s.id)) ? [i] : []))
}

/** The part of a sight that is closest to the ship: somewhere along a long one, or its only point. */
function closest(s: Pick<Sight, 'id' | 'to' | 'course'>, pos: Point, at: number): Point | null {
  const place = getBody(s.id), end = s.to ? getBody(s.to) : undefined, world = place?.containerId ? getBody(place.containerId) : undefined
  if (!place) return null
  const points = s.course && world ? s.course.map((km) => localKmToGlobal(km, world, at)) : [place, ...(end ? [end] : [])].map((p) => currentGlobalPosition(p, at))
  let best = points[0]
  for (const [i, b] of points.slice(1).entries()) {
    const a = points[i], way = b.map((v, k) => v - a[k])
    const along = way.reduce((sum, v, k) => sum + v * (pos[k] - a[k]), 0) / (way.reduce((sum, v) => sum + v * v, 0) || 1)
    const share = Math.min(1, Math.max(0, along)), there = a.map((v, k) => v + way[k] * share) as Point
    if (distanceMeters(pos, there) < distanceMeters(pos, best)) best = there
  }
  return best
}

/** The sights a ship is close enough to look at, by their number on the tour. */
export function sightsNear(o: Offer, where: { system: string; pos: Point | null; at: number }, within = SIGHT_M): number[] {
  if (!o.tour || !where.pos) return []
  return o.tour.sights.flatMap((s, i) => {
    const there = where.system === systemOf(o, s) && closest(s, where.pos!, where.at)
    return there && distanceMeters(where.pos!, there) < within ? [i] : []
  })
}
/**
 * The sights a ship is at. One that was begun holds on for longer. A river goes on past its point, and who flies low and
 * slow in its reach has found it.
 */
export function sightsAt(o: Offer, where: Parameters<typeof sightsNear>[1], begun: (i: number) => boolean, flight?: { radar?: number; speed?: number }): number[] {
  const sights = o.tour?.sights ?? [], { radar = -1, speed = Infinity } = flight ?? {}
  return sights.flatMap((s, i) => {
    const low = s.wide && radar >= 0 && radar <= (s.pass?.height ?? 0) * DOWN_TO && speed <= (s.pass?.speed ?? 0) * DOWN_TO
    const within = Math.max(SIGHT_M, begun(i) ? STAY_M : 0, s.wide && (begun(i) || low) ? s.wide : 0)
    return sightsNear(o, where, within).includes(i) ? [i] : []
  })
}
/** Ours to choose: closer than this a ship is there, and slower than this it is not on its way. In metres, and metres a second. */
const THERE_M = 300
const COMING_MS = 10
/** How far each sight is, and which of them the ship is still getting closer to since the last look. A whole world is left out. */
export function approaching(o: Offer, where: Parameters<typeof sightsNear>[1], last?: { at: number; m: (number | null)[] }) {
  const m = (o.tour?.sights ?? []).map((s) => {
    const there = where.pos && where.system === systemOf(o, s) && !isWorld(getBody(s.id)) ? closest(s, where.pos, where.at) : null
    return there && distanceMeters(where.pos!, there)
  })
  const seconds = last ? (where.at - last.at) / 1000 : 0
  const coming = m.flatMap((d, i) => { const was = last?.m[i]; return d != null && was != null && d > THERE_M && seconds > 0 && (was - d) / seconds > COMING_MS ? [i] : [] })
  return { at: where.at, m, coming }
}
export const sightsAhead = (o: Offer, where: Parameters<typeof sightsNear>[1]) => [...sightsNear(o, where, AHEAD_M),
  ...(o.tour?.sights ?? []).flatMap((s, i) => (isWorld(getBody(s.id)) && (wayTo(o, i, where, undefined, 0)?.m ?? Infinity) < WORLD_AHEAD_M ? [i] : []))]

/** A map point is somewhere in a sight, not in the middle of it. A guess, in metres. */
const POINT_M = 100
/** The position may be off by this share of the distance to a sight. More, and the side it is on is a guess: a fifth is 11°. */
const SURE = 0.2
/**
 * Where each sight is from the nose of the ship, in degrees clockwise. Null for one whose side can't be told: without a
 * heading, or while the position has drifted too far since the last /showlocation. `driftM` is how far it may be off.
 */
export function bearingsOf(o: Offer, where: Parameters<typeof sightsNear>[1], heading: number | undefined, driftM: number | undefined): (number | null)[] {
  return (o.tour?.sights ?? []).map((s) => {
    const place = getBody(s.id), world = place?.containerId ? getBody(place.containerId) : undefined
    if (!world || !where.pos || where.system !== systemOf(o, s) || heading == null || driftM == null) return null
    const there = closest(s, where.pos, where.at)!
    if ((driftM + POINT_M) > SURE * distanceMeters(where.pos, there)) return null
    const to = bearingTo(where.pos, there, world, where.at)
    return to == null ? null : (to - heading + 360) % 360
  })
}

/** The way to one sight of a tour. Null while the position is unknown. */
export function wayTo(o: Offer, i: number, where: Parameters<typeof sightsNear>[1], heading: number | undefined, driftM: number | undefined): Way | null {
  const sight = o.tour?.sights[i], place = getBody(sight?.id ?? '')
  if (!sight || !place || !where.pos || driftM == null || where.system !== systemOf(o, sight)) return null
  const there = currentGlobalPosition(place, where.at), m = toSurfaceM(place, distanceMeters(where.pos, there))
  const world = place.containerId ? getBody(place.containerId) : undefined
  const bearing = world && heading != null && driftM < m / 2 ? bearingTo(where.pos, there, world, where.at) : null
  return { m, driftM, turn: bearing == null ? null : ((bearing - heading! + 540) % 360) - 180 }
}
/** Whether that is good enough to find the sight: off by less than a tenth of the way, or by less than one can see. */
export const findable = (w: Way | null) => Boolean(w && w.driftM <= Math.max(1000, w.m * 0.1))

/** What a sight asks of the pilot, in a few words. */
export const passText = (p: Sight['pass']) => (p ? [p.height && `${p.height} m up`, p.speed && `${p.speed} m/s`, p.side && `${p.side} side`].filter(Boolean).join(' · ') : '')
