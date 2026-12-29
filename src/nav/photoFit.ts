import { angleBetween, apart, groundKm, type LatLon } from '@/nav/survey'

/**
 * Works out where on a world a picture was taken, from places that can be recognised in it.
 *
 * Everything is in radii of the world, in the frame of `groundKm`. Places in a picture are shares of its width and height,
 * from its top left corner.
 */
type Vec3 = [number, number, number]
export type Spot = { x: number; y: number }
export type Pair = { spot: Spot; at: LatLon }
/** `shot` is a screenshot, with a camera somewhere above the ground. `map` is a picture seen straight down everywhere. */
export type PhotoKind = 'shot' | 'map'
export type Fit = {
  /** Three rows of four. Times a direction and 1 they give x·w, y·w and w of the place in the picture. */
  matrix: number[]
  /** Ground is in the picture where its direction times this is above `least`. */
  eye: Vec3; least: number
  /** Height of the camera in radii, and how wide it sees, in degrees. Nothing for a map. */
  height?: number; fov?: number
}
export type Checked = {
  fit: Fit
  /** How far, in radii, each landmark is from where the picture puts it. Null where the picture has it in the sky. */
  misses: (number | null)[]
  /** The same for each landmark when the others are used without it. Empty with too few landmarks for that. */
  left: (number | null)[]
  /** The one landmark without which all others fit much better, so it is likely marked at the wrong place. */
  suspect: number | null
  /** How far the ground moves when every mark in the picture is a few pixels off: near the landmarks, and at worst in the picture. */
  wobble: { near: number; far: number } | null
  /** How many different places the picture could have been taken from. More than one only with three landmarks. */
  choices: number
}

const RAD = Math.PI / 180
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const less = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const times = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: Vec3) => times(a, 1 / (Math.hypot(...a) || 1))
const toLatLon = ([x, y, z]: Vec3): LatLon => ({ lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon: -Math.atan2(x, y) / RAD || 0 })

/** `turn` has the camera's right, down and forward as rows. `zoom` is half the picture's width over the distance to it. */
type Camera = { at: Vec3; turn: [Vec3, Vec3, Vec3]; zoom: number }
/** Half widths right of and below the middle of the picture. */
const centred = ({ x, y }: Spot, aspect: number): [number, number] => [2 * x - 1, (2 * y - 1) / aspect]
export const zoomOf = (fov: number) => 1 / Math.tan((fov * RAD) / 2)

function see({ at, turn, zoom }: Camera, p: Vec3): [number, number, number] {
  const d = less(p, at), z = dot(turn[2], d)
  return [(zoom * dot(turn[0], d)) / z, (zoom * dot(turn[1], d)) / z, z]
}
/** Turns by a small vector. */
function turned([a, b, c]: Camera['turn'], w: Vec3): Camera['turn'] {
  const angle = Math.hypot(...w)
  if (angle < 1e-15) return [a, b, c]
  const k = times(w, 1 / angle), cos = Math.cos(angle), sin = Math.sin(angle)
  return [a, b, c].map((v) => {
    const n = cross(k, v), along = dot(k, v) * (1 - cos)
    return v.map((q, i) => q * cos + n[i] * sin + k[i] * along)
  }) as Camera['turn']
}

function solve(m: number[][], v: number[]): number[] | null {
  const n = v.length, a = m.map((row, i) => [...row, v[i]])
  for (let i = 0; i < n; i++) {
    let best = i
    for (let j = i + 1; j < n; j++) if (Math.abs(a[j][i]) > Math.abs(a[best][i])) best = j
    if (Math.abs(a[best][i]) < 1e-300) return null
    ;[a[i], a[best]] = [a[best], a[i]]
    for (let j = 0; j < n; j++) if (j !== i) {
      const f = a[j][i] / a[i][i]
      for (let k = i; k <= n; k++) a[j][k] -= f * a[i][k]
    }
  }
  return a.map((row, i) => row[n] / row[i])
}

