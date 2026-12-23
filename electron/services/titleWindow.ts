import { BrowserWindow, screen } from 'electron'
import { sizingWidth } from './cardPlacement'

/** Matches the animation in src/styles/title.css, which ends at 5.5 seconds. */
const LIFE_MS = 6000
const PARTS = ['kicker', 'title', 'where', 'detail'] as const

let current: BrowserWindow | null = null

/** Shows a title over the screen `near` is on. It takes no clicks or keys, and closes itself so it costs nothing between places. */
export function showTitle(input: unknown, pageUrl: string, near: Electron.Rectangle) {
  const given = (input ?? {}) as Record<string, unknown>
  const text = Object.fromEntries(PARTS.map((k) => [k, typeof given[k] === 'string' ? (given[k] as string).slice(0, 90) : '']))
  if (!text.title) return
  const exit = given.exit === 'invert' ? 'invert' : 'fade'
  closeTitle()
  const area = screen.getDisplayMatching(near).bounds
  const width = Math.round(sizingWidth(area) * 0.6)
  const height = Math.round(width * 0.28)
  const window = new BrowserWindow({
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width, height,
    show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, movable: false, focusable: false, skipTaskbar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  current = window
  window.setIgnoreMouseEvents(true)
  window.setAlwaysOnTop(true, 'screen-saver')
  const timer = setTimeout(() => window.destroy(), LIFE_MS + 2000)
  window.once('ready-to-show', () => {
    window.showInactive()
    setTimeout(() => { if (!window.isDestroyed()) window.destroy() }, LIFE_MS)
  })
  window.on('closed', () => {
    clearTimeout(timer)
    if (current === window) current = null
  })
  void window.loadURL(`${pageUrl}#title=${encodeURIComponent(JSON.stringify({ ...text, exit }))}`).catch(() => {})
}

export function closeTitle() {
  if (current && !current.isDestroyed()) current.destroy()
  current = null
}
