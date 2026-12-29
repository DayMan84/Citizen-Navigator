/** Maps of caves and other interiors, made by hand from distances, directions and sketches. Everything is in metres. */
import { getBody } from '@/data/stanton'

type Vec3 = [number, number, number]

export const NODE_KINDS = { entrance: 'Entrance', exit: 'Exit', point: 'Passage point', junction: 'Intersection', chamber: 'Chamber', deadend: 'Dead end', crumb: 'Breadcrumb', landmark: 'Landmark' } as const
export type NodeKind = keyof typeof NODE_KINDS
export const LINK_KINDS = { passage: 'Passage', tunnel: 'Connecting tunnel', crawl: 'Narrow crawl', climb: 'Climb', shaft: 'Vertical shaft' } as const
export type LinkKind = keyof typeof LINK_KINDS
export const HAZARDS = { fall: 'Long fall', air: 'Bad or no air', creatures: 'Creatures', hostiles: 'Hostiles', radiation: 'Radiation', water: 'Water', rocks: 'Loose rock', cold: 'Heat or cold', dark: 'Easy to get lost' } as const
export type Hazard = keyof typeof HAZARDS
export const STROKES = { wall: 'Wall', water: 'Water', note: 'Note line' } as const
export type StrokeKind = keyof typeof STROKES

/** Where a point is in the star system, from the game's own /showlocation or from the map's data. Never from telemetry. */
export type Fix = {
  source: 'showlocation' | 'map'
  system: string
  /** The world it turns with. Null in open space, where `km` is from the star. */
  body: string | null
  km: Vec3
  at: number
}
export type CaveNode = {
  id: string
  name: string
  kind: NodeKind
  level: number
  /** East, north and up on the drawing. Worked out for measured points, drawn by hand for the others. */
  x: number
  y: number
  z: number
  hazards: Hazard[]
  note: string
  at: number
  fix?: Fix
}
export type CaveLink = {
  id: string
  /** Walked or measured from `a` to `b`. */
  a: string
  b: string
  kind: LinkKind
  /** Metres along the way, as the player recorded it. */
  distance: number | null
  /** Degrees clockwise from the top of the map. */
  bearing: number | null
  /** Metres that `b` is above `a`. */
  rise: number
  /** Can only be passed from `a` to `b`, such as a drop. */
  oneWay: boolean
  hazards: Hazard[]
  note: string
  at: number
}
export type Stroke = { id: string; kind: StrokeKind; level: number; points: [number, number][] }
/** The picture itself is stored apart. A `plan` lies under the drawing, a `photo` belongs to a point. */
export type Picture = { id: string; name: string; kind: 'plan' | 'photo'; node: string | null; level: number; x: number; y: number; width: number; ratio: number; turn: number; opacity: number; visible: boolean }
export type Level = { id: number; name: string }
export type CaveMap = {
  id: string
  name: string
  note: string
  system: string | null
  /** The cave or building on the map this is the inside of. */
  place: string | null
  /** Whether directions were read from a compass. Without one, the top of the map is just the way in. */
  compass: boolean
  levels: Level[]
  nodes: CaveNode[]
  links: CaveLink[]
  strokes: Stroke[]
  pictures: Picture[]
  /** The breadcrumb the player is at. */
  here: string | null
  createdAt: number
  savedAt: number
}

export const MOST = { name: 60, note: 1000, nodes: 2000, links: 4000, strokes: 3000, points: 2000, levels: 40, pictures: 60, reach: 100_000 }

export const newId = () => crypto.randomUUID()
export function newCave(name: string, now = Date.now()): CaveMap {
  return { id: newId(), name, note: '', system: null, place: null, compass: false, levels: [{ id: 0, name: 'Entrance level' }], nodes: [], links: [], strokes: [], pictures: [], here: null, createdAt: now, savedAt: now }
}
export const nodeOf = (map: CaveMap, id: string | null | undefined) => map.nodes.find((n) => n.id === id)
export const turnTo = (deg: number) => ((deg % 360) + 360) % 360

// ---------------------------------------------------------------- where everything is

