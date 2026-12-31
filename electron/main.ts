import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  screen,
  net,
  protocol,
  shell,
} from 'electron'
import { stream, type Feed } from './services/telemetry'
import { forgetKey, loadKey, saveKey } from './services/telemetryKey'
import { canReview, review } from './services/reviewKey'
import { createLive } from './services/live'
import { closeLeftovers, type Left } from './services/router'
import { existsSync } from 'node:fs'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { cardRect, dashRect, forShip, withSpot, type Area, type CardSettings, type Shape, type Strip, frameOf, ringWindow, dragCard, placeOf, sizingWidth, type Grip, type Frame } from './services/cardPlacement'
import { ClipboardWatcher } from './services/clipboardWatcher'
import { GameLogWatcher } from './services/gameLogWatcher'
import { RELEASES_PAGE, Updater } from './services/updater'
import { JumpRecorder } from './services/jumpRecorder'
import { loadSettings, saveSettings, type OverlaySettings, type SettingsPatch } from './services/settings'
import { passengerWindows } from './services/passengerWindows'
import { closeTitle, showTitle } from './services/titleWindow'
import { promptShowLocation } from './services/showLocationPrompt'
import { createGameKeys, onePress, type GameKeysState } from './services/gameKeys'
import {
  ensureTexturePack,
  resolveTextureFile,
  textureStatus,
  type HiResProgress,
  type TextureJob,
} from './services/hiResTextures'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'scnav',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])

let showLocationBusy = false

async function runShowLocationPrompt() {
  if (showLocationBusy) return { ok: false, detail: 'Showlocation already in progress' }
  showLocationBusy = true
  try {
    const result = await promptShowLocation()
    win?.webContents.send('nav:hint', { message: result.detail, warn: !result.ok })
    return result
  } finally {
    showLocationBusy = false
  }
}

let win: BrowserWindow | null = null
let interactive = true
/** User pin for the framed window (settings.alwaysOnTop). */
let pinned = false
/** Renderer reports frameless HUD mode (chrome hidden). */
let hudMode = false
/** Manual maximize (work-area fill) — more reliable than OS maximize on transparent frames. */
let maximized = false
let preMaximizeBounds: Electron.Rectangle | null = null
const clipboardWatcher = new ClipboardWatcher()
const gameLogWatcher = new GameLogWatcher()
const jumpRecorder = new JumpRecorder(path.join(app.getPath('userData'), 'jumps'))
gameLogWatcher.onLine = (line) => jumpRecorder.line(line)

const isDev = !app.isPackaged
/** The packaged pages come from scnav://app, so their root paths such as /data/... work as they do on the dev server. */
const APP_PAGE = isDev ? process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173' : 'scnav://app/index.html'
const DIST = path.join(__dirname, '../dist')
const ICON = path.join(isDev ? path.join(__dirname, '../public') : DIST, 'app-icon.ico')
// From source the program is electron.exe. An id of its own keeps Windows from grouping it with other Electron apps under
// their icon. The packaged exe has the icon built in, and needs no id: with one, shortcuts made by hand would not match it.
const DEV_APP_ID = 'DayMan84.CitizenNavigator.Source'
if (isDev) app.setAppUserModelId(DEV_APP_ID)

/** File in the built app for a scnav://app path. Null for anything outside that folder. */
function appFile(pathname: string) {
  let name: string
  try {
    name = decodeURIComponent(pathname)
  } catch {
    return null
  }
  const file = path.join(DIST, name)
  return file.startsWith(DIST + path.sep) && existsSync(file) ? pathToFileURL(file).toString() : null
}
const MIN_WIDTH = 320
const MIN_HEIGHT = 240

export type CardDrag = { phase: 'start' | 'move' | 'end'; grip: Grip; dx: number; dy: number }

export type BoundsPreset = {
  anchor: 'tl' | 'tc' | 'tr' | 'cl' | 'c' | 'cr' | 'bl' | 'bc' | 'br'
  /** Fraction of the display work area (0.15 – 1). Width is capped to a 16:9 area unless it is 1. */
  width: number
  height: number
  margin?: number
}

/** Map window to go back to when game mode ends. */
let mapWindow: { bounds: Electron.Rectangle; fullscreen: boolean } | null = null
/** The card preview is open: it takes the mouse so it can be dragged and resized. */
let placing = false
let cardDragStart: Electron.Rectangle | null = null
let cardDragStrip: Frame = 'off'
/** Where the round card's box lies along its window, from 0 at the left end to 1. */
let cardAt = 0
/** Ship being flown, whose own place the card takes, and whether a new place is for that ship only. */
let cardShip: string | null = null
let cardOnly = true

