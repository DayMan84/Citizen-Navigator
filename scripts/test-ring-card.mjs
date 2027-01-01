import assert from 'node:assert/strict'
import { build } from 'esbuild'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/nav/ringFold'; export * from './src/nav/cardFold'; export * from './electron/services/cardPlacement'", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': path.join(root, 'src') },
})
const mod = { exports: {} }
new Function('module', 'exports', outputFiles[0].text)(mod, mod.exports)
const m = mod.exports
const { ringPose, onBand, bandPath, textAt, shares, RING } = m
const steps = Array.from({ length: 201 }, (_, i) => i / 200)
const along = Array.from({ length: 81 }, (_, i) => i / 80)
const each = (f) => { for (const at of [0, 0.2, 0.5, 1]) for (const edge of ['top', 'bottom']) f(at, edge) }

test('closed, the band is a full ring round the globe with a clear picture', () => each((at, edge) => {
  const p = ringPose(0, at, edge)
  assert.deepEqual([p.video, p.marks, p.open], [1, 1, 0])
  for (const s of along) {
    const q = onBand(p, s)
    assert(Math.abs(Math.hypot(q.x - p.centre.x, q.y - p.centre.y) - 240) < 1e-6)
  }
  // From left to right, with the cut on the side away from the edge.
  assert(onBand(p, 0.25).x < p.centre.x && onBand(p, 0.75).x > p.centre.x && onBand(p, 0.01).y > p.centre.y === (edge === 'top'))
}))
test('open, it is a level line across the window at the nearer edge', () => each((at, edge) => {
  const p = ringPose(1, at, edge)
  assert.deepEqual([p.video, p.marks, p.open], [0, 0, 1])
  const [a, b] = [onBand(p, 0), onBand(p, 1)]
  assert(Math.abs(a.y - b.y) < 1e-6 && Math.abs(b.x - a.x - (RING.line - 8)) < 1e-6)
  assert(Math.abs(edge === 'top' ? a.y - p.thickness / 2 - 1 : RING.size - 1 - a.y - p.thickness / 2) < 1e-6)
}))
test('on the way it bends evenly, never leaves the window and never jumps', () => each((at, edge) => {
  let last
  for (const t of steps) {
    const p = ringPose(t, at, edge)
    const points = along.flatMap((s) => [onBand(p, s, p.thickness / 2), onBand(p, s, -p.thickness / 2)])
    for (const q of points) assert(q.x > -0.01 && q.x < RING.line + 0.01 && q.y > -0.01 && q.y < RING.size + 0.01, `${at} ${edge} ${t} ${q.x} ${q.y}`)
    if (last) points.forEach((q, i) => assert(Math.hypot(q.x - last[i].x, q.y - last[i].y) < 30, `${t} jumps`))
    assert(!/NaN|Infinity/.test(bandPath(p)))
    // The picture is gone before the ring lets go of it.
    if (p.open > 0.05) assert(p.video < 0.1, `${t} ${p.video}`)
    last = points
  }
}))
test('it curls away from the edge the line lies along', () => {
  for (const edge of ['top', 'bottom']) for (const t of [0.4, 0.55, 0.7]) {
    const p = ringPose(t, 0.5, edge)
    const [end, middle] = [onBand(p, 0).y, onBand(p, 0.5).y]
    assert(edge === 'top' ? end > middle + 20 : end < middle - 20, `${edge} ${t}`)
  }
})
test('text is never upside down, and fades while it turns round', () => {
  for (const edge of ['top', 'bottom']) for (const t of steps) {
    const p = ringPose(t, 0.5, edge)
    for (const s of along) {
      const { flipped, opacity } = textAt(p, s)
      const angle = Math.abs(p.up ? Math.PI - Math.abs((s - 0.5) * p.sweep) : (s - 0.5) * p.sweep) - (flipped ? Math.PI : 0)
      assert(Math.abs(angle) <= (101 * Math.PI) / 180)
      if (p.open === 0 || p.open === 1) assert.equal(opacity, 1)
    }
  }
  assert.deepEqual(shares([1, 2, 1]).map((x) => x.to), [0.25, 0.75, 1])
})
test('the seatbelt sign sits exactly in the middle of the foot, and inside the line', () => {
  for (const edge of ['top', 'bottom']) for (const sides of [[[1, 1, 1.25, 1.45, 1.45], [1.35, 1, 1.45, 1.45]], [[1.45, 1.45], [1.35, 1, 1, 1, 1.45, 1.45]]]) for (const t of steps) {
    const p = ringPose(t, 0.5, edge), all = m.aroundFoot(p, sides[0], 1.95, sides[1]), n = sides[0].length
    const sign = p.up ? all[n] : all.at(-1)
    if (p.open === 0) {
      const at = onBand(p, (sign.from + sign.to) / 2)
      assert(Math.abs(at.x - p.centre.x) < 0.01 && at.y > p.centre.y, `${edge} ${at.x}`)
    }
    if (p.open === 1) assert(all.every((c) => c.from > -1e-9 && c.to < 1 + 1e-9))
    // No gaps and no overlaps, all the way round.
    for (let i = 1; i < all.length; i++) assert(Math.abs(all[i].from - all[i - 1].to) < 1e-9)
    assert(Math.abs(all.at(-1).to - all[0].from - 1) < 1e-9)
  }
})
test('the round card keeps its place, and its window reaches into the screen for the line', () => {
  const card = { corner: 'bl', width: 0.18, screen: 'main', place: null, strip: 'bottom', shape: 'ring' }
  const inside = (r, a) => r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height
  for (const area of [{ x: 0, y: 0, width: 3440, height: 1440 }, { x: -1920, y: 0, width: 1920, height: 1080 }]) {
    for (const width of [0.08, 0.18, 0.36, 0.6]) for (const corner of ['tl', 'tr', 'bl', 'br']) {
      const box = m.cardRect(area, { ...card, width, corner })
      assert.equal(box.width, box.height)
      const { rect, at } = m.ringWindow(box, area)
      assert(inside(rect, area) && inside(box, area))
      assert(Math.abs(rect.x + at * (rect.width - box.width) - box.x) < 1)
      assert(Math.abs(rect.width / rect.height - RING.line / RING.size) < 0.02, `${width} ${rect.width}x${rect.height}`)
    }
    const box = m.cardRect(area, card)
    for (const grip of ['move', 'tl', 'br']) {
      const r = m.dragCard(box, grip, 90, -60, area, 'ring')
      const back = m.cardRect(area, { ...card, ...m.placeOf(r, area, 'ring') })
      for (const k of ['x', 'y', 'width', 'height']) assert(Math.abs(back[k] - r[k]) <= 1, grip + k)
    }
  }
})
