import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { CardSettings } from './cardPlacement'
import type { PassengerPlaces } from './passengerWindows'

export type OverlayBounds = {
  x: number
  y: number
  width: number
  height: number
}

export type OverlaySettings = {
  /** Framed (normal window) bounds. */
  bounds: OverlayBounds | null
  /** Frameless HUD bounds — size/position presets only apply here. */
  hudBounds: OverlayBounds | null
  /** Size and position of the in-game card. */
  gameCard: CardSettings
  /** Where the player put the passenger bar and the flight list over the game. */
  passengers: PassengerPlaces
  /** Pin the framed window above other windows. The frameless HUD is always on top. */
  alwaysOnTop: boolean
  gameLogPath: string
  hotkeys: {
    toggleInteractive: string
    toggleVisible: string
    showLocation: string
    toggleChrome: string
    toggleBackground: string
    toggleFollow: string
    miniZoomIn: string
    miniZoomOut: string
    miniZoomReset: string
    logOre: string
    nextOre: string
    reportPvp: string
    reportGriefing: string
    areaActive: string
    areaQuiet: string
    caveCrumb: string
    caveBack: string
    seatbeltSign: string
    passengerList: string
    toggleAlwaysOnTop: string
  }
  panel: {
    opacity: number
  }
}

/** A change to some settings. The card's settings can be changed one at a time. */
export type SettingsPatch = Partial<Omit<OverlaySettings, 'gameCard'>> & { gameCard?: Partial<CardSettings> }

const DEFAULTS: OverlaySettings = {
  bounds: null,
  hudBounds: null,
  gameCard: { corner: 'bl', width: 0.36, screen: 'main', place: null, strip: 'off', shape: 'card', area: null, ships: {} },
  passengers: { bar: null, list: null },
  alwaysOnTop: false,
  gameLogPath: '',
  hotkeys: {
    toggleInteractive: 'CommandOrControl+Shift+N',
    toggleVisible: 'CommandOrControl+Shift+M',
    showLocation: 'CommandOrControl+Alt+L',
    toggleChrome: 'CommandOrControl+Shift+H',
    toggleBackground: 'CommandOrControl+Shift+B',
    toggleFollow: 'CommandOrControl+Shift+J',
    miniZoomIn: 'CommandOrControl+Alt+PageUp',
    miniZoomOut: 'CommandOrControl+Alt+PageDown',
    miniZoomReset: 'CommandOrControl+Alt+Home',
    logOre: 'CommandOrControl+Alt+O',
    nextOre: 'CommandOrControl+Alt+I',
    reportPvp: 'CommandOrControl+Alt+P',
    reportGriefing: 'CommandOrControl+Alt+G',
    areaActive: 'CommandOrControl+Alt+Y',
    areaQuiet: 'CommandOrControl+Alt+N',
    caveCrumb: 'CommandOrControl+Alt+B',
    caveBack: 'CommandOrControl+Alt+V',
    seatbeltSign: 'CommandOrControl+Alt+S',
    passengerList: 'CommandOrControl+Alt+F',
    toggleAlwaysOnTop: 'CommandOrControl+Shift+T',
  },
  panel: {
    opacity: 0.92,
  },
}

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json')
}

const CHANNELS = ['LIVE', 'PTU', 'EPTU', 'HOTFIX', 'TECH-PREVIEW'] as const

function driveLetters(): string[] {
  const out: string[] = []
  for (let i = 67; i <= 90; i++) {
    // C: … Z:
    const letter = `${String.fromCharCode(i)}:`
    try {
      if (fs.existsSync(`${letter}\\`)) out.push(letter)
    } catch {
      // ignore inaccessible drives
    }
  }
  return out
}

/** Probe RSI install roots on every fixed drive for the newest Game.log. */
export function discoverGameLogPath(): string | null {
  const home = app.getPath('home')
  const roots: string[] = [
    path.join(home, 'Roberts Space Industries', 'StarCitizen'),
    path.join(home, 'AppData', 'Local', 'StarCitizen'),
    path.join(home, 'AppData', 'Roaming', 'Roberts Space Industries', 'StarCitizen'),
  ]
  for (const letter of driveLetters()) {
    roots.push(path.join(letter, 'Program Files', 'Roberts Space Industries', 'StarCitizen'))
    roots.push(path.join(letter, 'Roberts Space Industries', 'StarCitizen'))
    roots.push(path.join(letter, 'Games', 'Roberts Space Industries', 'StarCitizen'))
  }

  let best: { file: string; mtime: number } | null = null
  for (const root of roots) {
    for (const channel of CHANNELS) {
      const file = path.join(root, channel, 'Game.log')
      try {
        const st = fs.statSync(file)
        if (!best || st.mtimeMs > best.mtime) best = { file, mtime: st.mtimeMs }
      } catch {
        // missing
      }
    }
  }
  return best?.file ?? null
}

function defaultGameLogPath() {
  return (
    discoverGameLogPath() ??
    path.join('C:', 'Program Files', 'Roberts Space Industries', 'StarCitizen', 'LIVE', 'Game.log')
  )
}

export function loadSettings(): OverlaySettings {
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<OverlaySettings>
    const configured = parsed.gameLogPath?.trim()
    const configuredOk = configured ? fs.existsSync(configured) : false
    // Prefer the newest live log when the saved path is missing or clearly stale.
    const discovered = discoverGameLogPath()
    let gameLogPath = configuredOk ? configured! : defaultGameLogPath()
    if (discovered) {
      if (!configuredOk) gameLogPath = discovered
      else {
        try {
          const cfgM = fs.statSync(configured!).mtimeMs
          const discM = fs.statSync(discovered).mtimeMs
          // If discovery found a much newer channel log (e.g. LIVE vs old PTU path), switch.
          if (discM > cfgM + 60_000 && path.dirname(discovered) !== path.dirname(configured!)) {
            gameLogPath = discovered
          }
        } catch {
          gameLogPath = discovered
        }
      }
    }
    const next = {
      ...DEFAULTS,
      ...parsed,
      hotkeys: { ...DEFAULTS.hotkeys, ...parsed.hotkeys },
      panel: { ...DEFAULTS.panel, ...parsed.panel },
      gameCard: { ...DEFAULTS.gameCard, ...parsed.gameCard },
      gameLogPath,
    }
    // Persist rediscovery so the next launch doesn't sit on a dead path.
    if (gameLogPath && gameLogPath !== configured) {
      try {
        saveSettings(next)
      } catch {
        // ignore write failures during load
      }
    }
    return next
  } catch {
    return {
      ...DEFAULTS,
      gameLogPath: defaultGameLogPath(),
    }
  }
}

export function saveSettings(settings: OverlaySettings): OverlaySettings {
  const dir = path.dirname(settingsPath())
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), 'utf8')
  return settings
}