/** Where the in-game card sits. Uses the whole screen, since the game covers the taskbar. */
function cardBounds(from: Electron.Rectangle, all: OverlaySettings['gameCard']) {
  const card = forShip(all, cardShip)
  const display = card.place
    ? screen.getDisplayNearestPoint(card.place)
    : card.screen === 'current'
      ? screen.getDisplayMatching(from)
      : screen.getPrimaryDisplay()
  if (card.shape === 'dash') {
    // Arranging the pieces needs the whole screen.
    if (placing) return display.bounds
    if (card.area) return dashRect(display.bounds, card.area)
  }
  const box = cardRect(display.bounds, card)
  // While it is being placed the window is just the box, so the handles sit on the ring.
  if (card.shape !== 'ring' || placing) return box
  const { rect, at } = ringWindow(box, display.bounds)
  cardAt = at
  return rect
}

let passengers: ReturnType<typeof passengerWindows> | null = null

/** Puts the card where it belongs now, such as after a change of ship during the game. */
function refitCard() {
  if (!win || win.isDestroyed() || interactive || placing) return
  const next = cardBounds(mapWindow?.bounds ?? win.getBounds(), loadSettings().gameCard)
  const now = win.getBounds()
  if (next.x !== now.x || next.y !== now.y || next.width !== now.width || next.height !== now.height) win.setBounds(next)
  win.webContents.send('overlay:window-state', windowState())
}

export type CardFit = { ship: string | null; only: boolean; shape: Shape; strip: Strip; area: Area | null; passengers?: boolean }

/** What the flight card looks like now, and for which ship. */
function fitCard(fit: CardFit) {
  if (!fit || !['card', 'ring', 'dash'].includes(fit.shape) || !['off', 'top', 'bottom', 'left', 'right'].includes(fit.strip)) return
  const { ship, shape, strip, area } = fit, passengers = Boolean(fit.passengers)
  if (area && ![area.x, area.y, area.width, area.height].every(Number.isFinite)) return
  cardShip = typeof ship === 'string' && /^[a-z0-9][\w-]{0,79}$/i.test(ship) ? ship : null
  cardOnly = Boolean(fit.only)
  const settings = loadSettings()
  const { gameCard } = settings
  if (gameCard.shape !== shape || gameCard.strip !== strip || Boolean(gameCard.passengers) !== passengers || JSON.stringify(gameCard.area ?? null) !== JSON.stringify(area)) {
    saveSettings({ ...settings, gameCard: { ...gameCard, shape, strip, area, passengers } })
  }
  refitCard()
}

/** Keeps a new place for the ship being flown, or for every ship without its own. */
function saveSpot(change: Partial<Pick<CardSettings, 'place' | 'width'>>) {
  const settings = loadSettings()
  const now = forShip(settings.gameCard, cardShip)
  const place = change.place ?? now.place
  if (!place) return
  saveSettings({ ...settings, gameCard: withSpot(settings.gameCard, cardShip, cardOnly, { place, width: change.width ?? now.width }) })
}

/** Turns the card preview on or off. Turning it off leaves the card in place, in game mode. */
function setPlacing(next: boolean) {
  if (!win || win.isDestroyed()) return
  if (next && interactive) setInteractive(false)
  // Still interactive means game mode was refused.
  placing = next && !interactive
  const { gameCard } = loadSettings()
  if (!interactive && gameCard.shape !== 'card') win.setBounds(cardBounds(mapWindow?.bounds ?? win.getBounds(), gameCard))
  cardDragStart = null
  win.setIgnoreMouseEvents(!interactive && !placing, { forward: true })
  applyTopState()
}

function dragCardWindow({ phase, grip, dx, dy }: CardDrag) {
  if (!win || win.isDestroyed() || !placing || loadSettings().gameCard.shape === 'dash') return
  if (phase === 'start') {
    cardDragStart = win.getBounds()
    cardDragStrip = frameOf(loadSettings().gameCard)
    return
  }
  if (!cardDragStart) return
  const start = cardDragStart
  const middle = { x: Math.round(start.x + start.width / 2), y: Math.round(start.y + start.height / 2) }
  if (grip === 'move') {
    middle.x += Math.round(dx)
    middle.y += Math.round(dy)
  }
  const area = screen.getDisplayNearestPoint(middle).bounds
  const rect = dragCard(start, grip, dx, dy, area, cardDragStrip)
  win.setBounds(rect)
  if (phase !== 'end') return
  cardDragStart = null
  const { width, place } = placeOf(rect, area, cardDragStrip)
  saveSpot({ place, ...(grip === 'move' ? {} : { width }) })
}

