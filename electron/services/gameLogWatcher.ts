import fs from 'node:fs'
import path from 'node:path'
import { DeathLog, type DeathEvent } from './deathLog'
import { MissionLog, type LogMission } from './missionLog'

export type LogEvent =
  | DeathEvent
  | { type: 'location-hint'; place: string; at: number; line: string }
  | { type: 'system'; system: string; at: number; line: string }
  /** Final QT target name from Game.log (may be a MISSION_ beacon). */
  | { type: 'route-destination'; place: string; hops: string[]; /** The player chose it just now. Otherwise the game only worked the way out again. */ picked: boolean; /** What the log calls the place, which is often only a number. */ name?: string; start?: string; fuel?: number; ship?: string; at: number; line: string }
  /** A quantum jump reached the destination last selected. */
  | { type: 'arrived'; at: number; line: string }
  | { type: 'route-cleared'; at: number; line: string }
  /** Game version such as 5.0, and the whole of it such as 5.0.205.51942, from the first lines of the log. */
  | { type: 'patch'; patch: string; build: string; at: number }
  /** The shard the player joined, or null when the game was started again. */
  | { type: 'shard'; shard: string | null; at: number }
  /** Every mission since the player joined, each time one of them changes. */
  | { type: 'missions'; list: LogMission[]; at: number }
  | { type: 'status'; message: string; at: number }

