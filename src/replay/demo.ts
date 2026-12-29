import { getBody, getBodyPois, type MapPlace } from '@/data/stanton'
import { containerForPoint, globalToLocalKm, localKmToGlobal } from '@/nav/frames'
import { FLIGHT_FORMAT, FLIGHT_VERSION, spotOf, type Estimate, type FlightEvent, type SavedFlight, type Sample, type Vec } from '@/nav/flight'
import { add, compass, len, smooth, unit } from './track'

/** Goes with the flight everywhere its name is shown, as nobody flew it. */
export const DEMO_NAME = 'Demonstration flight'
export const DEMO_ID = 'demonstration'

/** Day at both ends. */
const START = Date.UTC(2026, 5, 14, 1, 30)

type Step = { t: number; global: Vec; speed: number; climb: number; heading: number; radar: number; landed: boolean }

/** Flies over a world by simple rules: a heading, a speed and a height above the ground for each moment. */
function leg(from: Vec, body: MapPlace, start: number, end: number, plan: (s: number) => { heading: number; speed: number; height: number }): Step[] {
  const out: Step[] = []
  let at = globalToLocalKm(from, body, START + start)
  const size = len(at)
  const hill = (km: Vec) => { const [x, y, z] = add([0, 0, 0], unit(km), size); return 0.12 * Math.sin(x * 0.9) * Math.cos(y * 0.7 + z) + 0.05 * Math.sin(z * 3.1) }
  const level = size - hill(at) - plan(0).height / 1000
  for (let t = start; t <= end; t += 250) {
    const s = (t - start) / 1000
    const { heading, speed, height } = plan(s)
    const step = (speed / 1000) * 0.25
    const up = unit(at)
    const moved = unit(add(at, compass(up, heading), step))
    const r = level + hill(moved) + height / 1000
    const next = moved.map((v) => v * r) as Vec
    out.push({ t, global: localKmToGlobal(next, body, START + t), speed: Math.hypot(speed, (r - len(at)) * 4000), climb: (r - len(at)) * 4000, heading: (heading + 360) % 360, radar: height, landed: speed === 0 && height <= 3 })
    at = next
  }
  return out
}

/**
 * A made-up flight from Daymar to Hurston, to try the replay without having flown. It has everything a real one can:
 * measured positions, estimates that drift from them, quantum travel, a hole in the recording and a hard landing.
 */
