import { create } from 'zustand'
import type { Frame } from '../../electron/services/telemetry'
import type { SystemId } from '@/data/systems'
import type { Result } from '@/nav/telemetry'
import { FlightWriter, type SavedFlight } from '@/nav/flight'
import { saveFlight } from './flightDb'
import type { PlayerFix } from './navStore'

/** Silence longer than this ends a flight. */
const END_MS = 5 * 60_000

let writer: FlightWriter | undefined
let before: SavedFlight | undefined

/** The flight in progress is only kept in memory until it is saved. `landings` changes with every landing. */
export const useFlightLog = create<{ id?: string; landings: number; saved: number }>(() => ({ landings: 0, saved: 0 }))

/** Called with every flight that ends, for features that keep or sum up flights by themselves. */
export const onFlightEnd = new Set<(f: SavedFlight) => void>()

function end() {
  if (!writer) return
  const { flight } = writer
  writer = undefined
  if (flight.samples.length < 2) return
  before = flight
  for (const tell of onFlightEnd) tell(flight)
}

/** Every new frame while the map shows the system the player is in, with what the tracker made of it. */
export function logFrame(system: SystemId, f: Frame, result: Result, player: PlayerFix | null) {
  const old = writer?.flight
  const carriesOn = old && f.at - old.endedAt < END_MS
  if (old && (old.system !== system || f.reset || !carriesOn)) end()
  if (!writer) {
    writer = new FlightWriter(system, f.at, carriesOn && !f.reset ? old.id : undefined)
    useFlightLog.setState({ id: writer.flight.id })
  }
  const events = writer.flight.events.length
  writer.add(f, result, player)
  if (writer.flight.events.slice(events).some((e) => e.type === 'landing')) useFlightLog.setState((s) => ({ landings: s.landings + 1 }))
}

/** The flight in progress, or the last one. It is still being written, so copy it before keeping it. */
export const currentFlight = () => writer?.flight ?? before

/** Keeps the flight so far on this computer. Saving again later replaces it with the longer one. */
export async function keepFlight(name?: string) {
  const flight = currentFlight()
  if (!flight) return null
  const copy = { ...structuredClone(flight), ...(name ? { name } : {}) }
  await saveFlight(copy)
  useFlightLog.setState((s) => ({ saved: s.saved + 1 }))
  return copy
}
