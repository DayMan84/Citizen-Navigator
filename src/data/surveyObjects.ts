/** Things a survey can put on the ground, drawn from straight above and to scale. The drawings are our own. */
export const OBJECTS = {
  building: { label: 'Building', long: 30, wide: 20, even: false },
  pad: { label: 'Landing pad', long: 60, wide: 60, even: false },
  rock: { label: 'Rock', long: 10, wide: 8, even: true },
  slab: { label: 'Rock slab', long: 16, wide: 11, even: true },
  spire: { label: 'Rock spire', long: 20, wide: 14, even: true },
  tree: { label: 'Tree', long: 8, wide: 8, even: true },
  wreck: { label: 'Wreck', long: 60, wide: 32, even: false },
} as const
export type ObjectKind = keyof typeof OBJECTS
/** Also the order they are drawn in, so that trees stand over buildings. */
export const OBJECT_KINDS: ObjectKind[] = ['pad', 'building', 'wreck', 'slab', 'rock', 'spire', 'tree']
export const isObjectKind = (v: unknown): v is ObjectKind => typeof v === 'string' && Object.hasOwn(OBJECTS, v)
/** Kinds that lie about in numbers: dragging leaves a trail of them, each a little different. */
export const scatters = (kind: ObjectKind) => OBJECTS[kind].even

/** Draws one, front up, into a square of `size` pixels at x, y. The square is later stretched to its length and width. */
export function drawObject(ctx: CanvasRenderingContext2D, kind: ObjectKind, x: number, y: number, size: number) {
  ctx.save()
  ctx.translate(x + size / 2, y + size / 2)
  ctx.scale(size / 200, size / 200)
  ctx.lineJoin = 'round'
  DRAW[kind](ctx)
  ctx.restore()
}

type Ctx = CanvasRenderingContext2D
const shape = (c: Ctx, points: number[], fill: string, line?: string, width = 3) => {
  c.beginPath()
  for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
  c.closePath()
  c.fillStyle = fill
  c.fill()
  if (!line) return
  c.strokeStyle = line
  c.lineWidth = width
  c.stroke()
}
const disc = (c: Ctx, x: number, y: number, r: number, fill: string) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = fill; c.fill() }
/** Always the same numbers, so that a drawing looks the same every time. */
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

