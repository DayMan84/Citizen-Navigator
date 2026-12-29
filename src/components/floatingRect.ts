/** Where a floating panel was put: the gap to the nearer side of the map, so it stays there when the window changes size. */
export type Placement = { side: 'left' | 'right'; gap: number; y: number; width: number; height: number }
export type Rect = { x: number; y: number; width: number; height: number }
export type Space = { width: number; height: number }
/** Which edges a drag moves. None of them moves the whole panel. */
export type Edges = { left?: boolean; right?: boolean; top?: boolean; bottom?: boolean }

export const MIN_WIDTH = 270
export const MIN_HEIGHT = 180
const MARGIN = 12

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)))

/** Down the right side, clear of the controls in the middle. */
export function docked(space: Space, wide = 360): Rect {
  const width = Math.min(wide, space.width - 2 * MARGIN)
  return { x: space.width - width - MARGIN, y: MARGIN, width, height: space.height - 2 * MARGIN }
}

/** Keeps a rectangle whole and inside the map. */
export function fit(r: Rect, space: Space): Rect {
  const width = clamp(r.width, Math.min(MIN_WIDTH, space.width), space.width)
  const height = clamp(r.height, Math.min(MIN_HEIGHT, space.height), space.height)
  return { width, height, x: clamp(r.x, 0, space.width - width), y: clamp(r.y, 0, space.height - height) }
}

export function rectOf(p: Placement | null, space: Space, wide?: number): Rect {
  if (!p) return fit(docked(space, wide), space)
  const width = Math.min(p.width, space.width)
  return fit({ x: p.side === 'left' ? p.gap : space.width - p.gap - width, y: p.y, width, height: p.height }, space)
}

export function placementOf(r: Rect, space: Space): Placement {
  const right = space.width - r.x - r.width
  return { side: right < r.x ? 'right' : 'left', gap: Math.min(right, r.x), y: r.y, width: r.width, height: r.height }
}

export function drag(r: Rect, edges: Edges, dx: number, dy: number, space: Space): Rect {
  if (!edges.left && !edges.right && !edges.top && !edges.bottom) return fit({ ...r, x: r.x + dx, y: r.y + dy }, space)
  let { x, y, width, height } = r
  if (edges.left) { x = clamp(r.x + dx, 0, r.x + r.width - MIN_WIDTH); width = r.x + r.width - x }
  if (edges.right) width = clamp(r.width + dx, MIN_WIDTH, space.width - r.x)
  if (edges.top) { y = clamp(r.y + dy, 0, r.y + r.height - MIN_HEIGHT); height = r.y + r.height - y }
  if (edges.bottom) height = clamp(r.height + dy, MIN_HEIGHT, space.height - r.y)
  return fit({ x, y, width, height }, space)
}

/** Room other things on the right of the map should leave, or 0 where the panel is elsewhere or there is none to spare. */
export function rightInset(r: Rect, space: Space) {
  const left = space.width - r.x
  return space.width - r.x - r.width < 40 && space.width - left > 420 ? left : 0
}

export function readPlacement(text: string | null): Placement | null {
  try {
    const p = JSON.parse(text ?? 'null') as Placement | null
    return p && (p.side === 'left' || p.side === 'right') && [p.gap, p.y, p.width, p.height].every((n) => Number.isFinite(n) && n >= 0) ? p : null
  } catch {
    return null
  }
}
