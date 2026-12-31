/// <reference types="vite/client" />

import type { OverlaySettings, SettingsPatch } from '../electron/services/settings'
import type { BoundsPreset, CardDrag, NavPosition, OverlayCommand } from '../electron/preload'
import type { LogEvent } from '../electron/services/gameLogWatcher'
import type { HiResProgress } from '../electron/services/hiResTextures'

declare global {
  interface ImportMetaEnv {
    /** Address of the shared report service. */
    readonly VITE_REPORT_URL?: string
  }
}

type WindowRect = { x: number; y: number; width: number; height: number }
export type WindowState = {
  pinned: boolean
  hudMode: boolean
  placing?: boolean
  cardAt?: number
  onTop: boolean
  maximized?: boolean
  fullscreen?: boolean
}

export type ScNavApi = {
  telemetry: (key: string | null) => void
  /** Connects with the passphrase saved on this computer, if there is one. */
  telemetryResume: () => void
  /** Large title over the game for a few seconds. */
  showTitle?: (title: import('./nav/arrival').TitlePresentation) => void
  telemetryForget: () => void
  onTelemetry: (cb: (data: import('../electron/services/telemetry').Feed) => void) => () => void
  checkUpdate: () => Promise<import('../electron/services/updater').UpdateState>
  installUpdate: () => Promise<import('../electron/services/updater').UpdateState>
  openReleases: () => Promise<void>
  onUpdate: (cb: (state: import('../electron/services/updater').UpdateState) => void) => () => void
  /** The live session with other players, hosted here or joined. */
  live?: (order: import('../electron/services/live').Order) => Promise<import('../electron/services/live').Answer>
  onLive?: (cb: (event: import('../electron/services/live').LiveEvent) => void) => () => void
  /** Whether this PC holds the key for approving players' places. */
  canReview: () => Promise<boolean>
  review: (step: import('../server/places').Review | import('../server/maps').MapReview | import('../server/approaches').ApproachReview, of?: 'places' | 'maps' | 'approaches') => Promise<{ status: number; body: unknown }>
  getSettings: () => Promise<OverlaySettings>
  setSettings: (
    partial: SettingsPatch,
  ) => Promise<OverlaySettings & { hotkeyErrors?: string[] }>
  setBoundsPreset: (preset: BoundsPreset) => Promise<WindowRect | null>
  getBounds: () => Promise<WindowRect | null>
  /** Hotkeys that can't be used, and whether they work while the game is in front. */
  hotkeyState?: () => Promise<import('../electron/main').HotkeyState>
  onHotkeyState?: (cb: (state: import('../electron/main').HotkeyState) => void) => () => void
  onCommand: (cb: (command: OverlayCommand) => void) => () => void
  setInteractive: (value: boolean) => Promise<boolean>
  setCardPlacing: (value: boolean) => Promise<void>
  /** Shape and place of the flight card for the ship being flown. In game mode the card moves there at once. */
  fitCard?: (fit: import('../electron/main').CardFit) => void
  /** While placing: whether the place is for this ship only. */
  setCardOnly?: (only: boolean) => void
  /** Drops the card's own place in this ship. */
  forgetShip?: (ship: string) => void
  dragCard: (drag: CardDrag) => void
  /** The bar with the seatbelt sign and the flights button, over the game. */
  passengerBar?: (state: import('../electron/services/passengerWindows').BarState) => void
  dragPassengerBar?: (drag: import('../electron/services/passengerWindows').BarDrag) => void
  resetPassengerBar?: () => void
  getInteractive: () => Promise<boolean>
  assertTop: () => Promise<boolean>
  setHudMode: (value: boolean) => Promise<WindowState>
  setAlwaysOnTop: (value: boolean) => Promise<WindowState>
  getWindowState: () => Promise<WindowState>
  onWindowState: (cb: (state: WindowState) => void) => () => void
  wikiLookup: (placeName: string) => Promise<import('./wiki/starcitizenWiki').WikiInfo>
  minimize: () => Promise<void>
  maximizeToggle: () => Promise<WindowState>
  fullscreenToggle: () => Promise<WindowState>
  close: () => Promise<void>
  onInteractive: (cb: (value: boolean) => void) => () => void
  onPosition: (cb: (pos: NavPosition) => void) => () => void
  onLogEvent: (cb: (event: LogEvent) => void) => () => void
  /** Missions in the game's log since the player joined. */
  missions?: () => Promise<import('../electron/services/missionLog').LogMission[]>
  onHint: (cb: (hint: { message: string; warn?: boolean }) => void) => () => void
  promptShowLocation: () => Promise<{ ok: boolean; detail: string }>
  openExternal: (url: string) => Promise<void>
  textureStatus: () => Promise<HiResProgress>
  ensureTexturePack: (tier: '2k' | '8k' | 'both') => Promise<HiResProgress>
  hiResStatus: () => Promise<HiResProgress>
  ensureHiResTextures: () => Promise<HiResProgress>
  onHiResProgress: (cb: (progress: HiResProgress) => void) => () => void
}

declare global {
  interface Window {
    scNav: ScNavApi
  }
}

export {}
