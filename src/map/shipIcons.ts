import type { Frame } from '../../electron/services/telemetry'

/**
 * Top-down player markers, drawn by hand for this app as simplified fan art. Nothing here is traced, rendered or
 * converted from game or website models. Nose up, inside a box of ±20 with the longest side filling it.
 */
export type ShipIcon = { label: string; parts: string[]; details: string[] }

type Points = [x: number, y: number][]
const mirrored = (p: Points): Points => p.map(([x, y]): [number, number] => [-x, y]).reverse()
const d = (p: Points) => `M${p.map(([x, y]) => `${x} ${y}`).join('L')}Z`
/** A shape across the centreline, given as its right edge from nose to tail. */
const mid = (...right: Points) => [d([...right, ...mirrored(right)])]
/** A shape on the right, and its reflection. */
const both = (...right: Points) => [d(right), d(mirrored(right))]

const icon = (label: string, parts: string[][], details: string[][] = []): ShipIcon => ({ label, parts: parts.flat(), details: details.flat() })

export const SHIP_ICONS = {
  gladius: icon('Gladius', [
    both([3, -3], [8, 0.5], [15, 8], [15.4, 4.5], [16.7, 5.5], [16.7, 14.5], [15, 13.5], [8.5, 9.5], [3, 10]),
    both([2.5, -11.5], [7, -8], [7, -6], [3, -6]),
    both([2, 8], [4.6, 11], [6.8, 19.5], [4.6, 18], [2, 14]),
    mid([0.6, -20], [0.8, -15.5], [2.6, -13], [4.2, -6], [4.2, 3], [3.2, 11], [2.4, 16.5]),
  ], [mid([0.2, -12.5], [1.9, -9], [1.9, -5], [0.4, -2.5]), mid([0.6, 2], [1, 11])]),
  avenger: icon('Avenger Titan', [
    both([3.5, -8], [7.5, -2], [12, 6], [15, 15.5], [11.5, 12.2], [7, 12], [3, 13]),
    both([3, 7], [5, 10], [6.8, 19.5], [4.8, 18.5], [3, 14]),
    mid([0.6, -20], [0.7, -17], [2.6, -16], [4.4, -12.5], [5, -6], [4.6, 4], [3.4, 12], [2.6, 17]),
  ], [mid([0.4, -14.5], [2, -12], [2.2, -7.5], [0.6, -5]), both([5.4, 1], [8, 5], [8, 8], [5.4, 7])]),
  cutlass: icon('Cutlass', [
    both([3.5, -7], [12, -2.5], [12, 2.5], [3.5, 4]),
    both([11.6, -9], [13.2, -6.5], [14, 5], [12.8, 8], [11.4, 5]),
    both([3, 9], [9, 9.5], [9, 13], [3, 14.5]),
    both([8, 5.5], [10.6, 5.5], [11.6, 8.5], [11.2, 18], [8.2, 18], [7.2, 9]),
    mid([2.2, -20], [3.5, -17], [3.9, -9], [4.8, -4], [4.8, 10], [3.6, 17], [2.4, 19]),
  ], [mid([1.6, -18.4], [2.2, -16.5], [2.2, -12.5], [1, -10.5]), mid([1, 0], [1.9, 1], [1.9, 3], [1, 4])]),
  prospector: icon('Prospector', [
    mid([0.7, -20], [0.7, -17], [1.7, -16], [1.7, -11]),
    both([4, -5.5], [7.2, -4.5], [8, -1], [6.8, 2], [3.5, 2]),
    both([3, 3], [8, 3], [8, 9.2], [3, 9.2]),
    both([3, 10.5], [9, 11], [9, 14.5], [3, 15]),
    both([9, 7.5], [11.4, 7.5], [12.5, 10.5], [12, 18], [9.2, 18], [8.4, 11]),
    mid([2.6, -15], [4.8, -12], [5.6, -6], [4.6, 0], [2.8, 4], [2.8, 10], [4.6, 14], [3, 19.5]),
  ], [mid([1.6, -13.6], [3.2, -11], [3.3, -7.5], [1.4, -5.5]), both([4.4, 5.7], [7.2, 5.7], [7.2, 6.6], [4.4, 6.6])]),
  constellation: icon('Constellation', [
    both([2.5, -8], [6, -4.5], [6.8, -1], [6.4, 2], [2.5, 3]),
    both([2.5, 8], [7, 9], [7, 12.5], [2.5, 13]),
    both([6.4, 4.5], [8.2, 7], [8.7, 12], [8.2, 19.5], [5.4, 19.5], [5, 9]),
    mid([2, -20], [4.2, -16.5], [4.4, -11.5], [3.1, -8.5], [3.4, -2], [4.2, 3], [3.6, 10], [2.4, 14], [2, 18]),
  ], [mid([1.4, -18.8], [3, -16.2], [2.8, -14.2], [1.2, -13.4]), mid([1.3, 4], [1.6, 6], [1, 9])]),
  hercules: icon('Hercules', [
    both([3.5, -11], [6.4, -11.5], [8, -9], [7.8, -3.5], [4, -3]),
    both([9.8, 11], [11.6, 12], [12.8, 20], [10.4, 18.5]),
    mid([1.4, -20], [3.2, -18], [4.4, -13], [4.8, -7], [7, -1], [10.5, 4], [15, 11.5], [14.6, 15], [9, 14], [5, 16], [2.5, 16.5]),
    both([9.8, 2], [12.4, 2.6], [13.2, 6], [12.8, 11.5], [9.4, 11.5]),
  ], [mid([1.2, -18], [2.4, -16.6], [2.4, -15], [1, -15.8]), both([8.2, 2], [9, 2], [8.6, 12], [7.8, 12])]),

  fighter: icon('Light ship', [
    both([2.5, -3], [15, 10], [15, 13], [2.5, 10.5]),
    mid([0.8, -20], [3, -12], [4, 0], [3.4, 12], [2.2, 18]),
  ], [mid([0.4, -13], [1.7, -9], [1.5, -4], [0.4, -3])]),
  ship: icon('Medium ship', [
    both([3, -4], [13, 4], [13, 9], [3, 9]),
    both([10.5, 1], [14, 1], [14.5, 14], [10.5, 14]),
    mid([2, -20], [4.6, -14], [5.4, 2], [5, 14], [3, 18.5]),
  ], [mid([1.4, -17.5], [2.8, -14], [2.6, -11], [1.2, -10.5])]),
  freighter: icon('Freighter', [
    both([4, 7], [10.5, 8], [10.5, 18], [4, 17]),
    mid([2.4, -20], [4.2, -17], [4.2, -12], [7.4, -11], [7.4, 9], [4.6, 11], [4.6, 17.5]),
  ], [mid([1.6, -18.2], [2.8, -16.4], [2.6, -14.6], [1.4, -14.6]), mid([5.6, -4.5], [5.6, -3.5]), mid([5.6, 2.5], [5.6, 3.5])]),
  capital: icon('Large ship', [
    both([4, 4], [9, 7], [9, 19], [4, 18]),
    mid([1.4, -20], [3.4, -13], [4.4, -9], [6.4, -5], [6.4, 6], [5, 9], [5, 18]),
  ], [mid([1.6, 1], [2.4, 3], [2.4, 8], [1.4, 10])]),
  rover: icon('Ground vehicle', [
    both([6.6, -14], [10, -14], [10, -6], [6.6, -6]),
    both([6.6, 7], [10, 7], [10, 15], [6.6, 15]),
    mid([4, -19], [7, -15.5], [7, 17], [5.5, 19]),
  ], [mid([4.4, -9.5], [5.2, -3.5])]),
  person: icon('On foot', [
    mid([0.5, -20], [6, -12], [2, -13]),
    mid([8, -5], [12, -3], [14, 2], [13, 7], [9, 8]),
    mid([3, -9.5], [6.5, -6.5], [7.5, -2], [6, 3], [2.5, 5]),
  ], [mid([3.6, -6], [4.8, -3.5], [3, -4.2])]),
} satisfies Record<string, ShipIcon>

