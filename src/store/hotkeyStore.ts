import { create } from 'zustand'
import type { HotkeyState } from '../../electron/main'
import { say } from './dangerStore'
import { useNavStore } from './navStore'

/** Whether the hotkeys work, as the main process reports it. */
export const useHotkeys = create<HotkeyState>(() => ({ taken: [], game: 'idle' }))

const pretty = (accelerator: string) => accelerator.replace('CommandOrControl', 'Ctrl')

/** What the player has to do something about, one line each. */
export function hotkeyTrouble({ taken, game }: HotkeyState): string[] {
  const lines: string[] = []
  if (taken.length) lines.push(`${taken.map(pretty).join(', ')} may not work: another program uses ${taken.length > 1 ? 'them' : 'it'}, or two actions share the same keys. Choose other keys under Settings → Hotkeys.`)
  if (game === 'admin') lines.push('Star Citizen runs as administrator, so Windows hides your keys from this app while you play. Start Citizen-Navigator as administrator too, or start the RSI Launcher without it.')
  if (game === 'failed') lines.push('Hotkeys may not work while Star Citizen is in front: Windows did not let the app start its helper (PowerShell).')
  return lines
}

export function takeHotkeyState(next: HotkeyState) {
  const before = hotkeyTrouble(useHotkeys.getState())
  useHotkeys.setState(next)
  const fresh = hotkeyTrouble(next).filter((line) => !before.includes(line))
  if (!fresh.length) return
  const text = fresh.join(' ')
  useNavStore.getState().setHint(text)
  // Also on the flight card, which is all there is in game mode.
  say(text, false, 15_000)
}

/** Follows the state from now on, and asks for what happened before the page was ready. */
export function followHotkeys() {
  const stop = window.scNav.onHotkeyState?.(takeHotkeyState)
  void window.scNav.hotkeyState?.().then(takeHotkeyState)
  return () => stop?.()
}
