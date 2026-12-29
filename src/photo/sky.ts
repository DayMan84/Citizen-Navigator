import type { MapPlace } from '@/data/stanton'
import { globalToLocalKm, surfaceBearingDeg, surfaceDistanceM } from '@/nav/frames'
import { axes, dip, othersThan, sight, sizeOf, sunDisc, sunSight, topDeg, turnMs, wrap, type Vec3 } from '@/nav/photo'
import { sunPosition } from '@/nav/sun'

type Look = { km: Vec3; body: MapPlace; at: number; bearing: number; lens: number; subject: Vec3 | null; heightM: number | null; subjectName: string }
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
export const compassOf = (deg: number) => POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]
/** Degrees of sky that the strip is wide. */
export const spanOf = (lens: number) => Math.min(200, Math.max(24, lens * 2))

const SKY: [number, string, string][] = [
  // Sun height, colour overhead, colour at the horizon.
  [-12, '#03060d', '#060c18'], [-6, '#0a1530', '#1f3a66'], [-3, '#1c2f58', '#c77a45'], [1, '#33507f', '#f3a552'], [7, '#4b76a8', '#d8c3a0'], [20, '#4f83b8', '#b9d2e2'],
]
const hex = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
function tint(high: number, k: 1 | 2) {
  const i = Math.max(1, SKY.findIndex((s) => s[0] > high)), last = high >= SKY.at(-1)![0], [a, b] = last ? [SKY.at(-1)!, SKY.at(-1)!] : [SKY[i - 1], SKY[i]]
  const share = last ? 0 : Math.min(1, Math.max(0, (high - a[0]) / (b[0] - a[0]))), x = hex(a[k]), y = hex(b[k])
  return `rgb(${x.map((v, n) => Math.round(v + (y[n] - v) * share)).join()})`
}

