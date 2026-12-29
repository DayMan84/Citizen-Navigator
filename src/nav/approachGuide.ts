import { TOUCHDOWN, axes, isFlat, kmAt, lengths, offsetFrom, positionAt, reach, speedsOf, steep, type Approach, type Offset } from './approach'
import type { Vec } from './flight'

/** What is known of the ship at one moment. */
export type Craft = {
  at: number
  /** Star metres, and how far out they may be. */
  global: Vec
  drift: number
  /** From telemetry, where there is any. */
  speed?: number | null; heading?: number | null; climb?: number; altitude?: number; radar?: number; landed?: boolean
  /** The way the ship goes in open space, on the axes of the map. */
  way?: Vec
}
/** Where something is seen from the ship: metres to the right, up and ahead. */
export type Seen = { x: number; y: number; z: number }

export type Guidance = {
  /** `join`: on the way to the first gate. `down`: over the pad. `missed`: climbing away. */
  phase: 'join' | 'final' | 'down' | 'missed' | 'landed'
  /** Close enough for the approach to take over the card. */
  near: boolean
  /** Next gate, counted from 1. Null on the last stretch. */
  gate: number | null
  gates: number
  /** Metres to the next gate, or to the touchdown on the last stretch. */
  next: number
  /** Metres along the approach to the touchdown. */
  toGo: number
  /** Metres right of the path and above it. Null while that means nothing. */
  right: number | null
  above: number | null
  /** What a needle at its end stands for. */
  fullRight: number
  fullUp: number
  /** Compass heading to fly, over a world. */
  heading: number | null
  /** Recommended speed. */
  speed: number
  /** Above the touchdown, or above the ground (`overGround`) where the height of the touchdown is not known. */
  height: number | null
  overGround: boolean
  /** Least height over the ground that was measured along this stretch, if the ship is on it. */
  clear: number | null
  /** The position is too rough for the needles to be trusted. */
  rough: boolean
  /** Too far off to go on down. */
  unstable: boolean
  /** Metres to climb and heading to take after a missed approach. */
  climbTo: number
  leaveOn: number | null
  /** The gates ahead, as seen from the ship with the horizon level, `w` and `h` metres to each side. */
  ahead: (Seen & { n: number; w: number; h: number })[]
  pad: Seen
}

/** The needles get finer towards the pad. Half a needle at one kilometre is 25 m to the side. */
const sideRoom = (left: number) => Math.min(500, Math.max(30, left * 0.05))
const heightRoom = (left: number) => Math.min(250, Math.max(12, left * 0.03))
const SHOW_M = 10_000
const PAD_M = 30
/** After a missed approach: this long without getting this much higher means that the pilot has levelled off. */
const LEVEL_MS = 10_000
const HIGHER_M = 10
const rad = Math.PI / 180
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Follows one ship down one approach. */
export class ApproachGuide {
  private readonly points: Offset[]
  private readonly left: number[]
  private readonly speeds: number[]
  private readonly flat: boolean
  private readonly steep: boolean
  /** The stretch being flown, counted from the gate it starts at. Null before the first gate. */
  private leg: number | null = null
  private lowest = Infinity
  private missed = false
  /** Highest since the missed approach began, and when. */
  private peak = { u: 0, at: 0 }
  private offSince?: number
  private lostSince?: number

  constructor(readonly approach: Approach) {
    this.points = [...approach.gates, TOUCHDOWN]
    this.left = lengths(approach)
    this.speeds = speedsOf(approach)
    this.flat = isFlat(approach.site)
    this.steep = steep(approach)
  }

  /** Where the ship is along a stretch and beside it. */
  private along(i: number, p: Offset) {
    const [a, b] = [this.points[i], this.points[i + 1]]
    const [de, dn, du] = [b.e - a.e, b.n - a.n, b.u - a.u]
    const side = Math.hypot(de, dn)
    const down = this.steep && i === this.points.length - 2
    const size = down ? du * du : this.flat ? side * side + du * du : side * side
    const k = size < 1 ? 1 : (down ? (p.u - a.u) * du : (p.e - a.e) * de + (p.n - a.n) * dn + (this.flat ? (p.u - a.u) * du : 0)) / size
    const on = clamp(k, 0, 1)
    const right = side < 1 ? 0 : ((p.e - a.e) * dn - (p.n - a.n) * de) / side
    return { k, right: down ? 0 : right, above: p.u - (a.u + du * (i === 0 ? Math.min(k, 1) : on)), left: this.left[i] - (this.left[i] - this.left[i + 1]) * on, down }
  }