export type ShipIconId = keyof typeof SHIP_ICONS
export type MarkerChoice = 'arrow' | 'auto' | ShipIconId

const has = (id: string): id is ShipIconId => Object.hasOwn(SHIP_ICONS, id)

/** First match wins. Hulls with their own drawing come first, then ships known by size. The rest are medium. */
const BY_NAME: [RegExp, ShipIconId][] = [
  [/gladius/i, 'gladius'],
  [/avenger/i, 'avenger'],
  [/cutlass/i, 'cutlass'],
  [/prospector/i, 'prospector'],
  [/constellation/i, 'constellation'],
  [/hercules/i, 'hercules'],
  [/hammerhead|890|idris|javelin|polaris|perseus|reclaimer|orion|kraken|carrack|odyssey|galaxy/i, 'capital'],
  [/hull [a-e]\b|caterpillar|freelancer|raft|taurus|ironclad|zeus|starlancer|railen|nomad/i, 'freighter'],
  [/arrow|hornet|hawk|sabre|buccaneer|mustang|aurora|1[023]5|m50|razor|talon|blade|khartu|merlin|archimedes|reliant|eclipse|glaive|scythe|defender|p-?[57]2|fury|lynx|san'?tok|intrepid/i, 'fighter'],
]

/** Which icon marks the player. Null is the plain arrow. */
export function markerIcon(choice: string, f: Frame | undefined): ShipIconId | null {
  if (choice !== 'auto') return has(choice) ? choice : null
  if (!f?.actor) return null
  if (f.vehicle == null) return f.locomotion === 1 || f.locomotion === 2 ? 'person' : null
  if (f.vehicle >= 2) return 'rover'
  const name = f.ship ?? ''
  return BY_NAME.find(([names]) => names.test(name))?.[1] ?? 'ship'
}

export const ICON_DARK = '#04141a'

/** The icon on a square canvas, for the 3D map. */
export function drawIcon(id: ShipIconId, colour: string, size = 160): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')!
  c.translate(size / 2, size / 2)
  c.scale(size / 44, size / 44)
  c.lineJoin = 'round'
  c.lineWidth = 2.4
  c.strokeStyle = c.fillStyle = ICON_DARK
  const { parts, details } = SHIP_ICONS[id]
  for (const p of parts) c.stroke(new Path2D(p))
  c.fillStyle = colour
  c.lineWidth = 0.8
  for (const p of parts) {
    c.fill(new Path2D(p))
    c.stroke(new Path2D(p))
  }
  c.fillStyle = ICON_DARK
  for (const p of details) c.fill(new Path2D(p))
  return canvas
}
