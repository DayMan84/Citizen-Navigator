import { clipboard } from 'electron'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { TYPING } from './gameChat'

const execFileAsync = promisify(execFile)

/** Brings the game forward, waits for the hotkey to be let go, then types the command. */
const script = (game: string) => `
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

const DETAIL: Record<string, string> = {
  sent: 'Sent /showlocation to Star Citizen chat',
  held: 'Copied /showlocation. Let go of all keys and try again, or paste it in chat',
  away: 'Copied /showlocation. Switch to the game, open chat, paste it and press Enter',
  missing: 'Copied /showlocation. Star Citizen is not running',
}

/**
 * Copy /showlocation and, on Windows, type it into Star Citizen chat with ordinary key presses.
 * Does not inject into the game process or touch its memory.
 */
export async function promptShowLocation(game = 'StarCitizen'): Promise<{ ok: boolean; detail: string }> {
  clipboard.writeText('/showlocation')
  if (process.platform !== 'win32') return { ok: true, detail: DETAIL.away }
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', script(game)],
      { windowsHide: true, timeout: 8000 },
    )
    const result = String(stdout).trim()
    return { ok: result === 'sent', detail: DETAIL[result] ?? DETAIL.away }
  } catch {
    return { ok: false, detail: DETAIL.away }
  }
}
