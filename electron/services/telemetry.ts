import { connect } from 'node:http2'

// Read-only subset of cig-oss/starcitizen-sdk sc-5.0.4, sc.game.telemetry.v1.
// Decode only navigation fields. Player identity is never read. The credit balance and the tracked contract are shown
// on this computer only, so they stay out of Frame, which is what recordings, saved flights and the journal are made of.
export class Message {
  fields = new Map<number, (number | Buffer)[]>()
  constructor(data: Buffer = Buffer.alloc(0)) {
    let p = 0
    function integer() {
      let n = 0
      for (let i = 0; i < 10 && p < data.length; i++) {
        const byte = data[p++]
        n += (byte & 127) * 2 ** (7 * i)
        if (byte < 128) return n
      }
      throw Error('Bad varint')
    }
    while (p < data.length) {
      const tag = integer(), id = Math.floor(tag / 8)
      let value: number | Buffer
      switch (tag % 8) {
        case 0: value = integer(); break
        case 1: value = data.readDoubleLE(p); p += 8; break
        case 2: {
          const size = integer()
          if (size > data.length - p) throw Error('Truncated message')
          value = data.subarray(p, p + size)
          p += size
          break
        }
        case 5: value = data.readFloatLE(p); p += 4; break
        default: throw Error('Unknown wire type')
      }
      if (!id) throw Error('Invalid tag')
      const list = this.fields.get(id) ?? []
      list.push(value)
      this.fields.set(id, list)
    }
  }
  optional(id: number) {
    const v = this.fields.get(id)?.at(-1)
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined
  }
  num(id: number) { return this.optional(id) ?? 0 }
  str(id: number) { return this.fields.get(id)?.at(-1)?.toString() ?? '' }
  all(id: number) {
    return (this.fields.get(id) ?? []).map(b => {
      if (!Buffer.isBuffer(b)) throw Error('Expected message')
      return new Message(b)
    })
  }
  sub(id: number): Message | undefined { return this.all(id).at(-1) }
}

/** The game reports a missing altitude as the largest float instead of leaving it out. */
function reading(n?: number) { return n != null && Math.abs(n) < 1e30 ? n : undefined }

/** Force feedback for pitch, roll and yaw, or sideways, forward and up. Each from 0 to 1, without a direction. */
function axes(m?: Message) {
  return [1, 2, 3].map((id) => { const a = m?.sub(id); return { resistance: a?.num(1) ?? 0, damping: a?.num(2) ?? 0 } })
}

function place(m: Message) { return { id: m.str(1), name: m.str(2) } }

export function decodeFrame(bytes: Buffer) {
  const frame = new Message(bytes)
  const header = frame.sub(1)
  if (!header) throw Error('Missing telemetry header')
  const actorFrame = frame.sub(6)
  const force = frame.sub(7)
  const actor = actorFrame?.sub(2)
  const air = actorFrame?.sub(3)
  // Health, heart rate and intoxication stay in the game.
  const vitals = actorFrame?.sub(1)
  const share = (id: number) => {
    const gauge = vitals?.sub(id)
    return gauge && gauge.num(2) > 0 ? Math.min(Math.max(gauge.num(1) / gauge.num(2), 0), 1) : undefined
  }
  const location = actor?.sub(6)
  const ship = frame.sub(3)?.sub(2)
  const law = location?.sub(2)
  const flight = ship?.sub(8)
  const state = flight?.sub(1)
  const coupled = flight?.sub(2)?.sub(1)
  const i = flight?.sub(3)
  const qt = ship?.sub(13)
  const target = qt?.sub(4)
  return {
    sequence: header.num(1), gameAt: header.optional(2), at: Date.now(),
    died: frame.sub(5)?.all(1).some(e => e.num(1) === 2) ?? false,
    reset: frame.sub(5)?.all(1).some(e => [1, 2, 5].includes(e.num(1))) ?? false,
    /** Back on their feet after dying. */
    revived: frame.sub(5)?.all(1).some(e => [1, 5].includes(e.num(1))) ?? false,
    actor: !!actor, locomotion: actor?.num(1), locations: location?.all(1).map(place) ?? [],
    armistice: !!location?.num(3),
    /** Whose law applies here. Left out where nobody's does. */
    jurisdiction: law && place(law),
    ship: ship?.str(1),
    /** Internal name, which stays the same in every language. */
    shipClass: ship?.str(2),
    /** Set while controlling a vehicle: 1 ship, 2 ground, 3 gravlev, 4 boat, 0 unclassified. */
    vehicle: ship?.num(4), hull: ship?.optional(11),
    shields: ship?.sub(10)?.num(1), master: ship?.sub(12)?.num(1),
    /** Left out while the game says nothing about the ship's power. */
    lifeSupport: ship?.sub(9) && !!ship.sub(9)!.num(5),
    /** False while changing master mode. */
    modeReady: ship?.sub(12) && !!ship.sub(12)!.num(2),
    /** Thrusters on the warning panel: 1 fine, 2 off, 3 and 4 minor fault, 5 and 6 major fault. */
    thrusterLamp: ship?.sub(7)?.num(3),
    /** For testing only. The SDK says "Not filled yet", so it is normally left out. */
    feedback: force && { angular: axes(force.sub(2)), linear: axes(force.sub(3)) },
    // Absolute zero is how the game says there is no atmosphere to measure.
    air: air && {
      temperature: air.num(1) > -273 ? air.num(1) : undefined, radiation: air.num(2),
      breathable: !!air.num(3), pressure: vitals?.num(9), gravity: vitals?.num(8),
    },
    vitals: vitals && { oxygen: share(2), food: share(3), water: share(4), body: vitals.sub(5)?.num(1) },
    flight: i && {
      speed: i.num(1), hydrogen: i.num(2), quantum: i.optional(3), g: i.sub(4)?.num(1),
      boost: !!i.sub(5)?.num(1),
      altitude: reading(i.optional(6)), radar: reading(i.optional(7) ?? (state?.num(1) ? 0 : undefined)) ?? -1, climb: i.num(8), density: i.num(9),
      heading: i.num(10), landed: !!state?.num(1), gear: state?.optional(2),
      coupled: coupled ? !!coupled.num(2) : undefined,
    },
    qt: qt && {
      state: qt.num(1), spool: qt.num(2), calibration: qt.num(3),
      target: target && place(target), eta: qt.optional(5), remaining: qt.optional(6),
    },
  }
}
export type Frame = ReturnType<typeof decodeFrame>

