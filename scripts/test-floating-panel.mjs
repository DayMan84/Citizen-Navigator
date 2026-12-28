import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSync } from 'esbuild'

const code = buildSync({ entryPoints: ['src/components/floatingRect.ts'], bundle: true, write: false, format: 'esm' }).outputFiles[0].text
const { MIN_HEIGHT, MIN_WIDTH, drag, placementOf, readPlacement, rectOf, rightInset } = await import('data:text/javascript,' + encodeURIComponent(code))
const map = { width: 1200, height: 700 }
const inside = (r, s) => assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= s.width && r.y + r.height <= s.height, JSON.stringify([r, s]))

test('starts down the right side of the map', () => {
  const r = rectOf(null, map)
  assert.equal(r.x + r.width, map.width - 12)
  assert.equal(r.height, map.height - 24)
  assert.equal(rightInset(r, map), r.width + 12)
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
  assert.equal(rightInset({ x: 100, y: 0, width: 360, height: 500 }, map), 0)
  assert.equal(rightInset(rectOf(null, { width: 640, height: 500 }), { width: 640, height: 500 }), 0)
})

test('ignores a damaged saved place', () => {
  for (const bad of [null, '', '{', '[]', '{"side":"up","gap":1,"y":1,"width":1,"height":1}', '{"side":"left","gap":null,"y":1,"width":1,"height":1}']) assert.equal(readPlacement(bad), null)
  const p = { side: 'left', gap: 10, y: 20, width: 300, height: 400 }
  assert.deepEqual(readPlacement(JSON.stringify(p)), p)
})
