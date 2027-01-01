import { findShip } from '@/data/ships'
import { getBody, getDataVersion, getQtMarkers, distanceMeters } from '@/data/stanton'
import { bearingTo, currentGlobalPosition, localKmToGlobal } from './frames'
import { isHostile } from './hostile'
import { toSurfaceM } from './liveNav'
import { OUTPOST_MOST, SLOT_MS, dice, etaIn, gentleS, hopS, loadS, pointsFor, seatsFor, slotAt, stopOf, unloadS, LEAVE_S, LAND_S, TYPICAL_CRUISE, type Cabin, type Port, type PortKind, type Shown } from './passengerFlights'
import { AHEAD_M, DOWN_TO, LOOK_S, SIGHT_M, STAY_M, type Offer, type Sight, type Way } from './passengers'
import { REFUEL_S, type Drive } from './routePlan'

/**
 * Sightseeing flights: from a port past a few sights and back to it. Every sight is a place that is already on the
 * map, so its position is the map's. What is said of it comes from the notes of starmap.space or the sightseeing guide
 * of the Star Citizen Wiki, in our own words. A sight known by its name alone says no more than that. Nyx has none yet: the angle of Nyx I is unknown, and no jump ends in the Glaciem Ring.
 *
 * How to fly past each sight is ours to choose, and not tried in the game. Over Crusader there is no ground to measure
 * a height from, and out in space the game gives no heading either, so nothing is asked there that can't be told.
 */
export type Tour = { id: string; name: string; system: string; sights: Sight[] }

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

export const TOURS: Tour[] = [
  { id: 'microtech-rivers', name: 'Rivers of microTech', system: 'stanton', sights: [
    { id: 'microtech__microtech-river-head', to: 'microtech__microtech-river-lake', name: 'The First River', about: 'The first river ever added to Star Citizen. It runs through green land for almost 14 km and ends in a lake.', pass: { height: 300, speed: 120, side: 'port' } },
    { id: 'microtech__river-2-the-canyon-river', name: 'The Canyon River', course: CANYON_RIVER, told: 'starboard', about: 'A river with canyon walls along its whole length.', pass: { height: 400, speed: 100 } },
    { id: 'microtech__dunboro', name: 'Dunboro', about: 'A settlement around the wreck of a Reclaimer, in river country. The nearest river is about 7 km away.', pass: { height: 500, speed: 120, side: 'port' } },
    { id: 'microtech__harper-s-point', name: "Harper's Point", about: 'A little river runs past here into a small lake.', pass: { height: 250, speed: 80, side: 'starboard' } },
  ] },
  { id: 'hurston-waters', name: 'Coast and rivers of Hurston', system: 'stanton', sights: [
    { id: 'hurston__weeping-cove', name: 'Weeping Cove', about: 'A cove on Calypso Island, with the old rig Ocean Forge 2 km away.', pass: { height: 300, speed: 100, side: 'starboard' } },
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
  ] },
  { id: 'wala-crystals', name: 'Crystals of Wala', system: 'stanton', sights: [
    { id: 'wala__samson-son-s-salvage-yard', name: 'Northern Crystal Fields', about: 'Blue-green crystals grow out of the ground all over Wala. This stop is by Samson & Son’s Salvage Yard.', pass: { height: 200, speed: 80, side: 'port' } },
    { id: 'wala__good-times-temple', name: 'Good Times Temple', about: 'More of the crystal ground of Wala, at a place with an odd name.', pass: { height: 300, speed: 100, side: 'starboard' } },
  ] },
  { id: 'stanton-grand', name: 'Grand tour of Stanton', system: 'stanton', sights: [
    { id: 'hurston__weeping-cove', name: 'Weeping Cove', about: 'A cove on Calypso Island on Hurston.', pass: { height: 300, speed: 100, side: 'port' } },
    { id: 'magda__sketto-rock', name: 'Sketto Rock', about: 'A natural platform on a mountain top of Magda with a wide view. Players liked it so much that the developers made it permanent.', pass: { height: 400, speed: 120, side: 'starboard' } },
    { id: 'yela__bennyhenge', name: 'Benny Henge', about: 'A circle of vending machines hidden in the ring of Yela.', pass: { speed: 60 } },
    { id: 'wala__samson-son-s-salvage-yard', name: 'Crystal Fields of Wala', about: 'Blue-green crystals grow out of the ground all over this moon.', pass: { height: 200, speed: 80, side: 'port' } },
    { id: 'microtech__microtech-river-head', to: 'microtech__microtech-river-lake', name: 'The First River', about: 'The first river ever added to Star Citizen, on microTech. It ends in a lake.', pass: { height: 300, speed: 120, side: 'port' } },
  ] },
  { id: 'pyro-iv-arches', name: 'Arches of Pyro IV', system: 'pyro', sights: [
    { id: 'pyro-iv__fallow-field', name: 'The Stone Arches', about: 'Huge arches of stone around Fallow Field, in the red mountains. Nobody knows what made them.', pass: { height: 300, speed: 80, side: 'starboard' } },
    { id: 'pyro-iv__chawla-s-beach', name: "Chawla's Beach", about: 'An outpost named after a beach.', pass: { height: 250, speed: 100, side: 'port' } },
  ] },
  { id: 'pyro-v-moons', name: 'Scars and red seas', system: 'pyro', sights: [
    { id: 'pyro-v', name: 'Pyro V', about: 'The largest planet of Pyro, all gas and no ground. Dive into its clouds and stay there.', pass: { speed: 150 } },
    { id: 'adir__prophet-s-peak', name: 'The Obsidian Crack', about: 'A huge dark scar across the moon Adir, seen from Prophet’s Peak.', pass: { height: 500, speed: 120, side: 'port' } },
    { id: 'fairo__derelict-outpost-01', name: 'The Red Coast', about: 'The shore of the blood-red ocean that circles Fairo, with mountains around it.', pass: { height: 300, speed: 100, side: 'starboard' } },
    { id: 'fairo__feo-canyon-depot', name: 'Feo Canyon', about: 'A depot on Fairo named after a canyon.', pass: { height: 400, speed: 100, side: 'port' } },
  ] },
  { id: 'pyro-i-stone', name: 'Petrified Pyro I', system: 'pyro', sights: [
    { id: 'pyro-i__rock-cave-008', name: 'The Spikes', about: 'Petrified spikes of unknown origin rise from the ground here. The air is toxic and over 300 °C.', pass: { height: 250, speed: 80, side: 'port' } },
    { id: 'pyro-i__sand-cave-011', name: 'The Southern Spikes', about: 'More of the petrified spikes, on the other side of the plain.', pass: { height: 300, speed: 100, side: 'starboard' } },
  ] },
  { id: 'bloom-retreats', name: 'Retreats of Bloom', system: 'pyro', sights: [
    { id: 'bloom__the-golden-riviera', name: 'The Golden Riviera', about: 'An outpost on Bloom with the name of a holiday coast.', pass: { height: 250, speed: 100, side: 'starboard' } },
    { id: 'bloom__bueno-ravine', name: 'Bueno Ravine', about: 'An outpost named after a ravine.', pass: { height: 400, speed: 100, side: 'port' } },
  ] },
]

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
let version = -1
const nearest = new Map<string, number>()
/** How far the player has to fly by hand from the last marker a jump can end at. */
function handM(sight: string, at: number) {
  if (version !== getDataVersion()) {
    version = getDataVersion()
    nearest.clear()
  }
  let m = nearest.get(sight)
  if (m == null) {
    const place = getBody(sight)
    if (!place) return 0
    const here = currentGlobalPosition(place, at)
    m = place.qtMarker ? 0 : Math.min(...getQtMarkers().map((p) => Math.max(0, distanceMeters(here, currentGlobalPosition(p, at)) - (p.kind === 'planet' || p.kind === 'moon' ? (p.radiusKm ?? 0) * 1000 : 0))))
    nearest.set(sight, m)
  }
  return m
}