type Seen = { p: Vec3; at: [number, number] }
const offs = (c: Camera, seen: Seen[]) => seen.flatMap(({ p, at }) => {
  const [x, y, z] = see(c, p)
  return z > 0 ? [x - at[0], y - at[1]] : [10, 10]
})
const size = (v: number[]) => v.reduce((s, q) => s + q * q, 0)

/** Moves, turns and, if `zooms`, zooms a camera until the landmarks are where they were marked. Levenberg and Marquardt's way. */
function refine(from: Camera, seen: Seen[], zooms: boolean, turns = 60): { camera: Camera; off: number } {
  let camera = from, now = offs(camera, seen), off = size(now), damp = 1e-4
  const many = zooms ? 7 : 6
  const step = (c: Camera, d: number[]): Camera => {
    // Close to the ground a step has to be smaller.
    const far = Math.max(1e-6, Math.min(...seen.map((s) => Math.hypot(...less(s.p, c.at)))))
    return { at: c.at.map((v, i) => v + d[i] * far) as Vec3, turn: turned(c.turn, [d[3], d[4], d[5]]), zoom: c.zoom * Math.exp(d[6] ?? 0) }
  }
  for (let n = 0; n < turns && off > 1e-22; n++) {
    const slopes = Array.from({ length: many }, (_, k) => {
      const d = Array(many).fill(0)
      d[k] = 1e-6
      const up = offs(step(camera, d), seen)
      d[k] = -1e-6
      const down = offs(step(camera, d), seen)
      return up.map((v, i) => (v - down[i]) / 2e-6)
    })
    const square = slopes.map((a) => slopes.map((b) => a.reduce((s, v, i) => s + v * b[i], 0)))
    const pull = slopes.map((a) => -a.reduce((s, v, i) => s + v * now[i], 0))
    let better = false
    for (let k = 0; k < 9 && !better; k++) {
      const d = solve(square.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damp) + 1e-14 : v))), pull)
      const next = d && d.every((v) => Math.abs(v) < 3) ? step(camera, d) : null, then = next && offs(next, seen), left = then ? size(then) : Infinity
      if (next && then && left < off) {
        better = off - left > off * 1e-10
        camera = next; now = then; off = left
        damp = Math.max(1e-12, damp / 8)
        if (!better) return { camera, off }
      } else damp *= 8
    }
    if (!better) break
  }
  return { camera, off }
}

/** Every place from which three landmarks can look the way they do. The distances to them have to fit the distances between them. */
function fromThree(three: Seen[], zoom: number): Camera[] {
  const rays = three.map(({ at }) => unit([at[0], at[1], zoom]))
  const [a, b, c] = three.map((s) => s.p)
  const ab = Math.hypot(...less(a, b)), ac = Math.hypot(...less(a, c)), bc = Math.hypot(...less(b, c))
  const cosAB = dot(rays[0], rays[1]), cosAC = dot(rays[0], rays[2]), cosBC = dot(rays[1], rays[2])
  const sinAB = Math.hypot(...cross(rays[0], rays[1])), sinAC = Math.hypot(...cross(rays[0], rays[2]))
  if (Math.min(ab, ac, bc) < 1e-9 || Math.min(sinAB, sinAC) < 1e-9) return []
  const most = Math.min(ab / sinAB, ac / sinAC)
  const out: Camera[] = []
  for (const sb of [-1, 1]) for (const sc of [-1, 1]) {
    // Counted as an angle, because the two answers for a distance meet where it is largest.
    const at = (t: number) => {
      const s = most * Math.sin(t), away = (cos: number, sin: number, side: number, sign: number) => s * cos + sign * Math.sqrt(Math.max(0, side ** 2 - (s * sin) ** 2))
      return [s, away(cosAB, sinAB, ab, sb), away(cosAC, sinAC, ac, sc)]
    }
    const miss = (t: number) => { const [, p, q] = at(t); return p * p + q * q - 2 * p * q * cosBC - bc * bc }
    const add = (t: number) => {
      const s = at(t)
      if (s.some((v) => !(v > 1e-9))) return
      // The same triangle seen from the camera and on the ground gives the camera's place and which way it looks.
      const frame = (p: Vec3, q: Vec3, r: Vec3) => { const e = unit(less(q, p)), n = unit(cross(e, less(r, p))); return [e, cross(n, e), n] }
      const near = rays.map((r, i) => times(r, s[i])), here = frame(near[0], near[1], near[2]), there = frame(a, b, c)
      const turn = [0, 1, 2].map((row) => [0, 1, 2].map((col) => here.reduce((sum, e, k) => sum + e[row] * there[k][col], 0))) as Camera['turn']
      const back = [0, 1, 2].map((col) => a[col] - turn.reduce((sum, r, row) => sum + r[col] * near[0][row], 0)) as Vec3
      out.push({ at: back, turn, zoom })
    }
    const parts = 360
    let before = miss(1e-6), older = before
    for (let i = 1; i <= parts; i++) {
      const to = 1e-6 + ((Math.PI / 2 - 1e-6) * i) / parts, from = 1e-6 + ((Math.PI / 2 - 1e-6) * (i - 1)) / parts, now = miss(to)
      if (now * before <= 0) {
        let lo = from, hi = to
        for (let k = 0; k < 45; k++) { const mid = (lo + hi) / 2; if (miss(mid) * before > 0) lo = mid; else hi = mid }
        add((lo + hi) / 2)
      } else if (i > 1 && Math.abs(before) < Math.abs(now) && Math.abs(before) < Math.abs(older)) add(from)
      older = before
      before = now
    }
  }
  return out
}

