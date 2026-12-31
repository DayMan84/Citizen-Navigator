import { TITLE_MS, type ArrivalTitle } from '@/nav/arrival'
import type { Certainty } from './track'

/**
 * Everything on the picture that is not the 3D scene: titles, captions, instruments and how sure the position is. It is
 * drawn on a canvas, so that a film shows exactly what the player saw.
 */

/** The colours of the player's marker on the map. */
export const SURE: Record<Certainty, { colour: string; label: string }> = {
  measured: { colour: '#39ff9c', label: 'MEASURED' },
  tracking: { colour: '#6cdaff', label: 'ESTIMATED' },
  estimated: { colour: '#ffc370', label: 'ESTIMATED, LESS SURE' },
  quantum: { colour: '#bc9bff', label: 'ESTIMATED IN QUANTUM' },
  pieced: { colour: '#e59a86', label: 'WORKED OUT AFTERWARDS' },
  unknown: { colour: '#96a6b2', label: 'POSITION UNKNOWN' },
}

export type Label = { x: number; y: number; text: string; note?: string; colour: string; strength: number }
export type Picture = {
  title?: { card: ArrivalTitle; ms: number } | null
  caption?: { text: string; ms: number; left: number }
  /** 0 to 1, over everything. */
  dark: number
  flash: number
  /** Black bars of a film. */
  bars: boolean
  certainty: Certainty
  drift: number
  note?: string
  /** Nothing was recorded at this moment. */
  paused?: boolean
  instruments: { name: string; value: string }[]
  labels: Label[]
  cockpit: { heading: number | null; horizon: { x: number; y: number; tilt: number } | null } | null
  still: boolean
}

const BODY = "'Saira', 'Rajdhani', 'Segoe UI', sans-serif"
const HEAD = "'Orbitron', 'Segoe UI', sans-serif"

/** The timing of src/styles/title.css: when each line comes in, and for how long. */
const LINES = { kicker: [200, 700], name: [350, 1300], line: [600, 1100], where: [950, 700], detail: [1150, 700] } as const
const easeOut = (k: number) => 1 - (1 - k) ** 2
/** cubic-bezier(0.16, 1, 0.3, 1) comes very close to this. */
const settle = (k: number) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k))

/** How far each line of a title is in, 0 to 1. It leaves the way it came. */
export function titleStep(ms: number, part: keyof typeof LINES, still = false) {
  if (ms < 0 || ms >= TITLE_MS) return 0
  const [delay, lasts] = LINES[part]
  if (still) return Math.min(1, (TITLE_MS - ms) / 900)
  const k = Math.min(1, Math.max(0, (ms - delay) / lasts), Math.max(0, (TITLE_MS + 200 - delay - ms) / lasts))
  return part === 'name' ? settle(k) : easeOut(k)
}

type Ctx = CanvasRenderingContext2D
function put(c: Ctx, text: string, x: number, y: number, font: string, colour: string, spacing = 0) {
  c.font = font
  c.letterSpacing = `${spacing}px`
  c.fillStyle = colour
  c.fillText(text, x + (c.textAlign === 'center' ? spacing / 2 : 0), y)
  c.letterSpacing = '0px'
}