export type Contract = {
  /** The same each time this contract is accepted. Empty when it has none. */
  id: string
  title: string; giver: string
  /** Only the top one of the game's list. */
  objective: string
  /** Of the objectives the game shows. */
  done: number; total: number
}
/** What only this player may see. It is kept apart from Frame so nothing can save or send it by accident. */
export type Wallet = { uec?: number; contract?: Contract }
/** Reads the balance and tracked contract. The game describes a contract once, so the last description is kept. */
export class WalletReader {
  private contract?: Contract
  read(bytes: Buffer): Wallet {
    const actor = new Message(bytes).sub(6)?.sub(2)
    if (!actor) return {}
    const tracked = actor.sub(7), details = tracked?.sub(2)
    if (!tracked) this.contract = undefined
    else if (details) this.contract = { id: details.str(1), title: details.str(2), giver: details.str(3), objective: details.sub(4)?.str(1) ?? '', done: details.num(5), total: details.num(6) }
    const uec = actor.num(4)
    return { uec: Number.isSafeInteger(uec) ? uec : undefined, contract: this.contract }
  }
}
export type Feed = { wallet?: Wallet; status: string; frame?: Frame; active: boolean; /** A passphrase is stored on this computer. */ saved?: boolean }

// gRPC DATA chunks can split a record or carry several records.
/** Sees each frame as the game sent it. */
export type Tap = (bytes: Buffer, frame: Frame) => void

export function records(emit: (frame: Frame, bytes: Buffer) => void, tap?: Tap) {
  let pending = Buffer.alloc(0)
  return (chunk: Buffer) => {
    pending = Buffer.concat([pending, chunk])
    while (pending.length >= 5) {
      const size = pending.readUInt32BE(1)
      if (pending[0] || size > 1048576) throw Error('Unsupported record')
      if (pending.length < size + 5) break
      const bytes = pending.subarray(5, size + 5)
      const frame = decodeFrame(bytes)
      emit(frame, bytes)
      // Recording must never cost the live connection.
      try { tap?.(bytes, frame) } catch (err) { console.error('Telemetry tap failed', err) }
      pending = pending.subarray(size + 5)
    }
  }
}

export function stream(key: string, send: (feed: Feed) => void, port = 2942, tap?: Tap) {
  let stopped = false, delay = 1000
  let retry: NodeJS.Timeout | undefined
  let close = () => {}
  function open() {
    send({ active: true, status: 'Connecting' })
    const client = connect('http://127.0.0.1:' + port)
    let done = false
    function finish(status = 'Game unavailable', fatal = false) {
      if (done) return
      done = true
      client.destroy()
      if (stopped) return
      send({ active: !fatal, status: fatal ? status : status + ' · retrying' })
      if (!fatal) {
        retry = setTimeout(open, delay)
        delay = Math.min(15000, delay * 2)
      }
    }
    close = () => finish()
    client.on('error', () => finish()).on('close', () => finish())
    client.setTimeout(6000, () => finish('Stream timed out'))
    const req = client.request({
      ':method': 'POST', ':path': '/sc.game.telemetry.v1.GameTelemetryService/TelemetryStream',
      'content-type': 'application/grpc', te: 'trailers', authorization: 'Bearer ' + key,
    })
    function status(headers: Record<string, unknown>) {
      const code = String(headers['grpc-status'])
      if (code === '16' || code === '7') finish('Check Game Telemetry Passphrase', true)
      else if (code === '12') finish('Incompatible game SDK', true)
      else if (headers['grpc-status'] != null && code !== '0') finish('gRPC ' + code)
    }
    const wallet = new WalletReader()
    const read = records((frame, bytes) => {
      delay = 1000
      if (!done) send({ status: 'Live', active: true, frame, wallet: wallet.read(bytes) })
    }, tap)
    req.on('response', status).on('trailers', status)
    req.on('data', (b: Buffer) => {
      try { read(b) } catch { finish('Unsupported telemetry data', true) }
    })
    req.on('error', () => finish()).on('close', () => finish())
    req.end(Buffer.alloc(5))
  }
  open()
  return () => { stopped = true; clearTimeout(retry); close() }
}
