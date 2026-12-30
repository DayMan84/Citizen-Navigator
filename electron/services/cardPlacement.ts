/** Size and position of the in-game flight card. Pure geometry, so it can be tested without a window. */
export type Rect = { x: number; y: number; width: number; height: number }
export type Grip = 'move' | 'tl' | 'tr' | 'bl' | 'br'
/** Side of the card the extra readouts sit on. */
export type Strip = 'off' | 'top' | 'bottom' | 'left' | 'right'
/** The card with its readouts beside it, the round one with them in a ring, or separate pieces over the cockpit. */
export type Shape = 'card' | 'ring' | 'dash'
/** Part of a screen, in screen heights, with x from the middle of the screen. */
export type Area = { x: number; y: number; width: number; height: number }
/** Where the card goes in one ship. */
export type Spot = { place: { x: number; y: number }; width: number }
/** What the card's box is made of: the card with its strip and maybe the column with the passengers, or the ring alone. */
export type Frame = Strip | 'ring' | `${Strip}+pax`
export type CardSettings = {
  corner: 'tl' | 'tr' | 'bl' | 'br'
  /** Share of the screen width (ultrawides count as 16:9). Measures the card without its strip. */
  width: number
  screen: 'main' | 'current'
  /** Top-left of the card itself, set by hand in the preview. Null puts the card in its corner. */
  place: { x: number; y: number } | null
  strip: Strip
  shape: Shape
  /** The passengers have a column in the card. Only the rectangle grows for it. */
  passengers?: boolean
  /** Box round the separate pieces. */
  area?: Area | null
  /** Places chosen for one ship, by ship key. They go before `place` and `width`. */
  ships?: Record<string, Spot>
}

/** The card's own layout units, and the strip beside it with a small gap. */
export const CARD = { width: 604, height: 415 }
export const STRIP = { row: 58, column: 150, gap: 6 }
/** The column with the seatbelt sign, on the left inside the card's frame. A strip above or below runs along under it too. */
export const PAX = { column: 214 }
/**
 * The round card's box, and the line its ring opens into. The box is what the player places. The window is as
 * wide as the line, so it reaches past the box on the side with room.
 */
export const RING = { size: 548, line: 1240 }
export const CARD_MIN = { width: 200, height: Math.round((200 * CARD.height) / CARD.width) }
const MAX_SHARE = 0.6

/** Whole window in layout units, with where the card and the strip start inside it. */
export const frameOf = (card: Pick<CardSettings, 'shape' | 'strip' | 'passengers'>): Frame =>
  card.shape === 'ring' ? 'ring' : card.shape === 'card' && card.passengers ? `${card.strip}+pax` : card.strip

export function cardLayout(frame: Frame) {
  if (frame === 'ring') {
    const box = { x: 0, y: 0, width: RING.size, height: RING.size }
    return { width: RING.size, height: RING.size, card: box, strip: box }
  }
  const pax = frame.endsWith('+pax') ? PAX.column : 0
  const strip = frame.replace('+pax', '') as Strip
  const w = strip === 'left' || strip === 'right' ? STRIP.column + STRIP.gap : 0
  const h = strip === 'top' || strip === 'bottom' ? STRIP.row + STRIP.gap : 0
  return {
    width: CARD.width + w + pax,
    height: CARD.height + h,
    card: { x: (strip === 'left' ? w : 0) + pax, y: strip === 'top' ? h : 0 },
    strip: {
      x: strip === 'right' ? pax + CARD.width + STRIP.gap : 0,
      y: strip === 'bottom' ? CARD.height + STRIP.gap : 0,
      width: w ? STRIP.column : CARD.width + pax,
      height: h ? STRIP.row : CARD.height,
    },
  }
}

const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), Math.max(low, high))

/** Width that size shares are measured against. Ultrawide screens count as 16:9, or everything grows far too large. */
export function sizingWidth(area: { width: number; height: number }) {
  return Math.min(area.width, Math.round((area.height * 16) / 9))
}

/** Window size for a card of this width, strip included. */
function windowSize(cardWidth: number, area: Rect, strip: Frame) {
  // The line has to fit on the screen too.
  const most = strip === 'ring' ? Math.min(sizingWidth(area) * MAX_SHARE, (area.width * CARD.width) / RING.line, (area.height * CARD.width) / RING.size) : sizingWidth(area) * MAX_SHARE
  const scale = clamp(cardWidth, CARD_MIN.width, most) / CARD.width
  const layout = cardLayout(strip)
  return { width: Math.round(layout.width * scale), height: Math.round(layout.height * scale) }
}

function keepInside(rect: Rect, area: Rect): Rect {
  return {
    ...rect,
    x: Math.round(clamp(rect.x, area.x, area.x + area.width - rect.width)),
    y: Math.round(clamp(rect.y, area.y, area.y + area.height - rect.height)),
  }
}

/** Card settings with the place chosen for this ship, if there is one. */
export function forShip(card: CardSettings, ship: string | null): CardSettings {
  const spot = ship && card.ships && Object.hasOwn(card.ships, ship) ? card.ships[ship] : null
  return spot ? { ...card, place: spot.place, width: spot.width } : card
}

