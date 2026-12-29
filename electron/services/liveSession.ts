import { constants, randomBytes, randomUUID, scrypt } from 'node:crypto'
import tls from 'node:tls'
import type { Plan, Point } from '../../server/ops'
import { MAX_FILE } from '../../server/ops'
import { LIVE, VERSION, readFromHost, readFromMember, type Fix, type FromHost, type FromMember, type Invite, type Out, type Person, type Status } from '../../server/live'

/**
 * A live session: one player hosts, the others connect to them. Everything travels over TLS with keys made from the
 * secret in the invite code, so nobody without the code can join, read along or pose as the host.
 */

// The only suite both ends offer: a shared secret, fresh keys for every connection, and no certificates.
const TLS = { ciphers: 'ECDHE-PSK-CHACHA20-POLY1305', minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', secureOptions: constants.SSL_OP_NO_TICKET } as const
const IDENTITY = 'citizen-navigator'
const PING_MS = 15_000
const SILENT_MS = 45_000
const HELLO_MS = 10_000
/** Longest message a member may send. */
const MEMBER_LINE = 4_000

/** Slow on purpose, so that guessing secrets from recorded traffic is not worth trying. */
const keyFrom = (secret: Uint8Array) => new Promise<Buffer>((resolve, reject) =>
  scrypt(secret, 'citizen-navigator live 1', 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? reject(e) : resolve(key))))

/** One JSON message on each line. Calls `bad` once for anything that isn't. */
function onLines(socket: tls.TLSSocket, most: number, got: (v: unknown) => void, bad: () => void) {
  let rest = ''
  socket.setEncoding('utf8')
  socket.on('data', (part: string) => {
    rest += part
    for (let end = rest.indexOf('\n'); end >= 0 && !socket.destroyed; end = rest.indexOf('\n')) {
      const text = rest.slice(0, end)
      rest = rest.slice(end + 1)
      if (text.length > most) return bad()
      let v: unknown
      try { v = JSON.parse(text) } catch { return bad() }
      got(v)
    }
    if (rest.length > most) bad()
  })
}
const send = (socket: tls.TLSSocket | null, m: FromHost | FromMember) => { if (socket && !socket.destroyed && socket.writable) socket.write(JSON.stringify(m) + '\n') }

/** A position with the time it was measured on this PC's clock. */
type Kept = { fix: Fix; at: number }
const keep = (fix: Fix): Kept => ({ fix, at: Date.now() - fix.ageMs })
const aged = (k: Kept | null): Fix | null => {
  const ageMs = k ? Math.max(0, Date.now() - k.at) : Infinity
  return k && ageMs < LIVE.positionMs ? { ...k.fix, ageMs } : null
}

type Seat = { id: string; callsign: string; as: string | null; status: Status; pass: string; host: boolean; socket: tls.TLSSocket | null; fix: Kept | null; before: Kept | null }
export type HostView = { crew: Person[]; waiting: { id: string; callsign: string }[]; locked: boolean; endsAt: number }
export type HostEvents = { changed: (view: HostView) => void; find: (point: Point, by: string) => void; ended: () => void }

export class Host {
  readonly secret = new Uint8Array(randomBytes(10))
  port = 0
  private server: tls.Server | null = null
  private sockets = new Set<tls.TLSSocket>()
  private seats = new Map<string, Seat>()
  private waiting = new Map<string, { callsign: string; socket: tls.TLSSocket }>()
  private locked = false
  private endsAt = Date.now() + LIVE.lastsMs
  private timers: NodeJS.Timeout[] = []
  private me: Seat

  constructor(callsign: string, private plan: Plan, private on: HostEvents) {
    this.me = this.seat(callsign, null, true)
  }
  private seat(callsign: string, socket: tls.TLSSocket | null, host = false): Seat {
    const s: Seat = { id: randomUUID(), callsign, as: null, status: 'Ready', pass: randomBytes(16).toString('hex'), host, socket, fix: null, before: null }
    this.seats.set(s.id, s)
    return s
  }

