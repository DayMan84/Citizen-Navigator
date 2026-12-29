import { angleBetween, readObject, readStroke, type Stroke, type SurveyObject } from '@/nav/survey'

/**
 * Painted maps as they are sent to other players: JSON, packed with gzip, as base64. Paths are written as steps of a
 * millionth of a degree, which makes them a third of the size. When something was painted is left out.
 *
 * Whatever comes in was made by a stranger, so it is unpacked up to a limit and every part of it is checked.
 */
export type Painted = { strokes: Stroke[]; objects: SurveyObject[]; /** Made with tools this copy of the app does not have, so some of it is missing. */ newer?: boolean }

/**
 * Goes up with every new tool or biome. A map says which one it needs, so that an older copy of the app can tell the
 * player to update. 1 has the first eight biomes and plain terrain brushes, and does not say so. 2 adds the other
 * biomes, shaped terrain brushes and varied colours. 3 adds paint that follows the terrain, which older copies draw
 * right over the ridges. 4 adds landforms, and brushes that work on the map's own relief.
 * 5 adds trash, strip mined ground and polluted coasts, and a choice of how rough the edge of paint is. 6 adds rock slabs
 * and rock spires.
 */
export const FORMAT = 6
const FIRST_BIOMES = ['water', 'swamp', 'forest', 'grass', 'desert', 'rock', 'tundra', 'snow']
const LAST_BIOMES = ['trash', 'mined', 'tainted']
const LAST_OBJECTS = ['slab', 'spire']
const needs = (s: Stroke) => (s.kind === 'height' ? (s.form || s.wear ? 4 : s.profile ? 2 : 1) : s.rough !== undefined || (s.biome && LAST_BIOMES.includes(s.biome)) ? 5 : s.land ? 3 : s.vary || (s.biome && !FIRST_BIOMES.includes(s.biome)) ? 2 : 1)

const UNPACKED_MAX = 12_000_000
export const ITEMS_MAX = 20_000
const FINE = 1e6
/** Cells of the painted layers that one map may touch. About ten seconds of work, spread out by the app. */
export const WORK_MAX = 100_000_000

/** About how many cells of a world's painted layers have to be looked at to draw these strokes. */
export function workOf(strokes: Stroke[], radiusKm: number, width = 2048) {
  const rad = Math.PI / 180
  let cells = 0
  for (const s of strokes) {
    const { path, radiusKm: r } = s
    // Varied colours and gullies are worked out for each cell.
    const effort = s.kind === 'height' ? (s.form ? 3 : 1) : s.vary ? 2 : 1
    const angle = Math.min(Math.PI, Math.max(r / radiusKm, 5 / width))
    for (let i = 0; i < path.length; i += 2) {
      const at = { lat: path[i], lon: path[i + 1] }, from = i ? { lat: path[i - 2], lon: path[i - 1] } : at
      const long = angleBetween(from, at) + 2 * angle, top = Math.max(Math.abs(at.lat), Math.abs(from.lat)) * rad + angle
      const rows = Math.min(1, long / Math.PI) * (width / 2) + 1
      cells += effort * rows * (Math.min(1, long / (2 * Math.PI * Math.max(1e-3, Math.cos(Math.min(top, Math.PI / 2))))) * width + 1)
    }
  }
  return cells
}

const steps = (path: number[]) => {
  const whole = path.map((v) => Math.round(v * FINE))
  return whole.map((v, i) => (i < 2 ? v : v - whole[i - 2]))
}
const walk = (list: unknown) => {
  if (!Array.isArray(list) || !list.every(Number.isInteger)) return null
  const whole = [...list] as number[]
  for (let i = 2; i < whole.length; i++) whole[i] += whole[i - 2]
  return whole.map((v) => v / FINE)
}

export async function pack({ strokes, objects }: Painted): Promise<string> {
  const least = strokes.reduce((n, s) => Math.max(n, needs(s)), objects.some((o) => LAST_OBJECTS.includes(o.kind)) ? 6 : 1)
  const text = JSON.stringify({
    ...(least > 1 ? { needs: least } : {}),
    // Copies from before `needs` would draw a crater as a hill. They skip a stroke without a kind.
    strokes: strokes.map(({ at: _at, path, kind, ...s }) => ({ [kind === 'height' && 'profile' in s && s.profile ? 'is' : 'kind']: kind, ...s, path: steps(path) })),
    objects: objects.map(({ at: _at, ...o }) => o),
  })
  const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(raw)
}

/** Null when it can't be read, holds too much, or would take too long to draw. Single bad parts are left out. */
export async function unpack(data: string, radiusKm: number): Promise<Painted | null> {
  try {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
    const read = new TextDecoder()
    let text = '', size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > UNPACKED_MAX) { void reader.cancel(); return null }
      text += read.decode(value, { stream: true })
    }
    const v = JSON.parse(text + read.decode()) as { needs?: unknown; strokes?: unknown; objects?: unknown }
    const newer = typeof v?.needs === 'number' && v.needs > FORMAT
    const lists = [v?.strokes, v?.objects].map((l) => (Array.isArray(l) ? l : []))
    if (lists[0].length + lists[1].length > ITEMS_MAX) return null
    const strokes = lists[0].flatMap((s) => readStroke({ ...s, kind: s?.is ?? s?.kind, at: 0, path: walk(s?.path) }) ?? [])
    const objects = lists[1].flatMap((o) => readObject({ ...o, at: 0 }) ?? [])
    return workOf(strokes, radiusKm) > WORK_MAX ? null : { strokes, objects, ...(newer ? { newer } : {}) }
  } catch {
    return null
  }
}

/** Layers on top of each other. A later copy of an object takes the place of the one before, and a stroke counts once. */
export function stack(layers: Painted[]): Painted {
  const strokes = new Map<string, Stroke>(), objects = new Map<string, SurveyObject>()
  for (const l of layers) {
    for (const s of l.strokes) if (!strokes.has(s.id)) strokes.set(s.id, s)
    for (const o of l.objects) objects.set(o.id, o)
  }
  return { strokes: [...strokes.values()], objects: [...objects.values()], ...(layers.some((l) => l.newer) ? { newer: true } : {}) }
}
