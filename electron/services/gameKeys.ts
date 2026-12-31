import { spawn, type ChildProcess } from 'node:child_process'

/**
 * The app's hotkeys while Star Citizen is in front.
 *
 * Windows normally hands a registered hotkey to its program whatever is in front. The game switches that off for as
 * long as it has the focus (RIDEV_NOHOTKEYS), so the app never hears of the press. A helper therefore asks Windows
 * whether the keys of the app's own hotkeys are down, only while the game is in front. It installs no hook, holds
 * nothing back from the game, looks at no other keys, and only ever reports the number of a hotkey.
 */

export type Combo = { /** Windows key code. */ key: number; /** 1 Ctrl, 2 Alt, 4 Shift, 8 Windows. */ mods: number }

const CTRL = 1, ALT = 2, SHIFT = 4, WIN = 8
const MODS: Record<string, number> = {
  commandorcontrol: CTRL, cmdorctrl: CTRL, control: CTRL, ctrl: CTRL, alt: ALT, option: ALT, altgr: CTRL | ALT, shift: SHIFT, super: WIN, meta: WIN,
}
const KEYS: Record<string, number> = {
  backspace: 8, tab: 9, enter: 13, return: 13, capslock: 20, escape: 27, esc: 27, space: 32, pageup: 33, pagedown: 34, end: 35, home: 36,
  left: 37, up: 38, right: 39, down: 40, printscreen: 44, insert: 45, delete: 46, nummult: 106, numadd: 107, numsub: 109, numdec: 110, numdiv: 111,
  numlock: 144, scrolllock: 145,
}
/** Key codes of the signs on a US keyboard, as Electron reads them: alone, and with Shift. */
const SIGNS: [string, string, number][] = [
  [';', ':', 186], ['=', '+', 187], [',', '<', 188], ['-', '_', 189], ['.', '>', 190], ['/', '?', 191], ['`', '~', 192], ['[', '{', 219], ['\\', '|', 220], [']', '}', 221], ["'", '"', 222],
  ...[...')!@#$%^&*('].map((sign, i): [string, string, number] => [String(i), sign, 48 + i]),
]

/** The keys of an Electron accelerator such as CommandOrControl+Alt+F. Null for one the helper can't watch. */
export function comboOf(accelerator: string): Combo | null {
  const parts = accelerator.split('+')
  const name = parts.pop() ?? ''
  let mods = 0
  for (const part of parts) {
    const mod = MODS[part.toLowerCase()]
    if (!mod) return null
    mods |= mod
  }
  const low = name.toLowerCase()
  if (/^[a-z]$/.test(low)) return { key: low.toUpperCase().charCodeAt(0), mods }
  const f = /^f(\d{1,2})$/.exec(low)
  if (f && +f[1] >= 1 && +f[1] <= 24) return { key: 111 + +f[1], mods }
  const pad = /^num(\d)$/.exec(low)
  if (pad) return { key: 96 + +pad[1], mods }
  if (low === 'plus') return { key: 187, mods: mods | SHIFT }
  if (Object.hasOwn(KEYS, low)) return { key: KEYS[low], mods }
  for (const [plain, shifted, key] of SIGNS) {
    if (name === plain) return { key, mods }
    if (name === shifted) return { key, mods: mods | SHIFT }
  }
  return null
}

export type Source = 'windows' | 'game'

/** Lets each press through once, although Windows and the helper can both report it. */
export function onePress(now: () => number = Date.now, gap = 600) {
  const last = new Map<string, { by: Source; at: number }>()
  return (id: string, by: Source) => {
    const at = now(), before = last.get(id)
    if (before && before.by !== by && at - before.at < gap) {
      // Windows repeats a held hotkey. Each repeat counts from here, so a long press stays one press.
      before.at = at
      return false
    }
    last.set(id, { by, at })
    return true
  }
}