  /** Starts listening on this PC. `address` limits it to one network. */
  async listen(port: number, address = '0.0.0.0') {
    const key = await keyFrom(this.secret)
    const server = tls.createServer({ ...TLS, handshakeTimeout: HELLO_MS, pskCallback: (_s, identity) => (identity === IDENTITY ? key : null) }, (socket) => this.greet(socket))
    server.on('tlsClientError', (_e, socket) => socket.destroy())
    // Strangers who only open connections must not use up the PC.
    server.maxConnections = LIVE.people + LIVE.waiting + 20
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(port, address, () => { server.off('error', reject); resolve() }) })
    server.on('error', () => undefined)
    this.server = server
    this.port = (server.address() as { port: number }).port
    this.timers.push(setTimeout(() => this.end(), LIVE.lastsMs), setInterval(() => { for (const s of this.seats.values()) send(s.socket, { t: 'ping' }); for (const w of this.waiting.values()) send(w.socket, { t: 'ping' }) }, PING_MS),
      // Old positions leave everyone's map without anyone doing something.
      setInterval(() => { if ([...this.seats.values()].some((s) => (s.fix && !aged(s.fix)) || (s.before && !aged(s.before)))) this.tell() }, 20_000))
    this.tell()
  }

  private greet(socket: tls.TLSSocket) {
    this.sockets.add(socket)
    let seat: Seat | null = null, waitId = '', asked = false, room = 30
    const hello = setTimeout(() => socket.destroy(), HELLO_MS)
    const refill = setInterval(() => { room = Math.min(30, room + 5) }, 1000)
    socket.setTimeout(SILENT_MS, () => socket.destroy())
    socket.on('error', () => undefined)
    socket.on('close', () => {
      clearTimeout(hello); clearInterval(refill)
      this.sockets.delete(socket)
      const mine = seat ?? [...this.seats.values()].find((s) => s.socket === socket)
      if (mine?.socket === socket) mine.socket = null
      this.waiting.delete(waitId)
      this.tell()
    })
    onLines(socket, MEMBER_LINE, (v) => {
      const m = readFromMember(v)
      if (!m || --room < 0) return void socket.destroy()
      if (m.t === 'ping') return
      if (m.t === 'join') {
        if (asked) return void socket.destroy()
        asked = true
        clearTimeout(hello)
        if (m.v !== VERSION) return this.dismiss(socket, 'version')
        const back = m.pass ? [...this.seats.values()].find((s) => !s.host && s.pass === m.pass) : undefined
        if (back) {
          back.socket?.destroy()
          back.socket = socket
          return this.welcome(seat = back)
        }
        if (this.locked) return this.dismiss(socket, 'locked')
        if (this.seats.size >= LIVE.people || this.waiting.size >= LIVE.waiting) return this.dismiss(socket, 'full')
        waitId = randomUUID()
        this.waiting.set(waitId, { callsign: m.callsign, socket })
        send(socket, { t: 'wait' })
        return this.tell()
      }
      seat ??= [...this.seats.values()].find((s) => s.socket === socket) ?? null
      // Nobody has a say before the host lets them in, or after being removed.
      if (!seat || !this.seats.has(seat.id)) return void socket.destroy()
      this.take(seat, m)
    }, () => socket.destroy())
  }
  private take(seat: Seat, m: Exclude<FromMember, { t: 'join' | 'ping' }>) {
    if (m.t === 'find') return this.on.find(m.point, seat.callsign)
    if (m.t === 'me') { seat.as = m.as; seat.status = m.status }
    else if (m.fix === null) seat.fix = seat.before = null
    else { seat.before = seat.fix; seat.fix = keep(m.fix) }
    this.tell()
  }
  private welcome(seat: Seat) {
    send(seat.socket, { t: 'in', you: seat.id, pass: seat.pass, leftMs: Math.max(0, this.endsAt - Date.now()) })
    send(seat.socket, { t: 'plan', plan: this.plan })
    this.tell()
  }
  private dismiss(socket: tls.TLSSocket, why: Out) { send(socket, { t: 'out', why }); socket.end(); setTimeout(() => socket.destroy(), 1000).unref() }
  private crew(): Person[] {
    return [...this.seats.values()].map((s) => ({ id: s.id, callsign: s.callsign, as: s.as, host: s.host, here: s.host || s.socket !== null, status: s.status, fix: aged(s.fix), before: aged(s.before) }))
  }
  private tell() {
    if (!this.server) return
    const crew = this.crew()
    for (const s of this.seats.values()) send(s.socket, { t: 'crew', crew })
    this.on.changed({ crew, waiting: [...this.waiting].map(([id, w]) => ({ id, callsign: w.callsign })), locked: this.locked, endsAt: this.endsAt })
  }

  get you() { return this.me.id }
  /** The host's own status, position or find. */
  say(m: Exclude<FromMember, { t: 'join' | 'ping' }>) { this.take(this.me, m) }
  approve(id: string, yes: boolean) {
    const w = this.waiting.get(id)
    if (!w) return
    this.waiting.delete(id)
    if (yes && this.seats.size < LIVE.people) return this.welcome(this.seat(w.callsign, w.socket))
    this.dismiss(w.socket, yes ? 'full' : 'refused')
    this.tell()
  }
  remove(id: string) {
    const s = this.seats.get(id)
    if (!s || s.host) return
    this.seats.delete(id)
    if (s.socket) this.dismiss(s.socket, 'removed')
    this.tell()
  }
  lock(on: boolean) { this.locked = on; this.tell() }
  setPlan(plan: Plan) {
    this.plan = plan
    for (const s of this.seats.values()) send(s.socket, { t: 'plan', plan })
  }
  end() {
    if (!this.server) return
    for (const t of this.timers) clearInterval(t)
    this.server.close()
    this.server = null
    for (const socket of this.sockets) this.dismiss(socket, 'ended')
    this.seats.clear(); this.waiting.clear()
    this.on.ended()
  }
}