export function demoFlight(): SavedFlight {
  const daymar = getBody('daymar'), hurston = getBody('hurston')
  const from = daymar && getBodyPois('daymar').find((p) => p.name === 'Eager Flats Aid Shelter'), to = hurston && getBodyPois('hurston').find((p) => p.name === 'HDMS Edmond')
  if (!daymar || !hurston || !from?.localKm || !to?.localKm) throw Error('The map of Stanton is not loaded')
  const ground = (p: MapPlace, t: number) => localKmToGlobal(p.localKm!, getBody(p.containerId!)!, START + t)

  const out = leg(ground(from, 0), daymar, 0, 118_000, (s) => ({
    heading: 62 + 78 * smooth(s, 26, 38) - 105 * smooth(s, 52, 68) + 25 * smooth(s, 78, 88),
    speed: s < 12 ? 0 : 235 * smooth(s, 15, 34) + 700 * smooth(s, 84, 112),
    height: 2.5 + 32 * smooth(s, 9, 16) + 150 * smooth(s, 20, 34) - 105 * smooth(s, 44, 54) + 400 * smooth(s, 70, 82) + 46_000 * smooth(s, 82, 122),
  }))
  const jumpFrom = 124_000, jumpTo = 172_000
  const wait = out.at(-1)!
  const target = add(hurston.position, unit(add(wait.global, hurston.position, -1)), (hurston.radiusKm! + 60) * 1000)
  const jump: Step[] = []
  for (let t = wait.t + 250; t <= jumpTo + 6000; t += 500) {
    const k = smooth(t, jumpFrom, jumpTo)
    jump.push({ ...wait, t, global: add(wait.global, add(target, wait.global, -1), k), speed: 40, climb: 0, landed: false })
  }

  // The recording stops for a while on the way down, as when the game or the app is closed.
  const again = 372_000, down = again + 96_000
  // The start is moved until the landing is on the outpost.
  const approach = (s: number) => ({
    heading: 215 + 50 * smooth(s, 14, 30) - 32 * smooth(s, 48, 62),
    speed: 310 - 130 * smooth(s, 20, 50) - 180 * smooth(s, 56, 82),
    height: 2.5 + 2400 * (1 - smooth(s, 0, 46)) + 160 * (1 - smooth(s, 52, 84)) + 14 * (1 - smooth(s, 78, 87)),
  })
  let start = to.localKm as Vec
  for (let n = 0; n < 8; n++) {
    const end = leg(localKmToGlobal(start, hurston, START + again), hurston, again, down, approach).at(-1)!
    const miss = add(to.localKm, globalToLocalKm(end.global, hurston, START + end.t), -1)
    start = add(start, miss)
  }
  const landing = leg(localKmToGlobal(start, hurston, START + again), hurston, again, down, approach)
  const steps = [...out, ...jump, ...landing]

  const samples: Sample[] = [], fixes: SavedFlight['fixes'] = []
  const events: FlightEvent[] = [
    { t: 0, type: 'ship', name: 'Drake Cutlass Black' }, { t: 0, type: 'place', id: '', name: from.name }, { t: 9250, type: 'takeoff' },
    { t: 24_000, type: 'place', id: '', name: 'Daymar' }, { t: jumpFrom, type: 'jump-start', to: 'Hurston' }, { t: jumpTo, type: 'jump-end' },
    { t: jumpTo + 1000, type: 'place', id: '', name: 'Hurston' }, { t: again, type: 'gap', ms: again - jumpTo - 6000 },
    { t: again + 74_000, type: 'place', id: '', name: to.name }, { t: again + 88_000, type: 'landing' },
  ]
  const fixAt = [2000, 41_000, 80_000, jumpTo + 3000, again + 1000, again + 34_000, again + 72_000, down - 2000]
  let since = 0, last = -Infinity
  for (const s of steps) {
    const world = containerForPoint(s.global)
    if (fixAt[fixes.length] <= s.t) { fixes.push({ t: s.t, spot: spotOf(s.global, START + s.t), source: 'showlocation' }); since = s.t }
    if (s.t - last < (s.radar < 2000 ? 250 : 1000)) continue
    last = s.t
    const jumping = s.t >= jumpFrom && s.t < jumpTo
    const age = (s.t - since) / 1000
    const drift = jumping ? 2e6 : 6 + age * 4
    // Wrong by a little more every second, like a real estimate between two fixes.
    const est: Estimate = {
      spot: spotOf(jumping || !world ? s.global : add(s.global, compass(unit(add(s.global, world.position, -1)), 20), s.landed ? 0 : age * 1.8), START + s.t),
      confidence: jumping ? 'QUANTUM' : age > 25 ? 'ESTIMATED' : 'TRACKING', drift,
    }
    const here = s.radar < 60_000 && !jumping && (s.t < jumpFrom || s.t >= again)
    samples.push({
      t: s.t, est, speed: Math.round(s.speed * 10) / 10, climb: here ? s.climb : undefined, altitude: here && world ? len(add(s.global, world.position, -1)) - world.radiusKm! * 1000 : undefined,
      radar: here ? s.radar : undefined, heading: here ? s.heading : undefined, ...(s.landed ? { landed: true as const } : {}), hull: s.t >= again + 88_000 ? 0.83 : 1,
    })
  }
  return { format: FLIGHT_FORMAT, version: FLIGHT_VERSION, id: DEMO_ID, name: DEMO_NAME, system: 'stanton', startedAt: START, endedAt: START + steps.at(-1)!.t, fixes, samples, events }
}