const rad = Math.PI / 180
const plus = (a: Vec3, b: Vec3, f = 1): Vec3 => [a[0] + b[0] * f, a[1] + b[1] * f, a[2] + b[2] * f]
const minus = (a: Vec3, b: Vec3) => plus(a, b, -1)
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const at = (n: CaveNode): Vec3 => [n.x, n.y, n.z]
/** Turns a direction clockwise as seen from above. */
const turned = ([x, y, z]: Vec3, deg: number): Vec3 => {
  const c = Math.cos(deg * rad), s = Math.sin(deg * rad)
  return [x * c + y * s, y * c - x * s, z]
}

/** What was measured from `a` to `b`, or null when a distance or direction is missing. */
export function legOf(l: Pick<CaveLink, 'distance' | 'bearing' | 'rise'>): Vec3 | null {
  if (!l.distance) return null
  const flat = Math.sqrt(Math.max(0, l.distance ** 2 - l.rise ** 2))
  // Straight up or down has no direction.
  if (flat < l.distance * 0.05) return [0, 0, l.rise]
  return l.bearing == null ? null : [Math.sin(l.bearing * rad) * flat, Math.cos(l.bearing * rad) * flat, l.rise]
}

/** East, north and up at a place, in the frame that turns with its world. */
function axesAt(fix: Fix): [Vec3, Vec3, Vec3] {
  const r = Math.hypot(...fix.km), flat = Math.hypot(fix.km[0], fix.km[1])
  if (!fix.body || flat < r * 1e-6) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  const up = fix.km.map((v) => v / r) as Vec3
  const east: Vec3 = [-fix.km[1] / flat, fix.km[0] / flat, 0]
  return [east, [up[1] * east[2] - up[2] * east[1], up[2] * east[0] - up[0] * east[2], up[0] * east[1] - up[1] * east[0]], up]
}

/** `confirmed` has a position from the game, `measured` follows from distances and directions, `sketched` is a guess drawn by hand. */
export type Certainty = 'confirmed' | 'measured' | 'sketched'
export type Loop = { a: string; b: string; gapM: number; lengthM: number }
export type Solved = {
  at: Map<string, Vec3>
  sure: Map<string, Certainty>
  /** Rule of thumb for how far off a measured point may be: a tenth of the way measured to it. */
  offM: Map<string, number>
  /** Measured ways round that do not meet where they should. */
  loops: Loop[]
  /** Degrees from the top of the map to true north. Null while that is not known. */
  north: number | null
  origin: CaveNode | null
}

/**
 * Moves the free points so that all measurements are off by as little as possible together, short ones least.
 * That is a set of linear equations, solved for each axis with conjugate gradients.
 */
function share(free: string[], got: Map<string, Vec3>, near: Map<string, { to: string; v: Vec3; d: number }[]>) {
  const index = new Map(free.map((id, i) => [id, i]))
  const rows = free.map((id) => near.get(id)!.map((s) => ({ to: index.get(s.to) ?? -1, id: s.to, v: s.v, w: 1 / s.d })))
  const fixed = new Map([...got].filter(([id]) => !index.has(id)))
  for (const axis of [0, 1, 2]) {
    const x = free.map((id) => got.get(id)![axis])
    const times = (p: number[]) => rows.map((row, i) => row.reduce((sum, s) => sum + s.w * (p[i] - (s.to < 0 ? 0 : p[s.to])), 0))
    const goal = rows.map((row) => row.reduce((sum, s) => sum + s.w * ((s.to < 0 ? fixed.get(s.id)![axis] : 0) - s.v[axis]), 0))
    const start = times(x)
    let r = goal.map((v, i) => v - start[i]), p = [...r], size = r.reduce((sum, v) => sum + v * v, 0)
    for (let round = 0; round < free.length * 2 && size > 1e-14; round++) {
      const q = times(p), step = size / p.reduce((sum, v, i) => sum + v * q[i], 0)
      p.forEach((v, i) => { x[i] += step * v })
      r = r.map((v, i) => v - step * q[i])
      const next = r.reduce((sum, v) => sum + v * v, 0), keep = next / size
      p = r.map((v, i) => v + keep * p[i])
      size = next
    }
    free.forEach((id, i) => { const at: Vec3 = [...got.get(id)!]; at[axis] = x[i]; got.set(id, at) })
  }
}

