import { CARD, PAX, STRIP, cardLayout, type Strip } from '../../electron/services/cardPlacement'

type Outline = { x: number; y: number; width: number; height: number; cut: number }

/**
 * How the flight card looks part way through folding into a compact panel beside its strip.
 * `t` runs from 0, the full card, to 1. All in the card's own layout units, so the strip lies outside 0..CARD.
 */
export type FoldPose = {
  /** Outline of the panel, and how deep its corners are cut. */
  panel: Outline
  /** The one outline round panel and strip, which takes over from theirs. */
  whole: Outline
  /** Size of the disc, 1 to 0. */
  disc: number
  /** How visible the marks round the disc are, and the lines between the readouts. */
  marks: number
  /** Centre and width of each large readout. */
  cells: { x: number; y: number; width: number }[]
  /** 0 for the full card's text size, 1 for the strip's. */
  small: number
  /** How far the panel and the strip have become one, once they touch. */
  merged: number
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const ease = (t: number) => t * t * (3 - 2 * t)
/** Eased progress through the part of the fold between two moments. */
export const during = (t: number, from: number, to: number) => ease(Math.min(Math.max((t - from) / (to - from), 0), 1))

const ROWS = 4
/** Readouts on the full card: middle of the column, distance between them, and the column's width. */
const COLUMN = { x: 514, y: 207.5, step: 93, width: 176 }

export function foldPose(t: number, strip: Strip): FoldPose {
  const disc = 1 - during(t, 0, 0.55)
  const marks = 1 - during(t, 0, 0.2)
  const swing = during(t, 0.12, 0.74)
  const merged = strip === 'off' ? 0 : during(t, 0.86, 1)
  const cut = lerp(20, 10, swing)
  const reach = strip === 'off' ? 0 : STRIP.gap * during(t, 0.74, 0.88)

  if (strip === 'left' || strip === 'right') {
    // The strip is a column too, so the readouts only slide up against it.
    const width = lerp(CARD.width, COLUMN.width, swing)
    const right = strip === 'right'
    const shift = right ? reach : -reach
    const left = (right ? CARD.width - width : 0) + shift
    const centre = lerp(COLUMN.x, right ? CARD.width - COLUMN.width / 2 : COLUMN.width / 2, swing) + shift
    const panel = { x: left, y: 0, width, height: CARD.height, cut }
    return {
      panel, whole: { ...panel, x: right ? left : left - STRIP.column, width: width + STRIP.column },
      disc, marks, small: 0, merged,
      cells: Array.from({ length: ROWS }, (_, i) => ({ x: centre, y: COLUMN.y + (i - 1.5) * COLUMN.step, width: COLUMN.width })),
    }
  }

  // The column turns a quarter anticlockwise, so its top readout ends up on the left.
  const top = strip === 'top'
  const angle = (swing * Math.PI) / 2
  const step = lerp(COLUMN.step, CARD.width / ROWS, swing)
  const shift = top ? -reach : reach
  // Along an arc, which keeps the ends of the row inside the panel as it turns.
  const x = lerp(COLUMN.x, CARD.width / 2, Math.sin(angle))
  const path = lerp(COLUMN.y, top ? STRIP.row / 2 : CARD.height - STRIP.row / 2, 1 - Math.cos(angle))
  // Never so far that the end readout touches the edge beside the strip.
  const drop = 1.5 * step * Math.cos(angle)
  const y = (top ? Math.max(STRIP.row / 2 + drop, path) : Math.min(CARD.height - STRIP.row / 2 - drop, path)) + shift
  const cells = Array.from({ length: ROWS }, (_, i) => {
    const out = (i - 1.5) * step
    return { x: x + out * Math.sin(angle), y: y + out * Math.cos(angle), width: lerp(COLUMN.width, CARD.width / ROWS, swing) }
  })
  // The panel closes in on the readouts from the side away from the strip.
  const room = lerp(COLUMN.y - 1.5 * COLUMN.step, STRIP.row / 2, swing)
  const from = top ? shift : Math.max(cells[0].y - room, 0)
  const to = top ? Math.min(cells[ROWS - 1].y + room, CARD.height) : CARD.height + shift
  const panel = { x: 0, y: from, width: CARD.width, height: to - from, cut }
  const whole = { ...panel, y: top ? from - STRIP.row : from, height: panel.height + STRIP.row }
  return { panel, whole, disc, marks, small: swing, merged, cells }
}

/** A panel's outline with the passengers' row added, on the side away from the strip. */
export const withRow = <T extends Outline>(panel: T, strip: Strip): T =>
  ({ ...panel, y: strip === 'top' ? panel.y : panel.y - PAX.row, height: panel.height + PAX.row })

/** Share of the whole move spent folding. The rest is the glide to the edge. */
const FOLDING = 0.8

/**
 * The whole move: the card folds, then the panel glides to the top or bottom of the space the card had.
 * `slide` is how far everything has moved, as a share of the window's height.
 */
export function cardMove(t: number, strip: Strip, edge: 'top' | 'bottom', row = false) {
  const pose = foldPose(Math.min(t / FOLDING, 1), strip)
  const layout = cardLayout(row ? `${strip}+pax` : strip)
  const { whole, panel } = foldPose(1, strip)
  const folded = strip === 'off' ? panel : whole, end = row ? withRow(folded, strip) : folded
  const gap = edge === 'top' ? -(layout.card.y + end.y) : layout.height - (layout.card.y + end.y + end.height)
  return { ...pose, slide: (gap * during(t, FOLDING - 0.04, 1)) / layout.height }
}

/** The edge of its screen the window is nearer to. */
export function nearEdge(win: Pick<Window, 'screenY' | 'outerHeight' | 'screen'>): 'top' | 'bottom' {
  // Screens above or below the main one do not start at zero.
  const { availTop = 0, height } = win.screen as Screen & { availTop?: number }
  return win.screenY + win.outerHeight / 2 <= availTop + height / 2 ? 'top' : 'bottom'
}

/** An outline with cut corners. */
export function panelPath({ x, y, width, height, cut }: Outline) {
  const [l, t, r, b] = [x + 1, y + 1, x + width - 1, y + height - 1]
  const c = cut - 1
  return `M${l + c} ${t}H${r - c}L${r} ${t + c}V${b - c}L${r - c} ${b}H${l + c}L${l} ${b - c}V${t + c}Z`
}

/** Normalized fold position. A slow upload must not skip the rest of the reveal. */
export function advanceFold(position: number, folded: boolean, elapsedMs: number, slower = 1) {
  const elapsed = Math.max(0, Math.min(elapsedMs, 40)) / slower
  return folded ? Math.min(position + elapsed / 800, 1) : Math.max(position - elapsed / 1120, 0)
}