/** The view from the camera's spot as a drawing: true angles and sizes, made-up colours and a level horizon. */
export function drawSky(c: CanvasRenderingContext2D, w: number, h: number, v: Look) {
  const { km, body, at, bearing } = v, low = dip(km, body)
  const wide = spanOf(v.lens), px = w / wide, ground = Math.max(h * 0.6, h - 46)
  const X = (az: number) => w / 2 + wrap(az - bearing) * px, Y = (el: number) => ground - (el + low) * px
  const sun = sunSight(km, body, at), high = sun.el + low
  const sky = c.createLinearGradient(0, 0, 0, ground)
  sky.addColorStop(0, tint(high, 1)); sky.addColorStop(1, tint(high, 2))
  c.fillStyle = sky; c.fillRect(0, 0, w, ground)
  const font = (size: number, weight = 500) => { c.font = `${weight} ${size}px 'Saira', 'Segoe UI', sans-serif` }
  const say = (words: string, x: number, y: number, colour = '#fff', align: CanvasTextAlign = 'center') => { c.textAlign = align; c.lineWidth = 3; c.lineJoin = 'round'; c.strokeStyle = 'rgba(2,10,18,.8)'; c.strokeText(words, x, y); c.fillStyle = colour; c.fillText(words, x, y) }

  c.save(); c.beginPath(); c.rect(0, 0, w, ground); c.clip()
  // Other worlds, the far ones first.
  const worlds = othersThan(body).map((p) => ({ p, s: sight(km, body, p.position, at), size: sizeOf(km, body, p, at) })).filter((x) => x.size > 0.04 && x.s.el + low + x.size > 0).sort((a, b) => b.s.km - a.s.km)
  const { up } = axes(km), sunAt = globalToLocalKm(sunPosition(), body, at)
  for (const { p, s, size } of worlds) {
    const x = X(s.az), y = Y(s.el), r = Math.max(2.5, size * px)
    if (x < -r || x > w + r || y < -r) continue
    // Which way its lit side points, on the picture.
    const there = globalToLocalKm(p.position, body, at), out = there.map((n, i) => (n - km[i]) / s.km) as Vec3, light = sunAt.map((n, i) => n - there[i]) as Vec3
    const l = Math.hypot(...light), right = [out[1] * up[2] - out[2] * up[1], out[2] * up[0] - out[0] * up[2], out[0] * up[1] - out[1] * up[0]], rl = Math.hypot(...right) || 1
    const side = right.map((n) => n / rl), over = [side[1] * out[2] - side[2] * out[1], side[2] * out[0] - side[0] * out[2], side[0] * out[1] - side[1] * out[0]]
    const on = (a: number[]) => (light[0] * a[0] + light[1] * a[1] + light[2] * a[2]) / l
    const toUs = -on(out)
    c.save(); c.translate(x, y); c.fillStyle = 'rgba(20,28,40,.9)'; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill()
    c.rotate(Math.atan2(-on(over), on(side)))
    c.beginPath(); c.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); c.ellipse(0, 0, r * Math.abs(toUs), r, 0, Math.PI / 2, -Math.PI / 2, toUs < 0)
    c.fillStyle = p.color; c.fill(); c.restore()
    font(11.5, 600)
    if (y - r - 6 > 10) say(p.name, x, y - r - 6, '#e6f4fb')
    else say(p.name, x, Math.min(ground - 6, Math.max(14, y + r + 13)), '#e6f4fb')
  }
  // The way of the sun over the whole turn.
  const turn = turnMs(body)
  c.setLineDash([4, 5]); c.lineWidth = 1.5; c.strokeStyle = 'rgba(255,224,140,.75)'; c.beginPath()
  let last: number | null = null
  for (let i = 0; i <= 360; i++) { const s = sunSight(km, body, at + (i / 360 - 0.5) * turn), x = X(s.az); if (last == null || Math.abs(x - last) > w / 2) c.moveTo(x, Y(s.el)); else c.lineTo(x, Y(s.el)); last = x }
  c.stroke(); c.setLineDash([])
  const disc = Math.max(4, sunDisc(body) * px), sx = X(sun.az), sy = Y(sun.el)
  if (high > -2) { const glow = c.createRadialGradient(sx, sy, 0, sx, sy, disc * 9); glow.addColorStop(0, 'rgba(255,236,190,.95)'); glow.addColorStop(0.12, 'rgba(255,214,130,.5)'); glow.addColorStop(1, 'rgba(255,190,90,0)'); c.fillStyle = glow; c.fillRect(sx - disc * 9, sy - disc * 9, disc * 18, disc * 18) }
  c.fillStyle = '#fff6df'; c.beginPath(); c.arc(sx, sy, disc, 0, 7); c.fill()
  c.restore()

  const shade = c.createLinearGradient(0, ground, 0, h)
  const lit = Math.min(1, Math.max(0.12, (high + 6) / 20))
  shade.addColorStop(0, `rgb(${Math.round(88 * lit)},${Math.round(68 * lit)},${Math.round(50 * lit)})`); shade.addColorStop(1, '#0a0b0d')
  if (v.subject) {
    const way = surfaceDistanceM(km, v.subject, body.radiusKm!) / 1000, x = X(surfaceBearingDeg(km, v.subject)), top = topDeg(v.heightM, way, body.radiusKm!)
    if (top) {
      const tall = top * px
      c.beginPath(); c.moveTo(x - tall * 1.7, ground); c.lineTo(x - tall * 0.55, ground - tall * 0.62); c.lineTo(x, ground - tall); c.lineTo(x + tall * 0.7, ground - tall * 0.52); c.lineTo(x + tall * 1.8, ground); c.closePath()
      const back = Math.abs(wrap(sun.az - bearing)) < 90
      c.fillStyle = back ? 'rgb(24,20,24)' : `rgb(${Math.round(150 * lit)},${Math.round(112 * lit)},${Math.round(78 * lit)})`; c.fill()
    }
    // On the mountain itself, where it covers neither the sun nor the top.
    font(12, 600); say(top === 0 ? `${v.subjectName}: hidden by the curve` : v.subjectName, x, ground - 8, '#ffd9ab')
    if (!top) { c.strokeStyle = '#ffb35c'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, ground - 4); c.lineTo(x, ground + 5); c.stroke() }
  }
  c.fillStyle = shade; c.fillRect(0, ground, w, h - ground)
  font(11.5)
  const tick = wide > 120 ? 30 : wide > 60 ? 15 : 5
  for (let az = Math.ceil((bearing - wide / 2) / tick) * tick; az <= bearing + wide / 2; az += tick) {
    const x = X(az), d = ((az % 360) + 360) % 360
    if (x < 14 || x > w - 14) continue
    c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(x, ground, 1, 5)
    say(d % 45 ? `${d}°` : POINTS[d / 45], x, ground + 18, '#dbe9f1')
  }
  // The edges of the picture.
  const half = (v.lens / 2) * px
  if (half < w / 2 - 2) { c.fillStyle = 'rgba(2,8,14,.45)'; c.fillRect(0, 0, w / 2 - half, h); c.fillRect(w / 2 + half, 0, w / 2 - half, h); c.strokeStyle = '#6ee7ff'; c.lineWidth = 1; c.strokeRect(w / 2 - half, 0.5, half * 2, h - 1) }
  font(12, 600)
  if (high > 0 && (sx < 0 || sx > w || sy < 0)) { const x = Math.min(w - 8, Math.max(8, sx)), align = sx < 8 ? 'left' : sx > w - 8 ? 'right' : 'center'; say(`${sx < 0 ? '◂ ' : ''}Sun ${compassOf(sun.az)}, ${Math.round(high)}° up${sx > w ? ' ▸' : ''}`, x, 16, '#ffe08c', align) }
}
