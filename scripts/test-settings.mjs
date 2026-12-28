import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { buildSync } from 'esbuild'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const code = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      export { OverlaySettingsPanel } from './src/components/OverlaySettingsPanel'
      export { FlightCard, cardSceneKey, cardTransition } from './src/components/GameCard'
      export { demos, previewFrame } from './src/components/TransitionPreview'
      export { useOverlayStore } from './src/store/overlayStore'
      export { loadSystemDump } from './src/data/stanton'
    `,
  },
  platform: 'node', packages: 'external', bundle: true, write: false,
  jsx: 'automatic', loader: { '.css': 'empty' },
}).outputFiles[0].text
const mod = {}
const fakeWindow = { matchMedia: () => ({ matches: false }) }
const localDump = async () => ({
  ok: true, json: async () => JSON.parse(readFileSync('public/data/systems/stanton.json', 'utf8')),
})
new Function('module', 'require', 'window', 'fetch', code)(mod, createRequire(import.meta.url), fakeWindow, localDump)
const { OverlaySettingsPanel } = mod.exports

const groups = {
  map: ['Background &amp; orbits', 'Planet surfaces'],
  appearance: ['Overlay style', 'Rectangle', 'Circle', 'Telemetry location'],
  mini: ['Flight card behaviour', 'Card readouts', 'Test transitions', 'Zoom by surface height', 'Zoom card to trail'],
  navigation: ['Player marker', 'Nav trail'],
  telemetry: ['Live instruments', 'Recordings &amp; history'],
  overlay: ['Arrival titles', 'Title exit', 'Preview title', 'Hotkeys'],
}
for (const section of Object.keys(groups)) {
  test('settings show only the ' + section + ' controls', () => {
    const html = renderToStaticMarkup(createElement(OverlaySettingsPanel, { section, onSection() {} }))
    assert.equal(html.match(/role="tab"/g)?.length, 6)
    assert.equal(html.match(/aria-selected="true"/g)?.length, 1)
    assert.ok(html.includes('id="settings-tab-' + section + '" aria-selected="true"'))
    for (const [id, labels] of Object.entries(groups)) {
      for (const label of labels) assert.equal(html.includes(label), section === id, label)
    }
  })
}

test('mini map previews render both ends of each transition without a live fix', async () => {
  const { FlightCard, loadSystemDump, demos, previewFrame } = mod.exports
  await loadSystemDump('stanton')
  const expected = {
    open: ['flight', 'flight'], land: ['flight', 'landed'],
    station: ['flight', 'foot-station'], jump: ['flight', 'quantum'],
    return: ['quantum', 'flight'], moon: ['quantum', 'flight'], dock: ['quantum', 'space'], entry: ['space', 'flight'],
    wormhole: ['flight', 'wormhole'], exit: ['wormhole', 'space'],
    fold: ['flight', 'compact'], expand: ['compact', 'flight'],
  }
  for (const [id] of demos) {
    const states = [false, true].map(after => {
      const frame = previewFrame(id, after)
      const html = renderToStaticMarkup(createElement(FlightCard, frame))
      assert.ok(html.includes('aria-label="Flight card"'))
      if (!html.includes('PREVIEW')) {
        assert.ok(html.includes('game-card-disc') && html.includes('visibility:hidden'))
        return 'compact'
      }
      assert.ok(html.includes('game-card-disc'))
      assert.equal(html.includes('visibility:hidden'), frame.card.mode === 'quantum' || frame.card.mode === 'wormhole' || Boolean(frame.card.space))
      assert.equal(html.includes('card-space-marker'), id === 'entry' && !after)
      return frame.card.mode
    })
    assert.deepEqual(states, expected[id], id)
  }
})

test('the circle has no telemetry location, and holds every readout in its ring', () => {
  const { FlightCard, previewFrame, useOverlayStore } = mod.exports
  // Server rendering reads the store's first state, so change that one.
  const first = useOverlayStore.getInitialState()
  const before = { ...first }
  Object.assign(first, { cardStyle: 'ring', infoSide: 'off', infoShip: true, infoTemperature: true, infoAir: true, infoPressure: true, infoDensity: true })
  try {
    const html = renderToStaticMarkup(createElement(OverlaySettingsPanel, { section: 'appearance', onSection() {} }))
    assert.ok(html.includes('Circle') && !html.includes('Telemetry location'))
    for (const after of [false, true]) {
      const card = renderToStaticMarkup(createElement(FlightCard, previewFrame('fold', after)))
      assert.equal(card.match(/<textPath/g).length, 18)
      for (const label of ['HDG', 'SPEED', 'HEIGHT AGL', 'DISTANCE', 'Gladius', 'Breathable', 'OUTSIDE DENSITY']) assert.ok(card.includes('>' + label + '<'), label)
      assert.doesNotMatch(card, /NaN|card-panel|game-card-info/)
      assert.equal(card.includes('PREVIEW'), !after)
    }
  } finally { Object.assign(first, before) }
})

test('only scene changes trigger a fade, never ordinary flight updates', () => {
  const { cardSceneKey, previewFrame } = mod.exports
  const scene = card => cardSceneKey(card, card.station)
  for (const id of ['land', 'jump', 'return', 'station']) {
    const { card } = previewFrame(id, false)
    assert.notEqual(scene(card), scene(previewFrame(id, true).card))
    assert.equal(scene(card), scene({
      ...card, heading: 128, rows: card.rows.map(row => ({ ...row, value: '123' })),
    }))
  }
})

test('arrival titles default to Fade with Invert available', () => {
  const html = renderToStaticMarkup(createElement(OverlaySettingsPanel, { section: 'overlay', onSection() {} }))
  const group = html.split('aria-label="Title exit"')[1].split('</div>')[0]
  assert.match(group, /aria-pressed="true"[^>]*>Fade</)
  assert.match(group, /aria-pressed="false"[^>]*>Invert</)
})

test('quantum replaces the entire disc even when a destination globe is already loaded', () => {
  const { FlightCard, cardSceneKey, previewFrame } = mod.exports
  const flight = previewFrame('return', true).card
  const jump = previewFrame('jump', true)
  const card = { ...flight, trip: jump.card.trip }
  assert.equal(cardSceneKey(card, null), cardSceneKey(jump.card, null))
  assert.equal(cardSceneKey(card, null), cardSceneKey({ ...card, trip: { ...card.trip, progress: .93 } }, null))
  const html = renderToStaticMarkup(createElement(FlightCard, { ...jump, card }))
  assert.match(html, /quantum-warp/)
  assert.ok(html.includes('>46%</text>'))
  assert.ok(html.includes('>' + card.trip.name + '</text>'))
  assert.doesNotMatch(html, /card-trip-ring|card-trip-done|card-ship/)
  assert.equal(previewFrame('moon', true).card.body.kind, 'moon')
  assert.ok(previewFrame('dock', true).card.station)
})

test('quantum changes only the disc, while boarding and disembarking change the frame', () => {
  const { previewFrame, cardTransition } = mod.exports
  const view = (id, after) => {
    const { card } = previewFrame(id, after)
    return { card, station: card.station }
  }
  for (const id of ['jump', 'return', 'moon', 'dock']) {
    assert.equal(cardTransition(view(id, false), view(id, true)), 'disc', id)
  }
  const foot = view('station', true)
  for (const mode of ['landed', 'vehicle-planet', 'flight', 'vehicle', 'space']) {
    const pilot = { ...foot, card: { ...foot.card, mode } }
    assert.equal(cardTransition(foot, pilot), 'boarding')
    assert.equal(cardTransition(pilot, foot), 'boarding')
  }
  assert.equal(cardTransition(view('land', false), view('land', true)), undefined)
  assert.equal(cardTransition(view('return', false), foot), 'disc')
})
