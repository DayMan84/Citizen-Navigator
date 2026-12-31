/**
 * A pretend play session of two and a half hours, as the frames the game would send. It goes through the same tracker and
 * recorder as a real flight, unlike the demonstration, which is written straight as a saved flight.
 *
 * Everus Harbor, a jump to Daymar, a hop of 1.5 seconds to one of its orbital markers, down to an outpost, a walk, up
 * again, a jump to Seraphim Station and a landing there. `m` holds the exports of data/stanton, nav/frames and nav/flightLab.
 */
export const START = Date.UTC(2026, 11, 30, 20)
const smooth = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k) }
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k)
const len = (a) => Math.hypot(...a)
const unit = (a) => a.map((v) => v / len(a))

/** `fixes` are the seconds at which the player sends /showlocation. `short`: 24 minutes, from MIC-L2 to Grim HEX. */
export function pretendFlight(m, { fixes = [], every = 250, short = false } = {}) {
  const named = (name) => m.getAllPlaces().find((p) => p.name === name)
  const everus = named('Everus Harbor'), seraphim = named('Seraphim Station'), daymar = m.getBody('daymar'), hurston = m.getBody('hurston'), crusader = m.getBody('crusader')
  const outpost = m.getBodyPois('daymar').find((p) => p.name === 'Eager Flats Aid Shelter')
  const marker = m.getBodyPois('daymar').find((p) => p.kind === 'orbital-marker')
  const from = (p, at) => m.currentGlobalPosition(p, START + at * 1000)
  const above = (p, body, metres, s = 0) => { const g = from(p, s); return add(g, unit(add(g, body.position, -1)), metres) }
  const markerAt = from(marker, 0), low = len(outpost.localKm)
  const parts = []
  const time = () => parts.at(-1)?.to ?? 0
  const put = (seconds, where, more) => parts.push({ from: time(), to: time() + seconds, where, ...more })
  const line = (a, b) => (k) => add(a, add(b, a, -1), smooth(k))
  /** Over the turning ground, along a great circle. */
  const over = (body, a, b, heights) => (k, at) => {
    const s = smooth(k), u = unit(a), v = unit(b), angle = Math.acos(Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])) || 1e-9
    const dir = add(u.map((x) => (x * Math.sin(angle * (1 - s))) / Math.sin(angle)), v, Math.sin(angle * s) / Math.sin(angle))
    return m.localKmToGlobal(dir.map((x) => x * heights(k)), body, at)
  }

  if (short) {
    const home = named('R&R MIC-L2 Long Forest Station'), grim = named('Grim HEX'), yela = m.getBody('yela')
    const pad = home.position, out = add(pad, unit([1, 2, 3]), 4000)
    put(120, () => pad, { walk: true, place: home })
    put(90, () => pad, { landed: true, place: home })
    put(60, line(pad, out), { place: home, leaves: 0.8, free: true })
    const first = add(crusader.position, unit(add(out, crusader.position, -1)), 7_900_000)
    put(240, line(out, first), { jump: crusader })
    put(15, () => first, { body: crusader })
    const second = add(yela.position, unit(add(first, yela.position, -1)), 800_000)
    put(6, line(first, second), { jump: yela })
    put(25, () => second, { body: yela })
    const grimAt = (s) => from(grim, s), gate = add(grimAt(556), unit(add(second, grimAt(556), -1)), 24_000)
    put(1.5, line(second, gate), { jump: grim })
    put(150, (k, at) => add(gate, add(m.currentGlobalPosition(grim, at), gate, -1), 1 - (1 - smooth(k * 1.1)) ** 2), { body: yela, place: grim, arrives: 0.3, blind: true })
    put(8, (_, at) => m.currentGlobalPosition(grim, at), { silent: true })
    put(700, (_, at) => m.currentGlobalPosition(grim, at), { landed: true, body: yela, place: grim, blind: true })
  } else {
    // Everus Harbor, on the pad and away.
    put(60, (_, at) => m.currentGlobalPosition(everus, at), { landed: true, place: everus, body: hurston })
    const away = above(everus, hurston, 9000)
    put(150, line(everus.position, away), { place: everus, leaves: 0.7, body: hurston })
    const nearDaymar = add(daymar.position, unit(add(away, daymar.position, -1)), daymar.radiusKm * 1600)
    put(95, line(away, nearDaymar), { jump: daymar })
    put(40, () => nearDaymar, { body: daymar })
    // The hop.
    put(1.5, line(nearDaymar, markerAt), { jump: marker })
    put(30, () => markerAt, { body: daymar })
    // Down to the outpost.
    const startAt = time(), local = m.globalToLocalKm(markerAt, daymar, START + startAt * 1000)
    const high = len(local)
    put(780, over(daymar, local, outpost.localKm, (k) => low + (high - low) * (1 - smooth(k * 1.25)) + 0.6 * (1 - smooth((k - 0.8) / 0.2))), { body: daymar, place: outpost, arrives: 0.97 })
    const parked = (_, at) => m.localKmToGlobal(outpost.localKm, daymar, at)
    put(300, parked, { landed: true, body: daymar, place: outpost })
    put(900, parked, { walk: true, body: daymar, place: outpost })
    put(3600, parked, { landed: true, body: daymar, place: outpost })
    // Up, away and on to the station.
    const there = m.globalToLocalKm(add(daymar.position, unit(add(crusader.position, daymar.position, -1)), daymar.radiusKm * 1000), daymar, START + time() * 1000)
    put(420, over(daymar, outpost.localKm, there, (k) => low + 60 * smooth(k * 1.4)), { body: daymar, place: outpost, leaves: 0.05 })
    const up = parts.at(-1).where(1, START + time() * 1000)
    const near = above(seraphim, crusader, 11_000)
    put(48, line(up, near), { jump: seraphim })
    put(240, line(near, seraphim.position), { body: crusader, place: seraphim, arrives: 0.4 })
    put(1500, () => seraphim.position, { landed: true, body: crusader, place: seraphim })
  }

  const whole = time(), data = [], dt = every / 1000
  let n = 0, fix, before, last
  for (let i = 0; i * dt <= whole; i++) {
    const s = i * dt, at = START + i * every
    while (parts[n + 1] && s >= parts[n].to) n++
    const part = parts[n], { body } = part
    const spot = (when) => { let j = n; while (parts[j].to <= when && parts[j + 1]) j++; return parts[j].where((when - parts[j].from) / (parts[j].to - parts[j].from), START + when * 1000) }
    const now = spot(s)
    before = i && !parts[n].jump && last && !last.jump ? before : null
    if (fixes.includes(s)) fix = { x: now[0], y: now[1], z: now[2], source: 'clipboard', at }
    let speed = 0, climb = 0, heading = 0, altitude
    if (body) {
      const out = add(now, body.position, -1), km = len(out) / 1000
      if (km < body.radiusKm * 1.6 + 600 && !part.blind) altitude = (km - body.radiusKm) * 1000
      if (before) {
        const turns = part.where.length > 1 || part.landed
        const a = turns && m.isSurfaceOffset(out.map((v) => v / 1000), body) ? m.globalToLocalKm(before, body, at - every).map((v) => v * 1000) : add(before, body.position, -1)
        const b = turns && m.isSurfaceOffset(out.map((v) => v / 1000), body) ? m.globalToLocalKm(now, body, at).map((v) => v * 1000) : out
        const d = add(b, a, -1), u = unit(b), flat = Math.hypot(u[0], u[1])
        speed = part.landed ? 0 : len(d) / dt
        climb = part.landed ? 0 : (len(b) - len(a)) / dt
        const east = (d[1] * u[0] - d[0] * u[1]) / flat, north = (d[2] - (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) * u[2]) / flat
        if (altitude != null) heading = ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360
      }
    }
    if (part.free && before) speed = len(add(now, before, -1)) / dt
    const k = (s - part.from) / (part.to - part.from)
    const inPlace = part.place && !(part.leaves && k > part.leaves) && !(part.arrives && k < part.arrives) ? part.place : null
    const near = [{ id: 'StantonSolarSystem', name: 'Stanton System' }, ...(body ? [{ id: '', name: body.name }] : []), ...(inPlace ? [{ id: '', name: inPlace.name }] : [])]
    const jump = part.jump
    const ground = body && outpost.containerId === body.id && altitude != null ? Math.max(0, altitude - (low - body.radiusKm) * 1000) : -1
    if (!part.silent) data.push({
      frame: {
        at, gameAt: at - START, sequence: i + 1, actor: true, died: false, reset: false, hull: 1, locations: near, ...(part.walk ? {} : { ship: 'Drake Cutlass Black' }),
        flight: part.walk ? undefined : { speed: jump ? 0 : speed, hydrogen: 0.9, quantum: 0.8, radar: part.landed ? 0 : ground, climb, density: 0, heading, landed: !!part.landed, coupled: true, altitude: jump ? undefined : altitude, g: 1 },
        qt: jump ? { state: 4, spool: 1, calibration: 1, target: { id: '', name: jump.name }, remaining: len(add(from(jump, s), now, -1)) } : { state: 0, spool: 0, calibration: 0 },
      },
      fix, truth: now,
    })
    before = now; last = part
  }
  return data
}