/** HUD and game modes float over the game; the framed window only when pinned. */
function effectiveOnTop() {
  return pinned || hudMode || !interactive
}

function applyTopState() {
  if (!win || win.isDestroyed()) return
  const top = effectiveOnTop()
  if (top) win.setAlwaysOnTop(true, 'screen-saver')
  else win.setAlwaysOnTop(false)
  win.webContents.send('overlay:window-state', windowState())
}

function windowState() {
  return {
    pinned,
    hudMode,
    placing,
    cardAt,
    onTop: effectiveOnTop(),
    maximized,
    fullscreen: Boolean(win && !win.isDestroyed() && win.isFullScreen()),
  }
}

function toggleMaximize() {
  if (!win || win.isDestroyed()) return windowState()
  if (win.isFullScreen()) {
    win.setFullScreen(false)
  }
  if (maximized) {
    const restore = preMaximizeBounds
    maximized = false
    preMaximizeBounds = null
    if (restore) win.setBounds(restore)
    else win.unmaximize()
  } else {
    preMaximizeBounds = win.getBounds()
    const display = screen.getDisplayMatching(preMaximizeBounds)
    win.setBounds(display.workArea)
    maximized = true
  }
  applyTopState()
  return windowState()
}

function toggleFullscreen() {
  if (!win || win.isDestroyed()) return windowState()
  const next = !win.isFullScreen()
  if (next && maximized) {
    // Leaving work-area maximize before true fullscreen.
    maximized = false
  }
  win.setFullScreen(next)
  applyTopState()
  return windowState()
}

function setPinned(next: boolean) {
  pinned = next
  saveSettings({ ...loadSettings(), alwaysOnTop: next })
  applyTopState()
}

function setHudMode(next: boolean) {
  if (!win || next === hudMode) {
    applyTopState()
    return
  }
  persistBounds()
  hudMode = next
  // The card owns the window during game mode. The map gets its place back afterwards.
  if (!interactive) return
  const settings = loadSettings()
  const target = next ? settings.hudBounds : settings.bounds
  if (target && target.width >= MIN_WIDTH && target.height >= MIN_HEIGHT) win.setBounds(target)
  applyTopState()
}

/** Resize the live application window (framed or HUD) and persist to the matching bounds slot. */
function applyBoundsPreset(preset: BoundsPreset) {
  if (!win || win.isDestroyed()) return null
  if (win.isFullScreen()) win.setFullScreen(false)
  if (maximized) {
    maximized = false
    preMaximizeBounds = null
  }
  const area = screen.getDisplayMatching(win.getBounds()).workArea
  const margin = preset.margin ?? 12
  // A full-width preset still fills the whole screen.
  const base = preset.width >= 1 ? area.width : sizingWidth(area)
  const width = Math.max(MIN_WIDTH, Math.round(base * Math.min(Math.max(preset.width, 0.15), 1)))
  const height = Math.max(MIN_HEIGHT, Math.round(area.height * Math.min(Math.max(preset.height, 0.15), 1)))
  const [v, h] = preset.anchor === 'c' ? ['c', 'c'] : [preset.anchor[0], preset.anchor[1]]
  const x =
    h === 'l'
      ? area.x + margin
      : h === 'r'
        ? area.x + area.width - width - margin
        : area.x + Math.round((area.width - width) / 2)
  const y =
    v === 't'
      ? area.y + margin
      : v === 'b'
        ? area.y + area.height - height - margin
        : area.y + Math.round((area.height - height) / 2)
  const next = {
    x,
    y,
    width: Math.min(width, area.width),
    height: Math.min(height, area.height),
  }
  win.setBounds(next)
  const settings = loadSettings()
  saveSettings(hudMode ? { ...settings, hudBounds: next } : { ...settings, bounds: next })
  applyTopState()
  return next
}

/** Renderer-side display toggles driven by global hotkeys. */
function sendCommand(command: import('./preload').OverlayCommand) {
  win?.webContents.send('overlay:command', command)
}

