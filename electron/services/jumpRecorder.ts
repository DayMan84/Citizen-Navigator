import fs from 'node:fs'
import path from 'node:path'
import { Message, type Frame } from './telemetry'

/** Long enough for the approach to a jump point and the trip through it. */
const KEEP_MS = 6 * 60_000
/** How long to go on after coming out, and after the game only says a jump drive is running. */
const AFTER_EXIT_MS = 45_000
const AFTER_SIGN_MS = 4 * 60_000
const SAMPLE_MS = 250
const KEEP_FILES = 10
/** Opening the log reads some of its past, which is not happening now. */
const STALE_MS = 30_000

const LOG_LINES = /jump|tunnel|quantum|jurisdiction|solar ?system/i
const TRANSIT = /jump drive in state Transiting|<Jump Drive State Changed> Now (?!Idle)/i
/** Place names and the like. Any other text could name a player, so only its length is kept. */
const KNOWN_TEXT = /^(3\.2\.1$|3\.2\.13\.|6\.2\.6\.)/
const SPACE_TEXT = /jump|tunnel|wormhole|stanton|pyro|nyx/i

type Fields = Record<string, number | string>
type Entry = { t: number; fields?: Fields; log?: string }

/**
 * Everything the game sends about the ship, its events and where the player is, including fields the overlay has
 * no name for. Identity, balances, contracts and vitals are left out.
 */
export function outline(bytes: Buffer): Fields {
  const out: Fields = {}
  const text = (at: string, s: string) => (KNOWN_TEXT.test(at) || SPACE_TEXT.test(s) ? s : `text(${s.length})`)
  const walk = (m: Message, base: string) => {
    for (const [id, values] of m.fields) {
      values.forEach((value, i) => {
        const at = base + id
        if (at === '6.1') return
        const key = values.length > 1 ? `${at}#${i}` : at
        if (typeof value === 'number') out[key] = Number.isInteger(value) ? value : Number(value.toPrecision(6))
        else if (!value.length) out[key] = '{}'
        else if (value.every((b) => b >= 32 && b !== 127)) out[key] = text(at, value.toString())
        else {
          try { walk(new Message(value), key + '.') } catch { out[key] = `bytes(${value.length})` }
        }
      })
    }
  }
  const all = new Message(bytes)
  const kept = new Message()
  for (const [id, values] of all.fields) if ([1, 3, 5, 6].includes(id)) kept.fields.set(id, values)
  walk(kept, '')
  return out
}

/** Keeps the last few minutes in memory, and saves them only when the player travels between star systems. */
export class JumpRecorder {
  private entries: Entry[] = []
  private sampled = 0
  private state = ''
  private system = ''
  private reason = ''
  private endsAt = 0

  constructor(private dir: string, private clock = Date.now) {}

  frame(bytes: Buffer, f: Frame) {
    const now = this.clock()
    const root = f.locations[0]?.id || f.locations[0]?.name || ''
    if (/system/i.test(root)) {
      if (this.system && root !== this.system) this.mark(`${this.system} to ${root}`, now + AFTER_EXIT_MS)
      this.system = root
    }
    const state = JSON.stringify([f.actor, f.locations, f.qt?.state, f.vehicle])
    if (f.reset || f.died || state !== this.state || now - this.sampled >= SAMPLE_MS) {
      this.state = state
      this.sampled = now
      this.add({ t: now, fields: outline(bytes) })
    }
    if (this.endsAt && now >= this.endsAt) this.save()
  }

  line(line: string) {
    if (!LOG_LINES.test(line)) return
    const now = this.clock()
    const at = Date.parse(/^<([^>]+)>/.exec(line)?.[1] ?? '')
    if (!Number.isFinite(at) || Math.abs(now - at) > STALE_MS) return
    this.add({ t: now, log: line.slice(0, 400) })
    if (TRANSIT.test(line) && !this.endsAt) this.mark('Jump drive running', now + AFTER_SIGN_MS)
  }

  private mark(reason: string, endsAt: number) {
    this.reason = this.reason ? `${this.reason}, ${reason}` : reason
    this.endsAt = endsAt
  }

  private add(entry: Entry) {
    this.entries.push(entry)
    // Once a trip is being kept, nothing more is let go.
    if (this.endsAt) return
    let old = 0
    while (this.entries[old].t < entry.t - KEEP_MS) old++
    if (old) this.entries.splice(0, old)
  }

  /** Writes the trip, if there is one. Each line holds only what changed since the one before. */
  save() {
    if (!this.endsAt) return
    const { entries, reason } = this
    this.entries = []
    this.endsAt = 0
    this.reason = ''
    const start = entries[0].t
    let last: Fields = {}
    const lines = entries.map(({ t, fields, log }) => {
      const at = Math.round((t - start) / 10) / 100
      if (!fields) return JSON.stringify({ at, log })
      const changed = Object.fromEntries(Object.entries(fields).filter(([k, v]) => last[k] !== v))
      const gone = Object.keys(last).filter((k) => !(k in fields))
      last = fields
      return JSON.stringify({ at, ...changed, ...(gone.length ? { gone } : {}) })
    })
    try {
      fs.mkdirSync(this.dir, { recursive: true })
      const name = `jump-${new Date(start).toISOString().replace(/[:.]/g, '-')}.jsonl`
      fs.writeFileSync(path.join(this.dir, name), [JSON.stringify({ reason, start }), ...lines].join('\n') + '\n')
      const saved = fs.readdirSync(this.dir).filter((n) => /^jump-.*\.jsonl$/.test(n)).sort()
      for (const n of saved.slice(0, -KEEP_FILES)) fs.unlinkSync(path.join(this.dir, n))
    } catch (err) {
      console.error('Could not save the jump recording', err)
    }
  }
}
