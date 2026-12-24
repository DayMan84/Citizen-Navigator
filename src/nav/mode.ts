import type { Frame } from '../../electron/services/telemetry'
import { formatEta } from './liveNav'
import { airSource, currentWorld } from './telemetry'

/** What the player is doing, as far as the game's telemetry tells. */
export type Mode =
  | 'space' | 'flight' | 'landed' | 'quantum' | 'wormhole'
  | 'vehicle' | 'vehicle-planet'
  | 'foot-station' | 'foot-planet' | 'foot-ship' | 'eva' | 'seated'

export const MODE_LABELS: Record<Mode, string> = {
  space: 'SPACE', flight: 'FLIGHT', landed: 'LANDED', quantum: 'QUANTUM', wormhole: 'WORMHOLE',
  vehicle: 'VEHICLE', 'vehicle-planet': 'DRIVING',
  'foot-station': 'STATION', 'foot-planet': 'ON FOOT', 'foot-ship': 'ABOARD', eva: 'EVA', seated: 'SEATED',
}

/** Ground, gravlev and boat. Zero is a vehicle the game did not classify, which is treated as a ship. */
export const isGroundVehicle = (f: Frame) => f.vehicle != null && f.vehicle >= 2

export function modeOf(f: Frame | undefined, atStation: boolean): Mode | null {
  if (!f?.actor) return null
  const world = currentWorld(f)
  // The game only sends a vehicle while the player controls it.
  if (f.vehicle != null) {
    if (isGroundVehicle(f)) return world && !atStation ? 'vehicle-planet' : 'vehicle'
    if (f.qt?.state === 4) return 'quantum'
    if (f.flight?.landed) return 'landed'
    return world && !atStation && f.flight?.altitude != null ? 'flight' : 'space'
  }
  if (f.locomotion === 2) return 'eva'
  if (f.locomotion === 3) return 'seated'
  if (atStation) return 'foot-station'
  if (world) return 'foot-planet'
  // Walking in breathable air with nothing around: the inside of a ship.
  return airSource(f) === 'indoor' ? 'foot-ship' : 'eva'
}

/** Follows a value, but only once it has held for a moment, so a bounce on landing doesn't flick the card back and forth. */
export class Settled<T> {
  private value: T | undefined
  private next: T | undefined
  private since = 0
  constructor(private holdMs: number) {}
  update(value: T, now: number): T {
    if (this.value === undefined) this.value = value
    if (value === this.value) this.next = undefined
    else if (value !== this.next) [this.next, this.since] = [value, now]
    else if (now - this.since >= this.holdMs) [this.value, this.next] = [value, undefined]
    return this.value
  }
}

export type Row = { title: string; value: string; unit?: string; colour?: string }
export type Readings = {
  frame?: Frame
  heading: number | null
  speed: number | null
  height: Row
  /** Null with no destination. */
  distance: Row | null
  /** Seconds since going into a wormhole. */
  inside?: number
}

const LOW = '#ffb02e'
const EMPTY = '#ff5a4f'

function level(title: string, share?: number): Row {
  if (share == null) return { title, value: '—' }
  return { title, value: String(Math.round(share * 100)), unit: '%', colour: share < 0.1 ? EMPTY : share < 0.25 ? LOW : undefined }
}

/** Minutes and seconds, like 1:05. */
export const formatElapsed = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** The card's four large readouts for a mode. The last is the distance whenever there is a destination. */
export function rowsFor(mode: Mode | null, r: Readings): Row[] {
  const f = r.frame
  const flight = f?.flight
  const v = f?.vitals
  const heading: Row = { title: 'HDG', value: r.heading == null ? '—' : String(Math.round(r.heading) % 360).padStart(3, '0') + '°' }
  const speed: Row = r.speed == null
    ? { title: 'SPEED', value: '—' }
    : r.speed < 10_000
      ? { title: 'SPEED', value: Math.round(r.speed).toLocaleString('en-US'), unit: 'm/s' }
      : { title: 'SPEED', value: Math.round(r.speed / 1000).toLocaleString('en-US'), unit: 'km/s' }
  const h2 = level('H2 FUEL', flight?.hydrogen)
  const qt = level('QT FUEL', flight?.quantum)
  const hull = level('HULL', f?.hull)
  const food = level('FOOD', v?.food)
  const water = level('WATER', v?.water)
  const oxygen = level('BLOOD O2', v?.oxygen)
  const body: Row = { title: 'BODY TEMP', value: v?.body == null ? '—' : v.body.toFixed(1), unit: v?.body == null ? undefined : '°C' }
  const g = f?.air?.gravity
  const gravity: Row = { title: 'GRAVITY', value: g == null ? '—' : g.toFixed(2), unit: g == null ? undefined : 'G' }
  const goal = r.distance ?? { title: 'DISTANCE', value: '—' }
  switch (mode) {
    case 'space': return [speed, h2, qt, r.distance ?? hull]
    case 'flight': return [heading, speed, r.height, r.distance ?? h2]
    case 'landed': return [hull, h2, qt, r.distance ?? level('SHIELDS', f?.shields)]
    case 'quantum': return [{ title: 'QT ETA', value: formatEta(f?.qt?.eta ?? null) }, speed, qt, goal]
    // The speed reading is stuck in there, so it is left out.
    case 'wormhole': return [{ title: 'TIME INSIDE', value: r.inside == null ? '—' : formatElapsed(r.inside) }, qt, h2, hull]
    case 'vehicle': return [speed, hull, h2, r.distance ?? gravity]
    case 'vehicle-planet': return [heading, speed, hull, r.distance ?? h2]
    case 'foot-station': return [food, water, oxygen, r.distance ?? gravity]
    case 'foot-planet': return [food, water, oxygen, r.distance ?? gravity]
    case 'foot-ship': return [food, water, oxygen, r.distance ?? gravity]
    case 'seated': return [food, water, oxygen, r.distance ?? gravity]
    case 'eva': return [oxygen, body, water, r.distance ?? food]
    default: return [heading, speed, r.height, goal]
  }
}