/** Whether a camera is above the ground and has all landmarks in front of it, on the side that faces it. */
const possible = (c: Camera, seen: Seen[]) => Math.hypot(...c.at) > 1 && seen.every(({ p }) => dot(p, c.at) > 1 && see(c, p)[2] > 0)
/** How far a camera is tilted sideways. The ground is mostly below. */
const roll = ({ at, turn }: Camera) => { const up = unit(at); return Math.abs(Math.atan2(dot(turn[0], up), -dot(turn[1], up))) }

function cameras(seen: Seen[], fov: number | null): Camera[] {
  const n = seen.length, three = n === 3
  const views = fov === null ? [25, 35, 45, 55, 65, 75, 85, 95, 105, 115] : [fov]
  const found: { camera: Camera; off: number }[] = []
  const groups: Seen[][] = []
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) groups.push([seen[i], seen[j], seen[k]])
  // The wider apart three landmarks are in the picture, the better they tell where it was taken from.
  const spread = ([a, b, c]: Seen[]) => Math.abs((b.at[0] - a.at[0]) * (c.at[1] - a.at[1]) - (b.at[1] - a.at[1]) * (c.at[0] - a.at[0]))
  groups.sort((a, b) => spread(b) - spread(a))
  for (const view of views) for (const group of groups.slice(0, fov === null ? 2 : 4)) {
    for (const start of fromThree(group, zoomOf(view))) {
      const rough = refine(start, seen, fov === null, fov === null ? 25 : 40)
      const wide = 1 / rough.camera.zoom
      if (possible(rough.camera, seen) && wide > 0.08 && wide < 3.8) found.push(rough)
    }
  }
  found.sort((a, b) => a.off - b.off)
  if (!found.length) return []
  if (!three) return [refine(found[0].camera, seen, fov === null).camera]
  const kept: Camera[] = []
  for (const { camera, off } of found) if (off < 1e-9 && !kept.some((k) => Math.hypot(...less(k.at, camera.at)) < 1e-3 * (Math.hypot(...camera.at) - 1) + 1e-7)) kept.push(camera)
  return kept.sort((a, b) => roll(a) - roll(b))
}

function fitOf(c: Camera, aspect: number): Fit {
  const { at, turn, zoom } = c
  const row = (r: Vec3) => [...r, -dot(r, at)]
  const [right, down, ahead] = turn.map(row)
  return {
    matrix: [...ahead.map((v, i) => (v + zoom * right[i]) / 2), ...ahead.map((v, i) => (v + zoom * aspect * down[i]) / 2), ...ahead],
    eye: at, least: 1, height: Math.hypot(...at) - 1, fov: (2 * Math.atan(1 / zoom)) / RAD,
  }
}