/** Works out where the measured points are, and spreads what does not add up over the way round. */
export function solve(map: CaveMap): Solved {
  const fixed = map.nodes.filter((n) => n.fix)
  const origin = fixed[0] ?? null
  const legs = map.links.flatMap((l) => { const v = legOf(l); return v ? [{ a: l.a, b: l.b, v, d: Math.max(0.1, l.distance!) }] : [] })
  const near = new Map<string, { to: string; v: Vec3; d: number }[]>(map.nodes.map((n) => [n.id, []]))
  for (const { a, b, v, d } of legs) {
    near.get(a)?.push({ to: b, v, d })
    near.get(b)?.push({ to: a, v: [-v[0], -v[1], -v[2]], d })
  }

  /** Follows the legs out from places that are known. */
  const spread = (known: Map<string, Vec3>) => {
    const got = new Map(known), far = new Map([...known.keys()].map((id) => [id, 0])), from = new Map<string, string>()
    const line = [...known.keys()]
    for (let i = 0; i < line.length; i++) for (const s of near.get(line[i])!) {
      if (got.has(s.to)) continue
      got.set(s.to, plus(got.get(line[i])!, s.v))
      far.set(s.to, far.get(line[i])! + s.d)
      from.set(s.to, line[i])
      line.push(s.to)
    }
    return { got, far, from }
  }

  // Confirmed places, on the axes of the drawing.
  const anchors = new Map<string, Vec3>()
  let north: number | null = map.compass ? 0 : null
  if (origin) {
    const axes = axesAt(origin.fix!)
    const same = fixed.filter((n) => n !== origin && comparable(origin.fix!, n.fix!))
    const true3 = new Map(same.map((n) => { const d = minus(n.fix!.km, origin.fix!.km); return [n.id, axes.map((a) => dot(a, d) * 1000) as Vec3] }))
    if (!map.compass && same.length) {
      const { got } = spread(new Map([[origin.id, at(origin)]]))
      let sin = 0, cos = 0
      for (const [id, e] of true3) {
        const p = got.get(id)
        if (!p) continue
        const [x, y] = minus(p, at(origin))
        sin += e[1] * x - e[0] * y
        cos += e[0] * x + e[1] * y
      }
      const wide = Math.max(...[...true3.values()].map((e) => Math.hypot(e[0], e[1]))) > 5
      // Without measured legs between them nothing says how the drawing is turned, so north goes to the top.
      if (wide) north = Math.hypot(sin, cos) > 1 ? turnTo(Math.atan2(sin, cos) / rad) : 0
    }
    anchors.set(origin.id, at(origin))
    if (north !== null) for (const [id, e] of true3) anchors.set(id, plus(at(origin), turned(e, north)))
  } else {
    const start = map.nodes.find((n) => n.kind === 'entrance') ?? map.nodes[0]
    if (start) anchors.set(start.id, at(start))
  }

  const { got, far, from } = spread(anchors)
  const loops: Loop[] = []
  for (const { a, b, v, d } of legs) {
    const p = got.get(a), q = got.get(b)
    if (!p || !q || from.get(b) === a || from.get(a) === b) continue
    const gapM = Math.hypot(...minus(plus(p, v), q))
    // The part that both ways share is not in the loop.
    const up = new Set<string>()
    for (let id: string | undefined = a; id; id = from.get(id)) up.add(id)
    let meet: string | undefined = b
    while (meet && !up.has(meet)) meet = from.get(meet)
    loops.push({ a, b, gapM, lengthM: far.get(a)! + far.get(b)! + d - 2 * (meet ? far.get(meet)! : 0) })
  }
  if (loops.length) share([...got.keys()].filter((id) => !anchors.has(id)), got, near)

  // Everything else is where it was drawn. Points measured from a drawn one keep their distance to it.
  const result: Solved = { at: got, sure: new Map(), offM: new Map(), loops, north, origin }
  const chained = new Set(got.keys())
  for (const n of map.nodes) {
    if (chained.has(n.id)) {
      result.sure.set(n.id, n.fix ? 'confirmed' : 'measured')
      result.offM.set(n.id, far.get(n.id)! * 0.1)
      continue
    }
    if (!got.has(n.id)) for (const [id, p] of spread(new Map([[n.id, at(n)]])).got) got.set(id, p)
  }
  for (const n of map.nodes) if (!result.sure.has(n.id)) result.sure.set(n.id, n.fix ? 'confirmed' : 'sketched')
  // With nothing measured or confirmed there is no more than a drawing.
  if (!legs.length && !origin) for (const n of map.nodes) result.sure.set(n.id, 'sketched')
  return result
}

