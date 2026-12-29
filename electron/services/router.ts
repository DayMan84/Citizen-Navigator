import dgram from 'node:dgram'
import http from 'node:http'
import net from 'node:net'
import { isInside, readAddress } from '../../server/live'

/** Asks a home router to let one connection in, over UPnP. Talks only to devices on the player's own network. */

export type Opened = { /** This PC on the home network. */ local: string; /** The home as the internet sees it. */ address: string; port: number; close: () => Promise<void> }
export type RouterProblem = 'none' | 'refused' | 'shared'
export class RouterError extends Error { constructor(readonly problem: RouterProblem) { super(problem) } }

const KINDS = ['WANIPConnection:2', 'WANIPConnection:1', 'WANPPPConnection:1'].map((k) => `urn:schemas-upnp-org:service:${k}`)
const MOST = 200_000

function ask(url: URL, body?: { action: string; service: string; xml: string }, signal?: AbortSignal): Promise<{ status: number; text: string; local: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, {
      method: body ? 'POST' : 'GET', timeout: 4000, agent: false, signal,
      headers: body ? { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${body.service}#${body.action}"`, 'Content-Length': Buffer.byteLength(body.xml) } : {},
    }, (res) => {
      const local = (res.socket.localAddress ?? '').replace('::ffff:', '')
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (part: string) => { text += part; if (text.length > MOST) req.destroy(new Error('too long')) })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text, local }))
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
    req.end(body?.xml)
  })
}
const tag = (xml: string, name: string) => new RegExp(`<(?:\\w+:)?${name}>\\s*([^<]*?)\\s*</`).exec(xml)?.[1]

export type Gateway = { /** Stays the same when the router's address or port changes. */ id: string; control: URL; service: string; local: string }
type Look = (stop?: AbortSignal) => Promise<Gateway | null>
/** The router's address for orders, read from the description it points to. */
export async function gatewayAt(location: string): Promise<Gateway | null> {
  const url = new URL(location)
  // A stray answer must not send this PC to a site on the internet.
  if (url.protocol !== 'http:' || !net.isIPv4(url.hostname) || !isInside(url.hostname)) return null
  const { status, text, local } = await ask(url)
  if (status !== 200) return null
  for (const service of KINDS) {
    const block = text.split(/<service>/i).find((part) => tag(part, 'serviceType') === service)
    const path = block && tag(block, 'controlURL')
    if (!path) continue
    const control = new URL(path, tag(text, 'URLBase') || url)
    if (control.hostname === url.hostname && control.protocol === 'http:') return { id: tag(text, 'UDN') || url.hostname, control, service, local }
  }
  return null
}
async function order(g: Gateway, action: string, args: Record<string, string | number>, signal?: AbortSignal) {
  const fields = Object.entries(args).map(([k, v]) => `<${k}>${v}</${k}>`).join('')
  const xml = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${g.service}">${fields}</u:${action}></s:Body></s:Envelope>`
  const { status, text } = await ask(g.control, { action, service: g.service, xml }, signal)
  return { ok: status === 200, text, code: tag(text, 'errorCode') }
}

/** Looks for routers on the home network for a few seconds. */
function find(stop?: AbortSignal): Promise<Gateway | null> {
  return new Promise((resolve) => {
    if (stop?.aborted) return resolve(null)
    const socket = dgram.createSocket('udp4')
    const seen = new Set<string>()
    let over = false
    const finish = (g: Gateway | null) => { if (over) return; over = true; clearTimeout(timer); socket.close(); resolve(g) }
    const timer = setTimeout(() => finish(null), 5000)
    stop?.addEventListener('abort', () => finish(null), { once: true })
    socket.on('error', () => finish(null))
    socket.on('message', (data, from) => {
      const location = /^location:\s*(\S+)/im.exec(data.toString('latin1'))?.[1]
      if (!location || seen.has(location) || seen.size > 20) return
      seen.add(location)
      try { if (new URL(location).hostname !== from.address) return } catch { return }
      gatewayAt(location).then((g) => g && finish(g), () => undefined)
    })
    socket.bind(0, () => {
      for (const st of ['urn:schemas-upnp-org:device:InternetGatewayDevice:1', 'urn:schemas-upnp-org:device:InternetGatewayDevice:2']) {
        socket.send(`M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${st}\r\n\r\n`, 1900, '239.255.255.250', () => undefined)
      }
    })
  })
}

