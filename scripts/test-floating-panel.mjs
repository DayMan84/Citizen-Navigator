import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSync } from 'esbuild'

const code = buildSync({ entryPoints: ['src/components/floatingRect.ts'], bundle: true, write: false, format: 'esm' }).outputFiles[0].text
const { MIN_HEIGHT, MIN_WIDTH, drag, placeBeside, placementOf, readPlacement, rectOf, rightInset } = await import('data:text/javascript,' + encodeURIComponent(code))
const map = { width: 1200, height: 700 }
const inside = (r, s) => assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= s.width && r.y + r.height <= s.height, JSON.stringify([r, s]))

test('starts down the right side of the map', () => {
  const r = rectOf(null, map)
  assert.equal(r.x + r.width, map.width - 12)
  assert.equal(r.height, map.height - 24)
  assert.equal(rightInset([r], map), r.width + 12)
})

test('never leaves the map or gets too small to use, however it is dragged', () => {
  const edges = [{}, { left: true }, { right: true }, { top: true }, { bottom: true }, { left: true, top: true }, { right: true, bottom: true }]
  for (const e of edges) for (const dx of [-5000, -90, 90, 5000]) for (const dy of [-5000, -90, 90, 5000]) {
    const r = drag({ x: 400, y: 100, width: 360, height: 400 }, e, dx, dy, map)
    inside(r, map)
    assert.ok(r.width >= MIN_WIDTH && r.height >= MIN_HEIGHT)
  }
})

test('pulling one edge leaves the opposite one where it was', () => {
  const from = { x: 400, y: 100, width: 360, height: 400 }
  for (const dx of [-100, 60, 900]) {
    const left = drag(from, { left: true }, dx, 0, map)
    assert.equal(left.x + left.width, 760)
    assert.equal(drag(from, { right: true }, dx, 0, map).x, 400)
    const top = drag(from, { top: true }, 0, dx, map)
    assert.equal(top.y + top.height, 500)
  }
})

test('keeps its side and size when the window shrinks and grows again', () => {
  const r = { x: 800, y: 40, width: 380, height: 600 }
  const p = placementOf(r, map)
  assert.equal(p.side, 'right')
  inside(rectOf(p, { width: 300, height: 200 }), { width: 300, height: 200 })
  assert.deepEqual(rectOf(p, map), r)
  const wide = rectOf(p, { width: 1900, height: 1000 })
  assert.equal(wide.x + wide.width, 1880)
  assert.deepEqual(rectOf(placementOf({ ...r, x: 60 }, map), { width: 1900, height: 1000 }), { ...r, x: 60 })
})

test('makes room only while it is at the right, and only where there is some', () => {
  assert.equal(rightInset([{ x: 100, y: 0, width: 360, height: 500 }], map), 0)
  assert.equal(rightInset([rectOf(null, { width: 640, height: 500 })], { width: 640, height: 500 }), 0)
})

test('ignores a damaged saved place', () => {
  for (const bad of [null, '', '{', '[]', '{"side":"up","gap":1,"y":1,"width":1,"height":1}', '{"side":"left","gap":null,"y":1,"width":1,"height":1}']) assert.equal(readPlacement(bad), null)
  const p = { side: 'left', gap: 10, y: 20, width: 300, height: 400 }
  assert.deepEqual(readPlacement(JSON.stringify(p)), p)
})

test('makes room for windows side by side', () => {
  const wide = { width: 1600, height: 700 }, first = rectOf(null, wide), second = rectOf(placeBeside(null, [first], wide), wide)
  assert.equal(rightInset([second, first], wide), wide.width - second.x)
  assert.equal(rightInset([second], wide), 0)
})

test('every new window leaves the title of the others in sight', () => {
  for (const space of [{ width: 1326, height: 700 }, { width: 700, height: 500 }, { width: 346, height: 300 }, { width: 2400, height: 1200 }]) {
    const open = []
    for (const wide of [420, 420, 360, 500, 440, 360, 360, 360]) {
      const r = rectOf(placeBeside(null, open, space, wide), space, wide)
      inside(r, space)
      open.push(r)
    }
    if (space.width < 500) continue
    open.forEach((o, i) => {
      const seen = Array.from({ length: Math.floor(o.width / 5) }, (_, n) => o.x + n * 5).filter((x) => !open.slice(i + 1).some((f) => x >= f.x && x <= f.x + f.width && f.y < o.y + 36 && f.y + f.height > o.y))
      assert.ok(seen.length * 5 >= 100, JSON.stringify([space, i, open]))
    })
  }
})

test('opens beside the others where there is room, and else where the player put it', () => {
  const first = rectOf(null, map), second = rectOf(placeBeside(null, [first], map), map)
  assert.equal(second.x + second.width, first.x - 12)
  const mine = { side: 'left', gap: 500, y: 60, width: 400, height: 300 }
  assert.deepEqual(placeBeside(mine, [first], map), mine)
  // It would hide the first one completely, so it steps aside this time.
  const over = placementOf(first, map)
  assert.notDeepEqual(placeBeside(over, [first], map), over)
  assert.equal(placeBeside(null, [], map), null)
})