// Coarse location signals from game.log (never precise XYZ).
const LOCATION_PATTERNS: RegExp[] = [
  /Loading screen complete for zone \[([^\]]+)\]/i,
  /\[CZoneSystem\].*?Zone \[([^\]]+)\]/i,
  /Requesting landing.*?at\s+([A-Za-z0-9 _\-'.]+)/i,
  /Docking complete.*?([A-Za-z0-9 _\-'.]+)/i,
  /Entering.*?station\s+([A-Za-z0-9 _\-'.]+)/i,
]

const PATCH_RE = /\bFileVersion: ((\d{1,2}\.\d{1,2})\.\d[\d.]{0,24})/

/** Written each time the player joins the game's universe. */
const SHARD_RE = /<Join PU>.*?\bshard\[(\w{1,80})\]/

const SYSTEM_RE = /Changing system to\s+([A-Za-z0-9]+)/i

const ARRIVED_RE = /<Quantum Drive Arrived - Arrived at Final Destination>/
/** Opening an inventory names the place it belongs to. */
const INVENTORY_RE = /<RequestLocationInventory>.*?Location\[([A-Za-z0-9_]+)\]/
/** Opening the log reads some of its past, which says nothing about now. */
const STALE_MS = 60_000
const isStale = (line: string) => {
  const at = Date.parse(/^<([^>]+)>/.exec(line)?.[1] ?? '')
  return Date.now() - at > STALE_MS
}

/** Live 4.x ItemNavigation destination selection. */
const SELECTED_RE =
  /Player has selected point\s+(\S+)\s+as their destination/i
const SUCCESS_RE = /Successfully calculated route to\s+(\S+)/i
const DEST_RE = /(?:route to destination|fuel calculation to destination)\s+(\S+)/i
/** Intermediate named bodies appear while routing around planets/moons. */
const HOP_RE = /routing from\s+(.+?)\s+to\s+(.+?)(?=\s+(?:Obstructing|Routing around)\b|\s*\[|\s*$)/i
const START_RE = /Projected Start Location is\s+(.+?)\s+for route/i
const FUEL_RE = /fuel estimate\s+([\d.]+)/i
/** Written while the game loads: the number that routes give for a world. */
const WORLD_RE = /Planet '(\w+)' \(entity (\d+)\)/
/** The player takes the route away in the star map. */
const CANCEL_RE = /<CMapDisplayStarMap::CancelQuantumRoute>/
/** FinalStop=-1 means the local route was cleared / empty. */
const CLEAR_RE = /FinalStop=-1\b/
/** The ship a navigation line is about. Ships loading in nearby write the same lines, some before they have a name. */
const NAV_SHIP_RE = /\|\s*([^|]+?)\s*\|CSCItemNavigation::/

function cleanPlaceToken(raw: string) {
  // Keep the first identifier token; Game.log sometimes glues mojibake onto names (e.g. Magda�).
  const cleaned = raw.replace(/[^\w.\-']/g, ' ').trim()
  return cleaned.split(/\s+/)[0] ?? ''
}

/** Names have spaces in them, and the log sometimes glues broken letters onto their end. */
const cleanName = (raw: string) => raw.replace(/[^\w.\-'&# ]+[\s\S]*$/, '').trim()

function pushUnique(list: string[], name: string) {
  const n = cleanName(name)
  if (!n || list.includes(n)) return
  list.push(n)
}

export class GameLogWatcher {
  private watcher: fs.FSWatcher | null = null
  private pollTimer: NodeJS.Timeout | null = null
  private flushTimer: NodeJS.Timeout | null = null
  private offset = 0
  private worlds = new Map<string, string>()
  private filePath = ''
  private onEvent: ((event: LogEvent) => void) | null = null
  /** Sees every line, whether or not it means anything here. */
  onLine?: (line: string) => void
  private buffer = ''
  private lastRouteKey = ''
  private hadRoute = false
  /** The ship the player last chose a destination in. */
  private routeShip = ''
  private deaths = new DeathLog()
  readonly missions = new MissionLog()
  /** hops = named "to" bodies along the calculate-route burst (never the projected start). */
  private pending: {
    place: string
    start: string | null
    hops: string[]
    fuel?: number
    picked?: boolean
    line: string
    at: number
  } | null = null

  start(filePath: string, onEvent: (event: LogEvent) => void) {
    this.stop()
    this.onEvent = onEvent
    this.filePath = filePath
    this.buffer = ''
    this.lastRouteKey = ''
    this.hadRoute = false
    this.routeShip = ''
    this.pending = null
    this.deaths = new DeathLog()
    this.missions.clear()

    if (!filePath) {
      onEvent({ type: 'status', message: 'No Game.log path configured', at: Date.now() })
      return
    }

    if (!fs.existsSync(filePath)) {
      onEvent({
        type: 'status',
        message: `Waiting for Game.log at ${filePath}`,
        at: Date.now(),
      })
      this.pollTimer = setInterval(() => {
        if (fs.existsSync(this.filePath)) {
          clearInterval(this.pollTimer!)
          this.pollTimer = null
          this.attach()
        }
      }, 2000)
      return
    }

    this.attach()
  }

  private attach() {
    try {
      const stat = fs.statSync(this.filePath)
      this.offset = Math.max(0, stat.size - 256_000)
      if (this.offset) { this.readName(); this.readShard(); this.readMissions() }
      this.onEvent?.({
        type: 'status',
        message: `Watching ${this.filePath}`,
        at: Date.now(),
      })

      this.watcher = fs.watch(this.filePath, () => this.readNew())
      this.pollTimer = setInterval(() => this.readNew(), 1000)
      this.readNew()
    } catch (err) {
      this.onEvent?.({
        type: 'status',
        message: `Failed to watch Game.log: ${String(err)}`,
        at: Date.now(),
      })
    }
  }

  /** The player's name and the game version are near the start, which the tail read above skips. */
  private readPatch(text: string) {
    const [, build, patch] = PATCH_RE.exec(text) ?? []
    if (patch) this.onEvent?.({ type: 'patch', patch, build, at: Date.now() })
  }

  private readName() {
    const fd = fs.openSync(this.filePath, 'r')
    try {
      const buf = Buffer.alloc(Math.min(this.offset, 2_000_000))
      const head = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0))
      this.deaths.learnName(head)
      this.readPatch(head)
    } finally {
      fs.closeSync(fd)
    }
  }

  /** The player may have joined their shard long before the part of the log that is read. */
  private readShard() {
    const size = 1_000_000, fd = fs.openSync(this.filePath, 'r')
    try {
      // From the end, a little into the piece after it in case the line was cut in two.
      for (let end = this.offset; end > 0; end -= size) {
        const from = Math.max(0, end - size), buf = Buffer.alloc(Math.min(end + 1000, this.offset) - from)
        const text = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, from))
        const last = text.split('\n').filter((line) => SHARD_RE.test(line)).at(-1)
        if (last) return this.onEvent?.({ type: 'shard', shard: SHARD_RE.exec(last)![1], at: Date.now() })
      }
    } finally {
      fs.closeSync(fd)
    }
  }

  private readWorld(line: string) {
    const [, code, id] = WORLD_RE.exec(line) ?? []
    if (id) this.worlds.set(id, code)
  }

  /** Missions accepted before the part of the log that is read. */
  private readMissions() {
    const size = 4_000_000, fd = fs.openSync(this.filePath, 'r')
    try {
      const buf = Buffer.alloc(size)
      let rest = Buffer.alloc(0)
      for (let from = 0; from < this.offset; from += size) {
        const got = fs.readSync(fd, buf, 0, Math.min(size, this.offset - from), from)
        const data = Buffer.concat([rest, buf.subarray(0, got)]), end = data.lastIndexOf(10) + 1
        for (const line of data.toString('utf8', 0, end).split('\n')) { this.missions.line(line); this.readWorld(line) }
        rest = data.subarray(end)
      }
      // The line that was cut in two goes on in the part that is read next.
      this.buffer = rest.length < 100_000 ? rest.toString('utf8') : ''
    } finally {
      fs.closeSync(fd)
    }
  }

  stop() {
    this.watcher?.close()
    this.watcher = null
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
  }

  private readNew() {
    try {
      const stat = fs.statSync(this.filePath)
      if (stat.size < this.offset) {
        this.offset = 0
        this.buffer = ''
        this.missions.clear()
        this.onEvent?.({ type: 'shard', shard: null, at: Date.now() })
      }
      if (stat.size === this.offset) return

      const length = stat.size - this.offset
      const fd = fs.openSync(this.filePath, 'r')
      const buf = Buffer.alloc(length)
      fs.readSync(fd, buf, 0, length, this.offset)
      fs.closeSync(fd)
      this.offset = stat.size

      this.buffer += buf.toString('utf8')
      const lines = this.buffer.split(/\r?\n/)
      this.buffer = lines.pop() ?? ''

      for (const line of lines) this.parseLine(line)
      if (this.missions.news()) this.onEvent?.({ type: 'missions', list: this.missions.list, at: Date.now() })
    } catch {
      // Transient read errors while the game writes — ignore.
    }
  }

  private scheduleFlush() {
    if (this.flushTimer) clearTimeout(this.flushTimer)
    // Calculate Route lines arrive in a tight burst — wait a tick to collect hops.
    this.flushTimer = setTimeout(() => this.flushPending(), 80)
  }

  private flushPending() {
    this.flushTimer = null
    const pending = this.pending
    if (!pending) return
    this.pending = null
    // Drop the projected start if it leaked into hops (obstruction "from" side).
    const hops = pending.hops.filter(
      (h) => !pending.start || h.toLowerCase() !== pending.start.toLowerCase(),
    )
    // The last place the route is led to is where it ends, unless that is only a way round something.
    const last = hops.at(-1)
    const name = this.worlds.get(pending.place) ?? (last && !/^OM-\d$/i.test(last) ? last : undefined)
    const key = `${pending.place}|${hops.join('>')}`
    if (key === this.lastRouteKey && !pending.picked) return
    this.lastRouteKey = key
    this.hadRoute = true
    this.onEvent?.({
      type: 'route-destination',
      place: pending.place,
      hops,
      picked: Boolean(pending.picked),
      name, start: pending.start ?? undefined, fuel: pending.fuel, ship: this.routeShip || undefined,
      at: pending.at,
      line: pending.line,
    })
  }

  private ensurePending(place: string, at: number, line: string) {
    const cleaned = cleanPlaceToken(place)
    if (!cleaned) return
    if (!this.pending) {
      this.pending = { place: cleaned, start: null, hops: [], line, at }
    } else {
      this.pending.place = cleaned
      this.pending.line = line
      this.pending.at = at
    }
    this.scheduleFlush()
  }

  private parseLine(line: string) {
    if (!line.trim()) return
    this.onLine?.(line)
    const at = Date.now()
    for (const event of this.deaths.line(line)) this.onEvent?.(event)

    this.readPatch(line)
    this.missions.line(line)
    this.readWorld(line)

    const [, shard] = SHARD_RE.exec(line) ?? []
    if (shard) return void this.onEvent?.({ type: 'shard', shard, at })

    const inventory = INVENTORY_RE.exec(line)
    if (inventory || ARRIVED_RE.test(line)) {
      if (isStale(line)) return
      this.onEvent?.(inventory ? { type: 'location-hint', place: inventory[1], at, line } : { type: 'arrived', at, line })
      return
    }

    const system = SYSTEM_RE.exec(line)
    if (system) {
      this.onEvent?.({ type: 'system', system: system[1], at, line })
      return
    }

    // Only clear when we previously synced a route — "No Route loaded" is too noisy.
    const ship = NAV_SHIP_RE.exec(line)?.[1]
    if (CLEAR_RE.test(line) && this.hadRoute) {
      if (ship === 'NULL ENTITY' || (ship && this.routeShip && ship !== this.routeShip)) return
      this.hadRoute = false
      this.lastRouteKey = ''
      this.pending = null
      this.onEvent?.({ type: 'route-cleared', at, line })
      return
    }

    if (CANCEL_RE.test(line) && this.hadRoute && !isStale(line)) {
      this.hadRoute = false
      this.lastRouteKey = ''
      this.pending = null
      this.onEvent?.({ type: 'route-cleared', at, line })
      return
    }

    const selected = SELECTED_RE.exec(line)
    if (selected?.[1]) {
      this.routeShip = ship ?? ''
      this.ensurePending(selected[1], at, line)
      if (this.pending && !isStale(line)) this.pending.picked = true
      return
    }

    const success = SUCCESS_RE.exec(line)
    if (success?.[1]) {
      this.ensurePending(success[1], at, line)
      const fuel = Number(FUEL_RE.exec(line)?.[1])
      if (this.pending && fuel > 0) this.pending.fuel = fuel
      return
    }

    const dest = DEST_RE.exec(line)
    if (dest?.[1]) {
      this.ensurePending(dest[1], at, line)
    }

    const start = START_RE.exec(line)
    if (start?.[1] && this.pending) {
      // Start is where the route begins — never a waypoint / destination proxy.
      this.pending.start = cleanName(start[1]) || this.pending.start
      this.scheduleFlush()
    }

    const hop = HOP_RE.exec(line)
    if (hop?.[1] && hop[2]) {
      const to = cleanName(hop[2])
      if (!this.pending) {
        this.pending = { place: to, start: null, hops: [], line, at }
      }
      // Only the "to" side is a navigation target; "from" is prior/start.
      pushUnique(this.pending.hops, to)
      this.scheduleFlush()
      return
    }

    for (const re of LOCATION_PATTERNS) {
      const m = re.exec(line)
      if (m?.[1]) {
        this.onEvent?.({
          type: 'location-hint',
          place: m[1].trim(),
          at,
          line,
        })
        return
      }
    }
  }
}