export type GuestState = 'connecting' | 'waiting' | 'in' | 'back' | 'over'
export type GuestEvents = {
  state: (state: GuestState, why?: Out | 'unreachable' | 'code' | 'lost') => void
  in: (you: string, endsAt: number) => void
  plan: (plan: Plan) => void
  crew: (crew: Person[]) => void
}
/** A member's side. Comes back by itself for a while when the connection drops. */
export class Guest {
  private socket: tls.TLSSocket | null = null
  private pass: string | undefined
  private lostAt = 0
  private over = false
  private retry: NodeJS.Timeout | undefined
  private last: { me?: FromMember; fix?: Kept | null } = {}

  constructor(private invite: Invite, private callsign: string, private on: GuestEvents, private wait = 4000) {}

  async start() {
    const key = await keyFrom(this.invite.secret)
    if (!this.over) this.connect(key)
  }
  private connect(key: Buffer) {
    let secure = false, told = false
    this.on.state(this.pass ? 'back' : 'connecting')
    const socket = tls.connect({ ...TLS, host: this.invite.address, port: this.invite.port, checkServerIdentity: () => undefined, pskCallback: () => ({ psk: key, identity: IDENTITY }) })
    this.socket = socket
    let refused = false
    const slow = setTimeout(() => socket.destroy(), HELLO_MS)
    const ping = setInterval(() => { if (secure) send(socket, { t: 'ping' }) }, PING_MS)
    socket.once('secureConnect', () => {
      secure = true
      clearTimeout(slow)
      socket.setTimeout(SILENT_MS, () => socket.destroy())
      send(socket, { t: 'join', v: VERSION, callsign: this.callsign, ...(this.pass ? { pass: this.pass } : {}) })
    })
    socket.on('error', (e: NodeJS.ErrnoException) => { if (!secure && (e.code?.startsWith('ERR_SSL') || /ssl|tls|decrypt|alert/i.test(e.message)) && e.code !== 'ECONNRESET') refused = true })
    onLines(socket, MAX_FILE, (v) => {
      const m = readFromHost(v)
      if (!m) return void socket.destroy()
      if (m.t === 'wait') this.on.state('waiting')
      else if (m.t === 'in') {
        this.pass = m.pass
        this.lostAt = 0
        this.on.in(m.you, Date.now() + m.leftMs)
        this.on.state('in')
        // The host may have missed what changed while the connection was gone.
        if (this.last.me) send(socket, this.last.me)
        const fix = aged(this.last.fix ?? null)
        if (fix) send(socket, { t: 'fix', fix })
      } else if (m.t === 'plan') this.on.plan(m.plan)
      else if (m.t === 'crew') this.on.crew(m.crew)
      else if (m.t === 'out') { told = true; this.finish(m.why) }
    }, () => socket.destroy())
    socket.on('close', () => {
      clearTimeout(slow); clearInterval(ping)
      if (this.over || told) return
      if (!this.pass) return this.finish(refused ? 'code' : secure ? 'lost' : 'unreachable')
      this.lostAt ||= Date.now()
      if (Date.now() - this.lostAt > LIVE.retryMs) return this.finish('lost')
      this.on.state('back')
      this.retry = setTimeout(() => this.connect(key), this.wait)
    })
  }
  private finish(why: Parameters<GuestEvents['state']>[1]) {
    if (this.over) return
    this.stop()
    this.on.state('over', why)
  }
  say(m: Exclude<FromMember, { t: 'join' | 'ping' }>) {
    if (m.t === 'me') this.last.me = m
    if (m.t === 'fix') this.last.fix = m.fix && keep(m.fix)
    if (this.pass) send(this.socket, m)
  }
  /** Leaves without a word to the caller. */
  stop() {
    this.over = true
    clearTimeout(this.retry)
    this.last = {}
    const socket = this.socket
    socket?.end()
    setTimeout(() => socket?.destroy(), 500).unref()
  }
}