/** The whole round in metres and in seconds, take-off to landing. Null when the map lacks a sight. */
export function roundOf(port: Port, sights: Pick<Sight, 'id'>[], drive: Drive, at: number): { metres: number; etaS: number } | null {
  const places = sights.map((s) => getBody(s.id))
  if (!places.length || places.some((p) => !p)) return null
  const home = currentGlobalPosition(port.place, at)
  const stops: Point[] = [home, ...places.map((p) => currentGlobalPosition(p!, at)), home]
  let metres = 0, s = 0
  for (let i = 1; i < stops.length; i++) {
    metres += distanceMeters(stops[i - 1], stops[i])
    s += hopS(stops[i - 1], stops[i], drive, i <= sights.length ? handM(sights[i - 1].id, at) : 0)
  }
  if (drive.fullM) s += Math.floor(metres / drive.fullM) * (REFUEL_S + drive.readyS + drive.loss)
  s += (LEAVE_S[port.kind] + LAND_S[port.kind] + sights.length * (DOWN_S + UP_S)) * (TYPICAL_CRUISE / drive.cruise) + sights.length * LOOK_S
  return { metres, etaS: Math.ceil((s + gentleS(s)) / 10) * 10 }
}

/** The flight time of a flight already taken, in another ship. */
export function etaFor(o: Offer, port: Port | undefined, drive: Drive, at: number) {
  return o.tour ? port && roundOf(port, o.tour.sights, drive, at)?.etaS : etaIn(o, drive, at)
}

/** John wants tours to pay a lot more than standard flights. How much is ours: 3 times as much with two sights, and half as much again for each one more. */
export const tourPay = (sights: number) => 2 + 0.5 * sights

