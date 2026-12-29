import os from 'node:os'
import { readPlan, type Plan, type Point } from '../../server/ops'
import { isInside, readAddress, readCallsign, readFromMember, readInvite, writeInvite, type Person } from '../../server/live'
import { Guest, Host, type GuestState, type GuestEvents, type HostView } from './liveSession'
import { openRouter, RouterError, type Notes, type Opened, type RouterProblem } from './router'

/** Runs the one live session this app can be in, for the window. */

export type How = 'here' | 'auto' | 'hand'
export type Order =
  | { do: 'networks' }
  | { do: 'host'; callsign: string; plan: Plan; how: How; /** This PC's address on the chosen network, or its address on the internet. */ address?: string; port?: number }
  | { do: 'join'; callsign: string; code: string }
  | { do: 'say'; m: unknown }
  | { do: 'approve'; id: string; yes: boolean }
  | { do: 'remove'; id: string }
  | { do: 'lock'; on: boolean }
  | { do: 'plan'; plan: Plan }
  | { do: 'stop' }
export type Problem = 'callsign' | 'address' | 'port' | 'code' | 'plan' | 'busy' | `router-${RouterProblem}`
export type Answer = { problem?: Problem; networks?: { name: string; address: string }[]; code?: string; you?: string }
export type LiveEvent =
  | { e: 'view'; view: HostView }
  | { e: 'find'; point: Point; by: string }
  | { e: 'state'; state: GuestState; why?: Parameters<GuestEvents['state']>[1] }
  | { e: 'in'; you: string; endsAt: number }
  | { e: 'plan'; plan: Plan }
  | { e: 'crew'; crew: Person[] }
  | { e: 'ended' }

const LEASE_S = 13 * 3600

export function createLive(push: (event: LiveEvent) => void, notes: Notes, router: typeof openRouter = openRouter) {
  let host: Host | null = null, guest: Guest | null = null, opened: Opened | null = null, turn = 0
  /** The router is being asked, and may open a port at any moment. */
  let asking: { stop: AbortController; done: Promise<Opened> } | null = null

  async function stop() {
    turn++
    const door = opened, was = { host, guest }, ask = asking
    // First, so that the session ending doesn't come back here.
    host = guest = opened = asking = null
    ask?.stop.abort()
    was.host?.end(); was.guest?.stop()
    await door?.close()
    // It answers late, so the port may have opened after all.
    await ask?.done.then((late) => late.close(), () => undefined)
  }
  async function start(o: Extract<Order, { do: 'host' }>): Promise<Answer> {
    const callsign = readCallsign(o.callsign), plan = readPlan(o.plan)
    if (!callsign) return { problem: 'callsign' }
    if (!plan) return { problem: 'plan' }
    if (o.how !== 'auto' && !readAddress(o.address ?? '')) return { problem: 'address' }
    // An address from inside the home can't be reached from outside.
    if (o.how === 'hand' && isInside(o.address!)) return { problem: 'address' }
    if (o.how === 'hand' && !(Number.isInteger(o.port) && o.port! > 1023 && o.port! < 65536)) return { problem: 'port' }
    await stop()
    const mine = turn
    const next = new Host(callsign, plan, {
      changed: (view) => { if (host === next) push({ e: 'view', view }) },
      find: (point, by) => push({ e: 'find', point, by }),
      ended: () => { if (host === next) { push({ e: 'ended' }); void stop() } },
    })
    let address = o.address ?? ''
    try { await next.listen(o.how === 'hand' ? o.port! : 0, o.how === 'here' ? address : undefined) } catch { return { problem: o.how === 'here' ? 'address' : 'port' } }
    if (o.how === 'auto') {
      try {
        const stopper = new AbortController()
        const ask = { stop: stopper, done: router(next.port, LEASE_S, notes, stopper.signal) }
        asking = ask
        const door = await ask.done
        // Cancelled while the router was thinking. Whoever cancelled it closes the port.
        if (mine !== turn) { next.end(); return { problem: 'busy' } }
        asking = null
        opened = door
        address = door.address
      } catch (e) {
        next.end()
        if (mine !== turn) return { problem: 'busy' }
        asking = null
        return { problem: `router-${e instanceof RouterError ? e.problem : 'refused'}` }
      }
    }
    if (mine !== turn) { next.end(); return { problem: 'busy' } }
    host = next
    next.lock(false)
    return { code: writeInvite({ address, port: next.port, secret: next.secret }), you: next.you }
  }
  async function join(o: Extract<Order, { do: 'join' }>): Promise<Answer> {
    const callsign = readCallsign(o.callsign), invite = readInvite(String(o.code))
    if (!callsign) return { problem: 'callsign' }
    if (!invite) return { problem: 'code' }
    await stop()
    const next: Guest = new Guest(invite, callsign, {
      state: (state, why) => { if (guest === next) { if (state === 'over') guest = null; push({ e: 'state', state, why }) } },
      in: (you, endsAt) => { if (guest === next) push({ e: 'in', you, endsAt }) },
      plan: (plan) => { if (guest === next) push({ e: 'plan', plan }) },
      crew: (crew) => { if (guest === next) push({ e: 'crew', crew }) },
    })
    guest = next
    void next.start()
    return {}
  }

  return {
    stop,
    /** A port is open on the router, or may be about to. It has to be closed before the app goes. */
    get open() { return opened !== null || asking !== null },
    async order(v: unknown): Promise<Answer> {
      const o = v as Order
      if (o?.do === 'networks') {
        return { networks: Object.entries(os.networkInterfaces()).flatMap(([name, list]) => (list ?? []).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => ({ name, address: a.address }))) }
      }
      if (o?.do === 'host') return start(o)
      if (o?.do === 'join') return join(o)
      if (o?.do === 'stop') await stop()
      if (o?.do === 'say') {
        const m = readFromMember(o.m)
        if (m && m.t !== 'join' && m.t !== 'ping') (host ?? guest)?.say(m)
      }
      if (o?.do === 'approve') host?.approve(String(o.id), o.yes === true)
      if (o?.do === 'remove') host?.remove(String(o.id))
      if (o?.do === 'lock') host?.lock(o.on === true)
      if (o?.do === 'plan') { const plan = readPlan(o.plan); if (plan) host?.setPlan(plan) }
      return {}
    },
  }
}
