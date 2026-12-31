import { BrowserWindow, screen } from 'electron'
import { HOVER_IDLE, barRect, hover, sizingWidth, type Rect } from './cardPlacement'

/**
 * Two small windows of the page in game mode: a bar with the seatbelt sign and the button for the flight list, and
 * the list itself. Where the flight card has these built in, the bar is only a clear pane over them that takes clicks. The page opens them with window.open and draws into them, so they share its data.
 */
const BAR_NAME = 'pax-bar', LIST_NAME = 'pax-list'
const LIST = { width: 460, height: 640 }
const POLL_MS = 100

export type BarState = { /** The sign is on it. */ tall: boolean; /** The pointer may be used on it. */ clickable: boolean; /** The part of the flight card it lies over, in the card's window. Without one it is a block of its own. */ spot?: Rect | null }
export type BarDrag = { phase: 'start' | 'move' | 'end'; dx: number; dy: number }
export type PassengerPlaces = { bar: { x: number; y: number } | null; list: Rect | null }

type Host = {
  win: BrowserWindow
  read: () => PassengerPlaces
  save: (places: PassengerPlaces) => void
  /** Takes the focus from the game after a hotkey pressed there. */
  front?: (window: BrowserWindow) => void
}

export function passengerWindows({ win, read, save, front }: Host) {
  let bar: BrowserWindow | null = null, list: BrowserWindow | null = null
  let state: BarState = { tall: false, clickable: false }
  let dragFrom: Rect | null = null
  let gate = HOVER_IDLE
  let timer: ReturnType<typeof setInterval> | undefined

  const barAt = (): Rect => {
    const rect = win.getBounds(), { spot } = state
    if (spot) return { x: rect.x + spot.x, y: rect.y + spot.y, width: spot.width, height: spot.height }
    const { bar: place } = read()
    const area = (place ? screen.getDisplayNearestPoint(place) : screen.getDisplayMatching(rect)).bounds
    return barRect(area, state.tall, place)
  }
  const listAt = (): Rect => {
    const { list: kept } = read()
    const area = (kept ? screen.getDisplayMatching(kept) : screen.getDisplayMatching(win.getBounds())).bounds
    const scale = sizingWidth(area) / 1920
    const width = Math.min(kept?.width ?? Math.round(LIST.width * scale), area.width), height = Math.min(kept?.height ?? Math.round(LIST.height * scale), area.height)
    const x = kept?.x ?? area.x + (area.width - width) / 2, y = kept?.y ?? area.y + (area.height - height) / 2
    return { width, height, x: Math.round(Math.min(Math.max(x, area.x), area.x + area.width - width)), y: Math.round(Math.min(Math.max(y, area.y), area.y + area.height - height)) }
  }

  const poll = () => {
    if (!bar || bar.isDestroyed()) return
    const open = gate.open
    gate = state.clickable ? hover(gate, screen.getCursorScreenPoint(), bar.getBounds(), Date.now()) : HOVER_IDLE
    if (dragFrom) gate = { ...gate, open: true }
    if (gate.open !== open) bar.setIgnoreMouseEvents(!gate.open)
  }
  const place = () => {
    if (!bar || bar.isDestroyed() || dragFrom) return
    const next = barAt(), now = bar.getBounds()
    if (next.x !== now.x || next.y !== now.y || next.width !== now.width || next.height !== now.height) bar.setBounds(next)
  }

  win.webContents.setWindowOpenHandler(({ frameName }) => {
    const isBar = frameName.startsWith(BAR_NAME)
    if (!isBar && !frameName.startsWith(LIST_NAME)) return { action: 'allow' }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        ...(isBar ? barAt() : listAt()),
        show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, skipTaskbar: true,
        minimizable: false, maximizable: false, fullscreenable: false,
        // The bar never takes the keyboard away from the game. The list does, which also gives the player the pointer.
        ...(isBar ? { focusable: false, resizable: false, movable: false } : { focusable: true, resizable: true, minWidth: 320, minHeight: 260 }),
      },
    }
  })
  win.webContents.on('did-create-window', (child, { frameName }) => {
    child.setAlwaysOnTop(true, 'screen-saver')
    if (frameName.startsWith(BAR_NAME)) {
      bar = child
      gate = HOVER_IDLE
      child.setIgnoreMouseEvents(true)
      child.setBounds(barAt())
      if (win.isVisible()) child.showInactive()
      clearInterval(timer)
      timer = setInterval(poll, POLL_MS)
      child.on('closed', () => { if (bar === child) { bar = null; dragFrom = null; clearInterval(timer) } })
    } else if (frameName.startsWith(LIST_NAME)) {
      list = child
      const keep = () => { if (!child.isDestroyed()) save({ ...read(), list: child.getBounds() }) }
      child.on('moved', keep)
      child.on('resized', keep)
      child.on('closed', () => { if (list === child) list = null })
      child.show()
      child.focus()
      front?.(child)
    }
  })
  win.on('move', place)
  win.on('resize', place)
  win.on('hide', () => { bar?.hide(); list?.hide() })
  win.on('show', () => { bar?.showInactive(); list?.showInactive() })

  return {
    setState(next: unknown) {
      const { tall, clickable, spot } = (next ?? {}) as Partial<BarState>
      const round = spot && [spot.x, spot.y, spot.width, spot.height].every(Number.isFinite) && spot.width >= 1 && spot.height >= 1
        ? { x: Math.round(spot.x), y: Math.round(spot.y), width: Math.round(spot.width), height: Math.round(spot.height) } : null
      state = { tall: Boolean(tall), clickable: Boolean(clickable), spot: round }
      place()
    },
    drag(input: unknown) {
      const { phase, dx, dy } = (input ?? {}) as Partial<BarDrag>
      if (!bar || bar.isDestroyed()) return
      if (phase === 'start') { dragFrom = bar.getBounds(); return }
      if (!dragFrom || !Number.isFinite(dx) || !Number.isFinite(dy)) return
      const x = Math.round(dragFrom.x + dx!), y = Math.round(dragFrom.y + dy!)
      const next = barRect(screen.getDisplayNearestPoint({ x: x + Math.round(dragFrom.width / 2), y }).bounds, state.tall, { x, y })
      bar.setBounds(next)
      if (phase !== 'end') return
      dragFrom = null
      if (dx || dy) save({ ...read(), bar: { x: next.x, y: next.y } })
    },
    /** Puts the block and the list back where they were at first. */
    reset() { save({ bar: null, list: null }); place() },
  }
}
