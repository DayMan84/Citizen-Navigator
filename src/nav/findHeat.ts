import { heatColor } from '@/data/ores'

/** A direction on the sphere, and how many finds it stands for (one when left out). */
export type HeatPoint = { x: number; y: number; z: number; w?: number }

/** Dots for other players' finds: a colour that is nowhere in the heat scale. */
export const OTHERS = '#ff7be9'

/** How far one find reaches over the ground, as an angle from the middle of the world. */
export const REACH = 0.05
/** This many finds close together make the red end of the scale. */
export const HOT = 5
/** With this many finds on a world, its ring gives way to the shaded areas. */
export const ENOUGH = 5

export const HEAT_SIZE = { width: 512, height: 256 }

/** How many finds are close to a point: 1 on top of a lone one, fading to 0 away from it. */
export function heatAt(finds: HeatPoint[], x: number, y: number, z: number) {
  let sum = 0
  for (const f of finds) {
    const near = 1 - (f.x * x + f.y * y + f.z * z)
    if (near < REACH * REACH * 5) sum += (f.w ?? 1) * Math.exp(-near / (REACH * REACH))
  }
  return sum
}

/** Colours for a sphere's surface, laid out as three.js maps a texture on one. Clear where nothing was found. */
export function heatPixels(finds: HeatPoint[]) {
  const { width, height } = HEAT_SIZE
  const out = new Uint8Array(width * height * 4)
  const ramp = Array.from({ length: 64 }, (_, i) => heatColor(i / 63).match(/\d+/g)!.map(Number))
  const [r, g, b] = ramp[0]
  for (let row = 0; row < height; row++) {
    const lat = ((row + 0.5) / height - 0.5) * Math.PI
    const y = Math.sin(lat)
    const flat = Math.cos(lat)
    const near = finds.filter((f) => Math.abs(Math.asin(Math.max(-1, Math.min(1, f.y))) - lat) < REACH * 3.3)
    for (let col = 0; col < width; col++) {
      const at = (row * width + col) * 4
      const lon = ((col + 0.5) / width) * Math.PI * 2
      const heat = near.length ? heatAt(near, -Math.cos(lon) * flat, y, Math.sin(lon) * flat) : 0
      const c = heat > 0 ? ramp[Math.round(Math.max(0, Math.min(1, (heat - 1) / (HOT - 1))) * 63)] : [r, g, b]
      out[at] = c[0]
      out[at + 1] = c[1]
      out[at + 2] = c[2]
      out[at + 3] = Math.round(Math.min(1, heat * 1.3) * 255)
    }
  }
  return out
}
