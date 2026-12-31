import { pickLine, type Cue } from './attendant'

/** Every attendant's recordings, by folder. */
const crew = new Map<string, Map<string, string>>()
try {
  for (const [file, url] of Object.entries(import.meta.glob<string>('/src/sounds/crew/*/*.mp3', { query: '?url', import: 'default', eager: true }))) {
    const who = file.split('/').at(-2)!
    crew.set(who, (crew.get(who) ?? new Map()).set(file, url))
  }
} catch { /* Outside Vite, as in the tests. */ }

const VOLUME = 0.7
/** Leaves room for the chime before a line, and for a breath between two. */
const PAUSE_MS = 1300

let waiting: { cue: Cue; until: number }[] = []
let playing: HTMLAudioElement | undefined
/** What is being said about a sight, and since when. */
let telling: { sight: number; at: number } | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let used: string[] = []
let flight = '', who = ''

function next() {
  timer = undefined
  if (playing) return
  const now = Date.now()
  waiting = waiting.filter((w) => w.until >= now)
  const files = crew.get(who)
  for (let w = waiting.shift(); w; w = waiting.shift()) {
    const file = files && pickLine([...files.keys()], w.cue, used)
    if (!file) continue
    used = [...used.filter((f) => f !== file), file]
    try {
      const sound = new Audio(files.get(file))
      const done = () => {
        if (playing !== sound) return
        playing = undefined
        soon()
      }
      sound.volume = VOLUME
      sound.onended = sound.onerror = done
      playing = sound
      telling = w.cue.sight == null ? undefined : { sight: w.cue.sight, at: now }
      void sound.play().catch(done)
    } catch { playing = undefined /* No sound device. */ }
    return
  }
}
const soon = (ms = PAUSE_MS) => { timer ??= setTimeout(next, ms) }

/** Has the flight's attendant say these lines, one after the other. `leadMs` waits for a chime to end first. */
export function speak(cues: Cue[], id: string, leadMs?: number) {
  if (!cues.length || !crew.size) return
  if (id !== flight) {
    flight = id
    who = [...crew.keys()][Math.floor(Math.random() * crew.size)]
  }
  const files = [...crew.get(who)!.keys()]
  // What was being said on the way no longer matters, and people wait for the doors.
  if (cues.some((c) => c.moment === 'disembark')) hush()
  for (const cue of cues) {
    if (!pickLine(files, cue, used)) continue
    if (cue.urgent) hush()
    waiting.push({ cue, until: Date.now() + cue.forS * 1000 })
  }
  if (waiting.length) soon(leadMs)
}

/** Whether a line is still to come, and not being said yet. */
export const isWaiting = (moment: Cue['moment']) => waiting.some((w) => w.cue.moment === moment && w.until >= Date.now())

/** A file that has not said how long it is after this time is not waited for. */
const LENGTH_MS = 10_000
/** The line about a sight that is being said or still to come, with the seconds left, or null while those are unknown. */
export function sightLine(): { sight: number; leftS: number | null } | null {
  const now = Date.now()
  if (playing && telling) {
    const { duration } = playing, passed = now - telling.at
    // By the clock, so a sound device that hangs can't hold up the tour.
    if (Number.isFinite(duration)) return { sight: telling.sight, leftS: Math.max(0, duration - passed / 1000) }
    if (passed < LENGTH_MS) return { sight: telling.sight, leftS: null }
  }
  const next = waiting.find((w) => w.cue.sight != null && w.until >= now)
  return next ? { sight: next.cue.sight!, leftS: null } : null
}

/** Stops talking at once. */
export function hush() {
  waiting = []
  clearTimeout(timer)
  timer = undefined
  playing?.pause()
  playing = undefined
}
