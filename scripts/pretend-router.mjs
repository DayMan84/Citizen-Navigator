// A pretend home router for the tests, on this PC only.
import http from 'node:http'

/** `slow` is how long it takes to open a port. The rest can be changed while it runs. */
export async function pretendRouter({ slow = 0, outside = '203.0.113.7', forever = false } = {}) {
  const r = { slow, outside, forever, refuse: '', id: 'uuid:router-1', leases: [], asked: [], maps: new Map() }
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (d) => { body += d }).on('end', async () => {
      if (req.url === '/desc.xml') return res.end(`<root><device><UDN>${r.id}</UDN><serviceList><service><serviceType>urn:schemas-upnp-org:service:Layer3Forwarding:1</serviceType><controlURL>/no</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>/ctl</controlURL></service></serviceList></device></root>`)
      const action = /#(\w+)"/.exec(req.headers.soapaction)?.[1], arg = (n) => new RegExp(`<${n}>([^<]*)<`).exec(body)?.[1]
      const fail = (code) => { res.statusCode = 500; res.end(`<errorCode>${code}</errorCode>`) }
      r.asked.push(action)
      const port = arg('NewExternalPort'), have = r.maps.get(port)
      if (action === 'GetExternalIPAddress') return res.end(`<NewExternalIPAddress>${r.outside}</NewExternalIPAddress>`)
      if (action === 'AddPortMapping') {
        r.leases.push(arg('NewLeaseDuration'))
        if (r.refuse) return fail(r.refuse)
        if (r.forever && arg('NewLeaseDuration') !== '0') return fail(725)
        // The port opens even when nobody waits for the answer any more.
        await new Promise((done) => setTimeout(done, r.slow))
        r.maps.set(port, { client: arg('NewInternalClient'), port: arg('NewInternalPort'), protocol: arg('NewProtocol'), name: arg('NewPortMappingDescription') })
        return res.end('<ok/>')
      }
      if (action === 'GetSpecificPortMappingEntry') return have ? res.end(`<NewInternalPort>${have.port}</NewInternalPort><NewInternalClient>${have.client}</NewInternalClient><NewPortMappingDescription>${have.name}</NewPortMappingDescription>`) : fail(714)
      if (action === 'DeletePortMapping') return r.maps.delete(port) ? res.end('<ok/>') : fail(714)
      fail(401)
    })
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  r.url = `http://127.0.0.1:${server.address().port}/desc.xml`
  r.close = () => { server.closeAllConnections(); server.close() }
  return r
}
/** A place to note open ports that isn't a file. */
export const memory = (list = []) => ({ list, read() { return this.list }, write(v) { this.list = structuredClone(v) } })