export type ListedTour = Offer & { tour: NonNullable<Offer['tour']>; /** Sights the fog hides, whose names stay secret until the tour is taken. */ hidden: string[]; kind: PortKind }

const SIGHTS_LEAST = 2
/** A system's tours without the sights in hostile territory. One that has too few left is not offered. */
export const safeTours = (system: string): Tour[] => TOURS.filter((t) => t.system === system).flatMap((t) => {
  const sights = t.sights.filter((s) => {
    const place = getBody(s.id)
    return !place || !isHostile(place)
  })
  return sights.length >= SIGHTS_LEAST ? [{ ...t, sights }] : []
})

/** The tours that leave from a port, shortest first. Every port offers all of its system. */
export function toursAt(port: Port, o: { room: number; rank: number; system: string; now: number; drive: Drive; taken?: string[]; shown?: Shown }): ListedTour[] {
  const slot = slotAt(o.now), at = slot * SLOT_MS
  const limit = Math.min(seatsFor(o.room, o.rank), port.kind === 'outpost' ? OUTPOST_MOST : Infinity)
  if (limit < 1) return []
  return safeTours(o.system).flatMap((t) => {
    const id = `${port.place.id}|${slot}|tour:${t.id}`
    if (o.taken?.includes(id)) return []
    // The other way round when that is shorter, by the place the round starts from.
    const ways = [t.sights, [...t.sights].reverse()].flatMap((sights) => {
      const round = roundOf(port, sights, o.drive, at)
      return round ? [{ sights, ...round }] : []
    }).sort((a, b) => a.etaS - b.etaS)
    if (!ways.length) return []
    const { sights, metres, etaS } = ways[0]
    const passengers = Math.max(1, Math.round(limit * (0.4 + 0.6 * dice(id)())))
    const standard = pointsFor(passengers, metres)
    const home = stopOf(port, o.system)
    return [{
      id, from: home, to: home, passengers, metres, etaS, loadS: loadS(passengers), unloadS: unloadS(passengers),
      points: Math.round(standard * tourPay(sights.length)), standard: Math.round(standard),
      tour: { id: t.id, name: t.name, sights }, kind: port.kind,
      hidden: sights.filter((s) => !(o.shown?.(getBody(s.id)!) ?? true)).map((s) => s.id),
    }]
  }).sort((a, b) => a.etaS! - b.etaS!)
}

/** Kilograms in a cubic meter. A guess: with this much air around it, a ship is in the clouds of a world. */
const CLOUD = 0.05
/** How far above a world the pilot hears that it is next. */
const WORLD_AHEAD_M = 300_000
const isWorld = (p: { kind: string } | undefined) => p?.kind === 'planet' || p?.kind === 'moon'
/** Sights that are a whole world. The game says which world a ship is at and how thick the air is, so no position is needed. */
export function worldsAround(o: Offer, worldId: string | undefined, density = 0): number[] {
  if (!worldId || density < CLOUD) return []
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
  if (!o.tour || !where.pos || where.system !== o.from.system) return []
  return o.tour.sights.flatMap((s, i) => {
    const there = closest(s, where.pos!, where.at)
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
    const there = where.pos && where.system === o.from.system && !isWorld(getBody(s.id)) ? closest(s, where.pos, where.at) : null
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
    if (!world || !where.pos || where.system !== o.from.system || heading == null || driftM == null) return null
    const there = closest(s, where.pos, where.at)!
    if ((driftM + POINT_M) > SURE * distanceMeters(where.pos, there)) return null
    const to = bearingTo(where.pos, there, world, where.at)
    return to == null ? null : (to - heading + 360) % 360
  })
}

/** The way to one sight of a tour. Null while the position is unknown. */
export function wayTo(o: Offer, i: number, where: Parameters<typeof sightsNear>[1], heading: number | undefined, driftM: number | undefined): Way | null {
  const place = getBody(o.tour?.sights[i]?.id ?? '')
  if (!place || !where.pos || driftM == null || where.system !== o.from.system) return null
  const there = currentGlobalPosition(place, where.at), m = toSurfaceM(place, distanceMeters(where.pos, there))
  const world = place.containerId ? getBody(place.containerId) : undefined
  const bearing = world && heading != null && driftM < m / 2 ? bearingTo(where.pos, there, world, where.at) : null
  return { m, driftM, turn: bearing == null ? null : ((bearing - heading! + 540) % 360) - 180 }
}
/** Whether that is good enough to find the sight: off by less than a tenth of the way, or by less than one can see. */
export const findable = (w: Way | null) => Boolean(w && w.driftM <= Math.max(1000, w.m * 0.1))

/** What a sight asks of the pilot, in a few words. */
export const passText = (p: Sight['pass']) => (p ? [p.height && `${p.height} m up`, p.speed && `${p.speed} m/s`, p.side && `${p.side} side`].filter(Boolean).join(' · ') : '')