function createWindow() {
  const settings = loadSettings()
  pinned = Boolean(settings.alwaysOnTop)
  hudMode = false
  const display = screen.getPrimaryDisplay()
  const { width: sw, height: sh } = display.workAreaSize

  const defaultBounds = {
    x: Math.round(sw * 0.28),
    y: Math.round(sh * 0.05),
    width: Math.max(960, Math.round(sizingWidth(display.workAreaSize) * 0.58)),
    height: Math.max(780, Math.round(sh * 0.82)),
  }
  const saved = settings.bounds
  const bounds =
    saved && saved.width >= MIN_WIDTH && saved.height >= MIN_HEIGHT ? saved : defaultBounds

  win = new BrowserWindow({
    icon: ICON,
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: pinned,
    hasShadow: false,
    resizable: true,
    maximizable: true,
    fullscreenable: true,
    skipTaskbar: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // The seatbelt sign is switched with a hotkey, which does not count as a click on the page.
      autoplayPolicy: 'no-user-gesture-required',
    },
  })

  if (isDev && process.platform === 'win32') {
    // Pinned to the taskbar, the button starts launch.bat with this icon, and not a bare electron.exe.
    win.setAppDetails({
      appId: DEV_APP_ID,
      appIconPath: ICON,
      appIconIndex: 0,
      relaunchCommand: `cmd.exe /c "${path.join(__dirname, '../launch.bat')}"`,
      relaunchDisplayName: 'Citizen-Navigator',
    })
  }

  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  // Do NOT call moveTop/focus on blur — that fight with fullscreen games can
  // make transparent Electron windows vanish on Windows.
  win.on('show', applyTopState)
  win.webContents.on('did-finish-load', applyTopState)

  passengers = passengerWindows({
    win,
    read: () => loadSettings().passengers,
    save: (places) => { saveSettings({ ...loadSettings(), passengers: places }) },
    front: bringForward,
  })

  win.loadURL(APP_PAGE)

  win.on('moved', () => {
    if (!maximized && win && !win.isFullScreen()) persistBounds()
  })
  win.on('resized', () => {
    if (!maximized && win && !win.isFullScreen()) persistBounds()
  })
  // Quitting can take a while when a router port has to be closed. Nothing may use the window meanwhile.
  win.on('closed', () => { win = null })
  win.on('enter-full-screen', () => applyTopState())
  win.on('leave-full-screen', () => applyTopState())

  startWatchers(settings)
  registerHotkeys(settings)
  setInteractive(true)
}

function persistBounds() {
  // In game mode the window is the small card, which has its own setting.
  if (!win || !interactive) return
  const bounds = win.getBounds()
  const settings = loadSettings()
  saveSettings(hudMode ? { ...settings, hudBounds: bounds } : { ...settings, bounds })
}

/** `false` is game mode: the window shrinks to the flight card and every click goes to the game. */
function setInteractive(next: boolean) {
  if (!win) {
    interactive = next
    return
  }
  const settings = loadSettings()
  if (!next && !globalShortcut.isRegistered(settings.hotkeys.toggleInteractive)) {
    // The card can't be clicked, so without its hotkey there would be no way back.
    win.webContents.send('nav:hint', { message: 'Game mode needs a working hotkey. Set one under Settings → Hotkeys.' })
    win.webContents.send('overlay:interactive', interactive)
    return
  }
  const changed = next !== interactive
  if (changed) closeTitle()
  if (changed && !next) {
    if (!maximized && !win.isFullScreen()) persistBounds()
    mapWindow = { bounds: win.getNormalBounds(), fullscreen: win.isFullScreen() }
    if (!mapWindow.fullscreen) mapWindow.bounds = win.getBounds()
  }
  interactive = next
  placing = false
  cardDragStart = null
  // A single piece can be lower than the card may be. Cards are kept large enough where they are placed.
  if (changed) win.setMinimumSize(next ? MIN_WIDTH : 1, next ? MIN_HEIGHT : 1)
  win.setIgnoreMouseEvents(!interactive, { forward: true })
  if (changed && !next) {
    const target = cardBounds(mapWindow!.bounds, settings.gameCard)
    if (mapWindow!.fullscreen) {
      win.once('leave-full-screen', () => { if (!interactive) win?.setBounds(cardBounds(mapWindow!.bounds, loadSettings().gameCard)) })
      win.setFullScreen(false)
    }
    win.setBounds(target)
  } else if (changed && mapWindow) {
    win.setBounds(mapWindow.bounds)
    if (mapWindow.fullscreen) win.setFullScreen(true)
    mapWindow = null
  }
  win.webContents.send('overlay:interactive', interactive)
  applyTopState()
}

function startWatchers(settings: OverlaySettings) {
  clipboardWatcher.start((position) => {
    win?.webContents.send('nav:position', {
      ...position,
      source: 'clipboard' as const,
    })
  })

  gameLogWatcher.start(settings.gameLogPath, (event) => {
    win?.webContents.send('nav:log-event', event)
  })
}

export type HotkeyState = { /** Windows refused these: another program holds them, or two actions share them. */ taken: string[]; /** How the hotkeys fare while the game is in front. */ game: GameKeysState }

