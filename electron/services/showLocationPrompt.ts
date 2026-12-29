import { clipboard } from 'electron'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/**
 * C# that types the command once, only while the game is the active window.
 * Enter opens chat with the game's default keys. Each key is held briefly, since games can miss an instant tap.
 */
export const TYPING = `
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint key, uint type);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr owner);
  [DllImport("user32.dll")] static extern bool EmptyClipboard();
  [DllImport("user32.dll")] static extern bool CloseClipboard();
  [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
  [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint format, IntPtr data);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint flags, UIntPtr size);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr data);
  [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr data);
  static string game;
  static uint lastPid;
  static bool lastWasGame;
  static bool GameIsActive() {
    uint pid;
    GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    // Looking up a name lists every process on the computer, so only do it when the window changes.
    if (pid == lastPid) return lastWasGame;
    try { lastWasGame = Process.GetProcessById((int)pid).ProcessName == game; } catch { lastWasGame = false; }
    lastPid = pid;
    return lastWasGame;
  }
  static bool Held(int key) { return (GetAsyncKeyState(key) & 0x8000) != 0; }
  static bool AnyHeld() {
    for (int key = 8; key < 255; key++) if (Held(key)) return true;
    return false;
  }
  static void Key(byte key, bool down) { keybd_event(key, (byte)MapVirtualKey(key, 0), down ? 0u : 2u, UIntPtr.Zero); }
  static void Press(byte key) { Key(key, true); Thread.Sleep(45); Key(key, false); }
  // Copies without an owner window. Clipboard.SetText leaves one here that never answers, and the game then
  // freezes for up to five seconds when it copies its coordinates.
  static bool CopyCommand() {
    char[] text = "/showlocation\\0".ToCharArray();
    for (int i = 0; i < 10; i++) {
      if (OpenClipboard(IntPtr.Zero)) {
        try {
          IntPtr data = GlobalAlloc(2, (UIntPtr)(uint)(text.Length * 2));
          Marshal.Copy(text, 0, GlobalLock(data), text.Length);
          GlobalUnlock(data);
          return EmptyClipboard() && SetClipboardData(13, data) != IntPtr.Zero;
        } finally { CloseClipboard(); }
      }
      Thread.Sleep(10);
    }
    return false;
  }
  static string TypeCommand() {
    if (!GameIsActive()) return "away";
    // A held key, such as thrust, would repeat into the chat box.
    if (AnyHeld()) return "held";
    // Never paste whatever else was on the clipboard.
    if (!CopyCommand()) return "error";
    uint copied = GetClipboardSequenceNumber();
    Press(13);
    Thread.Sleep(280);
    if (!GameIsActive()) return "left";
    Key(17, true);
    try { Thread.Sleep(20); Press(86); } finally { Key(17, false); }
    Thread.Sleep(100);
    if (!GameIsActive()) return "left";
    Press(13);
    // The game answers by copying the coordinates. Without that, the command did not run, and the chat box may
    // still be open and take every key. Nothing more is pressed: Escape or Enter would open a menu or the chat if it is closed.
    for (int i = 0; i < 125; i++) {
      if (GetClipboardSequenceNumber() != copied) return "sent";
      Thread.Sleep(20);
    }
    return "silent";
  }`

/** Brings the game forward, waits for the hotkey to be let go, then types the command. */
export const script = (game: string) => `
$ErrorActionPreference = 'Stop'
$proc = Get-Process -Name '${game}' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $proc) { 'missing'; exit }
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
public static class ScNavPrompt {
${TYPING}
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int command);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
  public static string Run(string name, IntPtr window) {
    game = name;
    if (IsIconic(window)) ShowWindow(window, 9);
    if (!GameIsActive()) { SetForegroundWindow(window); Thread.Sleep(180); }
    // Ctrl or Alt still down from the hotkey would turn Enter into another shortcut.
    for (int i = 0; i < 125 && AnyHeld(); i++) Thread.Sleep(20);
    return TypeCommand();
  }
}
"@
[ScNavPrompt]::Run('${game}', $proc.MainWindowHandle)
`.trim()

const STUCK = 'If your keys do nothing in the game, press Esc there: its chat is still open'
const DETAIL: Record<string, string> = {
  sent: 'Sent /showlocation to Star Citizen chat',
  silent: `The game did not answer. ${STUCK}`,
  left: `Stopped: you left the game window. ${STUCK}`,
  held: 'Copied /showlocation. Let go of all keys and try again, or paste it in chat',
  away: 'Copied /showlocation. Switch to the game, open chat, paste it and press Enter',
  missing: 'Copied /showlocation. Star Citizen is not running',
}

/**
 * Copy /showlocation and, on Windows, type it once into Star Citizen chat with ordinary key presses.
 * Only call this for a key or button the player just pressed: the game's terms allow no commands the player did not start.
 * Does not inject into the game process or touch its memory.
 */
export async function promptShowLocation(game = 'StarCitizen'): Promise<{ ok: boolean; detail: string }> {
  clipboard.writeText('/showlocation')
  if (process.platform !== 'win32') return { ok: true, detail: DETAIL.away }
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', script(game)],
      { windowsHide: true, timeout: 12_000 },
    )
    const result = String(stdout).trim()
    return { ok: result === 'sent', detail: DETAIL[result] ?? DETAIL.away }
  } catch {
    return { ok: false, detail: DETAIL.away }
  }
}
