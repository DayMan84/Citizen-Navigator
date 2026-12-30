import assert from 'node:assert/strict'
import { build } from 'esbuild'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/nav/cardFold'; export * from './electron/services/cardPlacement'", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': path.join(root, 'src') },
})
const mod = { exports: {} }
new Function('module', 'exports', outputFiles[0].text)(mod, mod.exports)
const { cardMove, nearEdge, foldPose, cardLayout, CARD, STRIP } = mod.exports
const SIDES = ['off', 'top', 'bottom', 'left', 'right']
const near = (a, b, what) => assert(Math.abs(a - b) < 1e-6, `${what}: ${a}, not ${b}`)
const steps = Array.from({ length: 101 }, (_, i) => i / 100)

test('unfolded, the card is as it always was', () => {
  for (const side of SIDES) {
    const p = foldPose(0, side)
    for (const [k, v] of Object.entries({ x: 0, y: 0, width: CARD.width, height: CARD.height, cut: 20 })) assert(Math.abs(p.panel[k] - v) < 1e-6, `${side} ${k}`)
    assert.deepEqual([p.disc, p.marks, p.small, p.merged], [1, 1, 0, 0])
    assert.deepEqual(p.cells.map((c) => [c.x, c.y]), [68, 161, 254, 347].map((y) => [514, y]))
  }
})
test('folded, the panel takes in the strip exactly and the readouts sit in order beside it', () => {
  for (const side of SIDES) {
    const p = foldPose(1, side)
    if (side !== 'off') p.panel = p.whole
    assert.equal(p.disc, 0)
    const L = cardLayout(side)
    const inWindow = { l: p.panel.x + L.card.x, t: p.panel.y + L.card.y, r: p.panel.x + p.panel.width + L.card.x, b: p.panel.y + p.panel.height + L.card.y }
    if (side === 'off') { near(p.panel.height, STRIP.row, side); continue }
    // The far edges of panel and strip meet.
    if (side === 'bottom') { near(inWindow.b, L.height, side); near(p.panel.height, STRIP.row * 2, side) }
    if (side === 'top') { near(inWindow.t, 0, side); near(p.panel.height, STRIP.row * 2, side) }
    if (side === 'right') near(inWindow.r, L.width, side)
    if (side === 'left') near(inWindow.l, 0, side)
    if (side === 'top' || side === 'bottom') {
      const xs = p.cells.map((c) => c.x)
      assert.deepEqual(xs, [...xs].sort((a, b) => a - b))
      assert(p.cells.every((c) => Math.abs(c.y - p.cells[0].y) < 1e-6))
    }
  }
})
test('on the way, nothing jumps, leaves the panel or runs into another readout', () => {
  for (const side of SIDES) {
    const L = cardLayout(side)
    let last
    for (const t of steps) {
      const p = foldPose(t, side)
      const { x, y, width, height } = p.panel
      assert(x + L.card.x > -1e-6 && y + L.card.y > -1e-6 && x + width + L.card.x < L.width + 1e-6 && y + height + L.card.y < L.height + 1e-6, `${side} ${t} leaves the window`)
      for (const c of p.cells) assert(c.x - 74 > x - 2 && c.x + 74 < x + width + 2 && c.y - 28 > y - 1 && c.y + 28 < y + height + 1, `${side} ${t} readout outside`)
      p.cells.slice(1).forEach((c, i) => {
        const dx = Math.abs(c.x - p.cells[i].x), dy = Math.abs(c.y - p.cells[i].y)
        assert(dy > 40 || dx > 105, `${side} ${t} readouts ${Math.round(dx)} across, ${Math.round(dy)} down`)
      })
      if (last) {
        assert(p.cells.every((c, i) => Math.hypot(c.x - last.cells[i].x, c.y - last.cells[i].y) < 18), `${side} ${t} jumps`)
        assert(p.disc <= last.disc && p.merged >= last.merged)
      }
      // The two only become one once they touch.
      if (p.merged > 0.05) assert(Math.abs(Math.abs(p.whole.height - height) + Math.abs(p.whole.width - width) - (side === 'top' || side === 'bottom' ? STRIP.row : STRIP.column)) < 1e-6)
      last = p
    }
  }
})
test('the folded panel ends flush with the top or bottom, and glides there without leaving the window', () => {
  for (const side of SIDES) for (const edge of ['top', 'bottom']) {
    const L = cardLayout(side)
    const span = (t) => {
      const p = cardMove(t, side, edge)
      const box = p.merged ? p.whole : p.panel
      const top = box.y + L.card.y + p.slide * L.height
      return { p, top, bottom: top + box.height }
    }
    assert.equal(Math.abs(cardMove(0, side, edge).slide), 0)
    const end = span(1)
    near(edge === 'top' ? end.top : end.bottom, edge === 'top' ? 0 : L.height, side + edge)
    if (side === 'left' || side === 'right') near(end.p.slide, 0, side)
    let last = 0
    for (const t of steps) {
      const { p, top, bottom } = span(t)
      assert(top > -1e-6 && bottom < L.height + 1e-6, `${side} ${edge} ${t}`)
      assert(Math.abs(p.slide) >= last - 1e-9)
      if (p.slide) assert.equal(p.disc, 0)
      last = Math.abs(p.slide)
    }
  }
})
test('with the passengers in it, the panel still folds inside the window and meets its strip', () => {
  const { withPassengers } = mod.exports
  for (const side of SIDES) for (const t of steps) {
    const L = cardLayout(`${side}+pax`), p = foldPose(t, side)
    for (const box of [withPassengers(p.panel), ...(p.merged ? [withPassengers(p.whole)] : [])]) {
      const left = box.x + L.card.x
      assert(left > -1e-6 && left + box.width < L.width + 1e-6, `${side} ${t}`)
    }
    if (t === 1 && side === 'left') near(withPassengers(p.whole).x + L.card.x, 0, side)
    if (t === 1 && (side === 'top' || side === 'bottom')) near(withPassengers(p.whole).width, L.strip.width, side)
  }
})
test('the edge is the nearer one, on any screen', () => {
  const at = (screenY, availTop = 0) => nearEdge({ screenY, outerHeight: 400, screen: { height: 1440, availTop } })
  assert.deepEqual([at(0), at(500), at(600), at(1000)], ['top', 'top', 'bottom', 'bottom'])
  assert.deepEqual([at(-1400, -1440), at(-500, -1440)], ['top', 'bottom'])
})

test('expansion grows continuously even across a stalled texture upload', () => {
  const { advanceFold } = mod.exports
  let position = 1
  let disc = 0
  let samples = 0
  for (let frame = 0; frame < 90 && position > 0; frame++) {
    position = advanceFold(position, false, frame === 54 ? 450 : 16)
    const next = cardMove(position, 'bottom', 'bottom').disc
    assert.ok(next >= disc && next - disc < 0.13)
    if (next > 0 && next < 1) samples++
    disc = next
  }
  assert.ok(samples > 24)
  assert.equal(disc, 1)
  assert.equal(advanceFold(0, true, 16), 0.02)
})