function drawTitle(c: Ctx, w: number, h: number, card: ArrivalTitle, ms: number, still: boolean) {
  const u = Math.min(w, h * 1.78) / 130
  const mid = w / 2
  // High enough to leave the ship in the middle of the picture free.
  let y = h * 0.15
  c.save()
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.shadowColor = 'rgba(0,10,20,.95)'
  c.shadowBlur = 1.4 * u
  const line = (part: 'kicker' | 'where' | 'detail', text: string, size: number, weight: number, colour: string, wide: number) => {
    if (!text) return
    const k = titleStep(ms, part, still)
    c.globalAlpha = k
    put(c, text, mid, y + (still ? 0 : (1 - k) * 0.8 * u), `${weight} ${fitted(c, text, size * u, weight, wide * size * u, w * 0.94)}px ${BODY}`, colour, wide * size * u)
  }
  line('kicker', card.kicker, 1.9, 600, '#7fd3f5', 0.5)
  y += 5.2 * u
  const k = titleStep(ms, 'name', still)
  const size = 6 * u * Math.min(1, 20 / card.title.length)
  c.globalAlpha = k
  if (!still && k < 0.98) c.filter = `blur(${((1 - k) * 0.5 * u).toFixed(2)}px)`
  put(c, card.title.toUpperCase(), mid, y, `600 ${size}px ${HEAD}`, '#fff', size * (still ? 0.08 : 0.35 - 0.27 * k))
  c.filter = 'none'
  y += 4.6 * u
  const across = 46 * u * (still ? 1 : titleStep(ms, 'line'))
  c.globalAlpha = titleStep(ms, 'line', still)
  if (across > 1) {
    const g = c.createLinearGradient(mid - across / 2, 0, mid + across / 2, 0)
    g.addColorStop(0, 'rgba(61,214,255,0)'); g.addColorStop(0.5, '#3dd6ff'); g.addColorStop(1, 'rgba(61,214,255,0)')
    c.fillStyle = g
    c.fillRect(mid - across / 2, y, across, Math.max(1, 0.2 * u))
  }
  y += 3 * u
  line('where', card.where, 2, 500, '#fff', 0.12)
  y += 3 * u
  line('detail', card.detail, 1.6, 400, '#c3ced8', 0)
  c.restore()
}

/** A font size at which the text still fits. */
function fitted(c: Ctx, text: string, size: number, weight: number, spacing: number, most: number) {
  c.font = `${weight} ${size}px ${BODY}`
  const wide = c.measureText(text).width + spacing * text.length
  return wide > most ? (size * most) / wide : size
}

