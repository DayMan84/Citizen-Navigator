import assert from 'node:assert/strict'
import { build } from 'esbuild'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  entryPoints: [path.join(root, 'electron/services/cardPlacement.ts')], bundle: true, write: false, format: 'esm',
})
const m = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'))
const wide = { x: 0, y: 0, width: 3440, height: 1440 }
const card = { corner: 'bl', width: 0.24, screen: 'main', place: null, strip: 'off', shape: 'card' }
const inside = (r, a) => r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height

test('an ultrawide gets the same card as a 16:9 screen of the same height', () => {
  assert.equal(m.cardRect(wide, card).width, m.cardRect({ ...wide, width: 2560 }, card).width)
})
test('resizing holds the opposite corner and the shape, and stays on screen', () => {
  const start = { x: 1000, y: 500, width: 614, height: 422 }
  for (const grip of ['tl', 'tr', 'bl', 'br']) for (const d of [-5000, -200, -7, 0, 90, 5000]) for (const e of [-5000, 0, 60, 5000]) {
    const r = m.dragCard(start, grip, d, e, wide)
    if (grip[1] === 'l') assert.equal(r.x + r.width, 1614)
    else assert.equal(r.x, 1000)
    if (grip[0] === 't') assert(Math.abs(r.y + r.height - 922) <= 1)
    else assert(Math.abs(r.y - 500) <= 1)
    assert(Math.abs(r.height - r.width * 415 / 604) <= 1)
    assert(r.width >= m.CARD_MIN.width && inside(r, wide), JSON.stringify(r))
  }
})
test('moving keeps the size and stops at the screen edge, also on a second screen', () => {
  const left = { x: -1920, y: 0, width: 1920, height: 1080 }
  for (const area of [wide, left]) for (const d of [-9000, 9000]) {
    const r = m.dragCard({ x: 10, y: 10, width: 300, height: 206 }, 'move', d, d, area)
    assert(inside(r, area) && r.width === 300 && r.height === 206)
  }
})
test('the strip keeps the card in place on every side, and dragging still round-trips', () => {
  const base = m.cardRect(wide, { ...card, place: { x: 900, y: 500 } })
  for (const strip of ['top', 'bottom', 'left', 'right']) {
    const L = m.cardLayout(strip)
    const w = m.cardRect(wide, { ...card, strip, place: { x: 900, y: 500 } })
    const k = w.width / L.width
    assert(Math.abs(w.x + L.card.x * k - 900) <= 1 && Math.abs(w.y + L.card.y * k - 500) <= 1, strip)
    assert(Math.abs(604 * k - base.width) <= 1, strip)
    for (const place of [{ x: 0, y: 0 }, { x: 3400, y: 1400 }]) assert(inside(m.cardRect(wide, { ...card, strip, place }), wide))
    for (const grip of ['tl', 'br', 'move']) {
      const r = m.dragCard(w, grip, 60, 45, wide, strip)
      const back = m.cardRect(wide, { ...card, strip, ...m.placeOf(r, wide, strip) })
      for (const key of ['x', 'y', 'width', 'height']) assert(Math.abs(back[key] - r[key]) <= 1, strip + grip + key)
    }
  }
})
test('a saved spot comes back exactly', () => {
  const r = m.dragCard({ x: 40, y: 900, width: 614, height: 422 }, 'tr', -250, 170, wide)
  const saved = { ...card, width: r.width / m.sizingWidth(wide), place: { x: r.x, y: r.y } }
  assert.deepEqual(m.cardRect(wide, saved), r)
})

test('the passenger block stays on the screen', () => {
  for (const area of [wide, { x: 1920, y: -200, width: 1920, height: 1080 }]) for (const tall of [false, true]) {
    assert(inside(m.barRect(area, tall, null), area))
    assert(inside(m.barRect(area, tall, { x: 9000, y: 9000 }), area))
  }
  assert.equal(m.barRect(wide, true, null).y, Math.round(8 * 2560 / 1920))
})
test('the column with the passengers makes the rectangle wider and leaves the card where it was', () => {
  for (const strip of ['off', 'top', 'bottom', 'left', 'right']) {
    const base = { ...card, strip, place: { x: 900, y: 500 } }, frame = m.frameOf({ ...base, passengers: true }), L = m.cardLayout(frame)
    const before = m.cardRect(wide, base), r = m.cardRect(wide, { ...base, passengers: true }), scale = r.width / L.width
    assert(Math.abs(r.height - before.height) <= 1)
    assert(Math.abs(r.width - before.width - m.PAX.column * scale) <= 1.5, strip)
    assert(Math.abs(r.x + L.card.x * scale - 900) <= 1 && Math.abs(r.y + L.card.y * scale - 500) <= 1, strip)
    const back = m.placeOf(r, wide, frame).place
    assert(Math.abs(back.x - 900) <= 1 && Math.abs(back.y - 500) <= 1, strip)
  }
  for (const shape of ['ring', 'dash']) assert.equal(m.frameOf({ ...card, shape, passengers: true }), m.frameOf({ ...card, shape }))
})
test('the passenger bar only takes the mouse from a pointer that moves over it', () => {
  const box = { x: 100, y: 100, width: 300, height: 40 }
  let h = m.HOVER_IDLE
  // Hidden by the game and lying still where the bar is.
  for (let t = 0; t < 5000; t += 100) { h = m.hover(h, { x: 150, y: 110 }, box, t); assert.equal(h.open, false) }
  h = m.hover(h, { x: 90, y: 90 }, box, 5000)
  h = m.hover(h, { x: 150, y: 110 }, box, 5100)
  assert.equal(h.open, false, 'only passing over')
  h = m.hover(h, { x: 152, y: 110 }, box, 5300)
  assert.equal(h.open, true)
  h = m.hover(h, { x: 152, y: 110 }, box, 9400)
  assert.equal(h.open, false, 'left lying there')
  h = m.hover(h, { x: 153, y: 110 }, box, 9500)
  assert.equal(h.open, true)
  assert.equal(m.hover(h, { x: 0, y: 0 }, box, 9600).open, false)
})
