/** Where a floating panel was put: the gap to the nearer side of the map, so it stays there when the window changes size. */
export type Placement = { side: 'left' | 'right'; gap: number; y: number; width: number; height: number; /** It reaches down to the bottom of the map, whatever its size. */ down?: boolean }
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
  return fit({ x: p.side === 'left' ? p.gap : space.width - p.gap - width, y: p.y, width, height: p.down ? space.height - p.y - MARGIN : p.height }, space)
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

/** Room other things on the right of the map should leave for the panels there, side by side. 0 where they are elsewhere or there is none to spare. */
export function rightInset(rects: Rect[], space: Space) {
  let inset = 0
  for (const r of [...rects].sort((a, b) => b.x + b.width - a.x - a.width)) {
    if (space.width - r.x - r.width < inset + 40 && r.x > 420) inset = Math.max(inset, space.width - r.x)
  }
  return inset
}

const STEP = 40
const shared = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const TITLE = 36, TITLE_SEEN = 120
/** How much of a panel's title the panels in front of it leave in sight. */
function titleLeft(r: Rect, front: Rect[]) {
  let left = 0
  for (let x = r.x + 5; x < r.x + r.width; x += 10) if (!front.some((f) => x >= f.x && x <= f.x + f.width && f.y < r.y + TITLE && f.y + f.height > r.y)) left += 10
  return left
}
/** One of the two would disappear behind the other, or nearly. */
const hides = (a: Rect, b: Rect) => shared(a, b) > 0.6 * Math.min(a.width * a.height, b.width * b.height)

/**
 * Where a panel opens beside the ones that are open already. Where the player put it, unless it would hide another there.
 * Otherwise the free place nearest to the right, and without one it steps aside so that the titles stay in sight.
 * `others` runs from the back to the front.
 */
export function placeBeside(saved: Placement | null, others: Rect[], space: Space, wide?: number): Placement | null {
  const want = rectOf(saved, space, wide)
  if (!others.some((o) => (saved ? hides(want, o) : shared(want, o) > 0))) return saved
  const free = others.flatMap((o) => [o.x - want.width - MARGIN, o.x + o.width + MARGIN])
    .filter((x) => x >= 0 && x + want.width <= space.width)
    .map((x) => ({ ...want, x }))
    .filter((r) => !others.some((o) => shared(r, o) > 0))
    .sort((a, b) => b.x - a.x)[0]
  // One that still has its usual height keeps following the map.
  const down = !saved
  if (free) return { ...placementOf(free, space), down }
  // The spot nearest to its usual one that leaves the most titles in sight.
  const spots: { r: Rect; steps: number; hidden: number }[] = []
  const buried = others.map((o, i) => titleLeft(o, others.slice(i + 1)) < TITLE_SEEN)
  for (let x = want.x, nx = 0; nx === 0 || x > -STEP; x -= STEP, nx++) {
    for (let y = want.y, ny = 0; ny === 0 || y <= space.height - MIN_HEIGHT; y += STEP, ny++) {
      const r = fit({ x, y, width: want.width, height: Math.min(want.height, space.height - y - MARGIN) }, space)
      const hidden = others.filter((o, i) => !buried[i] && titleLeft(o, [...others.slice(i + 1), r]) < TITLE_SEEN).length
        + others.filter((o) => titleLeft(r, [o]) < STEP - 4).length
      spots.push({ r, steps: nx * nx + ny * ny, hidden })
    }
  }
  const { r } = spots.reduce((a, b) => (b.hidden < a.hidden || (b.hidden === a.hidden && b.steps < a.steps) ? b : a))
  return { ...placementOf(r, space), down }
}

export function readPlacement(text: string | null): Placement | null {
  try {
    const p = JSON.parse(text ?? 'null') as Placement | null
    return p && (p.side === 'left' || p.side === 'right') && [p.gap, p.y, p.width, p.height].every((n) => Number.isFinite(n) && n >= 0) ? p : null
  } catch {
    return null
  }
}