function drawCockpit(c: Ctx, w: number, h: number, u: number, { heading, horizon }: NonNullable<Picture['cockpit']>) {
  c.save()
  c.strokeStyle = c.fillStyle = 'rgba(140,225,255,.8)'
  c.lineWidth = Math.max(1, u * 0.12)
  c.translate(w / 2, h / 2)
  c.beginPath()
  c.arc(0, 0, 1.1 * u, 0, Math.PI * 2)
  for (const [x, y] of [[1, 0], [-1, 0], [0, -1]]) { c.moveTo(x * 1.1 * u, y * 1.1 * u); c.lineTo(x * 2.6 * u, y * 2.6 * u) }
  c.stroke()
  c.translate(-w / 2, -h / 2)
  if (horizon) {
    c.save()
    c.translate(horizon.x, horizon.y)
    c.rotate(horizon.tilt)
    c.beginPath()
    for (const side of [-1, 1]) { c.moveTo(side * 7 * u, 0); c.lineTo(side * 18 * u, 0); c.moveTo(side * 7 * u, 0); c.lineTo(side * 7 * u, 1 * u) }
    c.stroke()
    c.restore()
  }
  if (heading != null) {
    const y = h * 0.13
    c.textAlign = 'center'
    for (let d = Math.ceil((heading - 40) / 10) * 10; d <= heading + 40; d += 10) {
      const x = w / 2 + (d - heading) * 0.62 * u
      c.globalAlpha = 1 - Math.abs(d - heading) / 48
      c.fillRect(x, y, Math.max(1, u * 0.12), d % 30 ? 0.7 * u : 1.3 * u)
      if (d % 30 === 0) put(c, ({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' } as Record<number, string>)[(d + 360) % 360] ?? String((d + 360) % 360), x, y - 0.8 * u, `600 ${1.5 * u}px ${BODY}`, '#cdefff')
    }
    c.globalAlpha = 1
    c.beginPath(); c.moveTo(w / 2, y + 1.8 * u); c.lineTo(w / 2 - 0.8 * u, y + 3 * u); c.lineTo(w / 2 + 0.8 * u, y + 3 * u); c.closePath(); c.fill()
  }
  c.restore()
}

/** A distance that may be far out needs no digits after the point. */
export const near = (m: number) => (m < 1000 ? `${Math.max(1, Math.round(m))} m` : m < 1e6 ? `${(m / 1000).toFixed(m < 1e4 ? 1 : 0)} km` : `${Math.round(m / 1e6).toLocaleString('en-US')} thousand km`)

/** Draws over whatever is on the canvas. */
export function drawPicture(c: Ctx, w: number, h: number, p: Picture) {
  // The film's own measure, the same share of the picture at any size.
  const u = Math.max(5.5, Math.min(w, h * 1.78) / 130)
  c.save()
  c.textBaseline = 'alphabetic'
  if (p.flash > 0) { c.fillStyle = `rgba(214,240,255,${p.flash})`; c.fillRect(0, 0, w, h) }
  if (p.cockpit) drawCockpit(c, w, h, u, p.cockpit)

  c.textAlign = 'left'
  for (const l of p.labels) {
    c.globalAlpha = l.strength
    c.shadowColor = 'rgba(0,8,16,.95)'
    c.shadowBlur = 0.6 * u
    c.strokeStyle = l.colour
    c.lineWidth = Math.max(1, 0.12 * u)
    c.beginPath(); c.moveTo(l.x, l.y); c.lineTo(l.x + 1.6 * u, l.y - 1.6 * u); c.lineTo(l.x + 2.4 * u, l.y - 1.6 * u); c.stroke()
    put(c, l.text, l.x + 2.8 * u, l.y - 1.2 * u, `600 ${1.55 * u}px ${BODY}`, '#eaf7ff')
    if (l.note) put(c, l.note, l.x + 2.8 * u, l.y + 0.4 * u, `500 ${1.3 * u}px ${BODY}`, '#b4cbd8')
  }
  c.globalAlpha = 1
  c.shadowBlur = 0

  const bar = p.bars ? Math.max(0, h * 0.07) : 0
  if (bar) { c.fillStyle = '#000'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar) }

  // How sure the position is stays on the picture, also in a film that someone else sees.
  const base = h - bar - 2.4 * u, left = 2.6 * u
  const sure = SURE[p.certainty]
  const how = p.certainty === 'tracking' || p.certainty === 'estimated' || p.certainty === 'quantum' || p.certainty === 'pieced' ? (p.drift > 0 ? `may be out by ${near(p.drift)}` : 'position worked out from the instruments')
    : p.certainty === 'measured' ? 'position given by the game' : 'the last known place is shown'
  c.shadowColor = 'rgba(0,8,16,.95)'
  c.shadowBlur = 0.7 * u
  c.fillStyle = c.strokeStyle = sure.colour
  c.lineWidth = 0.22 * u
  c.beginPath()
  const cx = left + 0.8 * u, cy = base - 1.7 * u, r = 0.85 * u
  c.moveTo(cx, cy - r); c.lineTo(cx + r, cy); c.lineTo(cx, cy + r); c.lineTo(cx - r, cy); c.closePath()
  if (p.certainty === 'measured') c.fill()
  else { c.setLineDash([0.5 * u, 0.32 * u]); c.stroke(); c.setLineDash([]) }
  put(c, p.paused ? 'RECORDING PAUSED' : sure.label, left + 2.4 * u, base - 1.6 * u, `600 ${1.5 * u}px ${BODY}`, '#eaf7ff', 0.1 * u)
  put(c, p.note ?? how, left + 2.4 * u, base, `500 ${1.3 * u}px ${BODY}`, '#b4cbd8')

  c.textAlign = 'right'
  let x = w - 2.6 * u
  for (const i of [...p.instruments].reverse()) {
    put(c, i.value, x, base - 1.3 * u, `600 ${2.1 * u}px ${BODY}`, '#eaf7ff')
    const wide = c.measureText(i.value).width
    put(c, i.name, x, base, `500 ${1.2 * u}px ${BODY}`, '#b4cbd8')
    x -= Math.max(wide, c.measureText(i.name).width) + 2.4 * u
  }

  if (p.caption && !p.title) {
    c.textAlign = 'center'
    c.globalAlpha = Math.max(0, Math.min(1, p.caption.ms / 500, p.caption.left / 500))
    put(c, p.caption.text, w / 2, h - bar - 7.5 * u, `600 ${2.2 * u}px ${BODY}`, '#fff', 0.06 * u)
    c.globalAlpha = 1
  }
  c.shadowBlur = 0
  if (p.title) drawTitle(c, w, h, p.title.card, p.title.ms, p.still)
  if (p.dark > 0) { c.fillStyle = `rgba(0,0,0,${p.dark})`; c.fillRect(0, 0, w, h) }
  c.restore()
}