/** Saves a place for one ship, or for every ship without its own. The latter drops this ship's own place. */
export function withSpot(card: CardSettings, ship: string | null, only: boolean, spot: Spot): CardSettings {
  const { [ship ?? '']: _, ...others } = card.ships ?? {}
  return ship && only ? { ...card, ships: { ...others, [ship]: spot } } : { ...card, ...spot, ships: others }
}

/** The window for separate pieces that lie in this part of the screen. */
export function dashRect(screen: Rect, box: Area): Rect {
  const h = screen.height
  const x = Math.floor(screen.x + screen.width / 2 + box.x * h), y = Math.floor(screen.y + box.y * h)
  return keepInside({ x, y, width: Math.min(Math.ceil(box.width * h), screen.width), height: Math.min(Math.ceil(box.height * h), h) }, screen)
}

export function cardRect(area: Rect, card: CardSettings): Rect {
  const frame = frameOf(card)
  const size = windowSize(sizingWidth(area) * card.width, area, frame)
  if (card.place) {
    // Changing the strip's side leaves the card where it was, if there is room.
    const layout = cardLayout(frame)
    const scale = size.width / layout.width
    return keepInside({ x: card.place.x - layout.card.x * scale, y: card.place.y - layout.card.y * scale, ...size }, area)
  }
  const edge = Math.round(area.width * 0.01)
  const lift = Math.round(area.height * 0.06)
  return keepInside({
    x: card.corner[1] === 'l' ? area.x + edge : area.x + area.width - size.width - edge,
    y: card.corner[0] === 't' ? area.y + lift : area.y + area.height - size.height - lift,
    ...size,
  }, area)
}

/** Settings that bring a dragged window back to the same spot. */
export function placeOf(rect: Rect, area: Rect, strip: Frame) {
  const layout = cardLayout(strip)
  const scale = rect.width / layout.width
  return {
    width: (CARD.width * scale) / sizingWidth(area),
    place: { x: Math.round(rect.x + layout.card.x * scale), y: Math.round(rect.y + layout.card.y * scale) },
  }
}

/** The window after a drag of (dx, dy) from `start`. Resizing keeps its shape and holds the opposite corner still. */
export function dragCard(start: Rect, grip: Grip, dx: number, dy: number, area: Rect, strip: Frame = 'off'): Rect {
  if (grip === 'move') return keepInside({ ...start, x: start.x + dx, y: start.y + dy }, area)
  const layout = cardLayout(strip)
  const shape = layout.height / layout.width
  const left = grip[1] === 'l'
  const top = grip[0] === 't'
  const right = start.x + start.width
  const bottom = start.y + start.height
  const grow = ((left ? -dx : dx) + (top ? -dy : dy) * shape) / (1 + shape * shape)
  // Stop at the screen edge instead of pushing the fixed corner away.
  const roomX = left ? right - area.x : area.x + area.width - start.x
  const roomY = top ? bottom - area.y : area.y + area.height - start.y
  const width = Math.min(start.width + grow, roomX, roomY / shape)
  const size = windowSize((width * CARD.width) / layout.width, area, strip)
  return keepInside({ x: left ? right - size.width : start.x, y: top ? bottom - size.height : start.y, ...size }, area)
}

/** The window for a round card in this box, and how far along the window the box lies, from 0 at its left end to 1. */
export function ringWindow(box: Rect, area: Rect): { rect: Rect; at: number } {
  const width = Math.min(Math.round((RING.line * box.width) / RING.size), area.width)
  const x = Math.round(clamp(box.x + (box.width - width) / 2, area.x, area.x + area.width - width))
  return { rect: { x, y: box.y, width, height: box.height }, at: clamp((box.x - x) / Math.max(width - box.width, 1), 0, 1) }
}

/** The block with the seatbelt sign and the flights button beside the separate pieces, on a screen 1920 wide. */
export const BAR = { width: 300, tall: 124, low: 42, gap: 8 }

/** Where the bar goes: its own place if the player chose one, else at the top of the screen. */
export function barRect(area: Rect, tall: boolean, place: { x: number; y: number } | null): Rect {
  const scale = sizingWidth(area) / 1920
  const width = Math.round(BAR.width * scale), height = Math.round((tall ? BAR.tall : BAR.low) * scale), gap = Math.round(BAR.gap * scale)
  return keepInside({ ...(place ?? { x: area.x + (area.width - width) / 2, y: area.y + gap }), width, height }, area)
}

export type Hover = { inside: boolean; x: number; y: number; since: number; moved: number; open: boolean }
export const HOVER_IDLE: Hover = { inside: false, x: NaN, y: NaN, since: 0, moved: -Infinity, open: false }
const DWELL_MS = 200, STILL_MS = 4000

/**
 * Whether the bar takes the mouse. The game hides the pointer without moving it away, so a pointer that merely lies
 * there must not catch the player's clicks: it has to move over the bar, stay a moment, and move again now and then.
 */
export function hover(last: Hover, at: { x: number; y: number }, box: Rect, now: number): Hover {
  const inside = at.x >= box.x && at.y >= box.y && at.x < box.x + box.width && at.y < box.y + box.height
  if (!inside) return { ...HOVER_IDLE, x: at.x, y: at.y }
  const seen = !Number.isNaN(last.x), stirred = seen && (last.x !== at.x || last.y !== at.y)
  const since = last.inside ? last.since : now, moved = stirred ? now : last.moved
  return { inside, x: at.x, y: at.y, since, moved, open: now - since >= DWELL_MS && now - moved < STILL_MS }
}
