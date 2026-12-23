import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'

/**
 * C# shared with the hotkey: types the command only while the game is the active window.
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
    Press(13);
    Thread.Sleep(280);
    if (!GameIsActive()) return "away";
    Key(17, true);
    try { Thread.Sleep(20); Press(86); } finally { Key(17, false); }
    Thread.Sleep(100);
    if (!GameIsActive()) return "away";
    Press(13);
    return "sent";
  }`

/**
 * Types /showlocation into Star Citizen's chat, and keeps out of the way while the player is chatting.
 * A helper process checks two keys, Enter and Escape, and only reports them while the game is the active
 * window. It never blocks a key, records what is typed, or touches the game process.
 */
const HELPER = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
public static class ScNavChat {
${TYPING}
  static volatile bool wanted;
  static bool Tapped(int key, ref bool down) {
    int state = GetAsyncKeyState(key);
    bool tap = !down && (state & 0x8001) != 0;
    down = (state & 0x8000) != 0;
    return tap;
  }
  static void Say(string line) { Console.Out.WriteLine(line); Console.Out.Flush(); }

  public static void Run(string name) {
    game = name;
    Thread reader = new Thread(delegate() {
      string line;
      while ((line = Console.In.ReadLine()) != null) if (line == "send") wanted = true;
      Environment.Exit(0);
    });
    reader.IsBackground = true;
    reader.Start();
    bool active = false, first = true, enter = false, escape = false;
    int lastEnter = Environment.TickCount - 60000;
    Tapped(13, ref enter); Tapped(27, ref escape);
    while (true) {
      bool now = GameIsActive();
      if (now != active || first) { active = now; first = false; Say(active ? "active" : "away"); }
      if (Tapped(13, ref enter) && active && !Held(18)) { lastEnter = Environment.TickCount; Say("enter"); }
      if (Tapped(27, ref escape) && active) Say("escape");
      if (wanted) {
        wanted = false;
        // Enter may have just opened the chat, before the overlay heard about it.
        string result;
        try { result = Environment.TickCount - lastEnter < 1000 ? "busy" : TypeCommand(); } catch { result = "error"; }
        // Forget the Enter typed here, so it does not count as the player's.
        Tapped(13, ref enter); Tapped(27, ref escape);
        Say("result " + result);
      }
      Thread.Sleep(20);
    }
  }
}
"@
[ScNavChat]::Run('StarCitizen')
`.trim()

export type ChatState = {
  running: boolean
  /** Star Citizen is the active window. */
  active: boolean
  /** The player is probably typing. */
  paused: boolean
  failed: boolean
}
export type SendResult = 'sent' | 'held' | 'busy' | 'away' | 'paused' | 'error'

const IDLE: ChatState = { running: false, active: false, paused: false, failed: false }

function startHelper(): ChildProcessWithoutNullStreams {
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', HELPER], { windowsHide: true })
}

export class GameChat {
  private helper: ChildProcessWithoutNullStreams | null = null
  private state = IDLE
  /** Set while the overlay's own hotkey is typing, so its Enter does not count as the player's. */
  muted = false
  private waiting: ((result: SendResult) => void) | null = null

  constructor(private notify: (state: ChatState) => void, private launch = startHelper) {}

  start() {
    if (this.helper) return
    let helper: ChildProcessWithoutNullStreams
    try {
      helper = this.launch()
    } catch {
      this.update({ ...IDLE, failed: true })
      return
    }
    this.helper = helper
    let pending = ''
    helper.stdout.on('data', (chunk: Buffer) => {
      if (this.helper !== helper) return
      const lines = (pending + chunk.toString()).split(/\r?\n/)
      pending = lines.pop() ?? ''
      for (const line of lines) this.hear(line.trim())
    })
    helper.stderr.resume()
    helper.stdin.on('error', () => {})
    const ended = () => {
      if (this.helper !== helper) return
      this.helper = null
      this.settle('error')
      this.update({ ...IDLE, failed: true })
    }
    helper.on('error', ended).on('exit', ended)
  }

  stop() {
    const helper = this.helper
    this.helper = null
    // Closing its input ends the helper. The same happens if the overlay itself dies.
    helper?.stdin.end()
    this.settle('away')
    this.update(IDLE)
  }

  /** Types the command unless the player is chatting, holding a key, or in another window. */
  send(): Promise<SendResult> {
    if (!this.helper) return Promise.resolve('error')
    if (this.state.paused) return Promise.resolve('paused')
    if (!this.state.active) return Promise.resolve('away')
    if (this.waiting) return Promise.resolve('busy')
    this.helper.stdin.write('send\n')
    return new Promise((resolve) => { this.waiting = resolve })
  }

  private hear(line: string) {
    if (this.muted && (line === 'enter' || line === 'escape')) return
    if (line === 'active' || line === 'away') this.update({ running: true, active: line === 'active', paused: this.state.paused, failed: false })
    // Enter opens the chat, and Enter again sends the message.
    else if (line === 'enter') this.update({ ...this.state, paused: !this.state.paused })
    // Escape leaves the chat without sending, so there is no second Enter to wait for.
    else if (line === 'escape') { if (this.state.paused) this.update({ ...this.state, paused: false }) }
    else if (line.startsWith('result ')) this.settle(line.slice(7) as SendResult)
  }

  private settle(result: SendResult) {
    this.waiting?.(result)
    this.waiting = null
  }

  private update(next: ChatState) {
    this.state = next
    this.notify(next)
  }
}