/** Two places can only be compared on the same world, and there only when the map knows how fast it turns. */
function comparable(a: Fix, b: Fix) {
  if (a.system !== b.system || a.body !== b.body) return false
  return !a.body || Boolean(getBody(a.body)?.rotationSpeedHours) || a.at === b.at
}

/** Keeps the worked out places in the map, so that nothing jumps when a measurement is taken out again. */
export function settled(map: CaveMap): CaveMap {
  const { at: where } = solve(map)
  let changed = false
  const nodes = map.nodes.map((n) => {
    const [x, y, z] = where.get(n.id)!
    if (Math.hypot(x - n.x, y - n.y, z - n.z) < 1e-6) return n
    changed = true
    return { ...n, x, y, z }
  })
  return changed ? { ...map, nodes } : map
}

/** The place of a point in the turning frame of its world, worked out from the nearest confirmed one. Only an estimate. */
export function estimateKm(map: CaveMap, solved: Solved, id: string): { body: string; km: Vec3 } | null {
  const { origin, north } = solved
  if (!origin?.fix?.body || north === null || solved.sure.get(id) !== 'measured') return null
  const p = turned(minus(solved.at.get(id)!, solved.at.get(origin.id)!), -north)
  const km = axesAt(origin.fix).reduce((sum, a, i) => plus(sum, a, p[i] / 1000), origin.fix.km)
  return nodeOf(map, id) ? { body: origin.fix.body, km } : null
}

// ---------------------------------------------------------------- changing it

const blank = (now: number) => ({ hazards: [] as Hazard[], note: '', at: now })
export const makeNode = (kind: NodeKind, name: string, level: number, x: number, y: number, z: number, now = Date.now()): CaveNode => ({ id: newId(), name, kind, level, x, y, z, ...blank(now) })
export const makeLink = (a: string, b: string, kind: LinkKind = 'passage', now = Date.now()): CaveLink => ({ id: newId(), a, b, kind, distance: null, bearing: null, rise: 0, oneWay: false, ...blank(now) })
export const joined = (map: CaveMap, a: string, b: string) => map.links.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))

/** The next free name, such as Crumb 4. */
export function nextName(map: CaveMap, word: string) {
  const used = map.nodes.map((n) => (n.name.startsWith(`${word} `) ? Number(n.name.slice(word.length + 1)) : 0)).filter(Number.isFinite)
  return `${word} ${Math.max(0, ...used) + 1}`
}

export function removeNode(map: CaveMap, id: string): CaveMap {
  const here = map.here === id ? wayBack(map, id)?.steps[0]?.to ?? null : map.here
  return { ...map, here, nodes: map.nodes.filter((n) => n.id !== id), links: map.links.filter((l) => l.a !== id && l.b !== id), pictures: map.pictures.filter((p) => p.node !== id) }
}

/** How far apart breadcrumbs are drawn when nobody measured it. */
const STEP_M = 15
/** A free spot for the next point, straight on from the way in if there is room. */
function freeSpot(map: CaveMap, from: CaveNode): [number, number] {
  const last = map.links.filter((l) => l.b === from.id).at(-1), before = nodeOf(map, last?.a)
  const ahead = before && Math.hypot(from.x - before.x, from.y - before.y) > 0.1 ? Math.atan2(from.x - before.x, from.y - before.y) / rad : 0
  const spots = [0, 45, -45, 90, -90, 135, -135, 180].map((turn): [number, number] => [from.x + Math.sin((ahead + turn) * rad) * STEP_M, from.y + Math.cos((ahead + turn) * rad) * STEP_M])
  return spots.find(([x, y]) => map.nodes.every((n) => n.level !== from.level || Math.hypot(n.x - x, n.y - y) > STEP_M * 0.6)) ?? spots[0]
}

/** Leaves a breadcrumb where the player is. The first one is the entrance. */
export function dropCrumb(map: CaveMap, now = Date.now(), fix?: Fix): CaveMap {
  const here = nodeOf(map, map.here) ?? map.nodes.find((n) => n.kind === 'entrance')
  const extra = fix ? { fix } : {}
  if (!here) {
    const start = { ...makeNode('entrance', 'Entrance', map.levels[0].id, 0, 0, 0, now), ...extra }
    return { ...map, nodes: [...map.nodes, start], here: start.id, ...(fix ? { system: fix.system } : {}) }
  }
  const [x, y] = freeSpot(map, here)
  const node = { ...makeNode('crumb', nextName(map, 'Crumb'), here.level, x, y, here.z, now), ...extra }
  return settled({ ...map, nodes: [...map.nodes, node], links: [...map.links, makeLink(here.id, node.id, 'passage', now)], here: node.id })
}