/** Turned, moved and scaled, but not stretched, so that a third landmark already checks the first two. */
function flat(pairs: Pair[], aspect: number): Fit | null {
  const dirs = pairs.map(({ at }) => groundKm(at, 1)), up = unit(dirs.reduce((s, d) => [s[0] + d[0], s[1] + d[1], s[2] + d[2]], [0, 0, 0]))
  if (dirs.some((d) => dot(d, up) < 0.2)) return null
  const east = unit(cross(Math.abs(up[2]) > 0.99 ? [0, 1, 0] : [0, 0, 1], up)), north = cross(up, east)
  const to = pairs.map(({ spot }) => centred(spot, aspect)), from = dirs.map((d) => [dot(d, east), -dot(d, north)])
  const n = pairs.length, mean = (l: number[][]) => [0, 1].map((k) => l.reduce((s, v) => s + v[k], 0) / n), a = mean(from), b = mean(to)
  let re = 0, im = 0, all = 0
  from.forEach((f, i) => {
    const [x, y] = [f[0] - a[0], f[1] - a[1]], [u, v] = [to[i][0] - b[0], to[i][1] - b[1]]
    re += x * u + y * v; im += x * v - y * u; all += x * x + y * y
  })
  if (all < 1e-18) return null
  re /= all; im /= all
  if (Math.hypot(re, im) < 1e-9) return null
  const x = [0, 1, 2].map((k) => (re * east[k] + im * north[k]) / 2), y = [0, 1, 2].map((k) => ((im * east[k] - re * north[k]) * aspect) / 2)
  return { matrix: [...x, (b[0] - re * a[0] + im * a[1] + 1) / 2, ...y, ((b[1] - im * a[0] - re * a[1]) * aspect + 1) / 2, 0, 0, 0, 1], eye: up, least: 0.05 }
}

/** Where a place on the ground is in the picture, also beyond its edges. Null when it can't be seen from there. */
export function inPhoto({ matrix: m, eye, least }: Fit, at: LatLon): Spot | null {
  const p = groundKm(at, 1), [x, y, w] = [0, 4, 8].map((i) => dot(m.slice(i, i + 3), p) + m[i + 3])
  return dot(p, eye) > least && w > 0 ? { x: x / w, y: y / w } : null
}
/** The ground at a place in the picture. Null for the sky. */
export function onGround({ matrix: m, eye, least }: Fit, { x, y }: Spot): LatLon | null {
  // Two planes hold the line of sight.
  const a = [0, 1, 2, 3].map((i) => m[i] - x * m[8 + i]), b = [0, 1, 2, 3].map((i) => m[4 + i] - y * m[8 + i])
  let way = unit(cross(a.slice(0, 3) as Vec3, b.slice(0, 3) as Vec3))
  const start: Vec3 | null = least === 1 ? eye : (solve([a.slice(0, 3), b.slice(0, 3), way], [-a[3], -b[3], 0]) as Vec3 | null)
  if (!start) return null
  if (least === 1 ? dot(way, m.slice(8, 11)) < 0 : dot(way, eye) > 0) way = times(way, -1)
  const along = dot(start, way), inside = along * along - (dot(start, start) - 1)
  if (inside < 0) return null
  const far = -along - Math.sqrt(inside), p = start.map((v, i) => v + way[i] * far) as Vec3
  return least === 1 && far < 0 ? null : toLatLon(unit(p))
}

const MARK_OFF = 3
export const LEAST = 3
/** Landmarks needed to work out how wide the camera sees as well. */
export const LEAST_FOV = 5

/**
 * Lines a picture up with the ground. `fov` is how wide the camera sees from side to side in degrees, or null to work that
 * out too. `choice` picks another answer where three landmarks allow several. Gives back why not when it can't.
 */