  update(ship: Craft): Guidance | null {
    const { approach: a, points, flat } = this
    const measured = kmAt(a.site, ship.global, ship.at)
    if (!measured) return null
    const p = offsetFrom(a.site, measured)
    // The game's altitude is exact, while the height of an estimate drifts. Clicked on a smooth globe, only the radar helps.
    const overGround = !flat && !a.siteHeight
    let height: number | null = p.u
    if (overGround) height = ship.radar != null && ship.radar >= 0 ? ship.radar : null
    else if (!flat && a.own?.altitude != null && ship.altitude != null) height = ship.altitude - a.own.altitude
    if (height != null) p.u = height
    const km = positionAt(a.site, p)

    const flatOut = Math.hypot(p.e, p.n)
    const last = points.length - 2
    const out = flat ? reach(p, TOUCHDOWN) : flatOut
    const landed = Boolean(ship.landed && out < 200)
    if (landed) this.reset()

    if (!landed && !this.missed) this.follow(p, ship)
    const { climb: climbTo, heading: leave } = a.missed
    if (this.leg != null && !landed) {
      this.lowest = Math.min(this.lowest, p.u)
      const left = this.along(this.leg, p).left
      if (!flat && left < this.left[0] * 0.6 && (ship.climb ?? 0) > 3 && p.u > this.lowest + Math.max(60, this.lowest * 0.15)) {
        this.reset()
        this.missed = true
        this.peak = { u: p.u, at: ship.at }
      }
    }
    // Levelling off early ends it too, or a pilot who comes round again lower would get no gates.
    if (this.missed) {
      if (p.u >= this.peak.u + HIGHER_M) this.peak = { u: p.u, at: ship.at }
      if (p.u >= climbTo * 0.95 || ship.at - this.peak.at >= LEVEL_MS) this.reset()
    }

    const leg = this.leg
    const on = this.along(leg ?? 0, p)
    const down = leg === last && (on.down || out < PAD_M)
    const phase = landed ? 'landed' : this.missed ? 'missed' : leg == null ? 'join' : down ? 'down' : 'final'
    const first = reach(p, points[0])
    const toGo = phase === 'join' ? first + this.left[0] : phase === 'landed' ? 0 : phase === 'down' ? reach(p, TOUCHDOWN) : on.left
    const fullRight = sideRoom(on.left), fullUp = heightRoom(on.left)
    // Beside the first stretch the needle shows its centre line, but not from far away or from ahead of it.
    const lined = phase === 'final' || (phase === 'join' && on.k < 0 && on.k > -2 && Math.abs(on.right) < fullRight * 4)
    const above = height == null || phase !== 'final' ? null : on.above
    const right = lined ? on.right : null
    const rough = ship.drift > fullRight * 0.75

    const off = phase === 'down' ? out > 120 : phase === 'final' && on.left < Math.max(600, this.left[0] * 0.2) && (Math.abs(on.right) > fullRight || (above != null && above < -fullUp * 1.5))
    if (!off) this.offSince = undefined
    else this.offSince ??= ship.at
    const unstable = off && !rough && ship.at - this.offSince! >= 1500

    // Aim for a point of the path a little ahead, which leads back onto it without a sharp turn.
    const look = Math.max(300, (ship.speed ?? 0) * 6)
    const target = phase === 'join' ? points[0] : phase === 'final' ? this.ahead(on.left - look) : TOUCHDOWN
    const basis = this.view(km, ship, leg ?? 0)
    const seen = (o: Offset): Seen => {
      const to = positionAt(a.site, o).map((v, i) => (v - km[i]) * 1000) as Vec
      return { x: dot(to, basis.right), y: dot(to, basis.up), z: dot(to, basis.forward) }
    }
    const toward = seen(target)
    const heading = flat || (phase === 'down' && out < PAD_M) || phase === 'landed' ? null
      : phase === 'missed' ? leave : Math.hypot(toward.x, toward.z) < PAD_M ? a.plan.course : ((basis.facing + Math.atan2(toward.x, toward.z) / rad) % 360 + 360) % 360
    const k = clamp(on.k, 0, 1)
    const speed = phase === 'join' ? this.speeds[0] : phase === 'down' && this.steep ? this.speeds.at(-1)!
      : Math.sqrt(this.speeds[leg ?? 0] ** 2 + (this.speeds[(leg ?? 0) + 1] ** 2 - this.speeds[leg ?? 0] ** 2) * k)
    // A clearance only says something about the ground it was measured over, and less so lower down.
    const found = phase === 'final' && Math.abs(on.right) < Math.min(100, fullRight) ? a.own?.clear?.[leg!] ?? null : null
    const clear = found == null ? null : Math.max(0, Math.round(found + Math.min(0, above ?? 0)))
    const shown = leg == null ? 0 : leg + 1
    return {
      phase, gates: a.gates.length, gate: phase === 'join' ? 1 : phase === 'final' && leg! < last ? leg! + 2 : null,
      near: phase !== 'join' || first < Math.max(SHOW_M, this.left[0]),
      next: phase === 'join' ? first : phase === 'landed' ? 0 : reach(p, points[Math.min(shown, points.length - 1)]), toGo,
      right, above, fullRight, fullUp, heading, speed, height, overGround, clear, rough, unstable, climbTo, leaveOn: flat ? null : leave,
      ahead: phase === 'join' || phase === 'final' ? a.gates.map((g, i) => ({ ...seen(g), n: i + 1, w: sideRoom(this.left[i]), h: heightRoom(this.left[i]) })).slice(shown) : [],
      pad: seen(TOUCHDOWN),
    }
  }