/** The player went back one point toward the entrance. */
export function stepBack(map: CaveMap): CaveMap {
  const to = map.here && wayBack(map, map.here)?.steps[0]?.to
  return to ? { ...map, here: to } : map
}

// ---------------------------------------------------------------- finding the way back

export type Step = { link: CaveLink; from: string; to: string; distance: number | null; bearing: number | null; rise: number }
export type Way = { steps: Step[]; goal: string; metres: number; unmeasured: number }

/** Counts for a stretch nobody measured, only to choose between ways. */
const GUESS_M = 25
/** The shortest recorded way from a point to an entrance or exit. Null when there is none. */
export function wayBack(map: CaveMap, start: string, goal?: string): Way | null {
  const ends = new Set(goal ? [goal] : map.nodes.filter((n) => n.kind === 'entrance' || n.kind === 'exit').map((n) => n.id))
  // A walk without an entrance leads back to where it began.
  if (!ends.size) { const first = pieceOf(map, start)[0]; if (first) ends.add(first) }
  const cost = new Map([[start, 0]]), came = new Map<string, Step>(), open = new Set([start])
  const ways = new Map<string, Step[]>()
  const add = (s: Step) => ways.set(s.from, [...(ways.get(s.from) ?? []), s])
  for (const link of map.links) {
    add({ link, from: link.a, to: link.b, distance: link.distance, bearing: link.bearing, rise: link.rise })
    if (!link.oneWay) add({ link, from: link.b, to: link.a, distance: link.distance, bearing: link.bearing == null ? null : turnTo(link.bearing + 180), rise: -link.rise })
  }
  while (open.size) {
    const id = [...open].reduce((a, b) => (cost.get(b)! < cost.get(a)! ? b : a))
    if (ends.has(id)) {
      const steps: Step[] = []
      for (let n = id; n !== start; n = steps[0].from) steps.unshift(came.get(n)!)
      return { steps, goal: id, metres: steps.reduce((sum, s) => sum + (s.distance ?? 0), 0), unmeasured: steps.filter((s) => !s.distance).length }
    }
    open.delete(id)
    for (const s of ways.get(id) ?? []) {
      const c = cost.get(id)! + (s.distance ?? GUESS_M)
      if (c >= (cost.get(s.to) ?? Infinity)) continue
      cost.set(s.to, c)
      came.set(s.to, s)
      open.add(s.to)
    }
  }
  return null
}

/** What to do at a point, going by the directions of the two stretches. Empty when one of them is not known. */
export function turnWord(coming: number | null, going: number | null) {
  if (coming == null || going == null) return ''
  const d = turnTo(going - coming + 180) - 180, side = d < 0 ? 'left' : 'right', size = Math.abs(d)
  return size < 20 ? 'straight on' : size < 60 ? `slightly ${side}` : size < 120 ? side : size < 160 ? `sharp ${side}` : 'turn back'
}

/** Every point that hangs together with this one, in the order they were made. */
function pieceOf(map: CaveMap, id: string) {
  const got = new Set([id])
  for (let grew = true; grew;) {
    grew = false
    for (const l of map.links) if (got.has(l.a) !== got.has(l.b)) { got.add(l.a).add(l.b); grew = true }
  }
  return map.nodes.filter((n) => got.has(n.id)).map((n) => n.id)
}