export function alignPhoto(pairs: Pair[], o: { kind: PhotoKind; width: number; height: number; fov: number | null; choice?: number }): Checked | string {
  const aspect = o.width / o.height, n = pairs.length, shot = o.kind === 'shot'
  const least = shot && o.fov === null ? LEAST_FOV : LEAST
  if (n < least) return `${least - n} more landmark${least - n === 1 ? '' : 's'} needed.`
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) {
    if (angleBetween(pairs[i].at, pairs[j].at) < 1e-7 || Math.hypot(pairs[i].spot.x - pairs[j].spot.x, pairs[i].spot.y - pairs[j].spot.y) < 1e-4) return `Landmarks ${j + 1} and ${i + 1} are at the same place.`
  }
  const seenOf = (list: Pair[]): Seen[] => list.map(({ spot, at }) => ({ p: groundKm(at, 1), at: centred(spot, aspect) }))
  const all = shot ? cameras(seenOf(pairs), o.fov) : []
  const camera = all[(o.choice ?? 0) % (all.length || 1)], fit = shot ? camera && fitOf(camera, aspect) : flat(pairs, aspect)
  if (!fit) return 'These landmarks can’t be seen like this from anywhere above the ground. Check that each one is marked at the right place, in the picture and on the map.'

  const miss = (f: Fit | null | undefined, p: Pair) => { const g = f && onGround(f, p.spot); return g ? apart(groundKm(g, 1), groundKm(p.at, 1)) : null }
  const misses = pairs.map((p) => miss(fit, p))
  /** Starts from the answer that is already known, which is quick. */
  const again = (list: Pair[]) => (shot ? fitOf(refine(camera, seenOf(list), o.fov === null, 30).camera, aspect) : flat(list, aspect))
  const without = n > least ? pairs.map((_, i) => again(pairs.filter((_, k) => k !== i))) : []
  const left = without.map((f, i) => miss(f, pairs[i]))
  // With only as many as are needed, the others always fit.
  const total = (list: (number | null)[]) => Math.sqrt(list.reduce<number>((s, v) => s + (v ?? 1) ** 2, 0) / list.length)
  const rest = n > least + 1 ? without.map((f, i) => total(pairs.filter((_, k) => k !== i).map((p) => miss(f, p)))) : []
  const best = rest.indexOf(Math.min(...rest)), suspect = rest.length && rest[best] < total(misses) / 4 && total(misses) > 1e-6 ? best : null

  const looks = [0.5, 0.05, 0.95].flatMap((x) => [0.5, 0.05, 0.95].map((y) => ({ x, y })))
  const spots = [...pairs.map((p) => p.spot), ...looks], base = spots.map((s) => onGround(fit, s))
  const moved = spots.map(() => 0)
  pairs.forEach((_, i) => {
    for (const [dx, dy] of [[MARK_OFF / o.width, 0], [0, MARK_OFF / o.height]]) {
      const off = again(pairs.map((p, k) => (k === i ? { ...p, spot: { x: p.spot.x + dx, y: p.spot.y + dy } } : p)))
      spots.forEach((s, k) => {
        const a = base[k], b = a && off && onGround(off, s)
        if (a) moved[k] += b ? apart(groundKm(a, 1), groundKm(b, 1)) ** 2 : 1
      })
    }
  })
  // The most uncertain ground is next to the horizon, where nobody would trace.
  const steep = (g: LatLon | null) => { if (!g) return false; const p = groundKm(g, 1); return !shot || dot(unit(less(fit.eye, p)), p) > 0.2 }
  const worst = (from: number, to: number) => Math.sqrt(Math.max(0, ...moved.slice(from, to).filter((_, k) => steep(base[from + k]))))
  return { fit, misses, left, suspect, wobble: { near: worst(0, n), far: worst(0, spots.length) }, choices: Math.max(1, all.length) }
}

/** One number for how far traced ground may be off, in radii, and whether landmarks could check it. */
export function trust(c: Checked): { off: number; checked: boolean } {
  const seen = c.left.map((v) => v ?? 1).sort((a, b) => a - b), missed = c.misses.map((v) => v ?? 1)
  return { off: Math.max(c.wobble?.near ?? 0, ...missed, seen.length ? seen[Math.floor(seen.length / 2)] : 0), checked: seen.length > 0 }
}