const DRAW: Record<ObjectKind, (c: Ctx) => void> = {
  building(c) {
    c.fillStyle = 'rgba(0,0,0,0.4)'; c.fillRect(-88, -88, 184, 184)
    c.fillStyle = '#8d9297'; c.fillRect(-94, -94, 180, 180)
    c.fillStyle = '#b4b9bd'; c.fillRect(-86, -86, 164, 164)
    c.strokeStyle = '#949a9f'; c.lineWidth = 2
    for (const v of [-45, -4, 37]) { c.beginPath(); c.moveTo(v, -86); c.lineTo(v, 78); c.moveTo(-86, v); c.lineTo(78, v); c.stroke() }
    for (const [x, y, w, h] of [[-72, -72, 44, 30], [18, -66, 42, 42], [-66, 28, 30, 38]]) {
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(x + 6, y + 6, w, h)
      c.fillStyle = '#6f777e'; c.fillRect(x, y, w, h)
      c.fillStyle = '#878f96'; c.fillRect(x + 4, y + 4, w - 8, h - 8)
    }
    // The front.
    c.fillStyle = '#e0a03c'; c.fillRect(-26, -96, 44, 8)
  },
  pad(c) {
    const cut = 34, a = 96
    shape(c, [-a + cut, -a, a - cut, -a, a, -a + cut, a, a - cut, a - cut, a, -a + cut, a, -a, a - cut, -a, -a + cut], '#565c61', '#33383c', 5)
    const b = a - 12
    shape(c, [-b + cut, -b, b - cut, -b, b, -b + cut, b, b - cut, b - cut, b, -b + cut, b, -b, b - cut, -b, -b + cut], '#696f74', '#d9b13f', 3)
    c.strokeStyle = '#e8ecee'; c.lineWidth = 5
    c.beginPath(); c.arc(0, 0, 52, 0, Math.PI * 2); c.stroke()
    // An arrow shows which way ships face.
    shape(c, [0, -36, 24, 22, 0, 8, -24, 22], '#e8ecee')
    for (const [x, y] of [[-66, -66], [66, -66], [66, 66], [-66, 66]]) disc(c, x, y, 6, '#ffd36b')
  },
  rock(c) {
    shape(c, [-50, -78, 24, -90, 82, -42, 96, 28, 56, 88, -26, 94, -84, 50, -92, -20], 'rgba(0,0,0,0.35)')
    shape(c, [-56, -84, 16, -96, 74, -50, 86, 20, 46, 78, -34, 84, -90, 42, -96, -26], '#77716a', '#3f3b37', 4)
    shape(c, [-56, -84, 16, -96, 10, -30, -44, -14, -96, -26], '#a39c92')
    shape(c, [16, -96, 74, -50, 34, 0, 10, -30], '#8f8980')
    shape(c, [34, 0, 86, 20, 46, 78, 2, 40], '#5a554f')
    shape(c, [-44, -14, 2, 40, -34, 84, -90, 42], '#6b655e')
  },
  slab(c) {
    // Flat layers on top of each other, each a little smaller.
    shape(c, [-80, -58, -20, -82, 56, -74, 97, -20, 86, 50, 30, 90, -52, 84, -88, 30], 'rgba(0,0,0,0.35)')
    shape(c, [-88, -64, -28, -90, 48, -82, 90, -28, 78, 42, 22, 82, -60, 76, -96, 22], '#5d5751', '#38332f', 4)
    shape(c, [-80, -56, -26, -80, 42, -72, 78, -26, 64, 30, 14, 66, -54, 60, -84, 18], '#7a736b', '#4c4640', 3)
    shape(c, [-70, -48, -22, -70, 34, -60, 52, -22, 40, 16, -2, 44, -48, 40, -70, 10], '#968e84', '#5a534c', 3)
    c.strokeStyle = '#6b645c'; c.lineWidth = 3
    c.beginPath(); c.moveTo(-60, -18); c.lineTo(-22, -10); c.lineTo(-6, 20); c.moveTo(-22, -10); c.lineTo(8, -40); c.stroke()
  },
  spire(c) {
    // Ledges that get smaller up to a pale tip. The shadow lies all round, as each one is turned another way.
    shape(c, [-78, -60, -10, -98, 70, -70, 98, 0, 70, 74, 0, 98, -76, 66, -98, -4], 'rgba(0,0,0,0.42)')
    shape(c, [-64, -50, -8, -82, 58, -58, 82, 0, 56, 62, -2, 82, -62, 54, -82, -2], '#57514b', '#332e2a', 4)
    shape(c, [-64, -50, -8, -82, 58, -58, 6, -6, -82, -2], '#746d65')
    shape(c, [-38, -30, -2, -52, 38, -36, 52, 4, 32, 40, -6, 50, -40, 30, -50, -4], '#8a8279', '#4b4540', 3)
    shape(c, [-38, -30, -2, -52, 38, -36, 8, -6, -50, -4], '#a59d92')
    shape(c, [-14, -16, 8, -26, 26, -8, 20, 14, -4, 20, -18, 4], '#d2cabd', '#5f5851', 3)
  },
  tree(c) {
    const roll = dice(7)
    disc(c, 8, 8, 84, 'rgba(0,0,0,0.35)')
    disc(c, 0, 0, 74, '#2a4526')
    for (let i = 0; i < 16; i++) { const t = (i / 16) * Math.PI * 2; disc(c, Math.cos(t) * 68, Math.sin(t) * 68, 16 + roll() * 9, '#2f4d2a') }
    for (let i = 0; i < 40; i++) {
      const t = roll() * Math.PI * 2, d = Math.sqrt(roll()) * 66, x = Math.cos(t) * d, y = Math.sin(t) * d
      disc(c, x, y, 9 + roll() * 10, x + y < -20 ? '#5d8449' : x + y < 40 ? '#456b39' : '#355630')
    }
  },
  wreck(c) {
    const burnt = c.createRadialGradient(0, 10, 20, 0, 10, 98)
    burnt.addColorStop(0, 'rgba(15,12,10,0.8)'); burnt.addColorStop(1, 'rgba(15,12,10,0)')
    c.fillStyle = burnt; c.fillRect(-100, -100, 200, 200)
    // The nose has broken off and lies a little to the side.
    shape(c, [6, -96, 26, -58, 18, -34, 2, -42, -14, -32, -12, -62], '#8b9298', '#2b2f33', 3)
    shape(c, [-20, -22, -4, -12, 10, -24, 22, -14, 28, 20, 84, 52, 78, 68, 30, 60, 22, 88, -20, 90, -28, 62, -58, 66, -40, 34, -28, 16], '#79818a', '#2b2f33', 3)
    shape(c, [-12, 0, 12, -4, 14, 44, -10, 48], '#59616a')
    shape(c, [-74, 34, -50, 26, -62, 52, -90, 58], '#6d757d', '#2b2f33', 3)
    disc(c, -8, 72, 9, '#1d1a18'); disc(c, 12, 72, 9, '#1d1a18')
    for (const [x, y, r] of [[52, -30, 6], [66, -8, 4], [-56, -34, 5], [-70, -4, 4], [44, 82, 5]]) shape(c, [x - r, y, x, y - r, x + r, y + r / 2, x - r / 3, y + r], '#5d656d')
  },
}
