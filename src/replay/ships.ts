import { markerIcon, type ShipIconId } from '@/map/shipIcons'
import type { Frame } from '../../electron/services/telemetry'

/** Lengths in metres, rounded, for shapes that stand for a whole class of ships. */
const LENGTH: Record<ShipIconId, number> = {
  gladius: 20, avenger: 22, cutlass: 29, prospector: 24, constellation: 60, hercules: 94,
  fighter: 20, ship: 32, freighter: 60, capital: 150, rover: 7, person: 2,
}
const GROUND = /cyclone|ursa|nova\b|ballista|storm|\broc\b|dragonfly|\bnox\b|\bptv\b|\bmule\b|lynx|x1\b|hoverquad|spartan|centurion|atls|pulse/i

/** The shape for a ship's name. A saved flight only names the hull, so ground vehicles are told by name. */
export function shapeOf(name: string | null | undefined): { id: ShipIconId; length: number } {
  const id: ShipIconId = name === null ? 'person' : name && GROUND.test(name) ? 'rover' : markerIcon('auto', { actor: true, ship: name ?? '', vehicle: 0 } as Frame) ?? 'ship'
  return { id, length: LENGTH[id] }
}
