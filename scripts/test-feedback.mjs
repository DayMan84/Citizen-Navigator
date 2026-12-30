import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'

const { outputFiles } = await build({
  stdin: { contents: ["export * from './src/nav/feedbackTest'", "export * from './src/components/FeedbackTest'", "export { decodeFrame } from './electron/services/telemetry'"].join('\n'), resolveDir: process.cwd() },
  loader: { '.css': 'empty' }, jsx: 'automatic', external: ['react', 'react/*'], bundle: true, platform: 'node', format: 'cjs', write: false,
})
const mod = {}, require = createRequire(import.meta.url)
new Function('module', 'require', outputFiles[0].text)(mod, require)
const m = mod.exports
const { createElement } = require('react'), { renderToStaticMarkup } = require('react-dom/server')

const msg = (id, ...parts) => { const b = Buffer.concat(parts); return Buffer.concat([Buffer.from([id * 8 + 2, b.length]), b]) }
const real = (id, n) => { const b = Buffer.alloc(5); b[0] = id * 8 + 5; b.writeFloatLE(n, 1); return b }
const header = msg(1, Buffer.from([8, 1]))
const near = (a, b) => assert(Math.abs(a - b) < 1e-6, `${a} is not ${b}`)

/** Yaw feedback made by `yaw` from the turning speed in degrees a second. */
const flown = (yaw, feedback = true) => Array.from({ length: 1200 }, (_, i) => {
  const rate = (k) => 30 * Math.sin(k / 60) ** 2
  let heading = 0
  for (let k = 0; k < i; k++) heading += rate(k) * 0.05
  const axis = (damping) => ({ resistance: 0.2, damping })
  return { t: i * 50, heading: heading % 360, speed: 0, climb: 0, radar: 500, ...(feedback ? { feedback: { angular: [axis(0.5), axis(0.5), axis(yaw(rate(i)))], linear: [] } } : {}) }
})

test('force feedback is read by axis, and left out when the game leaves it out', () => {
  assert.equal(m.decodeFrame(header).feedback, undefined)
  const f = m.decodeFrame(Buffer.concat([header, msg(7, msg(2, msg(1, real(1, 0.25)), msg(2, real(2, 0.5))), msg(3, msg(3, real(1, 1))))]))
  near(f.feedback.angular[0].resistance, 0.25); near(f.feedback.angular[1].damping, 0.5); near(f.feedback.linear[2].resistance, 1)
  assert.deepEqual(f.feedback.angular[2], { resistance: 0, damping: 0 })
  // An empty message is not the same as none.
  assert.deepEqual(m.decodeFrame(Buffer.concat([header, msg(7)])).feedback.angular[1], { resistance: 0, damping: 0 })
})
test('the test tells missing, still and moving values apart', () => {
  assert.equal(m.judgeFeedback([]).outcome, 'empty')
  assert.equal(m.judgeFeedback(flown(() => 0, false)).outcome, 'absent')
  const still = m.judgeFeedback(flown(() => 0.5))
  assert.equal(still.outcome, 'still'); assert.equal(still.yawMatch.damping, undefined)
  const moves = m.judgeFeedback(flown((r) => r / 30))
  assert.equal(moves.outcome, 'moves')
  assert(moves.yawMatch.damping > 0.95, String(moves.yawMatch.damping)); assert.equal(moves.yawMatch.resistance, undefined)
  let n = 1
  const noise = m.judgeFeedback(flown(() => (n = (n * 16807) % 2147483647) / 2147483647))
  assert(Math.abs(noise.yawMatch.damping) < 0.4, String(noise.yawMatch.damping))
})
test('only new frames flown in a ship are recorded, and nothing before Start', () => {
  const frame = (sequence, extra) => ({ sequence, at: 1000 + sequence * 50, flight: { heading: 0, speed: 1, climb: 0, radar: -1 }, ...extra })
  m.recordFeedback(frame(1)); assert.equal(m.feedbackReadings().length, 0)
  m.startFeedbackTest()
  m.recordFeedback(frame(2)); m.recordFeedback(frame(2)); m.recordFeedback(frame(3, { flight: undefined })); m.recordFeedback(frame(4))
  m.stopFeedbackTest(); m.recordFeedback(frame(5))
  assert.deepEqual(m.feedbackReadings().map((r) => r.t), [0, 100])
  assert.equal(m.feedbackReadings()[0].heading, undefined, 'in space there is no heading')
  assert.equal(JSON.parse(m.exportFeedback()).readings.length, 2)
  m.discardFeedbackTest(); assert.equal(m.feedbackReadings().length, 0)
})
test('the result is drawn with short peaks, and never names an angle', () => {
  const data = flown((r) => r / 30)
  data[600].feedback.angular[1] = { resistance: 0.2, damping: 1 }
  assert.equal(Math.max(...m.peaks(data, 1, 'damping', 150)), 1)
  const html = renderToStaticMarkup(createElement(m.FeedbackResult, { data }))
  assert.equal(html.match(/<svg/g).length, 3); assert(!/NaN|undefined|°/.test(html))
  const none = renderToStaticMarkup(createElement(m.FeedbackResult, { data: flown(() => 0, false) }))
  assert(none.includes('sent no force feedback')); assert(!none.includes('<svg'))
})