let taken: string[] = []
let actions = new Map<string, () => void>()
const firstOf = onePress()
/** When the helper last reported a press in the game. */
let gamePressAt = 0
const gameKeys = createGameKeys({
  onPress: (accelerator) => {
    gamePressAt = Date.now()
    if (firstOf(accelerator, 'game')) actions.get(accelerator)?.()
  },
  onState: () => win?.webContents.send('hotkeys:state', hotkeyState()),
})
const hotkeyState = (): HotkeyState => ({ taken, game: gameKeys.state })

/** Windows only lets the program that got the key come to the front, and in the game that is not the app. */
function bringForward(target: BrowserWindow) {
  if (Date.now() - gamePressAt < 2000 && !target.isDestroyed()) gameKeys.front(target.getNativeWindowHandle())
}

/** Registers all hotkeys; returns the accelerators that could not be bound. */
function registerHotkeys(settings: OverlaySettings): string[] {
  globalShortcut.unregisterAll()
  const failed: string[] = []
  actions = new Map()

  const bind = (accelerator: string | undefined, handler: () => void) => {
    if (!accelerator) return
    // The first one keeps the keys, as Windows does it.
    if (!actions.has(accelerator)) actions.set(accelerator, handler)
    try {
      if (!globalShortcut.register(accelerator, () => { if (firstOf(accelerator, 'windows')) handler() })) failed.push(accelerator)
    } catch {
      failed.push(accelerator)
    }
  }

  bind(settings.hotkeys.toggleInteractive, () => {
    setInteractive(!interactive)
    if (interactive && win) {
      win.show()
      bringForward(win)
    }
  })

  bind(settings.hotkeys.toggleVisible, () => {
    if (!win) return
    if (win.isVisible()) win.hide()
    else {
      win.showInactive()
      applyTopState()
    }
  })

  bind(settings.hotkeys.toggleAlwaysOnTop, () => {
    setPinned(!pinned)
    win?.webContents.send('nav:hint', {
      message: pinned ? 'Window pinned on top' : 'Window unpinned (normal stacking)',
    })
  })

  // OS keystrokes to SC chat only (no process injection / memory reads).
  bind(settings.hotkeys.showLocation, () => {
    void runShowLocationPrompt()
  })

  bind(settings.hotkeys.toggleChrome, () => sendCommand('toggle-chrome'))
  bind(settings.hotkeys.toggleBackground, () => sendCommand('toggle-background'))
  bind(settings.hotkeys.toggleFollow, () => sendCommand('toggle-follow'))
  bind(settings.hotkeys.miniZoomIn, () => sendCommand('mini-zoom-in'))
  bind(settings.hotkeys.miniZoomOut, () => sendCommand('mini-zoom-out'))
  bind(settings.hotkeys.miniZoomReset, () => sendCommand('mini-zoom-reset'))
  bind(settings.hotkeys.logOre, () => sendCommand('log-ore'))
  bind(settings.hotkeys.nextOre, () => sendCommand('next-ore'))
  bind(settings.hotkeys.reportPvp, () => sendCommand('report-pvp'))
  bind(settings.hotkeys.reportGriefing, () => sendCommand('report-griefing'))
  bind(settings.hotkeys.areaActive, () => sendCommand('area-active'))
  bind(settings.hotkeys.areaQuiet, () => sendCommand('area-quiet'))
  bind(settings.hotkeys.caveCrumb, () => sendCommand('cave-crumb'))
  bind(settings.hotkeys.caveBack, () => sendCommand('cave-back'))
  bind(settings.hotkeys.seatbeltSign, () => sendCommand('seatbelt-sign'))
  bind(settings.hotkeys.passengerList, () => sendCommand('passenger-list'))

  taken = failed
  gameKeys.watch([...actions.keys()])
  win?.webContents.send('hotkeys:state', hotkeyState())
  return failed
}