const NAME = 'Citizen Navigator'
/** A port this app asked a router to open. Kept on disk until it is closed, in case the app can't close it itself. */
export type Left = { port: number; local: string; router: string; /** The copy of the app that uses it. */ pid: number }
export type Notes = { read: () => Left[]; write: (list: Left[]) => void }
const same = (a: Left, b: Left) => a.port === b.port && a.router === b.router && a.local === b.local
const forget = (notes: Notes, left: Left) => notes.write(notes.read().filter((l) => !same(l, left)))
const shut = (g: Gateway, port: number) => order(g, 'DeletePortMapping', { NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'TCP' })

/** Closes a port if the router still has it open for this app. */
async function closeOurs(g: Gateway, left: Left): Promise<'closed' | 'absent' | 'failed'> {
  const { ok, text, code } = await order(g, 'GetSpecificPortMappingEntry', { NewRemoteHost: '', NewExternalPort: left.port, NewProtocol: 'TCP' })
  // 714: the router has no such port open.
  if (!ok) return code === '714' ? 'absent' : 'failed'
  // Someone else may have the port by now.
  if (tag(text, 'NewInternalClient') !== left.local || tag(text, 'NewPortMappingDescription') !== NAME) return 'absent'
  const done = await shut(g, left.port)
  return done.ok ? 'closed' : done.code === '714' ? 'absent' : 'failed'
}
/** Closes ports that a crash or a power cut left open. Does nothing, not even look for a router, when there are none. */
export async function closeLeftovers(notes: Notes, look: Look = find, running: (pid: number) => boolean = isRunning) {
  const list = notes.read().filter((l) => !running(l.pid))
  if (!list.length) return
  const g = await look()
  if (g) await closeAll(g, notes, list)
}
async function closeAll(g: Gateway, notes: Notes, list: Left[]) {
  for (const left of list) if (left.router === g.id && (await closeOurs(g, left).catch(() => 'failed')) !== 'failed') forget(notes, left)
}
function isRunning(pid: number) {
  if (pid === process.pid) return false
  try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' }
}

/**
 * Opens `port` to this PC. `seconds` is a safety net, so that it closes even if the app can't do it. `stop` gives up
 * at once while nothing is open yet. After that the port is closed again before this ends.
 */
export async function openRouter(port: number, seconds: number, notes: Notes, stop: AbortSignal, look: Look = find): Promise<Opened> {
  const g = await look(stop)
  stop.throwIfAborted()
  if (!g) throw new RouterError('none')
  await closeAll(g, notes, notes.read().filter((l) => !isRunning(l.pid)))
  stop.throwIfAborted()
  const said = await order(g, 'GetExternalIPAddress', {}, stop)
  const address = tag(said.text, 'NewExternalIPAddress') ?? ''
  if (!said.ok || !readAddress(address)) throw new RouterError('refused')
  if (isInside(address)) throw new RouterError('shared')
  const left: Left = { port, local: g.local, router: g.id, pid: process.pid }
  const close = async () => {
    const done = await shut(g, port).catch(() => null)
    // Otherwise the next start of the app tries again.
    if (done && (done.ok || done.code === '714')) forget(notes, left)
  }
  const map = async (lease: number) => {
    stop.throwIfAborted()
    // Written down first: the app can go at any moment after the router has been asked.
    notes.write([...notes.read().filter((l) => !same(l, left)), left])
    try {
      const done = await order(g, 'AddPortMapping', {
        NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'TCP', NewInternalPort: port, NewInternalClient: g.local, NewEnabled: 1, NewPortMappingDescription: NAME, NewLeaseDuration: lease,
      })
      if (!done.ok) forget(notes, left)
      return done
    } catch {
      // No answer doesn't mean the port stays closed: a slow router can still open it. The note stays unless it was
      // seen and closed, so that the next session or start looks again.
      for (let i = 0; i < 4; i++) {
        if ((await closeOurs(g, left).catch(() => 'failed')) === 'closed') { forget(notes, left); break }
        if (i < 3) await new Promise((r) => setTimeout(r, 1500))
      }
      throw new RouterError('refused')
    }
  }
  let done = await map(seconds)
  // Some routers can only open a port until it is closed again.
  if (!done.ok && done.code === '725') done = await map(0)
  if (!done.ok) throw new RouterError('refused')
  if (stop.aborted) { await close(); stop.throwIfAborted() }
  return { local: g.local, address, port, close }
}
