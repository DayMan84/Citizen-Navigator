import { create } from 'zustand'
import type { ChatState } from '../../electron/services/gameChat'

/** Automatic /showlocation in game mode. `resumedAt` is when the player last finished chatting. */
export const useChat = create<ChatState & { resumedAt: number }>()(() => ({
  running: false, active: false, paused: false, failed: false, resumedAt: 0,
}))

export function applyChatState(next: ChatState, now = Date.now()) {
  const was = useChat.getState()
  useChat.setState({ ...next, resumedAt: was.paused && !next.paused ? now : was.resumedAt })
}

/** Time for the chat box to close, or for a second message, before anything is typed. */
const SETTLE_MS = 3000

export function dueForFix(now: number, lastAt: number, everyMs: number) {
  const c = useChat.getState()
  return c.running && c.active && !c.paused && now - c.resumedAt >= SETTLE_MS && now - lastAt >= everyMs
}
