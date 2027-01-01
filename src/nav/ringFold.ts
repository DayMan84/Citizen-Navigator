import { RING } from '../../electron/services/cardPlacement'
import { during, lerp } from './cardFold'

/** Middle of the band round the globe, and how thick it is as a ring and as a line. */
const BAND = { r: 240, ring: 66, line: 58 }
const CENTRE = RING.size / 2
/** Bent less than this in all, the band is drawn as a straight line. */
const FLAT = 0.004

/**
 * The round card part way through opening its ring into a line. `t` runs from 0, the ring, to 1. All in the
 * window's own units. The band lies along the nearer edge of the screen, is cut
 * on the far side and always bends evenly, so it opens from there like a hand. At the bottom it all happens upside down.
 */
export type RingPose = {
  /** Middle of the globe. */
  centre: { x: number; y: number }
  /** Strength of the picture in the globe, like a video link: 1 is clear. */
  video: number
  /** How visible the compass and the marks on the globe are. They wait for a steady picture. */
  marks: number
  /** 0 for a ring, 1 for a line. */
  open: number
  thickness: number
  /** Length along the band's middle. */
  length: number
  /** How far round the band goes, in radians. */
  sweep: number
  /** Middle of the band, measured from the edge it lies along. */
  top: { x: number; y: number }
  /** Along the bottom edge: the ring is cut at its top, and curls up from the line. */
  up: boolean
}

export function ringPose(t: number, at: number, edge: 'top' | 'bottom'): RingPose {
  const video = 1 - during(t, 0, 0.3)
  const open = during(t, 0.24, 0.9)
  const thickness = lerp(BAND.ring, BAND.line, open)
  const sweep = 2 * Math.PI * (1 - open)
  const half = sweep / 2
  const flat = sweep < FLAT
  // As it opens the curve gets wider, and must still fit the window.
  const room = half > Math.PI / 2 ? (RING.size - 2) / (1 - Math.cos(half)) : (RING.line / 2 - 1) / Math.sin(half)
  const full = lerp(2 * Math.PI * BAND.r, RING.line - 8, open)
  const length = flat ? full : Math.min(full, (room - thickness / 2) * sweep)
  const r = length / Math.max(sweep, FLAT)
  const reach = flat ? length / 2 : half >= Math.PI / 2 ? r + thickness / 2 : (r + thickness / 2) * Math.sin(half)
  const centre = { x: at * (RING.line - RING.size) + CENTRE, y: CENTRE }
  // The ring stays round its globe until its ends need the room.
  const x = Math.min(Math.max(centre.x, reach + 1), RING.line - reach - 1)
  const low = flat ? thickness / 2 : half > Math.PI / 2 ? r - (r + thickness / 2) * Math.cos(half) : r - (r - thickness / 2) * Math.cos(half)
  const y = Math.min(Math.max(lerp(CENTRE - BAND.r, 0, open), 1 + thickness / 2), RING.size - 1 - low)
  return { centre, video, marks: during(video, 0.6, 1), open, thickness, length, sweep, top: { x, y }, up: edge === 'bottom' }
}

/** A point `s` of the way along the band, `out` from its middle. Out is towards the edge of the screen once it is a line. */
export function onBand({ sweep, length, top, up }: RingPose, s: number, out = 0) {
  const turned = (y: number) => (up ? RING.size - y : y)
  if (sweep < FLAT) return { x: top.x + (s - 0.5) * length, y: turned(top.y - out) }
  const r = length / sweep
  const a = (s - 0.5) * sweep
  return { x: top.x + (r + out) * Math.sin(a), y: turned(top.y + r - (r + out) * Math.cos(a)) }
}

const xy = ({ x, y }: { x: number; y: number }) => `${x.toFixed(2)} ${y.toFixed(2)}`

/** SVG path along the band between two points on it. Goes backwards when `to` is less than `from`. */
export function bandArc(pose: RingPose, from: number, to: number, out = 0, move = true) {
  let d = (move ? 'M' : 'L') + xy(onBand(pose, from, out))
  const r = pose.length / Math.max(pose.sweep, FLAT) + out
  // An arc cannot describe half a circle or more in one go.
  const steps = Math.max(1, Math.ceil(Math.abs(to - from) * 3))
  for (let i = 1; i <= steps; i++) {
    const end = xy(onBand(pose, from + ((to - from) * i) / steps, out))
    d += pose.sweep < FLAT ? `L${end}` : `A${r.toFixed(2)} ${r.toFixed(2)} 0 0 ${to > from !== pose.up ? 1 : 0} ${end}`
  }
  return d
}

/** Outline of the whole band. */
export const bandPath = (pose: RingPose) =>
  `${bandArc(pose, 0, 1, pose.thickness / 2)}${bandArc(pose, 1, 0, -pose.thickness / 2, false)}Z`

/** Past this angle from upright, text is turned round so it is never upside down. */
const TURN = (100 * Math.PI) / 180

/** Which way up text at `s` goes. It fades as it turns round on the way between ring and line. */
export function textAt({ sweep, open, up }: RingPose, s: number) {
  const bend = Math.abs((s - 0.5) * sweep)
  const angle = up ? Math.PI - bend : bend
  const moving = Math.min(1, open * 12, (1 - open) * 12)
  return { flipped: angle > TURN, opacity: 1 - moving * (1 - Math.min(1, Math.abs(angle - TURN) / 0.22)) }
}

/**
 * The parts of the band with one of them exactly at the foot of the ring. `before` and `after` are the parts on either
 * side of it, in their order along the band, and each side fills its own half of the ring. Cut at the foot, the piece
 * lies across the cut (past the end of the band) and moves inside it as the ring opens.
 */
export function aroundFoot({ up, open }: Pick<RingPose, 'up' | 'open'>, before: number[], foot: number, after: number[]) {
  const sum = (w: number[]) => w.reduce((a, b) => a + b, 0)
  const wide = foot / (sum(before) + foot + sum(after)), half = (1 - wide) / 2
  const lay = (weights: number[], start: number) => shares(weights).map((p) => ({ from: start + p.from * half, to: start + p.to * half }))
  if (up) return [...lay(before, 0), { from: half, to: half + wide }, ...lay(after, half + wide)]
  const shift = (wide / 2) * Math.max(0, 1 - open * 8)
  return [...lay(before, shift), ...lay(after, shift + half), { from: shift + 2 * half, to: shift + 1 }]
}

/** Where each part of the band starts and ends, from their relative sizes. */
export function shares(weights: number[]) {
  const total = weights.reduce((a, b) => a + b, 0)
  let from = 0
  return weights.map((w) => ({ from, to: (from += w / total) }))
}
