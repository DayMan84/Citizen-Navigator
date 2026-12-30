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
      export { foldKey, unfold, useSettingsFolds } from './src/store/settingsFolds'
      export { closeWindow, showWindow } from './src/store/mapWindows'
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
  map: ['Background &amp; orbits', 'Renderer', 'Planet surfaces', 'Optional downloads'],
  overlay: ['Overlay style', 'Rectangle', 'Circle', 'Telemetry location', 'Game mode', 'Flight card behaviour', 'Card readouts', 'Test transitions', 'Zoom by surface height', 'Zoom card to trail', 'Daylight', 'Arrival titles', 'Title exit', 'Preview title'],
  navigation: ['Send /showlocation', 'Player marker', 'Nav trail', 'Route drawing', 'Destination HUD'],
  telemetry: ['Live instruments', 'Recordings &amp; history'],
  reports: ['Show PvP and griefing heatmap', 'Warn me near reported areas', 'Report when another player kills me', 'Share my reports with other players', 'Show finds from other players', 'Share the finds I log'],
  hotkeys: ['Navigation and mini map'],
  app: ['Window size &amp; position', 'App updates', 'UI scale', 'Reset all display defaults', 'Ship icons: Made By The Community. This app is not endorsed by'],
}
for (const section of Object.keys(groups)) {
  test('settings show only the ' + section + ' controls', () => {
    const html = renderToStaticMarkup(createElement(OverlaySettingsPanel, { section, onSection() {} }))
    assert.equal(html.match(/role="tab"/g)?.length, 7)
    assert.equal(html.match(/aria-selected="true"/g)?.length, 1)
    assert.ok(html.includes('id="settings-tab-' + section + '" aria-selected="true"'))
    for (const [id, labels] of Object.entries(groups)) {
      for (const label of labels) assert.equal(html.includes(label), section === id, label)
    }
  })
}

test('every display option is still on some settings page', () => {
  const html = Object.keys(groups).map((section) => renderToStaticMarkup(createElement(OverlaySettingsPanel, { section, onSection() {} }))).join('')
  for (const label of [
    'Map background', 'Backdrop', 'Skybox image', 'Sky brightness', 'Orbit lines', 'Overview labels', 'Auto-open info panel', 'Title colour', 'Lighting', 'Night-side scan tint',
    'Surface relief', 'Clouds', 'Volumetric clouds', 'Atmospheres', 'Use 8K up close', 'Enter game mode', 'Move and resize card', 'Corner', 'Screen', 'Card size', 'Background',
    'Automatic modes', 'Animated transitions', 'Compact at stations', 'Local time &amp; sun', 'Night side on card', 'Ship model', 'Temperature', 'Air quality', 'Pressure', 'Outside air density',
    'Armistice icon', 'System control icon', 'Climb / sink rate', 'Station view', 'Follow player', 'Top-down follow', 'Map heading', 'Sync game route',
    'Match my ship', 'Marker colour', 'Trail line', '/showlocation dots', 'Trail colour', 'Clear trail', 'Route colour', 'Route width', 'Frame &amp; panels', 'Always on top (framed)', 'Opacity',
    'Check for updates', 'Location titles', 'Title delay', 'HUD layout',
  ]) assert.ok(html.includes('>' + label + '<'), label)
})

test('every settings block starts closed, and its heading says so', () => {
  for (const section of Object.keys(groups)) {
    const html = renderToStaticMarkup(createElement(OverlaySettingsPanel, { section, onSection() {} }))
    const blocks = html.match(/<section class="panel-section/g).length
    assert.equal(html.match(/<button type="button" aria-expanded="false" aria-controls="/g)?.length, blocks, section)
    assert.equal(html.match(/<div class="panel-section-body" id="[^"]+" hidden=""/g)?.length, blocks, section)
  }
})

test('open blocks are closed again once the settings close', () => {
  const { closeWindow, foldKey, showWindow, unfold, useSettingsFolds } = mod.exports
  unfold(foldKey('reports', 'PvP and griefing'))
  showWindow('settings')
  assert.deepEqual(useSettingsFolds.getState().open, ['reports/PvP and griefing'], 'a link opens its block')
  showWindow('journal')
  closeWindow('journal')
  assert.equal(useSettingsFolds.getState().open.length, 1, 'other windows leave it alone')
  closeWindow('settings')
  assert.deepEqual(useSettingsFolds.getState().open, [])
})

test('explanations are tooltips that name what they explain', () => {
  const page = (section) => renderToStaticMarkup(createElement(OverlaySettingsPanel, { section, onSection() {} }))
  for (const [section, about, text] of [
    ['map', 'Renderer', 'How bodies are drawn.'], ['map', '2K surface pack', 'Lighter install'], ['overlay', 'Theme', 'Colours and panel shapes'],
    ['navigation', 'Send /showlocation', 'Let go of all keys first'], ['telemetry', 'Ship handling', 'Nothing learned yet'], ['reports', 'Ore finds', 'Choose the ore under Filters'],
  ]) {
    const html = page(section)
    const id = html.match(new RegExp(`aria-label="About ${about}" aria-describedby="([^"]+)"`))?.[1]
    assert.ok(id, about)
    const tip = html.slice(html.indexOf(`id="${id}" role="note"`)).split('</div>')[0]
    assert.ok(tip.includes('popover="manual"') && tip.includes(text), about)
    assert.equal(html.split(text).length, 2, about + ' stands only in its tooltip')
  }
})

test('a reset keeps what the player chose about sharing', () => {
  const { useOverlayStore } = mod.exports
  const choices = { reportDeaths: false, shareReports: false, shareOres: false }
  useOverlayStore.getState().set({ ...choices, showDanger: false, uiScale: 1.2 })
  useOverlayStore.getState().reset()
  const after = useOverlayStore.getState()
  for (const k of Object.keys(choices)) assert.equal(after[k], false, k)
  assert.equal(after.showDanger, true)
  assert.equal(after.uiScale, 1)
})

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
    const html = renderToStaticMarkup(createElement(OverlaySettingsPanel, { section: 'overlay', onSection() {} }))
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