/** C# of the helper. It runs until the app is gone. */
const WATCHER = `
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr token, int what, out int value, int size, out int needed);
  static string game;
  static uint lastPid;
  static bool lastWasGame;
  static bool GameIsActive() {
    uint pid;
    GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    // Looking up a name lists every process on the computer, so only do it when the window changes.
    if (pid == lastPid) return lastWasGame;
    try { using (Process p = Process.GetProcessById((int)pid)) lastWasGame = p.ProcessName == game; } catch { lastWasGame = false; }
    lastPid = pid;
    return lastWasGame;
  }
  static bool Held(int key) { return (GetAsyncKeyState(key) & 0x8000) != 0; }
  static int Mods() { return (Held(17) ? 1 : 0) | (Held(18) ? 2 : 0) | (Held(16) ? 4 : 0) | (Held(91) || Held(92) ? 8 : 0); }
  // 1 administrator, 0 not, -1 Windows won't say.
  static int Elevated(IntPtr process) {
    IntPtr token;
    if (!OpenProcessToken(process, 8, out token)) return Marshal.GetLastWin32Error() == 5 ? 1 : -1;
    try { int value, needed; return GetTokenInformation(token, 20, out value, 4, out needed) ? (value != 0 ? 1 : 0) : -1; }
    finally { CloseHandle(token); }
  }
  // Windows hides the keys from a normal program while one that runs as administrator is in front.
  static bool OutOfReach() {
    if (Elevated(GetCurrentProcess()) == 1) return false;
    IntPtr process = OpenProcess(0x1000, false, lastPid);
    if (process == IntPtr.Zero) return false;
    try { return Elevated(process) == 1; } finally { CloseHandle(process); }
  }
  static void Say(string line) { lock (Console.Out) { Console.Out.WriteLine(line); Console.Out.Flush(); } }
  // Windows lets a program change the front window only after input of its own. A mouse move by nothing is enough.
  static void Front(IntPtr window) {
    uint pid;
    GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    try { using (Process p = Process.GetProcessById((int)pid)) if (p.ProcessName != game) return; } catch { return; }
    for (int i = 0; i < 5 && GetForegroundWindow() != window; i++) {
      mouse_event(1, 0, 0, 0, UIntPtr.Zero);
      SetForegroundWindow(window);
      Thread.Sleep(40);
    }
  }
  static void Listen() {
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      long window;
      if (line.StartsWith("front ") && long.TryParse(line.Substring(6), out window)) Front(new IntPtr(window));
    }
    // The app is gone.
    Environment.Exit(0);
  }
  public static void Run(string name, int[] keys, int[] mods) {
    game = name;
    Thread listen = new Thread(Listen);
    listen.IsBackground = true;
    listen.Start();
    // A busy game must not make it miss a short press.
    try { Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.AboveNormal; } catch { }
    bool[] down = new bool[keys.Length];
    bool watching = false;
    Say("ready");
    for (;;) {
      if (!GameIsActive()) { watching = false; Thread.Sleep(150); continue; }
      bool fresh = !watching;
      if (fresh) { watching = true; Say(OutOfReach() ? "admin" : "watching"); }
      for (int i = 0; i < keys.Length; i++) {
        bool now = Held(keys[i]);
        // A key that was already down when the game came to the front is no new press.
        if (now && !down[i] && !fresh && Mods() == mods[i]) Say("key " + i);
        down[i] = now;
      }
      Thread.Sleep(15);
    }
  }`

/** Holds only numbers of ours and the name of the game. */
export const watcherScript = (combos: Combo[], game: string) => `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
public static class ScNavKeys {
${WATCHER}
}
"@
[ScNavKeys]::Run('${game}', [int[]]@(${combos.map((c) => c.key).join(',')}), [int[]]@(${combos.map((c) => c.mods).join(',')}))
`.trim()

export type GameKeysState = /** Not started, or the game has not been in front yet. */ 'idle' | 'watching' | /** The game runs as administrator and the app does not. */ 'admin' | /** The helper can't run on this PC. */ 'failed'

type Options = {
  onPress: (accelerator: string) => void
  onState: (state: GameKeysState) => void
  game?: string
}

export function createGameKeys({ onPress, onState, game = 'StarCitizen' }: Options) {
  let child: ChildProcess | null = null
  let again: ReturnType<typeof setTimeout> | undefined
  let failures = 0
  let state: GameKeysState = 'idle'
  let current: [string, Combo][] = []

  const become = (next: GameKeysState) => { if (next !== state) { state = next; onState(next) } }

  const start = () => {
    const list = current
    const own = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', watcherScript(list.map(([, combo]) => combo), game)], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    child = own
    let rest = ''
    own.stdin!.on('error', () => undefined)
    own.stdout!.on('data', (data: Buffer) => {
      if (child !== own) return
      const lines = (rest + data).split(/\r?\n/)
      rest = lines.pop() ?? ''
      for (const line of lines) {
        const key = /^key (\d+)$/.exec(line)
        if (key && list[+key[1]]) onPress(list[+key[1]][0])
        else if (line === 'watching' || line === 'admin') { failures = 0; become(line) }
      }
    })
    const ended = () => {
      if (child !== own) return
      child = null
      failures += 1
      if (failures >= 3) return become('failed')
      again = setTimeout(start, 2000 * failures)
    }
    own.on('error', ended)
    own.on('exit', ended)
  }

  const stop = () => {
    clearTimeout(again)
    const old = child
    child = null
    old?.kill()
  }

  return {
    /** Watches these instead of the ones before. */
    watch(accelerators: string[]) {
      stop()
      failures = 0
      current = [...new Set(accelerators)].flatMap((a): [string, Combo][] => { const combo = comboOf(a); return combo ? [[a, combo]] : [] })
      become('idle')
      if (current.length && process.platform === 'win32') start()
    },
    /** Gives a window of the app the focus, and with it the pointer, if the game has it. Only after a press of the player. */
    front(handle: Buffer) {
      child?.stdin?.write(`front ${handle.length >= 8 ? handle.readBigInt64LE() : handle.readInt32LE()}\n`)
    },
    get state() { return state },
    stop,
  }
}
