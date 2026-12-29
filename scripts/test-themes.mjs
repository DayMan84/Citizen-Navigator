// Themes, the separate pieces and the place of the overlay in each ship.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/nav/themes'; export * from './src/nav/dash'; export * from './electron/services/cardPlacement'", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, format: 'esm', alias: { '@': path.join(root, 'src') },
})
const m = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'))
const { ships } = JSON.parse(readFileSync(path.join(root, 'public/data/ships.json'), 'utf8'))
const themes = [m.STANDARD, ...m.MAKER_THEMES, ...m.SHIP_THEMES]

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

test('text, warnings and the destination are readable in every theme', () => {
  assert.equal(new Set(themes.map((t) => t.id)).size, themes.length)
  for (const t of themes) {
    for (const [what, colour, least] of [['value', t.value, 12], ['label', t.label, 6], ['accent', t.accent, 3], ['low', '#ffb02e', 6], ['empty', '#ff5a4f', 4.5], ['good', '#5fe07a', 6], ['goal', '#2ff3f0', 6]]) {
      assert(contrast(colour, t.plate) >= least, `${t.name} ${what} ${contrast(colour, t.plate).toFixed(1)}`)
    }
  }
})

test('every ship in the list gets its maker, and every ship theme belongs to a real ship', () => {
  const all = m.cabins(ships)
  assert.equal(new Set(all.map((s) => s.key)).size, all.length)
  for (const s of all) {
    assert(s.maker && m.themeById(s.maker), s.key)
    assert.notEqual(m.pickTheme('auto', s).id, 'standard', s.key)
  }
  for (const t of m.SHIP_THEMES) assert(all.some((s) => m.shipTheme(s)?.id === t.id), t.name)
})

test('a ship is known by its code or its name, and its editions share one cockpit', () => {
  const key = (name, code) => m.flownShip(ships, name, code)?.key
  assert.equal(key('Drake Clipper Wikelo War Special'), 'DRAK_Clipper')
  assert.equal(key('', 'DRAK_Clipper_Collector_Military'), 'DRAK_Clipper')
  assert.equal(key('Aegis Gladius Pirate'), 'AEGS_Gladius')
  assert.equal(key('Aegis Avenger Titan Renegade'), 'AEGS_Avenger_Titan_Renegade')
  assert.equal(key('Anvil Hornet', 'ANVL_Hornet_F7A_Mk2_Exec_Stealth'), 'ANVL_Hornet_F7A_Mk2')
  assert.equal(key('', ''), undefined)
  assert.equal(m.pickTheme('auto', m.flownShip(ships, 'RSI Constellation Andromeda')).id, 'constellation')
  assert.equal(m.pickTheme('auto', m.flownShip([], 'Drake Clipper Something New')).id, 'clipper')
  const unknown = m.flownShip(ships, 'Drake Cyclops 9000', 'DRAK_Cyclops')
  assert.match(unknown.key, /^[a-z0-9][\w-]{0,79}$/i)
  assert.equal(m.pickTheme('auto', unknown).id, 'drake')
  assert.equal(m.pickTheme('auto', null).id, 'standard')
  assert.equal(m.pickTheme('gone', unknown).id, 'standard')
  assert.equal(m.pickTheme('origin', unknown).id, 'origin')
})

const overlap = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1e-6 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1e-6
test('no arrangement overlaps itself or leaves the screen, from 16:10 to 32:9', () => {
  for (const aspect of [16 / 10, 16 / 9, 21 / 9, 32 / 9]) for (const [name, layout] of Object.entries(m.LAYOUTS)) {
    const l = m.fitLayout(layout, aspect)
    for (const a of m.PIECES) {
      const p = l[a]
      assert(p.x >= -aspect / 2 - 1e-9 && p.x + p.width <= aspect / 2 + 1e-9 && p.y >= 0 && p.y + p.height <= 1 + 1e-9, `${name} ${a} ${aspect}`)
      for (const b of m.PIECES) if (a < b) assert(!overlap(p, l[b]), `${name} ${a} ${b} ${aspect.toFixed(2)}`)
    }
  }
})