export type Row = { id: string; column: number; parent: string | null; link: CaveLink | null; /** Other points this one leads to, which are drawn elsewhere. */ joins: string[]; way: boolean }
/** The recorded steps as a branching diagram, from the entrance down. Distances play no part in it. */
export function diagram(map: CaveMap): Row[] {
  const rows: Row[] = [], seen = new Set<string>()
  const way = new Set(map.here ? [map.here, ...(wayBack(map, map.here)?.steps.map((s) => s.to) ?? [])] : [])
  const touching = new Map<string, CaveLink[]>(map.nodes.map((n) => [n.id, []]))
  for (const l of [...map.links].sort((a, b) => a.at - b.at)) { touching.get(l.a)?.push(l); touching.get(l.b)?.push(l) }
  const starts = [...map.nodes].sort((a, b) => Number(b.kind === 'entrance') - Number(a.kind === 'entrance'))
  for (const start of starts) {
    if (seen.has(start.id)) continue
    // First come, first drawn: a point hangs from the one it was first reached from.
    const children = new Map<string, { id: string; link: CaveLink }[]>(), tree = new Set<string>(), line = [start.id]
    seen.add(start.id)
    for (let i = 0; i < line.length; i++) for (const link of touching.get(line[i])!) {
      const to = link.a === line[i] ? link.b : link.a
      if (seen.has(to)) continue
      seen.add(to)
      tree.add(link.id)
      children.set(line[i], [...(children.get(line[i]) ?? []), { id: to, link }])
      line.push(to)
    }
    const size = new Map<string, number>()
    for (const id of [...line].reverse()) size.set(id, 1 + (children.get(id) ?? []).reduce((sum, c) => sum + size.get(c.id)!, 0))
    const stack: { id: string; column: number; parent: string | null; link: CaveLink | null }[] = [{ id: start.id, column: 0, parent: null, link: null }]
    while (stack.length) {
      const now = stack.pop()!
      const joins = touching.get(now.id)!.filter((l) => !tree.has(l.id)).map((l) => (l.a === now.id ? l.b : l.a))
      rows.push({ ...now, joins, way: way.has(now.id) })
      // The way the player is on, or else the longest one, stays in its column. Side branches come first, one column over, so they can all use the same one.
      const next = [...(children.get(now.id) ?? [])].sort((a, b) => Number(way.has(b.id)) - Number(way.has(a.id)) || size.get(b.id)! - size.get(a.id)!)
      next.forEach((c, i) => stack.push({ ...c, column: now.column + (i ? 1 : 0), parent: now.id }))
    }
  }
  return rows
}

// ---------------------------------------------------------------- files

export const FORMAT = 'citizen-navigator-cave'
export type CaveFile = { map: CaveMap; pictures: { id: string; data: string }[] }

/** The map for a file. Where the player is stays out of it, and so do pictures unless they are passed in. */
export function fileText(map: CaveMap, pictures: CaveFile['pictures'] = []) {
  const kept = new Set(pictures.map((p) => p.id))
  return JSON.stringify({ format: FORMAT, version: 1, map: { ...map, here: null, pictures: map.pictures.filter((p) => kept.has(p.id)) }, pictures })
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown, most: number) => (typeof v === 'string' ? v.slice(0, most) : '')
const number = (v: unknown, most = MOST.reach) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-most, Math.min(most, v)) : 0)
const maybe = (v: unknown, least: number, most: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(least, Math.min(most, v)) : null)
const list = (v: unknown, most: number) => (Array.isArray(v) ? v.slice(0, most).filter(isObject) : [])
const key = <T extends object>(options: T, v: unknown, other: keyof T) => (typeof v === 'string' && Object.hasOwn(options, v) ? (v as keyof T) : other)
const hazards = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((h): h is Hazard => typeof h === 'string' && Object.hasOwn(HAZARDS, h)))] : [])
const ID = /^[\w-]{1,64}$/

function parseFix(v: unknown): Fix | undefined {
  if (!isObject(v) || (v.source !== 'showlocation' && v.source !== 'map') || !Array.isArray(v.km) || v.km.length !== 3 || !v.km.every(Number.isFinite)) return
  return { source: v.source, system: text(v.system, 40), body: typeof v.body === 'string' ? v.body.slice(0, 80) : null, km: v.km as Vec3, at: number(v.at, 1e14) }
}