  private reset() {
    this.leg = null
    this.missed = false
    this.lowest = Infinity
    this.offSince = this.lostSince = undefined
  }

  /** Moves on past gates, and gives up on the path once it has been left for good. */
  private follow(p: Offset, ship: Craft) {
    const last = this.points.length - 2
    const beside = (i: number, room: number) => {
      const on = this.along(i, p)
      if (on.down) return Math.hypot(p.e, p.n) < PAD_M * 2 && p.u < this.points[i].u + 100
      // A little over each end, so that there is no seam between two stretches.
      const seam = 30 / Math.max(30, this.left[i] - this.left[i + 1])
      return on.k >= -seam && on.k <= 1 + (i === last ? 0 : seam) && Math.abs(on.right) <= sideRoom(on.left) * room && Math.abs(on.above) <= heightRoom(on.left) * room * 2
    }
    if (this.leg == null) {
      // Joining half way is fine. The latest stretch that fits wins, so that a crossing path does not lead back.
      for (let i = last; i >= 0 && this.leg == null; i--) if (beside(i, 1)) this.leg = i
      if (this.leg == null) return
    }
    while (this.leg < last && this.along(this.leg, p).k >= 1) this.leg++
    const on = this.along(this.leg, p)
    const lost = on.down ? Math.hypot(p.e, p.n) > 400 : Math.abs(on.right) > sideRoom(on.left) * 4 || (this.leg === 0 && on.k < -0.2)
    if (!lost) this.lostSince = undefined
    else if (ship.at - (this.lostSince ??= ship.at) > 5000) this.reset()
  }

  /** The point of the path with this many metres left. */
  private ahead(left: number): Offset {
    const i = this.left.findIndex((v, n) => n > 0 && v <= left)
    if (left <= 0 || i < 0) return TOUCHDOWN
    const [a, b] = [this.points[i - 1], this.points[i]]
    const k = (this.left[i - 1] - left) / (this.left[i - 1] - this.left[i] || 1)
    return { e: a.e + (b.e - a.e) * k, n: a.n + (b.n - a.n) * k, u: a.u + (b.u - a.u) * k }
  }

  /** Looks where the ship is heading, with the horizon level: the game does not say where the nose points up or down. */
  private view(km: Vec, ship: Craft, leg: number) {
    const [a, b] = [this.points[leg], this.points[leg + 1]]
    let { east, north, up }: { east: Vec; north: Vec; up: Vec } = this.flat ? { east: [1, 0, 0], north: [0, 1, 0], up: [0, 0, 1] } : axes(km)
    let [e, n] = [b.e - a.e, b.n - a.n]
    // Straight down has no direction, so keep that of the way in.
    if (Math.hypot(e, n) < 1) [e, n] = [-this.points[0].e, -this.points[0].n]
    let facing = Math.atan2(e, n) / rad
    if (!this.flat && ship.heading != null) facing = ship.heading
    else if (this.flat && ship.way && Math.hypot(ship.way[0], ship.way[1]) > 0.2) facing = Math.atan2(ship.way[0], ship.way[1]) / rad
    const [s, c] = [Math.sin(facing * rad), Math.cos(facing * rad)]
    return {
      facing, up,
      forward: north.map((v, i) => v * c + east[i] * s) as Vec,
      right: east.map((v, i) => v * c - north[i] * s) as Vec,
    }
  }
}
