import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const root = path.resolve(import.meta.dirname, '..')
const { outputFiles } = await build({ entryPoints: [path.join(root, 'electron/services/showLocationPrompt.ts')], bundle: true, write: false, platform: 'node', format: 'cjs', external: ['electron'] })
const mod = { exports: {} }
const req = (id) => (id === 'electron' ? { clipboard: { writeText() {} } } : process.getBuiltinModule(id))
new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, req)

/** The C# that types, with a pretend game in place of Windows. It opens its chat on Enter and closes it when a message goes. */
const typing = mod.exports.TYPING
  .replace(/^.*DllImport\("user32\.dll"\).*$\n/gm, '')
  .replace(/^ {2}static (string game|uint lastPid|bool lastWasGame);\n/gm, '')
  .replace(/static bool GameIsActive\(\) \{[\s\S]*?\n {2}\}/, 'static int looks; static bool GameIsActive() { return ++looks < leaveAt; }')
const source = `
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading;
public static class Pretend {
${typing}
  static int leaveAt, held; static bool missFirst, open, pasted, ctrl; static uint copies; static string keys;
  static short GetAsyncKeyState(int key) { return key == held ? (short)-32768 : (short)0; }
  static uint MapVirtualKey(uint key, uint type) { return 0; }
  static bool OpenClipboard(IntPtr o) { return true; }
  static bool EmptyClipboard() { copies++; return true; }
  static bool CloseClipboard() { return true; }
  static IntPtr SetClipboardData(uint f, IntPtr d) { copies++; return d; }
  static uint GetClipboardSequenceNumber() { return copies; }
  static void keybd_event(byte key, byte scan, uint flags, UIntPtr extra) {
    bool down = flags == 0;
    if (key == 17) { ctrl = down; return; }
    if (!down) return;
    keys += key == 13 ? "E" : key == 86 && ctrl ? "V" : "?";
    if (key == 13 && missFirst) { missFirst = false; return; }
    if (key == 13 && open) { if (pasted) copies++; open = pasted = false; }
    else if (key == 13) open = true;
    else if (key == 86 && open) pasted = true;
  }
  public static string Run(int leave, int hold, bool miss) {
    looks = 0; leaveAt = leave; held = hold; missFirst = miss; open = pasted = ctrl = false; keys = "";
    return TypeCommand() + " " + keys + " " + (open ? "open" : "closed") + " " + (ctrl ? "ctrl down" : "ctrl up");
  }
}`
const cases = { fine: '99, 0, $false', away: '1, 0, $false', held: '99, 87, $false', left: '2, 0, $false', leftLater: '3, 0, $false', missed: '99, 0, $true' }

test('one press types the command once, and says when the game did not take it', { skip: process.platform !== 'win32' }, () => {
  const script = `Add-Type -TypeDefinition @"\n${source}\n"@\n${Object.values(cases).map((c) => `[Pretend]::Run(${c})`).join('\n')}`
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8' }).trim().split(/\r?\n/)
  const got = Object.fromEntries(Object.keys(cases).map((k, i) => [k, out[i]]))
  assert.deepEqual(got, {
    fine: 'sent EVE closed ctrl up',
    away: 'away  closed ctrl up',
    held: 'held  closed ctrl up',
    // Nothing is typed into another window. The player is told that the chat may still be open.
    left: 'left E open ctrl up',
    leftLater: 'left EV open ctrl up',
    // The game missed the first Enter, so the last one opened the chat.
    missed: 'silent EVE open ctrl up',
  })
})

test('the script that runs on the player’s PC compiles', { skip: process.platform !== 'win32' }, () => {
  // Without its last line it only defines the class, so nothing is typed.
  const only = mod.exports.script('x').replace(/^if \(-not \$proc\).*$/m, '').replace(/^\[ScNavPrompt\]::Run.*$/m, '[ScNavPrompt].Name')
  assert(!only.includes(']::Run'))
  assert.equal(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', only], { encoding: 'utf8' }).trim(), 'ScNavPrompt')
})

test('nothing sends the command without a press', () => {
  const files = ['src', 'electron'].flatMap((dir) => fs.readdirSync(path.join(root, dir), { recursive: true }).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(root, dir, f)))
  const calls = files.flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').filter((l) => /promptShowLocation\(\)|runShowLocationPrompt\(\)/.test(l) && !/function /.test(l)).map((l) => `${path.basename(f)}: ${l.trim()}`))
  const allowed = [/^main\.ts: const result = await promptShowLocation\(\)$/, /^main\.ts: void runShowLocationPrompt\(\)$/, /^main\.ts: ipcMain\.handle\('nav:prompt-showlocation'/, /onClick=\{\(\) => void window\.scNav\.promptShowLocation\(\)\}/]
  assert.deepEqual(calls.filter((c) => !allowed.some((a) => a.test(c))), [])
  assert(calls.length >= 4)
})
