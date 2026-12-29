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
  review: (step: import('../server/places').Review | import('../server/maps').MapReview, of?: 'places' | 'maps') => Promise<{ status: number; body: unknown }>
  getSettings: () => Promise<OverlaySettings>
  setSettings: (
    partial: SettingsPatch,
  ) => Promise<OverlaySettings & { hotkeyErrors?: string[] }>
  setBoundsPreset: (preset: BoundsPreset) => Promise<WindowRect | null>
  getBounds: () => Promise<WindowRect | null>
  onCommand: (cb: (command: OverlayCommand) => void) => () => void
  setInteractive: (value: boolean) => Promise<boolean>
  setCardPlacing: (value: boolean) => Promise<void>
  dragCard: (drag: CardDrag) => void
  autoChat: (on: boolean) => void
  sendShowLocation: () => Promise<import('../electron/services/gameChat').SendResult>
  onChatState: (cb: (state: import('../electron/services/gameChat').ChatState) => void) => () => void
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
  onHint: (cb: (hint: { message: string }) => void) => () => void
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