/** Reads a map from a file or from storage. Anything that does not fit is left out. Null when it is no cave map at all. */
export function parseCave(v: unknown): CaveMap | null {
  if (!isObject(v) || typeof v.id !== 'string' || !ID.test(v.id) || !Array.isArray(v.nodes) || !Array.isArray(v.links)) return null
  const fresh = newCave(text(v.name, MOST.name) || 'Cave map')
  const levels = list(v.levels, MOST.levels).flatMap((l): Level[] => (Number.isInteger(l.id) ? [{ id: l.id as number, name: text(l.name, MOST.name) }] : []))
  const known = new Set((levels.length ? levels : fresh.levels).map((l) => l.id))
  const first = [...known][0]
  const level = (x: unknown) => (known.has(x as number) ? (x as number) : first)
  const ids = new Set<string>()
  /** Every id may be used once. */
  const own = (x: unknown): x is string => typeof x === 'string' && ID.test(x) && !ids.has(x) && Boolean(ids.add(x))
  const nodes = list(v.nodes, MOST.nodes).flatMap((n): CaveNode[] => {
    if (!own(n.id)) return []
    const fix = parseFix(n.fix)
    return [{ id: n.id, name: text(n.name, MOST.name), kind: key(NODE_KINDS, n.kind, 'point'), level: level(n.level), x: number(n.x), y: number(n.y), z: number(n.z), hazards: hazards(n.hazards), note: text(n.note, MOST.note), at: number(n.at, 1e14), ...(fix ? { fix } : {}) }]
  })
  const points = new Set(nodes.map((n) => n.id))
  const links = list(v.links, MOST.links).flatMap((l): CaveLink[] => {
    if (!own(l.id) || l.a === l.b || !points.has(l.a as string) || !points.has(l.b as string)) return []
    const distance = maybe(l.distance, 0, MOST.reach) || null, bearing = maybe(l.bearing, -720, 720)
    return [{ id: l.id, a: l.a as string, b: l.b as string, kind: key(LINK_KINDS, l.kind, 'passage'), distance, bearing: bearing === null ? null : turnTo(bearing), rise: number(l.rise, distance ?? MOST.reach), oneWay: l.oneWay === true, hazards: hazards(l.hazards), note: text(l.note, MOST.note), at: number(l.at, 1e14) }]
  })
  const strokes = list(v.strokes, MOST.strokes).flatMap((s): Stroke[] => {
    const line = Array.isArray(s.points) ? s.points.slice(0, MOST.points).filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((x) => Number.isFinite(x) && Math.abs(x) <= MOST.reach)) : []
    return own(s.id) && line.length > 1 ? [{ id: s.id, kind: key(STROKES, s.kind, 'wall'), level: level(s.level), points: line }] : []
  })
  const pictures = list(v.pictures, MOST.pictures).flatMap((p): Picture[] => {
    if (!own(p.id) || (p.kind !== 'plan' && !points.has(p.node as string))) return []
    return [{ id: p.id, name: text(p.name, MOST.name), kind: p.kind === 'plan' ? 'plan' : 'photo', node: p.kind === 'plan' ? null : (p.node as string), level: level(p.level), x: number(p.x), y: number(p.y), width: maybe(p.width, 0.1, MOST.reach) ?? 50, ratio: maybe(p.ratio, 0.01, 100) ?? 1, turn: number(p.turn, 360), opacity: maybe(p.opacity, 0, 1) ?? 0.5, visible: p.visible !== false }]
  })
  return settled({
    ...fresh, id: v.id, note: text(v.note, MOST.note), system: typeof v.system === 'string' ? v.system.slice(0, 40) : null, place: typeof v.place === 'string' ? v.place.slice(0, 120) : null,
    compass: v.compass === true, levels: levels.length ? levels.filter((l, i) => levels.findIndex((o) => o.id === l.id) === i) : fresh.levels, nodes, links, strokes, pictures,
    here: points.has(v.here as string) ? (v.here as string) : null, createdAt: number(v.createdAt, 1e14), savedAt: number(v.savedAt, 1e14),
  })
}

/** Only real pictures, as the file could come from anyone. */
const PICTURE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/
export function parseFile(content: string): CaveFile | null {
  let v: unknown
  try { v = JSON.parse(content) } catch { return null }
  if (!isObject(v) || v.format !== FORMAT || v.version !== 1) return null
  const map = parseCave(v.map)
  if (!map) return null
  const wanted = new Set(map.pictures.map((p) => p.id))
  const pictures = list(v.pictures, MOST.pictures).flatMap((p) => (wanted.has(p.id as string) && typeof p.data === 'string' && PICTURE.test(p.data) ? [{ id: p.id as string, data: p.data }] : []))
  const there = new Set(pictures.map((p) => p.id))
  return { map: { ...map, here: null, pictures: map.pictures.filter((p) => there.has(p.id)) }, pictures }
}
