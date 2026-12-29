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

function ask(url: URL, body?: { action: string; service: string; xml: string }): Promise<{ status: number; text: string; local: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, {
      method: body ? 'POST' : 'GET', timeout: 4000, agent: false,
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

type Gateway = { control: URL; service: string; local: string }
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
    if (control.hostname === url.hostname && control.protocol === 'http:') return { control, service, local }
  }
  return null
}
async function order(g: Gateway, action: string, args: Record<string, string | number>) {
  const fields = Object.entries(args).map(([k, v]) => `<${k}>${v}</${k}>`).join('')
  const xml = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${g.service}">${fields}</u:${action}></s:Body></s:Envelope>`
  const { status, text } = await ask(g.control, { action, service: g.service, xml })
  return { ok: status === 200, text, code: tag(text, 'errorCode') }
}

/** Looks for routers on the home network for a few seconds. */
function find(): Promise<Gateway | null> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4')
    const seen = new Set<string>()
    let over = false
    const finish = (g: Gateway | null) => { if (over) return; over = true; clearTimeout(timer); socket.close(); resolve(g) }
    const timer = setTimeout(() => finish(null), 5000)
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

/** Opens `port` to this PC. `seconds` is a safety net, so that it closes even if the app can't do it. */
export async function openRouter(port: number, seconds: number, look: () => Promise<Gateway | null> = find): Promise<Opened> {
  const g = await look()
  if (!g) throw new RouterError('none')
  const said = await order(g, 'GetExternalIPAddress', {})
  const address = tag(said.text, 'NewExternalIPAddress') ?? ''
  if (!said.ok || !readAddress(address)) throw new RouterError('refused')
  if (isInside(address)) throw new RouterError('shared')
  const map = (lease: number) => order(g, 'AddPortMapping', {
    NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'TCP', NewInternalPort: port, NewInternalClient: g.local, NewEnabled: 1, NewPortMappingDescription: 'Citizen Navigator', NewLeaseDuration: lease,
  })
  let done = await map(seconds)
  // Some routers can only open a port until it is closed again.
  if (!done.ok && done.code === '725') done = await map(0)
  if (!done.ok) throw new RouterError('refused')
  return { local: g.local, address, port, close: async () => { await order(g, 'DeletePortMapping', { NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'TCP' }).catch(() => undefined) } }
}
