import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({
  stdin: { contents: "export * from './electron/services/gameChat'; export * from './src/store/chatStore'", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'cjs', alias: { '@': path.join(root, 'src') },
})
const mod = { exports: {} }
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url))
const { GameChat, useChat, applyChatState, dueForFix } = mod.exports

function setup() {
  const helper = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: { resume() {} }, sent: [], ended: false })
  helper.stdin = { on() {}, write: (s) => helper.sent.push(s), end: () => { helper.ended = true } }
  let state
  const chat = new GameChat((s) => { state = s }, () => helper)
  chat.start()
  return { chat, helper, say: (s) => helper.stdout.emit('data', Buffer.from(s)), state: () => state }
}

test('Enter pauses and resumes, Escape only resumes', async () => {
  const { chat, helper, say, state } = setup()
  assert.equal(await chat.send(), 'away')
  say('act'); say('ive\r\n')
  assert.deepEqual(state(), { running: true, active: true, paused: false, failed: false })
  say('enter\r\n')
  assert.equal(state().paused, true)
  assert.equal(await chat.send(), 'paused')
  assert.equal(helper.sent.length, 0)
  say('enter\r\n')
  assert.equal(state().paused, false)
  say('escape\r\n')
  assert.equal(state().paused, false)
  // Half a message, a look at another window, and back: still paused.
  say('enter\r\naway\r\nactive\r\n')
  assert.equal(state().paused, true)
  say('escape\r\n')
  assert.equal(state().paused, false)
  chat.muted = true
  say('enter\r\n')
  assert.equal(state().paused, false)
})
test('one command at a time, and a dead helper is reported', async () => {
  const { chat, helper, say, state } = setup()
  say('active\r\n')
  const first = chat.send()
  assert.equal(await chat.send(), 'busy')
  say('result held\r\n')
  assert.equal(await first, 'held')
  const second = chat.send()
  helper.emit('exit', 1)
  assert.equal(await second, 'error')
  assert.equal(state().failed, true)
  const other = setup()
  other.chat.stop()
  assert.equal(other.helper.ended, true)
  assert.equal(other.state().running, false)
})
test('nothing is due while paused, away, or just after chatting', () => {
  const on = { running: true, active: true, paused: false, failed: false }
  applyChatState(on, 0)
  assert(dueForFix(100000, 0, 20000))
  assert(!dueForFix(100000, 90000, 20000))
  applyChatState({ ...on, active: false }, 100000)
  assert(!dueForFix(100000, 0, 20000))
  applyChatState({ ...on, paused: true }, 100000)
  assert(!dueForFix(200000, 0, 20000))
  applyChatState(on, 200000)
  assert(!dueForFix(202000, 0, 20000))
  assert(dueForFix(203000, 0, 20000))
  assert.equal(useChat.getState().resumedAt, 200000)
})
