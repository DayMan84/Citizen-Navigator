import { isNumber, line, MOST, readPlan, readPoint, readSpot, type Plan, type Point } from './ops'
import { isId, type Spot } from './rules'

/** What the host and the members of a live session send each other. Both ends check everything they get. */

export const STATUSES = ['Ready', 'On the way', 'In place', 'Busy', 'Need help', 'Leaving'] as const
export type Status = (typeof STATUSES)[number]
export const LIVE = {
  /** Including the host. */
  people: 40,
  waiting: 20,
  /** A session ends by itself after this long. */
  lastsMs: 12 * 3600_000,
  /** A position is gone this long after it was measured. */
  positionMs: 15 * 60_000,
  /** How long a member keeps trying to get back to a host that went away. */
  retryMs: 2 * 60_000,
}
/** Members add what they find. Orders on the map stay with the host. */
export const FINDS = ['hazard', 'deposit', 'note'] as const

/** A position sent on purpose. Its age travels instead of a time, because two PCs' clocks can differ. */
export type Fix = Spot & { ageMs: number }
export type Person = { id: string; callsign: string; /** Who they are in the plan. */ as: string | null; host: boolean; here: boolean; status: Status; fix: Fix | null; /** The position before that one. */ before: Fix | null }
export type Out = 'refused' | 'removed' | 'ended' | 'full' | 'locked' | 'version'

export type FromMember =
  | { t: 'join'; v: number; callsign: string; /** Given out by the host, to come back without asking again. */ pass?: string }
  | { t: 'me'; as: string | null; status: Status }
  | { t: 'fix'; fix: Fix | null }
  | { t: 'find'; point: Point }
  | { t: 'ping' }
export type FromHost =
  | { t: 'wait' }
  | { t: 'in'; you: string; pass: string; leftMs: number }
  | { t: 'plan'; plan: Plan }
  | { t: 'crew'; crew: Person[] }
  | { t: 'out'; why: Out }
  | { t: 'ping' }
export const VERSION = 1

const isPass = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v)
export const readCallsign = (v: unknown) => line(v, MOST.name)

export function readFix(v: unknown): Fix | null {
  const f = v as Fix
  const spot = f && typeof f === 'object' ? readSpot(f) : null
  return spot && isNumber(f.ageMs, 0, LIVE.positionMs) ? { ...spot, ageMs: f.ageMs } : null
}
/** What a member sent, with only the fields it should have, or null when something is wrong. */
export function readFromMember(v: unknown): FromMember | null {
  const m = v as FromMember
  if (!m || typeof m !== 'object') return null
  if (m.t === 'ping') return { t: 'ping' }
  if (m.t === 'join') {
    const callsign = readCallsign(m.callsign)
    return callsign && Number.isInteger(m.v) && (m.pass === undefined || isPass(m.pass)) ? { t: 'join', v: m.v, callsign, ...(m.pass ? { pass: m.pass } : {}) } : null
  }
  if (m.t === 'me') return (m.as === null || isId(m.as)) && STATUSES.includes(m.status) ? { t: 'me', as: m.as, status: m.status } : null
  if (m.t === 'fix') {
    if (m.fix === null) return { t: 'fix', fix: null }
    const fix = readFix(m.fix)
    return fix && { t: 'fix', fix }
  }
  if (m.t === 'find') {
    const point = m.point && typeof m.point === 'object' ? readPoint(m.point) : null
    return point && (FINDS as readonly string[]).includes(point.kind) ? { t: 'find', point } : null
  }
  return null
}
function readPerson(v: Person): Person | null {
  const callsign = v && typeof v === 'object' ? readCallsign(v.callsign) : null
  if (!callsign || !isId(v.id) || !(v.as === null || isId(v.as)) || typeof v.host !== 'boolean' || typeof v.here !== 'boolean' || !STATUSES.includes(v.status)) return null
  return { id: v.id, callsign, as: v.as, host: v.host, here: v.here, status: v.status, fix: readFix(v.fix), before: readFix(v.before) }
}
export function readFromHost(v: unknown): FromHost | null {
  const m = v as FromHost
  if (!m || typeof m !== 'object') return null
  if (m.t === 'ping' || m.t === 'wait') return { t: m.t }
  if (m.t === 'in') return isId(m.you) && isPass(m.pass) && isNumber(m.leftMs, 0, LIVE.lastsMs) ? { t: 'in', you: m.you, pass: m.pass, leftMs: m.leftMs } : null
  if (m.t === 'out') return (['refused', 'removed', 'ended', 'full', 'locked', 'version'] as const).includes(m.why) ? { t: 'out', why: m.why } : null
  if (m.t === 'plan') { const plan = readPlan(m.plan); return plan && { t: 'plan', plan } }
  if (m.t === 'crew') {
    if (!Array.isArray(m.crew) || m.crew.length > LIVE.people) return null
    const crew = m.crew.map(readPerson)
    return crew.every((p) => p !== null) ? { t: 'crew', crew: crew as Person[] } : null
  }
  return null
}

// ---------------------------------------------------------------- invite codes

/** Where the host is, and the secret that proves someone was invited. */
export type Invite = { address: string; port: number; /** 10 random bytes. */ secret: Uint8Array }
/** Without letters and digits that look alike. */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const LENGTH = 26

/** Four numbers of an address like 192.168.1.20, or null when it isn't one that a PC can have. */
export function readAddress(text: string): number[] | null {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) return null
  const n = text.split('.').map(Number)
  return n.every((v) => v <= 255) && n[0] > 0 && n[0] < 224 ? n : null
}
/** An address that only works inside a home, or that a provider shares between customers. */
export function isInside(text: string) {
  const [a, b] = readAddress(text) ?? [0, 0]
  return a === 0 || a === 10 || a === 127 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128)
}
export function writeInvite({ address, port, secret }: Invite): string {
  const bytes = [...readAddress(address)!, port >> 8, port & 255, ...secret]
  let bits = 0n
  for (const b of bytes) bits = (bits << 8n) | BigInt(b)
  let text = ''
  for (let i = LENGTH - 1; i >= 0; i--) text += LETTERS[Number((bits >> BigInt(5 * i)) & 31n)]
  return text.match(/.{1,5}/g)!.join('-')
}
export function readInvite(text: string): Invite | null {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  if (clean.length !== LENGTH || [...clean].some((c) => !LETTERS.includes(c))) return null
  let bits = 0n
  for (const c of clean) bits = (bits << 5n) | BigInt(LETTERS.indexOf(c))
  if (bits >> 128n) return null
  const bytes = Array.from({ length: 16 }, (_, i) => Number((bits >> BigInt(8 * (15 - i))) & 255n))
  const address = bytes.slice(0, 4).join('.'), port = bytes[4] * 256 + bytes[5]
  return readAddress(address) && port > 0 ? { address, port, secret: Uint8Array.from(bytes.slice(6)) } : null
}