app.whenReady().then(() => {
  protocol.handle('scnav', (request) => {
    const url = new URL(request.url)
    const parts = url.pathname.split('/').filter(Boolean)
    const fileUrl =
      url.hostname === 'app'
        ? appFile(url.pathname)
        : url.hostname === 'hi'
        ? resolveTextureFile('8k', parts[0] ?? '')
        : url.hostname === 'tex'
          ? resolveTextureFile(parts[0] ?? '', parts[1] ?? '')
          : null
    if (!fileUrl) return new Response('Not found', { status: 404 })
    return net.fetch(fileUrl)
  })

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('will-quit', () => {
  closeTitle()
  globalShortcut.unregisterAll()
  gameKeys.stop()
  clipboardWatcher.stop()
  jumpRecorder.save()
  gameLogWatcher.stop()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

ipcMain.handle('shell:open-external', (_e, url: string) => {
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return
  return shell.openExternal(url)
})

function broadcastTextureProgress(progress: HiResProgress) {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send('textures:hi-progress', progress)
  }
}

ipcMain.handle('textures:status', () => textureStatus())

ipcMain.handle('textures:hi-status', () => textureStatus())

ipcMain.handle('textures:ensure', async (_e, tier: TextureJob) => {
  if (tier !== '2k' && tier !== '8k' && tier !== 'both') throw new Error('Unknown texture pack')
  return ensureTexturePack(tier, broadcastTextureProgress)
})

ipcMain.handle('textures:ensure-8k', async () => ensureTexturePack('8k', broadcastTextureProgress))

/** Only a packaged app can replace itself. Run from source, it just says there is a newer version. */
const updater = new Updater({
  version: app.getVersion(),
  folder: app.isPackaged ? path.dirname(process.execPath) : null,
  report: path.join(app.getPath('userData'), 'update-failed.txt'),
  send: (state) => { if (win && !win.isDestroyed()) win.webContents.send('update:state', state) },
  quit: () => app.quit(),
})
let lastUpdate: Promise<string | null> | undefined

ipcMain.handle('update:check', async () => {
  const failed = await (lastUpdate ??= updater.tidy())
  if (failed) {
    lastUpdate = Promise.resolve(null)
    win?.webContents.send('nav:hint', { message: `The last update was not installed. ${failed}` })
  }
  return updater.check()
})
ipcMain.handle('update:install', () => updater.install())
ipcMain.handle('update:page', () => shell.openExternal(RELEASES_PAGE))

const portsFile = () => path.join(app.getPath('userData'), 'router-ports.json')
const ports = {
  read: (): Left[] => { try { const v = JSON.parse(fs.readFileSync(portsFile(), 'utf8')); return Array.isArray(v) ? v : [] } catch { return [] } },
  write: (list: Left[]) => { try { fs.writeFileSync(portsFile(), JSON.stringify(list.slice(-20))) } catch { /* The router closes it after a while. */ } },
}
void app.whenReady().then(() => closeLeftovers(ports)).catch(() => undefined)
const live = createLive((event) => { if (win && !win.isDestroyed()) win.webContents.send('live:event', event) }, ports)
ipcMain.handle('live:order', (event, order: unknown) => (event.sender === win?.webContents ? live.order(order) : {}))
/** Long enough for the router to answer three times: opening the port, looking it up and closing it. */
const ROUTER_MS = 15_000
let closing: 'no' | 'busy' | 'done' = 'no'
app.on('before-quit', (event) => {
  if (closing === 'done') return
  if (closing === 'no' && !live.open) return void live.stop()
  // Close the port on the router first. If that fails, the next start tries again.
  event.preventDefault()
  if (closing === 'busy') return
  closing = 'busy'
  if (win && !win.isDestroyed()) win.hide()
  void Promise.race([live.stop(), new Promise((done) => setTimeout(done, ROUTER_MS))]).finally(() => { closing = 'done'; app.quit() })
})

ipcMain.handle('review:can', () => canReview())
ipcMain.handle('review:step', (_e, step: unknown, of: unknown) => review(step, of))

ipcMain.handle('settings:get', () => loadSettings())
/** For the page to ask once it listens: the hotkeys are registered before that. */
ipcMain.handle('hotkeys:state', () => hotkeyState())

/** For the page to ask once it listens: the log may have been read before that. */
ipcMain.handle('nav:missions', () => gameLogWatcher.missions.list)
ipcMain.handle('nav:prompt-showlocation', () => runShowLocationPrompt())

ipcMain.handle('settings:set', (_e, partial: SettingsPatch) => {
  const current = loadSettings()
  const next = saveSettings({
    ...current,
    ...partial,
    hotkeys: { ...current.hotkeys, ...partial.hotkeys },
    panel: { ...current.panel, ...partial.panel },
    gameCard: { ...current.gameCard, ...partial.gameCard },
  })
  if (partial.gameLogPath !== undefined) {
    gameLogWatcher.stop()
    gameLogWatcher.start(next.gameLogPath, (event) => {
      win?.webContents.send('nav:log-event', event)
    })
  }
  if (partial.hotkeys) {
    const failed = registerHotkeys(next)
    return { ...next, hotkeyErrors: failed }
  }
  return next
})

ipcMain.handle('overlay:set-interactive', (_e, value: boolean) => {
  setInteractive(value)
  return interactive
})

ipcMain.handle('overlay:set-card-placing', (_e, value: boolean) => setPlacing(Boolean(value)))

ipcMain.on('overlay:fit-card', (event, fit: CardFit) => { if (event.sender === win?.webContents) fitCard(fit) })

/** Whether the place in the preview is for this ship only. Takes the card's place as it is now. */
ipcMain.on('overlay:card-only', (event, only: unknown) => {
  if (!win || event.sender !== win.webContents || !placing) return
  cardOnly = Boolean(only)
  const { gameCard } = loadSettings()
  if (gameCard.shape === 'dash') return
  const rect = win.getBounds()
  saveSpot(placeOf(rect, screen.getDisplayMatching(rect).bounds, frameOf(gameCard)))
})

ipcMain.on('overlay:forget-ship', (event, ship: unknown) => {
  if (event.sender !== win?.webContents || typeof ship !== 'string') return
  const settings = loadSettings()
  const { [ship]: _, ...ships } = settings.gameCard.ships ?? {}
  saveSettings({ ...settings, gameCard: { ...settings.gameCard, ships } })
})

ipcMain.on('overlay:drag-card', (_e, drag: CardDrag) => dragCardWindow(drag))

for (const [channel, act] of Object.entries({
  'passengers:bar': (v: unknown) => passengers?.setState(v),
  'passengers:drag': (v: unknown) => passengers?.drag(v),
  'passengers:reset': () => passengers?.reset(),
})) ipcMain.on(channel, (event, v: unknown) => { if (event.sender === win?.webContents) act(v) })

ipcMain.on('title:show', (event, title: unknown) => {
  if (!win || win.isDestroyed() || event.sender !== win.webContents || !win.isVisible()) return
  showTitle(title, APP_PAGE, win.getBounds())
})

ipcMain.handle('overlay:get-interactive', () => interactive)

ipcMain.handle('overlay:assert-top', () => {
  if (!win || win.isDestroyed()) return false
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  // Only re-pin z-order — never focus/moveTop here (hides transparent overlays on Win).
  applyTopState()
  return true
})

ipcMain.handle('overlay:set-bounds-preset', (_e, preset: BoundsPreset) => applyBoundsPreset(preset))

ipcMain.handle('overlay:set-hud-mode', (_e, value: boolean) => {
  setHudMode(Boolean(value))
  return windowState()
})

ipcMain.handle('overlay:set-always-on-top', (_e, value: boolean) => {
  setPinned(Boolean(value))
  return windowState()
})

ipcMain.handle('overlay:get-window-state', () => windowState())

ipcMain.handle('overlay:get-bounds', () => win?.getBounds() ?? null)

ipcMain.handle('overlay:minimize', () => {
  win?.minimize()
})

ipcMain.handle('overlay:maximize-toggle', () => toggleMaximize())

ipcMain.handle('overlay:fullscreen-toggle', () => toggleFullscreen())

ipcMain.handle('overlay:close', () => {
  win?.close()
})

ipcMain.handle('wiki:lookup', async (_e, placeName: string) => {
  const empty = {
    title: placeName,
    pageUrl: `https://starcitizen.tools/${encodeURIComponent(placeName.replace(/ /g, '_'))}`,
    description: 'No wiki entry found for this object yet.',
    services: [] as string[],
    shops: [] as string[],
    travel: {},
    rawFound: false,
  }
  try {
    const searchUrl = `https://starcitizen.tools/api.php?action=opensearch&search=${encodeURIComponent(placeName)}&limit=5&format=json`
    const searchRes = await net.fetch(searchUrl)
    if (!searchRes.ok) return empty
    const searchJson = (await searchRes.json()) as [string, string[], string[], string[]]
    const titles = searchJson[1] ?? []
    const title =
      titles.find((t) => t.toLowerCase().includes(String(placeName).toLowerCase().slice(0, 8))) ??
      titles[0]
    if (!title) return empty

    const parseUrl = `https://starcitizen.tools/api.php?action=parse&page=${encodeURIComponent(title)}&prop=wikitext&format=json`
    const parseRes = await net.fetch(parseUrl)
    if (!parseRes.ok) return empty
    const parseJson = (await parseRes.json()) as {
      parse?: { title: string; wikitext?: { '*': string } }
    }
    const wt = parseJson.parse?.wikitext?.['*'] ?? ''
    if (!wt) return empty

    const strip = (text: string) =>
      text
        .replace(/\{\{[^}]+\}\}/g, '')
        .replace(/\[\[([^|\]]+)\|[^\]]+\]\]/g, '$1')
        .replace(/\[\[([^\]]+)\]\]/g, '$1')
        .replace(/'''?/g, '')
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim()

    const loc = wt.match(/\{\{Location\s*([\s\S]*?)\}\}/i)
    const classification = loc?.[1]?.match(/\|classification\s*=\s*([^\n|]+)/i)?.[1]?.trim()
    const operator = loc?.[1]?.match(/\|operator\s*=\s*([^\n|]+)/i)?.[1]?.trim()
    const descBlock = wt.match(/==\s*In-game description\s*==([\s\S]*?)(?=\n==|$)/i)
    const lead = wt.match(/'''[^\n]+'''[^\n]*\n+([^\n={]+)/)
    const description = strip(descBlock?.[1] || lead?.[1] || '') || strip(wt.slice(0, 400))
    const jurisdiction = wt.match(/Jurisdiction\s*\|\s*\[\[([^\]]+)\]\]/i)?.[1]

    const services: string[] = []
    const svcSec = wt.match(/===\s*Services\s*===([\s\S]*?)(?=\n===|\n==|$)/i)
    if (svcSec) {
      for (const m of svcSec[1].matchAll(/^\*\s*\[\[([^|\]]+)(?:\|[^\]]+)?\]\]|^\*\s*(.+)$/gm)) {
        const s = strip(m[1] || m[2] || '')
        if (s) services.push(s)
      }
    }
    for (const m of wt.matchAll(
      /Hangar\s*\([^)]+\)|Landing pad\s*\([^)]+\)|Docking|Vehicle services|Clinic|Commodity trading|Refinery/gi,
    )) {
      services.push(m[0])
    }

    const shops: string[] = []
    const shopSec = wt.match(/===\s*Shops\s*===([\s\S]*?)(?=\n===|\n==|$)/i)
    if (shopSec) {
      for (const m of shopSec[1].matchAll(/^\*\s*\[\[([^|\]]+)(?:\|[^\]]+)?\]\]|^\*\s*(.+)$/gm)) {
        const s = strip(m[1] || m[2] || '')
        if (s) shops.push(s)
      }
    }

    return {
      title: parseJson.parse?.title ?? title,
      pageUrl: `https://starcitizen.tools/${encodeURIComponent((parseJson.parse?.title ?? title).replace(/ /g, '_'))}`,
      classification: classification ? strip(classification) : undefined,
      operator: operator ? strip(operator) : undefined,
      jurisdiction: jurisdiction ? strip(jurisdiction) : undefined,
      description,
      services: [...new Set(services)].slice(0, 16),
      shops: [...new Set(shops)].slice(0, 16),
      travel: {
        mapMarker: /Map marker\s*\|\s*✓/i.test(wt),
        quantumMarker: /Quantum marker\s*\|\s*✓/i.test(wt),
        hazards: wt.match(/Hazards\s*\|\s*([^\n|]+)/i)?.[1]?.trim(),
      },
      rawFound: true,
    }
  } catch (err) {
    console.error('wiki:lookup failed', err)
    return empty
  }
})

let stopTelemetry: (() => void) | undefined
function connectTelemetry(event: Electron.IpcMainEvent, key: unknown) {
  const sender = event.sender
  if (sender !== win?.webContents || event.senderFrame !== sender.mainFrame) return
  stopTelemetry?.()
  let stored = loadKey()
  let tried = false
  const notify = (data: Feed) => {
    // Save only a passphrase the game has accepted.
    if (data.frame && typeof key === 'string' && stored !== key && !tried) {
      tried = true
      if (saveKey(key)) stored = key
    }
    if (!sender.isDestroyed()) sender.send('telemetry:feed', { ...data, saved: stored !== null })
  }
  if (key === null) return notify({ active: false, status: 'Disconnected' })
  if (typeof key !== 'string' || !/^[ -~]{1,128}$/.test(key) || !key.trim()) {
    return notify({ active: false, status: 'Enter a printable passphrase' })
  }
  const stop = stream(key, notify, undefined, (bytes, frame) => jumpRecorder.frame(bytes, frame))
  const cleanup = () => {
    sender.removeListener('did-start-loading', cleanup)
    sender.removeListener('destroyed', cleanup)
    stop()
    stopTelemetry = undefined
  }
  stopTelemetry = cleanup
  sender.once('did-start-loading', cleanup)
  sender.once('destroyed', cleanup)
}
ipcMain.on('telemetry:connect', connectTelemetry)
ipcMain.on('telemetry:resume', (event) => connectTelemetry(event, loadKey()))
ipcMain.on('telemetry:forget', (event) => {
  if (event.sender !== win?.webContents) return
  forgetKey()
  connectTelemetry(event, null)
})
app.on('before-quit', () => stopTelemetry?.())
