import { contextBridge, ipcRenderer } from 'electron'
import type { OverlaySettings, SettingsPatch } from './services/settings'
import type { Grip } from './services/cardPlacement'
import type { ParsedPosition } from './services/clipboardWatcher'
import type { LogEvent } from './services/gameLogWatcher'
import type { UpdateState } from './services/updater'
import type { HiResProgress } from './services/hiResTextures'

export type NavPosition = ParsedPosition & { source: 'clipboard' | 'log' }

export type OverlayCommand = 'toggle-chrome' | 'toggle-background' | 'toggle-follow'
  | 'mini-zoom-in' | 'mini-zoom-out' | 'mini-zoom-reset' | 'log-ore' | 'next-ore'
  | 'report-pvp' | 'report-griefing' | 'area-active' | 'area-quiet' | 'cave-crumb' | 'cave-back' | 'seatbelt-sign' | 'passenger-list'

export type CardDrag = { phase: 'start' | 'move' | 'end'; grip: Grip; dx: number; dy: number }

export type BoundsPreset = {
  anchor: 'tl' | 'tc' | 'tr' | 'cl' | 'c' | 'cr' | 'bl' | 'bc' | 'br'
  width: number
  height: number
  margin?: number
}

contextBridge.exposeInMainWorld('scNav', {
  telemetry: (key: string | null) => ipcRenderer.send('telemetry:connect', key),
  showTitle: (title: unknown) => ipcRenderer.send('title:show', title),
  telemetryResume: () => ipcRenderer.send('telemetry:resume'),
  telemetryForget: () => ipcRenderer.send('telemetry:forget'),
  onTelemetry: (cb: (data: unknown) => void) => {
    const receive = (_event: Electron.IpcRendererEvent, data: unknown) => cb(data)
    ipcRenderer.on('telemetry:feed', receive)
    return () => ipcRenderer.removeListener('telemetry:feed', receive)
  },
  checkUpdate: (): Promise<UpdateState> => ipcRenderer.invoke('update:check'),
  installUpdate: (): Promise<UpdateState> => ipcRenderer.invoke('update:install'),
  openReleases: (): Promise<void> => ipcRenderer.invoke('update:page'),
  onUpdate: (cb: (state: UpdateState) => void) => {
    const handler = (_: Electron.IpcRendererEvent, state: UpdateState) => cb(state)
    ipcRenderer.on('update:state', handler)
    return () => { ipcRenderer.removeListener('update:state', handler) }
  },
  live: (order: unknown) => ipcRenderer.invoke('live:order', order),
  onLive: (cb: (event: unknown) => void) => {
    const handler = (_: Electron.IpcRendererEvent, event: unknown) => cb(event)
    ipcRenderer.on('live:event', handler)
    return () => { ipcRenderer.removeListener('live:event', handler) }
  },
  canReview: (): Promise<boolean> => ipcRenderer.invoke('review:can'),
  review: (step: unknown, of: 'places' | 'maps' | 'approaches' = 'places'): Promise<{ status: number; body: unknown }> => ipcRenderer.invoke('review:step', step, of),
  getSettings: (): Promise<OverlaySettings> => ipcRenderer.invoke('settings:get'),
  setSettings: (partial: SettingsPatch): Promise<OverlaySettings> =>
    ipcRenderer.invoke('settings:set', partial),
  setInteractive: (value: boolean): Promise<boolean> =>
    ipcRenderer.invoke('overlay:set-interactive', value),
  setCardPlacing: (value: boolean): Promise<void> => ipcRenderer.invoke('overlay:set-card-placing', value),
  fitCard: (fit: unknown) => ipcRenderer.send('overlay:fit-card', fit),
  setCardOnly: (only: boolean) => ipcRenderer.send('overlay:card-only', only),
  passengerBar: (state: unknown) => ipcRenderer.send('passengers:bar', state),
  dragPassengerBar: (drag: unknown) => ipcRenderer.send('passengers:drag', drag),
  resetPassengerBar: () => ipcRenderer.send('passengers:reset'),
  forgetShip: (ship: string) => ipcRenderer.send('overlay:forget-ship', ship),
  dragCard: (drag: CardDrag) => ipcRenderer.send('overlay:drag-card', drag),
  getInteractive: (): Promise<boolean> => ipcRenderer.invoke('overlay:get-interactive'),
  assertTop: (): Promise<boolean> => ipcRenderer.invoke('overlay:assert-top'),
  wikiLookup: (placeName: string): Promise<unknown> =>
    ipcRenderer.invoke('wiki:lookup', placeName),
  setBoundsPreset: (preset: BoundsPreset): Promise<Electron.Rectangle | null> =>
    ipcRenderer.invoke('overlay:set-bounds-preset', preset),
  getBounds: (): Promise<Electron.Rectangle | null> => ipcRenderer.invoke('overlay:get-bounds'),
  setHudMode: (value: boolean) => ipcRenderer.invoke('overlay:set-hud-mode', value),
  setAlwaysOnTop: (value: boolean) => ipcRenderer.invoke('overlay:set-always-on-top', value),
  getWindowState: () => ipcRenderer.invoke('overlay:get-window-state'),
  onWindowState: (
    cb: (state: {
      pinned: boolean
      hudMode: boolean
      onTop: boolean
      maximized?: boolean
      fullscreen?: boolean
    }) => void,
  ) => {
    const handler = (
      _: Electron.IpcRendererEvent,
      state: {
        pinned: boolean
        hudMode: boolean
        onTop: boolean
        maximized?: boolean
        fullscreen?: boolean
      },
    ) => cb(state)
    ipcRenderer.on('overlay:window-state', handler)
    return () => ipcRenderer.removeListener('overlay:window-state', handler)
  },
  onCommand: (cb: (command: OverlayCommand) => void) => {
    const handler = (_: Electron.IpcRendererEvent, command: OverlayCommand) => cb(command)
    ipcRenderer.on('overlay:command', handler)
    return () => ipcRenderer.removeListener('overlay:command', handler)
  },
  minimize: (): Promise<void> => ipcRenderer.invoke('overlay:minimize'),
  maximizeToggle: (): Promise<{
    pinned: boolean
    hudMode: boolean
    onTop: boolean
    maximized: boolean
    fullscreen: boolean
  }> => ipcRenderer.invoke('overlay:maximize-toggle'),
  fullscreenToggle: (): Promise<{
    pinned: boolean
    hudMode: boolean
    onTop: boolean
    maximized: boolean
    fullscreen: boolean
  }> => ipcRenderer.invoke('overlay:fullscreen-toggle'),
  close: (): Promise<void> => ipcRenderer.invoke('overlay:close'),
  onInteractive: (cb: (value: boolean) => void) => {
    const handler = (_: Electron.IpcRendererEvent, value: boolean) => cb(value)
    ipcRenderer.on('overlay:interactive', handler)
    return () => ipcRenderer.removeListener('overlay:interactive', handler)
  },
  onPosition: (cb: (pos: NavPosition) => void) => {
    const handler = (_: Electron.IpcRendererEvent, pos: NavPosition) => cb(pos)
    ipcRenderer.on('nav:position', handler)
    return () => ipcRenderer.removeListener('nav:position', handler)
  },
  onLogEvent: (cb: (event: LogEvent) => void) => {
    const handler = (_: Electron.IpcRendererEvent, event: LogEvent) => cb(event)
    ipcRenderer.on('nav:log-event', handler)
    return () => ipcRenderer.removeListener('nav:log-event', handler)
  },
  hotkeyState: (): Promise<import('./main').HotkeyState> => ipcRenderer.invoke('hotkeys:state'),
  onHotkeyState: (cb: (state: import('./main').HotkeyState) => void) => {
    const handler = (_: Electron.IpcRendererEvent, state: import('./main').HotkeyState) => cb(state)
    ipcRenderer.on('hotkeys:state', handler)
    return () => ipcRenderer.removeListener('hotkeys:state', handler)
  },
  missions: (): Promise<import('./services/missionLog').LogMission[]> => ipcRenderer.invoke('nav:missions'),
  onHint: (cb: (hint: { message: string; warn?: boolean }) => void) => {
    const handler = (_: Electron.IpcRendererEvent, hint: { message: string; warn?: boolean }) => cb(hint)
    ipcRenderer.on('nav:hint', handler)
    return () => ipcRenderer.removeListener('nav:hint', handler)
  },
  /** Types /showlocation into the game's chat once. Only for a button the player pressed. */
  promptShowLocation: (): Promise<{ ok: boolean; detail: string }> =>
    ipcRenderer.invoke('nav:prompt-showlocation'),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('shell:open-external', url),
  textureStatus: (): Promise<HiResProgress> => ipcRenderer.invoke('textures:status'),
  ensureTexturePack: (tier: '2k' | '8k' | 'both'): Promise<HiResProgress> =>
    ipcRenderer.invoke('textures:ensure', tier),
  hiResStatus: (): Promise<HiResProgress> => ipcRenderer.invoke('textures:status'),
  ensureHiResTextures: (): Promise<HiResProgress> => ipcRenderer.invoke('textures:ensure', '8k'),
  onHiResProgress: (cb: (progress: HiResProgress) => void) => {
    const handler = (_: Electron.IpcRendererEvent, progress: HiResProgress) => cb(progress)
    ipcRenderer.on('textures:hi-progress', handler)
    return () => ipcRenderer.removeListener('textures:hi-progress', handler)
  },
})