test('dragging keeps a piece on screen, holds the opposite corner and the shape of the map', () => {
  const aspect = 16 / 9
  for (const id of m.PIECES) for (const grip of ['move', 'tl', 'tr', 'bl', 'br']) for (const dx of [-3, -0.1, 0, 0.07, 3]) for (const dy of [-3, 0, 0.05, 3]) {
    const start = m.fitLayout(m.LAYOUTS.fighter, aspect)[id]
    const p = m.dragPiece(id, start, grip, dx, dy, aspect)
    assert(p.x >= -aspect / 2 - 1e-9 && p.x + p.width <= aspect / 2 + 1e-9 && p.y >= -1e-9 && p.y + p.height <= 1 + 1e-9, `${id} ${grip} ${dx} ${dy}`)
    assert(p.width >= m.PIECE_MIN.width - 1e-9 && p.height >= m.PIECE_MIN.height - 1e-9)
    if (id === 'map') assert(Math.abs(p.width / p.height - m.MAP_SHAPE) < 1e-6)
    if (grip === 'move') continue
    if (grip[1] === 'l') assert(Math.abs(p.x + p.width - start.x - start.width) < 1e-9)
    else assert.equal(p.x, start.x)
    if (grip[0] === 't') assert(Math.abs(p.y + p.height - start.y - start.height) < 1e-9)
    else assert.equal(p.y, start.y)
  }
})

test('the window covers every piece and no more, also on a second screen', () => {
  for (const screen of [{ x: 0, y: 0, width: 3440, height: 1440 }, { x: -1920, y: -200, width: 1920, height: 1080 }]) {
    const l = m.fitLayout(m.LAYOUTS.cab, screen.width / screen.height)
    const r = m.dashRect(screen, m.boxOf(l))
    assert(r.x >= screen.x && r.y >= screen.y && r.x + r.width <= screen.x + screen.width && r.y + r.height <= screen.y + screen.height)
    for (const id of m.PIECES) {
      const x = screen.x + screen.width / 2 + l[id].x * screen.height, y = screen.y + l[id].y * screen.height
      assert(x >= r.x - 1 && y >= r.y - 1 && x + l[id].width * screen.height <= r.x + r.width + 1.01 && y + l[id].height * screen.height <= r.y + r.height + 1.01, id)
    }
    assert(r.width < screen.width / 3)
  }
  const none = structuredClone(m.LAYOUTS.cab)
  for (const id of m.PIECES) none[id].on = false
  assert.equal(m.boxOf(none), null)
})

test('a place for one ship leaves the others alone, and a place for every ship replaces it', () => {
  const screen = { x: 0, y: 0, width: 1920, height: 1080 }
  const base = { corner: 'bl', width: 0.3, screen: 'main', place: null, strip: 'off', shape: 'card', ships: {} }
  const spot = { place: { x: 900, y: 400 }, width: 0.2 }
  const one = m.withSpot(base, 'DRAK_Clipper', true, spot)
  assert.equal(one.place, null)
  assert.deepEqual(m.cardRect(screen, m.forShip(one, 'AEGS_Gladius')), m.cardRect(screen, base))
  const there = m.cardRect(screen, m.forShip(one, 'DRAK_Clipper'))
  assert.equal(there.x, 900); assert.equal(there.y, 400)
  const all = m.withSpot(one, 'DRAK_Clipper', false, { place: { x: 10, y: 20 }, width: 0.25 })
  assert.deepEqual(all.ships, {})
  assert.deepEqual(m.forShip(all, 'DRAK_Clipper').place, { x: 10, y: 20 })
  assert.deepEqual(m.withSpot(base, null, true, spot).place, spot.place)
  assert.equal(m.forShip(base, 'constructor'), base)
})

test('only a whole layout is read back from storage', () => {
  assert.deepEqual(m.readLayout(JSON.parse(JSON.stringify(m.LAYOUTS.bridge))), m.LAYOUTS.bridge)
  for (const bad of [null, 3, {}, { ...m.LAYOUTS.bridge, map: { x: 'a' } }, { ...m.LAYOUTS.bridge, ship: undefined }]) assert.equal(m.readLayout(bad), null)
})
