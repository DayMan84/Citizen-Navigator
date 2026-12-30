import { create } from 'zustand'
import { isShard } from '../../server/rules'

/**
 * The shard the player is on. Reports and missions only go to players on the same one, and nobody is told which it is.
 *
 * It comes from the player, who types it or confirms the one named in the game's log file, for each shard anew. The
 * telemetry names the shard too, but its terms keep that on the player's own device, so it must never be used here.
 */

const KEY = 'sc-nav-shard-v1'
/** The game moves players between shards, so an old answer says little. */
const KEEP_MS = 12 * 3600_000
/** As the game writes it, such as pub_use1b_12345678_010. */
const NAME = /^[a-z]{2,8}_[a-z0-9]{2,12}_\d{4,12}_\d{1,4}$/

type Saved = { name: string; code: string; at: number }
type State = {
  /** What the log says, on this computer only. */
  seen: string | null
  /** What the player confirmed. */
  name: string | null
  /** The scrambled name, which is all the service gets. */
  code: string | null
  /** False while the shared service is one that does not know about shards yet. */
  separate: boolean
}
function load(): Pick<State, 'name' | 'code'> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '') as Saved
    if (NAME.test(v.name) && isShard(v.code) && Date.now() - v.at < KEEP_MS) return { name: v.name, code: v.code }
  } catch { /* None yet. */ }
  return { name: null, code: null }
}
export const useShard = create<State>(() => ({ seen: null, separate: false, ...load() }))

/** Shard names follow a pattern, so someone holding the code could still find the name by trying them all. */
async function scramble(name: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`citizen-navigator shard ${name}`))
  return [...new Uint8Array(hash)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The player says this is their shard. False when it can't be the name of one. */
export async function confirmShard(text: string, now = Date.now()) {
  const name = text.trim().toLowerCase()
  if (!NAME.test(name)) return false
  const code = await scramble(name)
  useShard.setState({ name, code })
  try { localStorage.setItem(KEY, JSON.stringify({ name, code, at: now } satisfies Saved)) } catch { /* Asked again next time. */ }
  return true
}
export function leaveShard() {
  useShard.setState({ name: null, code: null })
  try { localStorage.removeItem(KEY) } catch { /* It runs out by itself. */ }
}

/** The log named the shard the player joined, or null for a new start of the game. True when the player has to confirm it. */
export function onShard(shard: string | null) {
  const seen = shard && NAME.test(shard.toLowerCase()) ? shard.toLowerCase() : null
  const { name, seen: before } = useShard.getState()
  useShard.setState({ seen })
  if (!seen || seen === name) return false
  if (name) leaveShard()
  return seen !== before
}
