import { CARD, type Area } from '../../electron/services/cardPlacement'

/** The separate pieces of the overlay that can be spread over a cockpit. */
export const PIECES = ['map', 'main1', 'main2', 'ship'] as const
export type PieceId = (typeof PIECES)[number]
export const PIECE_NAMES: Record<PieceId, string> = { map: 'Map', main1: 'Readouts 1 and 2', main2: 'Readouts 3 and 4', ship: 'Ship and air' }
/**
 * Where a piece lies. Everything is measured in screen heights, and x from the middle of the screen, so a layout
 * stays on the same part of the cockpit on an ultrawide.
 */
export type Piece = Area & { on: boolean }
export type Layout = Record<PieceId, Piece>

/** The map part of the flight card, without its column of readouts. */
export const MAP = { width: 425, height: CARD.height }
export const MAP_SHAPE = MAP.width / MAP.height
export const PIECE_MIN = { map: 0.12, width: 0.08, height: 0.035 }

const at = (x: number, y: number, width: number, height: number): Piece => ({ x, y, width, height, on: true })
const map = (x: number, y: number, height: number) => at(x, y, height * MAP_SHAPE, height)

/** Starting arrangements by kind of cockpit. These are estimates: nobody has measured them against the cockpits yet. */
export const LAYOUTS = {
  corner: { map: map(-0.87, 0.655, 0.28), main1: at(-0.575, 0.655, 0.21, 0.135), main2: at(-0.575, 0.8, 0.21, 0.135), ship: at(-0.87, 0.945, 0.505, 0.045) },
  /** Narrow dash: the middle stays clear, with something on either side of it. */
  fighter: { map: map(0.58, 0.7, 0.28), main1: at(-0.87, 0.74, 0.18, 0.19), main2: at(-0.68, 0.74, 0.18, 0.19), ship: at(-0.87, 0.94, 0.37, 0.05) },
  /** Wide dash: one low row along it. */
  bridge: { map: map(0.58, 0.7, 0.28), main1: at(-0.46, 0.915, 0.34, 0.07), main2: at(0.12, 0.915, 0.34, 0.07), ship: at(-0.87, 0.915, 0.39, 0.07) },
  /** An empty panel in the middle of the dash, as in the Drake Clipper. */
  centre: { map: map(-0.15, 0.7, 0.29), main1: at(-0.48, 0.61, 0.3, 0.065), main2: at(0.18, 0.61, 0.3, 0.065), ship: at(-0.55, 0.945, 0.38, 0.045) },
  /** Small cab with thick posts: a column up the left one. */
  cab: { map: map(-0.87, 0.36, 0.28), main1: at(-0.87, 0.65, 0.287, 0.08), main2: at(-0.87, 0.74, 0.287, 0.08), ship: at(-0.87, 0.83, 0.287, 0.12) },
} satisfies Record<string, Layout>
export type LayoutId = keyof typeof LAYOUTS
export const LAYOUT_NAMES: Record<LayoutId, string> = { corner: 'Corner', fighter: 'Either side', bridge: 'Low row', centre: 'Middle', cab: 'Left column' }

const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), Math.max(low, high))

/** One piece, kept on a screen of this shape (width over height) and at a usable size. */
export function keepPiece(id: PieceId, p: Piece, aspect: number): Piece {
  let width = clamp(p.width, id === 'map' ? PIECE_MIN.map : PIECE_MIN.width, aspect)
  let height = clamp(p.height, PIECE_MIN.height, 1)
  if (id === 'map') {
    width = Math.min(width, MAP_SHAPE)
    height = width / MAP_SHAPE
  }
  return { on: p.on, width, height, x: clamp(p.x, -aspect / 2, aspect / 2 - width), y: clamp(p.y, 0, 1 - height) }
}

/** A layout on a screen narrower than it was made for: each side moves in as a whole, so nothing lands on its neighbour. */
export function fitLayout(layout: Layout, aspect: number): Layout {
  // Leaves a sliver of the game at the edge.
  const edge = aspect / 2 - 0.012
  const side = (left: boolean) => PIECES.filter((id) => layout[id].x + layout[id].width / 2 < 0 === left)
  const out = { ...layout }
  const inLeft = Math.max(0, ...side(true).map((id) => -edge - layout[id].x))
  const inRight = Math.max(0, ...side(false).map((id) => layout[id].x + layout[id].width - edge))
  for (const id of side(true)) out[id] = { ...layout[id], x: layout[id].x + inLeft }
  for (const id of side(false)) out[id] = { ...layout[id], x: layout[id].x - inRight }
  for (const id of PIECES) out[id] = keepPiece(id, out[id], aspect)
  return out
}

/** The smallest box round every piece shown, so the window covers no more of the game than it has to. */
export function boxOf(layout: Layout): Area | null {
  const shown = PIECES.filter((id) => layout[id].on).map((id) => layout[id])
  if (!shown.length) return null
  const x = Math.min(...shown.map((p) => p.x)), y = Math.min(...shown.map((p) => p.y))
  return { x, y, width: Math.max(...shown.map((p) => p.x + p.width)) - x, height: Math.max(...shown.map((p) => p.y + p.height)) - y }
}

export type PieceGrip = 'move' | 'tl' | 'tr' | 'bl' | 'br'
/** A piece after a drag of (dx, dy), in screen heights. Resizing holds the opposite corner. */
export function dragPiece(id: PieceId, start: Piece, grip: PieceGrip, dx: number, dy: number, aspect: number): Piece {
  if (grip === 'move') return keepPiece(id, { ...start, x: start.x + dx, y: start.y + dy }, aspect)
  const left = grip[1] === 'l', top = grip[0] === 't'
  const right = start.x + start.width, bottom = start.y + start.height
  const roomX = left ? right + aspect / 2 : aspect / 2 - start.x
  const roomY = top ? bottom : 1 - start.y
  let width = clamp(start.width + (left ? -dx : dx), PIECE_MIN.width, roomX)
  let height = clamp(start.height + (top ? -dy : dy), PIECE_MIN.height, roomY)
  if (id === 'map') {
    const grow = ((left ? -dx : dx) + (top ? -dy : dy)) / 2
    width = clamp(start.width + grow, PIECE_MIN.map, Math.min(roomX, roomY * MAP_SHAPE))
    height = width / MAP_SHAPE
  }
  return { on: start.on, width, height, x: left ? right - width : start.x, y: top ? bottom - height : start.y }
}

/** Columns that give a piece's readouts the largest text. */
export function columnsFor(count: number, width: number, height: number) {
  let best = 1, most = 0
  for (let c = 1; c <= count; c++) {
    const size = Math.min((height / Math.ceil(count / c)) * 0.42, (width / c) * 0.16)
    if (size > most + 0.01) [best, most] = [c, size]
  }
  return best
}

/** A layout read back from storage, or null if it is not one. */
export function readLayout(v: unknown): Layout | null {
  const o = v as Partial<Record<PieceId, Partial<Piece>>> | null
  if (!o || typeof o !== 'object') return null
  const good = PIECES.every((id) => { const p = o[id]; return p && [p.x, p.y, p.width, p.height].every((n) => Number.isFinite(n)) && typeof p.on === 'boolean' })
  return good ? (Object.fromEntries(PIECES.map((id) => { const { x, y, width, height, on } = o[id]!; return [id, { x, y, width, height, on }] })) as Layout) : null
}
